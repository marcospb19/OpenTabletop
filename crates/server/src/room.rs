use crate::App;
use crate::connection::Connection;
use crate::names::{new_token, random, random_seed, tidy_nickname};
use crate::packs::PackSource;
use crate::physics::{self, Poses};
use opentabletop_engine::ui::buttons_in;
use opentabletop_engine::{
    Action, Filter, Location, ObjectId, Room, RoomConfig, Rules, Seed, Verdict, manifest::SeatDef,
};
use opentabletop_physics::{FRAME_MS, Pose};
use opentabletop_protocol::{
    ClientAction, ClientMessage, JoinError, Joined, LogChange, Member, MemberId, ObjectsChange,
    Refusal, Rolling, RoomInfo, ServerMessage, Stage, Token, Update, close,
};
use serde_json::{Map, Value};
use std::collections::{BTreeMap, HashMap};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::sync::{mpsc, oneshot};
use tokio::time::sleep_until;
use tracing::{debug, info, warn};

/// What a room's task can be told.
pub(crate) enum ToRoom {
    Join {
        nickname: String,
        reply: oneshot::Sender<Result<Joined, JoinError>>,
    },
    /// A connection wants to be this member. The reply says whether it may.
    Attach {
        token: Token,
        connection: Connection,
        reply: oneshot::Sender<bool>,
    },
    Detach {
        connection: u64,
    },
    Said {
        connection: u64,
        message: ClientMessage,
    },
    /// Someone outside wants to know what's going on in here.
    Peek {
        reply: oneshot::Sender<RoomInfo>,
    },
}

/// Longest nickname, in characters.
const NICKNAME: usize = 24;

struct Seat {
    nickname: String,
    /// `None` for a computer player: nobody can connect as it.
    token: Option<Token>,
    seat: Option<String>,
    connection: Option<Connection>,
    /// The last update this connection got, every part included.
    sent: Option<Update>,
}

impl Seat {
    fn computer(&self) -> bool {
        self.token.is_none()
    }
}

/// A match being played, or the last one, still on the table.
struct Game {
    room: Room,
    /// When the room's clock was at 0.
    started: Instant,
    /// Every throw in the air, oldest first, as the engine has them.
    in_air: Vec<InAir>,
    /// Where things came to rest (thrown dice, and anything put down loose),
    /// while they're still there.
    poses: Poses,
    /// The game of the match that `poses` belong to.
    poses_game: u32,
    /// How things put down loose were turned, in degrees clockwise.
    turns: HashMap<ObjectId, f32>,
    /// How many of the match's games are over and done with here: whoever played
    /// them sits where they do in the next.
    concluded: usize,
    /// Games played in this room before this match.
    before: u32,
}

/// A throw, simulated when it was thrown.
struct InAir {
    seat: String,
    dice: Vec<ObjectId>,
    /// On the room's clock.
    start: u64,
    frame_ms: u32,
    lands: Instant,
    faces: Vec<u32>,
    paths: Vec<Vec<Pose>>,
}

impl Game {
    fn number(&self) -> u32 {
        self.before + self.room.game_number()
    }

    fn clock(&self, now: Instant) -> u64 {
        now.duration_since(self.started).as_millis() as u64
    }

    /// Fires the timers that have run out. Whether anything happened.
    fn advance(&mut self, now: Instant) -> bool {
        let due = self.room.next_timer().is_some_and(|t| t <= self.clock(now));
        if let Err(error) = self.room.advance_to(self.clock(now)) {
            // The failed timer is dropped, so this can't repeat forever.
            warn!(%error, "a timer failed");
        }
        due
    }

    /// Keeps the physics in step with the table: forgets where things came to
    /// rest once they've moved (and what lay on them), simulates new throws
    /// from start to rest, to land when their paths run out, and settles
    /// whatever was put down loose.
    fn track(&mut self, rng: &mut fastrand::Rng, time: f64) {
        let throws = self.room.in_flight().to_vec();
        self.in_air
            .retain(|t| throws.iter().any(|w| w.dice == t.dice));
        if self.poses_game != self.room.game_number() {
            self.poses.clear();
            self.turns.clear();
            self.poses_game = self.room.game_number();
        }
        let table = self.room.table();
        let moved: Vec<ObjectId> = self
            .poses
            .iter()
            .filter(|&(&id, (at, _))| {
                table.object(id).map(|o| o.location).as_ref() != Some(at)
                    || throws.iter().any(|t| t.dice.contains(&id))
            })
            .map(|(&id, _)| id)
            .collect();
        physics::forget(&self.room, &mut self.poses, &moved);
        self.turns.retain(|&id, _| {
            matches!(
                table.object(id).map(|o| o.location),
                Some(Location::Free { .. })
            )
        });
        let now = Instant::now();
        for throw in &throws {
            if self.in_air.iter().any(|t| t.dice == throw.dice) {
                continue;
            }
            let flight = physics::throw(&self.room, throw, &self.poses, rng.u64(..));
            let frame_ms = ((f64::from(FRAME_MS) * time).round() as u32).max(1);
            let air = Duration::from_millis(u64::from(flight.duration_ms() / FRAME_MS * frame_ms));
            // Never before the throw ahead of it: the engine lands them in order.
            let after = self.in_air.last().map_or(now, |t| t.lands);
            self.in_air.push(InAir {
                seat: throw.seat.clone(),
                dice: throw.dice.clone(),
                start: self.clock(now),
                frame_ms,
                lands: (now + air).max(after),
                faces: flight.faces,
                paths: flight.paths,
            });
        }
        physics::settle_loose(&self.room, &mut self.poses, &self.turns);
    }

    /// The oldest throw lands as it was simulated. Its dice lie where they
    /// stopped, unless the rules move them when they land.
    fn land(&mut self) {
        if self.in_air.is_empty() {
            return;
        }
        let throw = self.in_air.remove(0);
        let before: Vec<Option<Location>> = throw
            .dice
            .iter()
            .map(|&d| self.room.table().object(d).map(|o| o.location))
            .collect();
        if let Err(error) = self.room.settle(&throw.faces) {
            // The dice stay in the air: the throw is simulated again.
            warn!(%error, "dice failed to land");
            return;
        }
        let table = self.room.table();
        for ((&id, path), was) in throw.dice.iter().zip(&throw.paths).zip(before) {
            if let (Some(at), Some(rest)) = (table.object(id).map(|o| o.location), path.last())
                && Some(&at) == was.as_ref()
            {
                self.poses.insert(id, (at, *rest));
            }
        }
    }
}

/// What became of a computer player's go.
enum Turn {
    Moved,
    /// Its pack says it has nothing to do until something changes.
    Waits,
    /// It was to move, but nothing it tried worked.
    Failed,
}

pub(crate) struct RoomTask {
    app: Arc<App>,
    code: String,
    /// The game the room is set up for; none while the host chooses.
    pack: Option<Arc<PackSource>>,
    members: BTreeMap<MemberId, Seat>,
    last_member: MemberId,
    host: MemberId,
    options: Map<String, Value>,
    /// Whether the pack's rules are on; off, the table is a sandbox.
    rules: bool,
    stage: Stage,
    game: Option<Game>,
    /// Games played here for games set up before this one.
    played: u32,
    dice: fastrand::Rng,
    /// When a computer player who is to move does. `None`: none is, or none had
    /// anything to do and they wait for something to change.
    computers_move: Option<Instant>,
    /// How many times in a row the computers failed to do anything at all.
    computers_failed: u32,
    /// The computer player that moved last: the others go before it does again.
    last_computer: MemberId,
    /// When the last connection was lost, or the room was made.
    empty_since: Option<Instant>,
    /// Who is in the room changed, so everyone is told.
    members_changed: bool,
    /// The game changed, so every view is worked out again.
    game_changed: bool,
    closing: Option<u16>,
    /// Answers to requests. They go out after the updates the requests caused,
    /// so a client that hears "accepted" already has the new state.
    answers: Vec<(MemberId, ServerMessage)>,
}

impl RoomTask {
    pub(crate) fn new(app: Arc<App>, code: String, pack: Option<Arc<PackSource>>) -> Self {
        let options = default_options(pack.as_deref());
        RoomTask {
            app,
            code,
            pack,
            members: BTreeMap::new(),
            last_member: 0,
            host: 1,
            options,
            rules: true,
            stage: Stage::Lobby,
            game: None,
            played: 0,
            dice: fastrand::Rng::with_seed(random_seed()),
            computers_move: None,
            computers_failed: 0,
            last_computer: 0,
            empty_since: Some(Instant::now()),
            members_changed: false,
            game_changed: false,
            closing: None,
            answers: Vec::new(),
        }
    }

    pub(crate) async fn run(mut self, mut inbox: mpsc::Receiver<ToRoom>) {
        let pack = self.pack.as_ref().map(|p| p.info.id.as_str());
        info!(code = %self.code, pack = pack.unwrap_or("none"), "room opened");
        let shutdown = self.app.shutdown.clone();
        loop {
            let wake = self.next_wake();
            tokio::select! {
                message = inbox.recv() => match message {
                    Some(message) => self.receive(message),
                    None => break,
                },
                () = sleep_until(wake.into()) => self.wake(Instant::now()),
                () = shutdown.cancelled() => self.closing = Some(close::SHUTDOWN),
            }
            self.tell_everyone();
            for (member, answer) in std::mem::take(&mut self.answers) {
                self.send_to(member, &answer);
            }
            if let Some(code) = self.closing {
                for member in self.members.values() {
                    if let Some(c) = &member.connection {
                        c.close(code);
                    }
                }
                break;
            }
        }
        info!(code = %self.code, "room closed");
    }

    fn next_wake(&self) -> Instant {
        let far = Instant::now() + Duration::from_secs(3600);
        let mut wake = far;
        if let Some(since) = self.empty_since {
            wake = wake.min(since + self.app.settings.close_empty_rooms_after);
        }
        if let Some(game) = self.game.as_ref().filter(|_| self.stage == Stage::Playing) {
            if let Some(at) = game.room.next_timer() {
                wake = wake.min(game.started + Duration::from_millis(at));
            }
            if let Some(first) = game.in_air.first() {
                wake = wake.min(first.lands);
            }
            if let Some(at) = self.computers_move {
                wake = wake.min(at);
            }
        }
        wake
    }

    fn wake(&mut self, now: Instant) {
        if self
            .empty_since
            .is_some_and(|since| now >= since + self.app.settings.close_empty_rooms_after)
        {
            self.closing = Some(close::CLOSED);
            return;
        }
        if self.stage != Stage::Playing {
            return;
        }
        let Some(game) = &mut self.game else { return };
        if game.advance(now) {
            self.game_changed = true;
        }
        while game.in_air.first().is_some_and(|t| t.lands <= now) {
            game.land();
            self.game_changed = true;
        }
        self.after_game_change();
        if self.computers_move.is_some_and(|at| at <= now) {
            self.computers_move = None;
            // The first with something to do does it; the others see it first.
            let mut failed = false;
            for (member, seat) in self.computers_up() {
                match self.play_computer(&seat) {
                    Turn::Moved => {
                        self.last_computer = member;
                        self.computers_failed = 0;
                        return;
                    }
                    Turn::Waits => {}
                    Turn::Failed => failed = true,
                }
            }
            if failed {
                // Nothing changed, so nothing else would have it try again. Less and
                // less often, as rules that are broken stay so.
                let wait = self.app.settings.computers_wait * (1 << self.computers_failed.min(6));
                self.computers_move = Some(Instant::now() + wait);
                self.computers_failed += 1;
            }
        }
    }

    /// The computer players who are to move, by who goes first: those after the one
    /// that moved last, so that one with always something to do leaves the others
    /// their turn. None while dice are in the air. They play on when nobody is
    /// connected, as the game's own clocks run on too.
    fn computers_up(&self) -> Vec<(MemberId, String)> {
        let playing = self.game.as_ref().filter(|g| {
            self.stage == Stage::Playing && g.in_air.is_empty() && g.room.result().is_none()
        });
        let Some(game) = playing else {
            return Vec::new();
        };
        let after = self.members.range(self.last_computer + 1..);
        after
            .chain(self.members.range(..=self.last_computer))
            .filter(|(_, m)| m.computer())
            .filter_map(|(&id, m)| Some((id, m.seat.clone()?)))
            .filter(|(_, seat)| game.room.active().contains(seat))
            .collect()
    }

    /// A computer player moves: as its pack says, or if that fails, anywhere it
    /// may go or with any button it may press, so that the game goes on.
    fn play_computer(&mut self, seat: &str) -> Turn {
        let Some(game) = &mut self.game else {
            return Turn::Waits;
        };
        let done = match game.room.bot(seat) {
            Ok(Some(action)) => match game.room.act(seat, action) {
                Ok(Verdict::Accepted) => true,
                Ok(Verdict::Rejected(reason)) => {
                    warn!(code = %self.code, seat, reason, "a computer's move was refused");
                    false
                }
                Err(error) => {
                    warn!(code = %self.code, seat, %error, "a computer's move failed");
                    false
                }
            },
            // It waits.
            Ok(None) => return Turn::Waits,
            Err(error) => {
                warn!(code = %self.code, seat, %error, "a computer couldn't choose a move");
                false
            }
        };
        let done = done
            || move_anywhere(&mut game.room, seat, &mut self.dice)
            || press_anything(&mut game.room, seat, &mut self.dice);
        if !done {
            return Turn::Failed;
        }
        self.game_changed = true;
        self.after_game_change();
        Turn::Moved
    }

    /// Whatever changed the game: dice thrown or moved, a match that's over.
    fn after_game_change(&mut self) {
        let Some(game) = &mut self.game else { return };
        // The match's next game may begin with everyone a seat further on.
        for ended in &game.room.history()[game.concluded..] {
            if ended.result.next.as_ref().is_some_and(|n| n.rotate_seats) {
                for seat in self.members.values_mut().filter_map(|m| m.seat.as_mut()) {
                    *seat = game.room.next_seat(seat).to_owned();
                }
                self.members_changed = true;
            }
        }
        game.concluded = game.room.history().len();
        game.track(&mut self.dice, self.app.settings.dice_time);
        let over = game.room.result().is_some_and(|r| r.next.is_none());
        if over && self.stage == Stage::Playing {
            self.stage = Stage::Finished;
            self.members_changed = true;
        }
        if self.computers_up().is_empty() {
            self.computers_move = None;
        } else if self.game_changed {
            // Once they wait to move, nothing else (a clock ticking, say) puts it off.
            // One that failed needn't wait any longer than the others.
            let soon = Instant::now() + self.app.settings.computers_wait;
            self.computers_move = Some(self.computers_move.map_or(soon, |at| at.min(soon)));
        }
    }

    fn receive(&mut self, message: ToRoom) {
        match message {
            ToRoom::Join { nickname, reply } => {
                let _ = reply.send(self.join(&nickname));
            }
            ToRoom::Attach {
                token,
                connection,
                reply,
            } => {
                let _ = reply.send(self.attach(&token, connection));
            }
            ToRoom::Detach { connection } => {
                let member = self
                    .members
                    .values_mut()
                    .find(|m| m.connection.as_ref().is_some_and(|c| c.id == connection));
                if let Some(member) = member {
                    member.connection = None;
                    member.sent = None;
                    self.members_changed = true;
                }
                self.check_empty();
            }
            ToRoom::Said {
                connection,
                message,
            } => {
                let member = self
                    .members
                    .iter()
                    .find(|(_, m)| m.connection.as_ref().is_some_and(|c| c.id == connection));
                if let Some((&id, _)) = member {
                    self.said(id, message);
                }
            }
            ToRoom::Peek { reply } => {
                let _ = reply.send(self.info());
            }
        }
    }

    fn info(&self) -> RoomInfo {
        let nickname = |id: &MemberId| self.members.get(id).map(|m| m.nickname.clone());
        RoomInfo {
            code: self.code.clone(),
            game: self.pack.as_ref().map(|p| p.info.name.clone()),
            stage: self.stage,
            host: nickname(&self.host).unwrap_or_default(),
            members: self.people().map(|(_, m)| m.nickname.clone()).collect(),
            full: self.full(),
        }
    }

    /// The members who aren't computers, in the order they joined.
    fn people(&self) -> impl Iterator<Item = (MemberId, &Seat)> {
        self.members
            .iter()
            .filter(|(_, m)| !m.computer())
            .map(|(&id, m)| (id, m))
    }

    /// Computers don't count: a pack only has so many seats for them.
    fn full(&self) -> bool {
        self.people().count() >= self.app.settings.max_members
    }

    fn nickname_taken(&self, nickname: &str) -> bool {
        let nickname = nickname.to_lowercase();
        self.members
            .values()
            .any(|m| m.nickname.to_lowercase() == nickname)
    }

    /// What everyone is told about the game the room is set up for.
    fn game_message(&self) -> ServerMessage {
        ServerMessage::Game {
            manifest: self.pack.as_ref().map(|p| Value::clone(&p.manifest_json)),
            assets: self
                .pack
                .as_ref()
                .map(|p| p.assets.clone())
                .unwrap_or_default(),
            computers: self.pack.as_ref().is_some_and(|p| p.computers),
        }
    }

    fn check_empty(&mut self) {
        let anyone = self.members.values().any(|m| m.connection.is_some());
        match (anyone, self.empty_since) {
            (true, _) => self.empty_since = None,
            (false, None) => self.empty_since = Some(Instant::now()),
            (false, Some(_)) => {}
        }
    }

    fn join(&mut self, nickname: &str) -> Result<Joined, JoinError> {
        let nickname = tidy_nickname(nickname, NICKNAME).ok_or(JoinError::BadNickname)?;
        if self.full() {
            return Err(JoinError::RoomFull);
        }
        if self.nickname_taken(&nickname) {
            return Err(JoinError::NicknameTaken);
        }
        self.last_member += 1;
        let you = self.last_member;
        let token = new_token();
        if self.members.is_empty() {
            self.host = you;
        }
        self.members.insert(
            you,
            Seat {
                nickname,
                token: Some(token.clone()),
                seat: None,
                connection: None,
                sent: None,
            },
        );
        self.members_changed = true;
        Ok(Joined {
            code: self.code.clone(),
            you,
            token,
        })
    }

    fn attach(&mut self, token: &Token, connection: Connection) -> bool {
        let Some((&you, member)) = self
            .members
            .iter_mut()
            .find(|(_, m)| m.token.as_ref() == Some(token))
        else {
            return false;
        };
        if let Some(old) = member.connection.replace(connection.clone()) {
            old.close(close::REPLACED);
        }
        member.sent = None;
        connection.send(&ServerMessage::Welcome {
            you,
            code: self.code.clone(),
        });
        connection.send(&self.game_message());
        // Everything else goes out with everyone's next update.
        connection.send(&self.room_message());
        self.members_changed = true;
        self.game_changed = true;
        self.check_empty();
        true
    }

    fn said(&mut self, member: MemberId, message: ClientMessage) {
        let (id, answer) = match message {
            // The connection said hello already.
            ClientMessage::Hello { .. } => (None, Err(Refusal::NotNow)),
            ClientMessage::Sit { id, seat } => (Some(id), self.sit(member, seat)),
            ClientMessage::SetComputer { id, seat, plays } => {
                (Some(id), self.set_computer(member, seat, plays))
            }
            ClientMessage::SetOptions { id, options } => {
                (Some(id), self.set_options(member, options))
            }
            ClientMessage::SetRules { id, rules } => (Some(id), self.set_rules(member, rules)),
            ClientMessage::Start { id } => (Some(id), self.start(member)),
            ClientMessage::ChooseGame { id, pack } => {
                (Some(id), self.choose_game(member, pack.as_deref()))
            }
            ClientMessage::EndGame { id } => (Some(id), self.end_game(member)),
            ClientMessage::Act { id, game, action } => (Some(id), self.act(member, game, action)),
            ClientMessage::Undo { id, game } => (Some(id), self.undo(member, game)),
            ClientMessage::Hints { id, game, object } => match self.hints(member, game, &object) {
                Ok(to) => {
                    let hints = ServerMessage::Hints { id, object, to };
                    self.answers.push((member, hints));
                    return;
                }
                Err(reason) => (Some(id), Err(reason)),
            },
            ClientMessage::Ping { id } => {
                let now = self
                    .game
                    .as_ref()
                    .map(|g| g.clock(Instant::now()).max(g.room.now()));
                self.answers.push((member, ServerMessage::Pong { id, now }));
                return;
            }
            ClientMessage::Leave => {
                self.leave(member);
                return;
            }
        };
        let reply = match (id, answer) {
            (Some(id), Ok(())) => ServerMessage::Accepted { id },
            (id, Err(reason)) => ServerMessage::Refused { id, reason },
            (None, Ok(())) => return,
        };
        self.answers.push((member, reply));
    }

    fn send_to(&self, member: MemberId, message: &ServerMessage) {
        if let Some(c) = self
            .members
            .get(&member)
            .and_then(|m| m.connection.as_ref())
        {
            c.send(message);
        }
    }

    fn leave(&mut self, member: MemberId) {
        if let Some(gone) = self.members.remove(&member)
            && let Some(c) = gone.connection
        {
            c.close(close::LEFT);
        }
        let next = self.people().next().map(|(id, _)| id);
        match next {
            Some(next) if member == self.host => self.host = next,
            Some(_) => {}
            None => self.closing = Some(close::CLOSED),
        }
        self.members_changed = true;
        self.game_changed = true;
        self.check_empty();
    }

    fn sit(&mut self, member: MemberId, seat: Option<String>) -> Result<(), Refusal> {
        let playing = self.stage == Stage::Playing;
        if let Some(seat) = &seat {
            let exists = match (&self.game, playing) {
                (Some(game), true) => game.room.seats().contains(seat),
                _ => self
                    .pack
                    .as_ref()
                    .is_some_and(|p| p.manifest.seats.iter().any(|s| s.id == *seat)),
            };
            if !exists {
                return Err(Refusal::NoSuchSeat);
            }
            let held = self
                .members
                .iter()
                .any(|(&id, m)| id != member && m.seat.as_ref() == Some(seat));
            if held {
                return Err(Refusal::SeatTaken);
            }
        }
        // A player stays a player until the match is over. Their seat waits
        // for them, or someone else, if they leave.
        let current = &self.members[&member].seat;
        if playing && current.is_some() {
            return Err(Refusal::NotNow);
        }
        if let Some(m) = self.members.get_mut(&member) {
            // Whoever takes over a seat plays the game under their own name.
            if let (true, Some(game), Some(seat)) = (playing, &mut self.game, &seat) {
                game.room.set_player(seat, m.nickname.clone());
            }
            m.seat = seat;
        }
        self.members_changed = true;
        self.game_changed = true;
        Ok(())
    }

    /// Puts a computer player in a free seat, or takes it away.
    fn set_computer(&mut self, member: MemberId, seat: String, plays: bool) -> Result<(), Refusal> {
        self.host_between_games(member)?;
        let pack = self.pack.as_ref().ok_or(Refusal::NotNow)?;
        if !pack.manifest.seats.iter().any(|s| s.id == seat) {
            return Err(Refusal::NoSuchSeat);
        }
        let held = self
            .members
            .iter()
            .find(|(_, m)| m.seat.as_ref() == Some(&seat))
            .map(|(&id, m)| (id, m.computer()));
        match (plays, held) {
            (true, None) if pack.computers && self.rules => {
                let nickname = (1..)
                    .map(|n| match n {
                        1 => "Computer".to_owned(),
                        n => format!("Computer {n}"),
                    })
                    .find(|name| !self.nickname_taken(name))
                    .expect("the numbers don't run out");
                self.last_member += 1;
                self.members.insert(
                    self.last_member,
                    Seat {
                        nickname,
                        token: None,
                        seat: Some(seat),
                        connection: None,
                        sent: None,
                    },
                );
            }
            (true, None) => return Err(Refusal::NotNow),
            (true, Some(_)) | (false, Some((_, false))) => return Err(Refusal::SeatTaken),
            (false, Some((id, true))) => {
                self.members.remove(&id);
            }
            (false, None) => {}
        }
        self.members_changed = true;
        Ok(())
    }

    fn set_options(
        &mut self,
        member: MemberId,
        options: Map<String, Value>,
    ) -> Result<(), Refusal> {
        self.host_between_games(member)?;
        let pack = self.pack.as_ref().ok_or(Refusal::NotNow)?;
        self.options = pack
            .manifest
            .options_with_defaults(&options)
            .map_err(|reason| Refusal::BadOptions { reason })?;
        self.members_changed = true;
        Ok(())
    }

    fn set_rules(&mut self, member: MemberId, rules: bool) -> Result<(), Refusal> {
        self.host_between_games(member)?;
        self.rules = rules;
        if !rules {
            // Without rules, a computer has nothing to go by.
            self.members.retain(|_, m| !m.computer());
        }
        self.members_changed = true;
        Ok(())
    }

    fn host_between_games(&self, member: MemberId) -> Result<(), Refusal> {
        if member != self.host {
            return Err(Refusal::NotHost);
        }
        if self.stage == Stage::Playing {
            return Err(Refusal::NotNow);
        }
        Ok(())
    }

    /// Sets the room up for another game, or none: whatever was on the table
    /// goes, and everyone gets up.
    fn choose_game(&mut self, member: MemberId, pack: Option<&str>) -> Result<(), Refusal> {
        if member != self.host {
            return Err(Refusal::NotHost);
        }
        let pack = match pack {
            Some(id) => Some(self.app.packs.get(id).ok_or(Refusal::NoSuchPack)?),
            None => None,
        };
        if let Some(game) = self.game.take() {
            self.played = game.number();
        }
        self.options = default_options(pack.as_deref());
        self.pack = pack;
        self.stage = Stage::Lobby;
        self.members.retain(|_, m| !m.computer());
        for m in self.members.values_mut() {
            m.seat = None;
            m.sent = None;
        }
        let message = self.game_message();
        for c in self.members.values().filter_map(|m| m.connection.as_ref()) {
            c.send(&message);
        }
        self.members_changed = true;
        Ok(())
    }

    /// Back to the room from the game on the table, with everyone where they sat.
    fn end_game(&mut self, member: MemberId) -> Result<(), Refusal> {
        if member != self.host {
            return Err(Refusal::NotHost);
        }
        if self.stage == Stage::Lobby {
            return Err(Refusal::NotNow);
        }
        self.stage = Stage::Lobby;
        self.members_changed = true;
        Ok(())
    }

    fn start(&mut self, member: MemberId) -> Result<(), Refusal> {
        self.host_between_games(member)?;
        let pack = Arc::clone(self.pack.as_ref().ok_or(Refusal::NotNow)?);
        let seated: Vec<(String, String)> = self
            .members
            .values()
            .filter_map(|m| Some((m.seat.clone()?, m.nickname.clone())))
            .collect();
        // Computers play with people, not on their own.
        let someone = self.people().any(|(_, m)| m.seat.is_some());
        let taken = |id: &str| seated.iter().any(|(seat, _)| seat == id);
        let missing = |s: &SeatDef| s.needed && !taken(&s.id);
        if !someone
            || (seated.len() as u32) < pack.info.min_players
            || pack.manifest.seats.iter().any(missing)
        {
            return Err(Refusal::NotEnoughPlayers);
        }
        let broken = |e: &dyn std::fmt::Display| Refusal::Broken {
            reason: e.to_string(),
        };
        let pack = pack
            .program
            .start(self.app.settings.script)
            .map_err(|e| broken(&e))?;
        let rules = pack.rules.map(|r| Box::new(r) as Box<dyn Rules>);
        let (seats, players) = seated.into_iter().unzip();
        let config = RoomConfig {
            seats: Some(seats),
            players: Some(players),
            seed: Seed::secret(random()),
            options: self.options.clone(),
            enforce: self.rules,
        };
        let room = Room::new(pack.manifest, rules, config).map_err(|e| broken(&e))?;
        let before = self.game.as_ref().map_or(self.played, Game::number);
        self.game = Some(Game {
            room,
            started: Instant::now(),
            in_air: Vec::new(),
            poses: HashMap::new(),
            poses_game: 1,
            turns: HashMap::new(),
            concluded: 0,
            before,
        });
        self.stage = Stage::Playing;
        self.members_changed = true;
        self.game_changed = true;
        self.computers_move = None;
        self.computers_failed = 0;
        self.after_game_change();
        Ok(())
    }

    /// The member's seat in the game being played, which `game` must name.
    fn player(&mut self, member: MemberId, game: u32) -> Result<(String, &mut Game), Refusal> {
        let seat = self.members[&member].seat.clone();
        let Some(current) = self.game.as_mut().filter(|_| self.stage == Stage::Playing) else {
            return Err(Refusal::NotNow);
        };
        if current.number() != game {
            return Err(Refusal::StaleGame);
        }
        match seat {
            Some(seat) if current.room.seats().contains(&seat) => Ok((seat, current)),
            _ => Err(Refusal::NotSeated),
        }
    }

    fn act(&mut self, member: MemberId, game: u32, action: ClientAction) -> Result<(), Refusal> {
        let (seat, current) = self.player(member, game)?;
        // Timers that ran out come first: the game may be over.
        let advanced = current.advance(Instant::now());
        if current.number() != game {
            // And the next one begun, with this member in another seat.
            self.game_changed = true;
            self.after_game_change();
            return Err(Refusal::StaleGame);
        }
        let turn = match &action {
            ClientAction::Move { turn, .. } => *turn,
            _ => None,
        };
        let verdict = match resolved(&current.room, &seat, action) {
            Ok(action) => {
                let placed = match &action {
                    Action::Move {
                        object,
                        to: Location::Free { .. },
                    } => Some(*object),
                    _ => None,
                };
                let verdict = current.room.act(&seat, action);
                // Put down loose: turned as it was held, or to face its mover.
                if let (Some(object), Ok(Verdict::Accepted)) = (placed, &verdict) {
                    let side = current.room.manifest().seats.iter().find(|s| s.id == seat);
                    let turn = turn.unwrap_or_else(|| side.map_or(0.0, |s| s.side as f32));
                    current.turns.insert(object, turn.rem_euclid(360.0));
                    // Even put back where it was: it comes down again, turned anew.
                    physics::forget(&current.room, &mut current.poses, &[object]);
                }
                Ok(verdict)
            }
            Err(refusal) => Err(refusal),
        };
        self.game_changed |= advanced;
        match verdict {
            Ok(verdict) => self.verdict(verdict),
            Err(refusal) => {
                self.after_game_change();
                Err(refusal)
            }
        }
    }

    fn undo(&mut self, member: MemberId, game: u32) -> Result<(), Refusal> {
        let (seat, current) = self.player(member, game)?;
        let verdict = current.room.undo(&seat);
        self.verdict(Ok(verdict))
    }

    fn verdict(
        &mut self,
        verdict: Result<Verdict, opentabletop_engine::Error>,
    ) -> Result<(), Refusal> {
        let answer = match verdict {
            Ok(Verdict::Accepted) => {
                self.game_changed = true;
                Ok(())
            }
            Ok(Verdict::Rejected(reason)) => Err(Refusal::Rules { reason }),
            Err(error) => {
                warn!(code = %self.code, %error, "the pack failed");
                Err(Refusal::Broken {
                    reason: error.to_string(),
                })
            }
        };
        self.after_game_change();
        answer
    }

    fn hints(
        &mut self,
        member: MemberId,
        game: u32,
        object: &str,
    ) -> Result<Vec<opentabletop_protocol::Location>, Refusal> {
        let (seat, current) = self.player(member, game)?;
        let id = current
            .room
            .resolve(Some(&seat), object)
            .ok_or(Refusal::NoSuchObject)?;
        current.room.hints(&seat, id).map_err(|error| {
            warn!(%error, "hints failed");
            Refusal::Broken {
                reason: error.to_string(),
            }
        })
    }

    fn room_message(&self) -> ServerMessage {
        ServerMessage::Room {
            host: self.host,
            members: self
                .members
                .iter()
                .map(|(&id, m)| Member {
                    id,
                    nickname: m.nickname.clone(),
                    here: m.computer() || m.connection.is_some(),
                    seat: m.seat.clone(),
                    computer: m.computer(),
                })
                .collect(),
            stage: self.stage,
            options: self.options.clone(),
            rules: self.rules,
        }
    }

    /// Sends what changed to whoever it concerns.
    fn tell_everyone(&mut self) {
        if std::mem::take(&mut self.members_changed) {
            let message = self.room_message();
            for c in self.members.values().filter_map(|m| m.connection.as_ref()) {
                c.send(&message);
            }
        }
        if !std::mem::take(&mut self.game_changed) {
            return;
        }
        let Some(game) = &self.game else { return };
        // Each seat's view is worked out once, however many watch it.
        let mut views: BTreeMap<Option<String>, Update> = BTreeMap::new();
        for member in self.members.values_mut() {
            let Some(connection) = &member.connection else {
                continue;
            };
            let seat = member
                .seat
                .clone()
                .filter(|s| game.room.seats().contains(s));
            let full = views
                .entry(seat.clone())
                .or_insert_with(|| view(game, seat.as_deref()));
            if let Some(update) = changes(member.sent.as_ref(), full) {
                connection.send(&ServerMessage::Update(Box::new(update)));
                member.sent = Some(full.clone());
            }
        }
    }
}

/// A game's options as its manifest has them by default; none without a game.
fn default_options(pack: Option<&PackSource>) -> Map<String, Value> {
    pack.and_then(|p| p.manifest.options_with_defaults(&Map::new()).ok())
        .unwrap_or_default()
}

/// Moves something to any place the pack's hints give `seat` for it, other than
/// about its own area or hand, which gets the game nowhere. Whether anything could.
fn move_anywhere(room: &mut Room, seat: &str, rng: &mut fastrand::Rng) -> bool {
    let mut objects: Vec<ObjectId> = room
        .table()
        .objects(&Filter::default())
        .iter()
        .map(|o| o.id)
        .collect();
    rng.shuffle(&mut objects);
    objects.into_iter().any(|object| {
        let places = room.hints(seat, object).unwrap_or_default();
        let moves = places.into_iter().map(|to| Action::Move { object, to });
        let moves: Vec<Action> = moves.filter(|m| !room.cosmetic(seat, m)).collect();
        rng.choice(moves)
            .is_some_and(|m| matches!(room.act(seat, m), Ok(Verdict::Accepted)))
    })
}

/// Presses any button `seat` has that works, other than those that ask to confirm,
/// such as resigning. Whether any did.
fn press_anything(room: &mut Room, seat: &str, rng: &mut fastrand::Rng) -> bool {
    let panels = room.ui(Some(seat)).unwrap_or_default();
    let mut buttons: Vec<String> = buttons_in(&panels)
        .into_iter()
        .filter(|b| !b.disabled && !b.confirm)
        .map(|b| b.id.to_owned())
        .collect();
    rng.shuffle(&mut buttons);
    buttons.into_iter().any(|button| {
        matches!(
            room.act(seat, Action::Button { button }),
            Ok(Verdict::Accepted)
        )
    })
}

/// An action with this seat's aliases, in the engine's ids.
fn resolved(room: &Room, seat: &str, action: ClientAction) -> Result<Action, Refusal> {
    let resolve = |alias: &str| room.resolve(Some(seat), alias).ok_or(Refusal::NoSuchObject);
    Ok(match action {
        ClientAction::Move { object, to, .. } => Action::Move {
            object: resolve(&object)?,
            to,
        },
        ClientAction::Shift { objects, by } => Action::Shift {
            objects: objects
                .iter()
                .map(|o| resolve(o))
                .collect::<Result<_, _>>()?,
            by,
        },
        ClientAction::Flip { object } => Action::Flip {
            object: resolve(&object)?,
        },
        ClientAction::Roll { dice } => Action::Roll {
            dice: dice.iter().map(|d| resolve(d)).collect::<Result<_, _>>()?,
        },
        ClientAction::Button { button } => Action::Button { button },
        ClientAction::Write {
            field,
            text,
            choice,
        } => Action::Write {
            field,
            text,
            choice,
        },
    })
}

/// Everything a seat (or with `None`, a spectator) may see.
fn view(game: &Game, seat: Option<&str>) -> Update {
    let room = &game.room;
    // A pack's mistakes are shown, so that its author sees them.
    let status = room.status(seat).unwrap_or_else(|error| {
        debug!(%error, "status failed");
        error.to_string()
    });
    let panels = room.ui(seat).unwrap_or_else(|error| {
        debug!(%error, "ui failed");
        Vec::new()
    });
    let rolling = game
        .in_air
        .iter()
        .map(|t| {
            let (dice, paths) = t
                .dice
                .iter()
                .zip(&t.paths)
                .filter_map(|(&d, path)| Some((room.alias_of(seat, d)?.to_owned(), path.clone())))
                .unzip();
            Rolling {
                seat: t.seat.clone(),
                dice,
                start: t.start,
                frame_ms: t.frame_ms,
                paths,
            }
        })
        .collect();
    let poses = game
        .poses
        .iter()
        .filter_map(|(&id, (_, pose))| Some((room.alias_of(seat, id)?.to_owned(), *pose)))
        .collect();
    Update {
        game: game.number(),
        now: room.now(),
        seat: seat.map(str::to_owned),
        active: room.active().to_vec(),
        result: room.result().cloned(),
        can_undo: seat.is_some_and(|s| room.can_undo(s)),
        status,
        rolling: Some(rolling),
        poses: Some(poses),
        objects: Some(room.view(seat)),
        changed: None,
        panels: Some(panels),
        log: Some(LogChange {
            keep: 0,
            add: room.log_for(seat).into_iter().map(str::to_owned).collect(),
        }),
        players: Some(room.players().clone()),
        history: Some(room.history().to_vec()),
    }
}

/// What to send a connection that last got `sent`, or nothing if it has seen
/// all of it.
fn changes(sent: Option<&Update>, full: &Update) -> Option<Update> {
    let Some(sent) = sent else {
        return Some(full.clone());
    };
    let mut update = Update {
        rolling: None,
        poses: None,
        objects: None,
        panels: None,
        log: None,
        players: None,
        history: None,
        ..full.clone()
    };
    let mut any = (update.game, &update.seat, &update.active, &update.result)
        != (sent.game, &sent.seat, &sent.active, &sent.result)
        || (update.can_undo, &update.status) != (sent.can_undo, &sent.status);
    if full.rolling != sent.rolling {
        update.rolling.clone_from(&full.rolling);
        any = true;
    }
    if full.poses != sent.poses {
        update.poses.clone_from(&full.poses);
        any = true;
    }
    if full.objects != sent.objects {
        update.changed = match (&sent.objects, &full.objects) {
            (Some(old), Some(new)) => ObjectsChange::between(old, new),
            _ => None,
        };
        if update.changed.is_none() {
            update.objects.clone_from(&full.objects);
        }
        any = true;
    }
    if full.panels != sent.panels {
        update.panels.clone_from(&full.panels);
        any = true;
    }
    if full.players != sent.players {
        update.players.clone_from(&full.players);
        any = true;
    }
    if full.history != sent.history {
        update.history.clone_from(&full.history);
        any = true;
    }
    let lines = |u: &Update| u.log.as_ref().map(|l| l.add.clone()).unwrap_or_default();
    let (old, now) = (lines(sent), lines(full));
    if old != now {
        let keep = old.iter().zip(&now).take_while(|(a, b)| a == b).count();
        update.log = Some(LogChange {
            keep: keep as u32,
            add: now[keep..].to_vec(),
        });
        any = true;
    }
    any.then_some(update)
}
