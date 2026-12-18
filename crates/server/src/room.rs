use crate::App;
use crate::connection::Connection;
use crate::names::{new_token, random_seed, random_u32, tidy_nickname};
use crate::packs::PackSource;
use opentabletop_engine::{Action, ObjectId, Room, RoomConfig, Rules, Verdict};
use opentabletop_protocol::{
    ClientAction, ClientMessage, JoinError, Joined, LogChange, Member, MemberId, Refusal, Rolling,
    ServerMessage, Stage, Token, Update, close,
};
use opentabletop_script::Pack;
use serde_json::{Map, Value};
use std::collections::BTreeMap;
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
}

/// Longest nickname, in characters.
const NICKNAME: usize = 24;

struct Seat {
    nickname: String,
    token: Token,
    seat: Option<String>,
    connection: Option<Connection>,
    /// The last update this connection got, every part included.
    sent: Option<Update>,
}

/// A match being played, or the last one, still on the table.
struct Game {
    room: Room,
    /// When the room's clock was at 0.
    started: Instant,
    /// The oldest throw in the air, and when it lands.
    landing: Option<(Vec<ObjectId>, Instant)>,
    /// Games played in this room before this match.
    before: u32,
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
}

pub(crate) struct RoomTask {
    app: Arc<App>,
    code: String,
    pack: Arc<PackSource>,
    members: BTreeMap<MemberId, Seat>,
    last_member: MemberId,
    host: MemberId,
    options: Map<String, Value>,
    stage: Stage,
    game: Option<Game>,
    dice: fastrand::Rng,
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
    pub(crate) fn new(app: Arc<App>, code: String, pack: Arc<PackSource>) -> Self {
        let options = pack
            .manifest
            .options_with_defaults(&Map::new())
            .unwrap_or_default();
        RoomTask {
            app,
            code,
            pack,
            members: BTreeMap::new(),
            last_member: 0,
            host: 1,
            options,
            stage: Stage::Lobby,
            game: None,
            dice: fastrand::Rng::with_seed(random_seed()),
            empty_since: Some(Instant::now()),
            members_changed: false,
            game_changed: false,
            closing: None,
            answers: Vec::new(),
        }
    }

    pub(crate) async fn run(mut self, mut inbox: mpsc::Receiver<ToRoom>) {
        info!(code = %self.code, pack = %self.pack.info.id, "room opened");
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
            if let Some((_, at)) = &game.landing {
                wake = wake.min(*at);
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
        if let Some((_, at)) = &game.landing
            && *at <= now
        {
            self.land();
        }
        self.after_game_change();
    }

    /// The oldest throw lands, with random faces.
    fn land(&mut self) {
        let Some(game) = &mut self.game else { return };
        let Some(throw) = game.room.in_flight().first() else {
            return;
        };
        let faces: Vec<u32> = throw
            .dice
            .iter()
            .map(|&d| self.dice.u32(1..=game.room.die_sides(d).unwrap_or(6)))
            .collect();
        game.landing = None;
        if let Err(error) = game.room.settle(&faces) {
            // The dice stay in the air, and land again later.
            warn!(%error, "dice failed to land");
        }
        self.game_changed = true;
    }

    /// Whatever changed the game: dice to land, a match that's over.
    fn after_game_change(&mut self) {
        let Some(game) = &mut self.game else { return };
        let first = game.room.in_flight().first().map(|t| t.dice.clone());
        match (first, &game.landing) {
            (None, _) => game.landing = None,
            (Some(dice), Some((landing, _))) if *landing == dice => {}
            (Some(dice), _) => {
                game.landing = Some((dice, Instant::now() + self.app.settings.dice_land_after));
            }
        }
        let over = game.room.result().is_some_and(|r| r.next.is_none());
        if over && self.stage == Stage::Playing {
            self.stage = Stage::Finished;
            self.members_changed = true;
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
        if self.members.len() >= self.app.settings.max_members {
            return Err(JoinError::RoomFull);
        }
        let taken = |m: &Seat| m.nickname.to_lowercase() == nickname.to_lowercase();
        if self.members.values().any(taken) {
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
                token: token.clone(),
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
        let Some((&you, member)) = self.members.iter_mut().find(|(_, m)| m.token == *token) else {
            return false;
        };
        if let Some(old) = member.connection.replace(connection.clone()) {
            old.close(close::REPLACED);
        }
        member.sent = None;
        connection.send(&ServerMessage::Welcome {
            you,
            code: self.code.clone(),
            manifest: Value::clone(&self.pack.manifest_json),
        });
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
            ClientMessage::SetOptions { id, options } => {
                (Some(id), self.set_options(member, options))
            }
            ClientMessage::Start { id } => (Some(id), self.start(member)),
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
        if member == self.host
            && let Some(&next) = self.members.keys().next()
        {
            self.host = next;
        }
        if self.members.is_empty() {
            self.closing = Some(close::CLOSED);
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
                _ => self.pack.manifest.seats.iter().any(|s| s.id == *seat),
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
            m.seat = seat;
        }
        self.members_changed = true;
        self.game_changed = true;
        Ok(())
    }

    fn set_options(
        &mut self,
        member: MemberId,
        options: Map<String, Value>,
    ) -> Result<(), Refusal> {
        self.host_between_games(member)?;
        self.options = self
            .pack
            .manifest
            .options_with_defaults(&options)
            .map_err(|reason| Refusal::BadOptions { reason })?;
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

    fn start(&mut self, member: MemberId) -> Result<(), Refusal> {
        self.host_between_games(member)?;
        let seated: Vec<(String, String)> = self
            .members
            .values()
            .filter_map(|m| Some((m.seat.clone()?, m.nickname.clone())))
            .collect();
        if (seated.len() as u32) < self.pack.info.min_players.max(1) {
            return Err(Refusal::NotEnoughPlayers);
        }
        let broken = |e: &dyn std::fmt::Display| Refusal::Broken {
            reason: e.to_string(),
        };
        let pack =
            Pack::load(&self.pack.source, self.app.settings.script).map_err(|e| broken(&e))?;
        let rules = pack.rules.map(|r| Box::new(r) as Box<dyn Rules>);
        let (seats, players) = seated.into_iter().unzip();
        let config = RoomConfig {
            seats: Some(seats),
            players: Some(players),
            seed: random_u32(),
            options: self.options.clone(),
            enforce: true,
        };
        let room = Room::new(pack.manifest, rules, config).map_err(|e| broken(&e))?;
        let before = self.game.as_ref().map_or(0, Game::number);
        self.game = Some(Game {
            room,
            started: Instant::now(),
            landing: None,
            before,
        });
        self.stage = Stage::Playing;
        self.members_changed = true;
        self.game_changed = true;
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
        let verdict = match resolved(&current.room, &seat, action) {
            Ok(action) => Ok(current.room.act(&seat, action)),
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
                    here: m.connection.is_some(),
                    seat: m.seat.clone(),
                })
                .collect(),
            stage: self.stage,
            options: self.options.clone(),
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

/// An action with this seat's aliases, in the engine's ids.
fn resolved(room: &Room, seat: &str, action: ClientAction) -> Result<Action, Refusal> {
    let resolve = |alias: &str| room.resolve(Some(seat), alias).ok_or(Refusal::NoSuchObject);
    Ok(match action {
        ClientAction::Move { object, to } => Action::Move {
            object: resolve(&object)?,
            to,
        },
        ClientAction::Flip { object } => Action::Flip {
            object: resolve(&object)?,
        },
        ClientAction::Roll { dice } => Action::Roll {
            dice: dice.iter().map(|d| resolve(d)).collect::<Result<_, _>>()?,
        },
        ClientAction::Button { button } => Action::Button { button },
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
    let rolling = room
        .in_flight()
        .iter()
        .map(|t| Rolling {
            seat: t.seat.clone(),
            dice: t
                .dice
                .iter()
                .filter_map(|&d| room.alias_of(seat, d).map(str::to_owned))
                .collect(),
        })
        .collect();
    Update {
        game: game.number(),
        now: room.now(),
        seat: seat.map(str::to_owned),
        active: room.active().to_vec(),
        result: room.result().cloned(),
        can_undo: seat.is_some_and(|s| room.can_undo(s)),
        status,
        rolling,
        objects: Some(room.view(seat)),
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
        objects: None,
        panels: None,
        log: None,
        players: None,
        history: None,
        ..full.clone()
    };
    let mut any = (update.game, &update.seat, &update.active, &update.result)
        != (sent.game, &sent.seat, &sent.active, &sent.result)
        || (update.can_undo, &update.status, &update.rolling)
            != (sent.can_undo, &sent.status, &sent.rolling);
    if full.objects != sent.objects {
        update.objects.clone_from(&full.objects);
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
