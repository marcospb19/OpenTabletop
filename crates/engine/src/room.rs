//! A table being played: the engine's side of the contract in `sdk/src/rules.ts`.
//!
//! No I/O and no clock of its own: the server feeds it players' actions, dice
//! landings from the physics, and the time, and reads back what each seat sees.
//! `crates/engine/tests/contract.rs` is its conformance suite, the same cases as
//! the TypeScript harness's.

use std::cell::RefCell;
use std::collections::BTreeMap;
use std::sync::Arc;

use serde::Serialize;
use serde_json::{Map, Value, json};

use crate::aliases::Aliases;
use crate::location::{Cell, Location, ObjectId};
use crate::manifest::{Manifest, ManifestError, TakeBy, Zone};
use crate::rng::{Rng, Seed, Stream};
use crate::rules::{
    Action, Draft, Face, GameRecord, GameResult, HookCtx, HookError, Info, Intent, LogEntry,
    Pending, Rules, ViewCtx,
};
use crate::table::{Table, TableView, Throw, Viewer};
use crate::ui::{Panel, buttons_in, fields_in};

/// Something wrong with the pack or with how the room is driven; never a
/// player's mistake (those are [`Verdict::Rejected`]).
#[derive(Debug, Clone, PartialEq, thiserror::Error)]
pub enum Error {
    #[error(transparent)]
    Manifest(#[from] ManifestError),
    #[error("{0}")]
    Config(String),
    /// A hook failed (or rejected what it can't). The room is as it was before.
    #[error("the rules' {hook} hook failed: {message}")]
    Hook { hook: &'static str, message: String },
    #[error("{0}")]
    Settle(String),
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Verdict {
    Accepted,
    /// Nothing changed; the player is told why.
    Rejected(String),
}

impl Verdict {
    pub fn is_accepted(&self) -> bool {
        *self == Verdict::Accepted
    }

    pub fn reason(&self) -> Option<&str> {
        match self {
            Verdict::Rejected(r) => Some(r),
            Verdict::Accepted => None,
        }
    }
}

#[derive(Clone, Debug)]
pub struct RoomConfig {
    /// The seats with players. Default: every seat in the manifest.
    pub seats: Option<Vec<String>>,
    /// The players in those seats, in the same order. Default: the seat ids.
    pub players: Option<Vec<String>>,
    /// Where the room's randomness comes from. Default: a fixed one, for tests.
    pub seed: Seed,
    /// The table's options. Missing ones take their default.
    pub options: Map<String, Value>,
    /// false plays the pack as a sandbox: `setup` still lays out the table, but no
    /// other hook runs, and anything can be taken back until something is revealed.
    pub enforce: bool,
}

impl Default for RoomConfig {
    fn default() -> Self {
        RoomConfig {
            seats: None,
            players: None,
            seed: Seed::for_tests(1),
            options: Map::new(),
            enforce: true,
        }
    }
}

/// One game's worth of state, replaced when a match moves on. Cloned whole for
/// transactions and take-backs.
#[derive(Clone, Debug)]
pub(crate) struct Game {
    pub(crate) table: Table,
    pub(crate) state: Value,
    pub(crate) result: Option<GameResult>,
    pub(crate) active: Vec<String>,
    /// Timer id to when it runs out, on the room's clock.
    pub(crate) timers: BTreeMap<String, u64>,
}

impl Game {
    fn new(table: Table) -> Self {
        Game {
            table,
            state: json!({}),
            result: None,
            active: Vec::new(),
            timers: BTreeMap::new(),
        }
    }
}

#[derive(Clone, Debug)]
struct Snapshot {
    game: Game,
    log: usize,
    rng: u128,
}

/// What one seat's client is sent about one object.
#[derive(Clone, Debug, PartialEq, Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct ClientObject {
    /// This viewer's alias for the object.
    pub id: String,
    /// Missing (`null`) when the face is hidden from this viewer; so are `state`
    /// and `value`, and there's no `text`.
    pub proto: Option<String>,
    pub owner: Option<String>,
    pub state: Option<String>,
    pub face_up: bool,
    pub value: Option<u32>,
    /// What's written on it, if anything.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "ts", ts(optional))]
    pub text: Option<String>,
    /// The SDK's type: a hand shows only its zone to everyone but its owner.
    #[cfg_attr(feature = "ts", ts(type = "Location"))]
    pub location: Location,
}

/// What a player wrote, as one line with no space to spare.
fn one_line(text: &str) -> String {
    // The last is an invisible space that comes along with pasted text.
    let spare = |c: char| c.is_whitespace() || c.is_control() || c == '\u{feff}';
    let words: Vec<&str> = text.split(spare).filter(|w| !w.is_empty()).collect();
    words.join(" ")
}

pub struct Room {
    manifest: Arc<Manifest>,
    rules: Option<Box<dyn Rules>>,
    enforce: bool,
    seats: Vec<String>,
    players: BTreeMap<String, String>,
    options: Map<String, Value>,
    rng: Rng,
    /// The room's clock, in ms, as the server last said.
    now: u64,
    /// When the current game started, on the room's clock.
    started: u64,
    game: Game,
    undo: Vec<(String, Snapshot)>,
    log: Vec<LogEntry>,
    debug: RefCell<Vec<Vec<Value>>>,
    history: Vec<GameRecord>,
    carry: Value,
    aliases: Aliases,
    /// The computer players' numbers.
    bots: Rng,
}

impl Room {
    pub fn new(
        manifest: Arc<Manifest>,
        rules: Option<Box<dyn Rules>>,
        config: RoomConfig,
    ) -> Result<Room, Error> {
        manifest.validate()?;
        let all: Vec<String> = manifest.seat_ids().map(str::to_owned).collect();
        let seats = config.seats.unwrap_or_else(|| all.clone());
        if seats.is_empty() {
            return Err(Error::Config("a room needs at least one seat".into()));
        }
        for (i, s) in seats.iter().enumerate() {
            if !all.contains(s) || seats[..i].contains(s) {
                return Err(Error::Config(format!(
                    "{s:?} isn't a seat, or is listed twice"
                )));
            }
        }
        // Seats in manifest order, whatever order they were given in.
        let mut order: Vec<usize> = (0..seats.len()).collect();
        order.sort_by_key(|&i| all.iter().position(|s| *s == seats[i]));
        let players: BTreeMap<String, String> = match &config.players {
            Some(p) if p.len() != seats.len() => {
                return Err(Error::Config("one player per seat".into()));
            }
            Some(p) => order
                .iter()
                .map(|&i| (seats[i].clone(), p[i].clone()))
                .collect(),
            None => seats.iter().map(|s| (s.clone(), s.clone())).collect(),
        };
        let seats: Vec<String> = order.iter().map(|&i| seats[i].clone()).collect();

        let options = manifest
            .options_with_defaults(&config.options)
            .map_err(Error::Config)?;
        // The table as it's laid for the seats taken.
        let manifest = manifest.laid_for(&seats);

        let table = Table::new(manifest.clone());
        let mut room = Room {
            rules,
            enforce: config.enforce,
            seats,
            players,
            options,
            rng: Rng::new(&config.seed, Stream::Game),
            now: 0,
            started: 0,
            game: Game::new(table),
            undo: Vec::new(),
            log: Vec::new(),
            debug: RefCell::new(Vec::new()),
            history: Vec::new(),
            carry: Value::Null,
            aliases: Aliases::new(&config.seed),
            bots: Rng::new(&config.seed, Stream::Bots),
            manifest,
        };
        room.start_game()?;
        Ok(room)
    }

    fn hooks_on(&self) -> bool {
        self.enforce && self.rules.is_some()
    }

    fn viewers(&self) -> Vec<Viewer> {
        let mut v: Vec<Viewer> = self.seats.iter().map(|s| Viewer::Seat(s.clone())).collect();
        v.push(Viewer::Spectator);
        v
    }

    fn info(&self) -> Info<'_> {
        Info {
            seats: &self.seats,
            players: &self.players,
            options: &self.options,
            game: self.history.len() as u32 + 1,
            carry: &self.carry,
            history: &self.history,
            now: self.now - self.started,
            debug: &self.debug,
        }
    }

    /// A fresh table and `setup`: the first game, or the next of a match.
    fn start_game(&mut self) -> Result<(), Error> {
        self.started = self.now;
        self.game = Game::new(Table::new(self.manifest.clone()));
        self.undo.clear();
        self.aliases.clear();
        for s in &self.manifest.objects {
            let opts = crate::table::SpawnOptions {
                owner: s.owner.clone(),
                state: s.state.clone(),
                face_up: s.face_up,
                text: s.text.clone(),
            };
            self.game
                .table
                .spawn(&s.proto, &s.at, &opts)
                .map_err(|e| Error::Config(format!("the manifest's objects: {e}")))?;
        }
        if self.rules.is_some() {
            let draft = self.lend(None, true);
            let mut ctx = HookCtx {
                info: self.info(),
                draft: Some(draft),
            };
            let rules = self.rules.as_deref().expect("checked");
            let state = rules.setup(&mut ctx);
            let draft = ctx.into_draft();
            self.take_back(draft);
            let state = state.map_err(|e| Error::Hook {
                hook: "setup",
                message: e.to_string(),
            })?;
            if !state.is_object() {
                return Err(Error::Hook {
                    hook: "setup",
                    message: "the state must be a JSON object".into(),
                });
            }
            self.game.state = state;
        }
        let viewers = self.viewers();
        self.aliases.refresh(&mut self.game.table, &viewers);
        Ok(())
    }

    // ---------------------------------------------------------------- transactions

    /// Moves the game out into a draft for a hook; `take_back` returns it.
    fn lend(&mut self, pending: Option<Pending>, in_setup: bool) -> Draft {
        let empty = Game::new(Table::new(self.manifest.clone()));
        Draft {
            game: std::mem::replace(&mut self.game, empty),
            rng: self.rng.clone(),
            log: Vec::new(),
            pending,
            provisional: false,
            clock: self.now,
            seats: self.seats.clone(),
            in_setup,
        }
    }

    /// Keeps what a hook did; a failed transaction then restores its snapshot.
    fn take_back(&mut self, draft: Draft) {
        self.game = draft.game;
        self.rng = draft.rng;
        self.log.extend(draft.log);
    }

    fn snapshot(&self) -> Snapshot {
        Snapshot {
            game: self.game.clone(),
            log: self.log.len(),
            rng: self.rng.save(),
        }
    }

    fn restore(&mut self, s: Snapshot) {
        self.game = s.game;
        self.log.truncate(s.log);
        self.rng.load(s.rng);
    }

    /// Runs `handle` (if the rules are on), the player's own action, and the
    /// invariants. Returns whether the action was provisional.
    fn run(&mut self, intent: &Intent, pending: Option<Pending>) -> Result<bool, HookError> {
        let hooks = self.hooks_on();
        let mut draft = self.lend(pending, false);
        let mut done = Ok(());
        if hooks && let Some(rules) = &self.rules {
            let mut ctx = HookCtx {
                info: self.info(),
                draft: Some(draft),
            };
            done = rules.handle(intent, &mut ctx);
            draft = ctx.into_draft();
        }
        let done = done.and_then(|()| draft.perform());
        // A sandbox can take back anything.
        let provisional = draft.provisional || !hooks;
        self.take_back(draft);
        done?;
        if let Some(full) = self.game.table.over_capacity() {
            return Err(HookError::Reject(full.into()));
        }
        Ok(provisional)
    }

    /// One intent, as one transaction: all of it happens, or none of it.
    fn transaction(
        &mut self,
        intent: Intent,
        actor: &str,
        pending: Option<Pending>,
        landing: Option<&[u32]>,
    ) -> Result<Verdict, Error> {
        let from_engine = intent.from_engine();
        let before = self.snapshot();
        self.rng.clear_used();
        self.game.table.rolled = false;
        self.game.table.actor = actor.to_owned();
        if let Some(values) = landing {
            self.game.table.land(values);
        }

        let provisional = match self.run(&intent, pending) {
            Ok(p) => p,
            Err(e) => {
                self.restore(before);
                return match e {
                    HookError::Reject(reason) if !from_engine => Ok(Verdict::Rejected(reason)),
                    HookError::Reject(reason) => Err(Error::Hook {
                        hook: "handle",
                        message: format!(
                            "{} intents can't be rejected (it said: {reason})",
                            intent.kind()
                        ),
                    }),
                    HookError::Fault(message) => Err(Error::Hook {
                        hook: "handle",
                        message,
                    }),
                };
            }
        };

        let viewers = self.viewers();
        let revealed = self.aliases.refresh(&mut self.game.table, &viewers)
            | self.rng.used()
            | self.game.table.rolled
            | from_engine;
        // Take-backs: only a provisional action, with nothing revealed and the game
        // still on, can be taken back. Anything else, or another seat acting, makes
        // everything before it final.
        if !from_engine && provisional && !revealed && self.game.result.is_none() {
            if self.undo.last().is_some_and(|(seat, _)| seat != actor) {
                self.undo.clear();
            }
            self.undo.push((actor.to_owned(), before));
        } else {
            self.undo.clear();
        }
        Ok(Verdict::Accepted)
    }

    /// A game that ended with `next` makes way for the match's next game.
    fn next_game(&mut self) -> Result<(), Error> {
        let Some(result) = self.game.result.clone() else {
            return Ok(());
        };
        let Some(next) = result.next.clone() else {
            return Ok(());
        };
        self.history.push(GameRecord {
            result,
            players: self.players.clone(),
        });
        self.carry = next.carry;
        if next.rotate_seats {
            let players = std::mem::take(&mut self.players);
            self.players = players
                .into_iter()
                .map(|(seat, player)| (self.next_seat(&seat).to_owned(), player))
                .collect();
            // What a player was told in private goes with them.
            let mut log = std::mem::take(&mut self.log);
            for seat in log.iter_mut().filter_map(|l| l.to.as_mut()).flatten() {
                *seat = self.next_seat(seat).to_owned();
            }
            self.log = log;
        }
        self.start_game()
    }

    /// The seat that whoever is in `seat` moves to when a match rotates its seats
    /// (see [`Next`](crate::Next)). Whoever keeps track of the players moves them.
    pub fn next_seat<'a>(&'a self, seat: &'a str) -> &'a str {
        match self.seats.iter().position(|s| s == seat) {
            Some(i) => &self.seats[(i + 1) % self.seats.len()],
            None => seat,
        }
    }

    // ---------------------------------------------------------------- players' actions

    /// The engine's own rules, before the pack's.
    fn engine_check(&self, seat: &str, action: &Action) -> Result<Option<String>, Error> {
        let no = |s: &str| Ok(Some(s.to_owned()));
        if !self.seats.iter().any(|s| s == seat) {
            return no("You aren't seated at this table.");
        }
        if self.game.result.is_some() {
            return no("The game is over.");
        }
        let table = &self.game.table;
        match action {
            Action::Move { object, .. } | Action::Flip { object } => {
                if !table.contains(*object) {
                    return no("No such object.");
                }
                if table.is_fixed(*object) {
                    return no("That can't be picked up.");
                }
                if table.in_flight(*object) {
                    return no("Those dice are still rolling.");
                }
                if let Some((zone, index)) = table.list_position(*object) {
                    match &self.manifest.zones[zone] {
                        Zone::Pile(_) if index + 1 != table.list(zone).map_or(0, <[_]>::len) => {
                            return no("Only the top of a pile can be taken.");
                        }
                        Zone::Hand(h) if h.take_by == TakeBy::Owner && h.owner != seat => {
                            return no("That's someone else's hand.");
                        }
                        _ => {}
                    }
                }
            }
            Action::Shift { objects, by } => {
                let mut grid = None;
                for (i, object) in objects.iter().enumerate() {
                    let Some(Location::Cell { zone, cell }) = table.location_of(*object) else {
                        return no("Only things on a grid can be moved together.");
                    };
                    if table.is_fixed(*object) {
                        return no("That can't be picked up.");
                    }
                    if objects[..i].contains(object) || grid.get_or_insert(zone.clone()) != &zone {
                        return no("Only things on one grid can be moved together.");
                    }
                    let Some(Zone::Grid(g)) = self.manifest.zones.get(&zone) else {
                        unreachable!("only grids have cells");
                    };
                    if g.arranged_by.as_deref() != Some(seat) {
                        return no("Those aren't yours to arrange.");
                    }
                    if !g.usable(cell.shifted(*by)) {
                        return no("There's no room for them there.");
                    }
                }
                if grid.is_none() {
                    return no("Only things on a grid can be moved together.");
                }
            }
            Action::Roll { dice } => {
                if dice.is_empty() || !dice.iter().all(|&d| table.die_sides(d).is_some()) {
                    return no("Only dice can be rolled.");
                }
                if dice.iter().any(|&d| table.in_flight(d)) {
                    return no("Those dice are still rolling.");
                }
                if dice.iter().enumerate().any(|(i, d)| dice[..i].contains(d)) {
                    return no("Each die can only be thrown once.");
                }
            }
            Action::Button { button } => {
                let panels = self.ui(Some(seat))?;
                if !buttons_in(&panels)
                    .iter()
                    .any(|b| b.id == button && !b.disabled)
                {
                    return Ok(Some(format!("There is no \"{button}\" button for you.")));
                }
            }
            Action::Write {
                field,
                text,
                choice,
            } => {
                let panels = self.ui(Some(seat))?;
                let fields = fields_in(&panels);
                let Some(shown) = fields.iter().find(|f| f.id == field && !f.disabled) else {
                    return Ok(Some(format!("There is no \"{field}\" field for you.")));
                };
                if text.is_empty() {
                    return no("Write something first.");
                }
                if text.chars().count() > shown.max {
                    return Ok(Some(format!(
                        "That's too long: {} characters at most.",
                        shown.max
                    )));
                }
                match (shown.choice, choice) {
                    (None, None) => {}
                    (Some(c), Some(choice)) if c.from.contains(choice) => {}
                    (Some(c), _) => {
                        return Ok(Some(format!("Choose one of these first: {}.", c.label)));
                    }
                    (None, Some(_)) => {
                        return Ok(Some(format!("There's nothing to choose in \"{field}\".")));
                    }
                }
            }
        }
        if let Action::Move { to, .. } = action
            && let Some(zone) = to.zone()
        {
            let fits = match (self.manifest.zones.get(zone), to) {
                (None, _) => return no("There's no such place."),
                (Some(Zone::Grid(g)), Location::Cell { cell, .. }) => g.usable(*cell),
                (Some(Zone::Grid(_)), _) => false,
                (Some(_), Location::Cell { .. }) => false,
                (Some(_), _) => true,
            };
            if !fits {
                return no("That isn't a square of the grid.");
            }
        }
        Ok(None)
    }

    /// Moving within your own hand, or within one area, changes nothing the rules care about.
    pub fn cosmetic(&self, seat: &str, action: &Action) -> bool {
        let Action::Move { object, to } = action else {
            return false;
        };
        let Some((zone, _)) = self.game.table.list_position(*object) else {
            return false;
        };
        if to.zone() != Some(zone) {
            return false;
        }
        match &self.manifest.zones[zone] {
            Zone::Area(_) => true,
            Zone::Hand(h) => h.owner == seat,
            _ => false,
        }
    }

    /// Everything a player action goes through. Object ids are the engine's: the
    /// server maps a client's aliases with [`Room::resolve`] first.
    pub fn act(&mut self, seat: &str, mut action: Action) -> Result<Verdict, Error> {
        if let Action::Write { text, .. } = &mut action {
            *text = one_line(text);
        }
        if let Some(reason) = self.engine_check(seat, &action)? {
            return Ok(Verdict::Rejected(reason));
        }
        if self.cosmetic(seat, &action) {
            if let Action::Move { object, to } = &action {
                self.game
                    .table
                    .move_to(*object, to)
                    .map_err(|e| Error::Config(e.to_string()))?;
            }
            let viewers = self.viewers();
            self.aliases.refresh(&mut self.game.table, &viewers);
            return Ok(Verdict::Accepted);
        }
        let seat = seat.to_owned();
        let (intent, pending) = match action {
            Action::Move { object, to } => {
                // Where the object really is; a client never says.
                let from = self.game.table.location_of(object).expect("checked above");
                (
                    Intent::Move {
                        seat: seat.clone(),
                        object,
                        from,
                        to: to.clone(),
                    },
                    Some(Pending::Move { object, to }),
                )
            }
            Action::Shift { objects, by } => (
                Intent::Shift {
                    seat: seat.clone(),
                    objects: objects.clone(),
                    by,
                },
                Some(Pending::Shift { objects, by }),
            ),
            Action::Flip { object } => (
                Intent::Flip {
                    seat: seat.clone(),
                    object,
                },
                Some(Pending::Flip { object }),
            ),
            Action::Roll { dice } => (
                Intent::Roll {
                    seat: seat.clone(),
                    dice: dice.clone(),
                },
                Some(Pending::Roll { dice }),
            ),
            Action::Button { button } => (
                Intent::Button {
                    seat: seat.clone(),
                    button,
                },
                None,
            ),
            Action::Write {
                field,
                text,
                choice,
            } => (
                Intent::Write {
                    seat: seat.clone(),
                    field,
                    text,
                    choice,
                },
                None,
            ),
        };
        let verdict = self.transaction(intent, &seat, pending, None)?;
        if verdict.is_accepted() {
            self.next_game()?;
        }
        Ok(verdict)
    }

    /// Takes back `seat`'s last action, if it still can be.
    pub fn undo(&mut self, seat: &str) -> Verdict {
        if !self.can_undo(seat) {
            return Verdict::Rejected("There is nothing for you to take back.".into());
        }
        let (_, snapshot) = self.undo.pop().expect("checked");
        self.restore(snapshot);
        let viewers = self.viewers();
        self.aliases.refresh(&mut self.game.table, &viewers);
        Verdict::Accepted
    }

    pub fn can_undo(&self, seat: &str) -> bool {
        self.undo.last().is_some_and(|(s, _)| s == seat)
    }

    // ---------------------------------------------------------------- dice and time

    /// Dice in the air, oldest throw first: the server's physics lands them.
    pub fn in_flight(&self) -> &[Throw] {
        self.game.table.rolling()
    }

    /// How many faces a die has (`None`: not a die).
    pub fn die_sides(&self, die: ObjectId) -> Option<u32> {
        self.game.table.die_sides(die)
    }

    /// The oldest throw lands with these faces, one per die, in the throw's order.
    /// The rules see it as a `settled` intent, in a transaction of its own.
    pub fn settle(&mut self, values: &[u32]) -> Result<(), Error> {
        let Some(throw) = self.game.table.rolling().first().cloned() else {
            return Err(Error::Settle("no dice are in the air".into()));
        };
        if values.len() != throw.dice.len() {
            return Err(Error::Settle(format!(
                "{} dice landed, not {}",
                throw.dice.len(),
                values.len()
            )));
        }
        for (&id, &v) in throw.dice.iter().zip(values) {
            let sides = self.game.table.die_sides(id).unwrap_or(0);
            if !(1..=sides).contains(&v) {
                return Err(Error::Settle(format!("{id} has no face {v}")));
            }
        }
        let dice = throw
            .dice
            .iter()
            .zip(values)
            .map(|(&object, &value)| Face { object, value })
            .collect();
        self.transaction(
            Intent::Settled {
                seat: throw.seat.clone(),
                dice,
            },
            &throw.seat,
            None,
            Some(values),
        )?;
        self.next_game()
    }

    /// The room's clock, in ms.
    pub fn now(&self) -> u64 {
        self.now
    }

    /// When the next timer runs out, on the room's clock: when the server should
    /// call [`Room::advance_to`] next.
    pub fn next_timer(&self) -> Option<u64> {
        self.game.timers.values().copied().min()
    }

    /// Moves the clock on to `now`, firing timers in order as they run out.
    /// Time never goes back: an earlier `now` is ignored.
    pub fn advance_to(&mut self, now: u64) -> Result<(), Error> {
        while self.game.result.is_none() {
            let due = self
                .game
                .timers
                .iter()
                .filter(|&(_, &at)| at <= now)
                .min_by_key(|&(id, &at)| (at, id.clone()));
            let Some((id, at)) = due.map(|(id, &at)| (id.clone(), at)) else {
                break;
            };
            self.now = self.now.max(at);
            self.game.timers.remove(&id);
            let actor = self.game.active.first().unwrap_or(&self.seats[0]).clone();
            self.transaction(Intent::Timeout { timer: id }, &actor, None, None)?;
            self.next_game()?;
        }
        self.now = self.now.max(now);
        Ok(())
    }

    // ---------------------------------------------------------------- reading

    /// The manifest as the table is laid for the seats taken (see [`Manifest::laid_for`]).
    pub fn manifest(&self) -> &Manifest {
        &self.manifest
    }

    pub fn seats(&self) -> &[String] {
        &self.seats
    }

    pub fn players(&self) -> &BTreeMap<String, String> {
        &self.players
    }

    /// Someone else takes over a seat of the game.
    pub fn set_player(&mut self, seat: &str, player: String) {
        if let Some(p) = self.players.get_mut(seat) {
            *p = player;
        }
    }

    pub fn options(&self) -> &Map<String, Value> {
        &self.options
    }

    /// The whole table, every face shown. For the server's physics and for tests;
    /// never send it to a client.
    pub fn table(&self) -> TableView<'_> {
        self.game.table.reader()
    }

    pub fn state(&self) -> &Value {
        &self.game.state
    }

    pub fn result(&self) -> Option<&GameResult> {
        self.game.result.as_ref()
    }

    pub fn active(&self) -> &[String] {
        &self.game.active
    }

    /// This game's number in the match, from 1.
    pub fn game_number(&self) -> u32 {
        self.history.len() as u32 + 1
    }

    pub fn carry(&self) -> &Value {
        &self.carry
    }

    pub fn history(&self) -> &[GameRecord] {
        &self.history
    }

    /// The log as a seat sees it, private lines included (`None`: the public log).
    pub fn log_for(&self, seat: Option<&str>) -> Vec<&str> {
        self.log
            .iter()
            .filter(|l| {
                l.to.as_ref()
                    .is_none_or(|to| seat.is_some_and(|s| to.iter().any(|t| t == s)))
            })
            .map(|l| l.text.as_str())
            .collect()
    }

    /// What the hooks passed to `debug`.
    pub fn debug_lines(&self) -> Vec<Vec<Value>> {
        self.debug.borrow().clone()
    }

    /// Changes the table and state directly, as a game master would, or a test
    /// setting up a position. No rules run, and take-backs are lost.
    pub fn edit(&mut self, change: impl FnOnce(&mut Table, &mut Value)) {
        change(&mut self.game.table, &mut self.game.state);
        self.undo.clear();
        let viewers = self.viewers();
        self.aliases.refresh(&mut self.game.table, &viewers);
    }

    fn view_hook<T>(
        &self,
        hook: &'static str,
        seat: Option<&str>,
        call: impl FnOnce(&dyn Rules, &ViewCtx<'_>) -> Result<T, HookError>,
    ) -> Result<Option<T>, Error> {
        let Some(rules) = self.rules.as_deref().filter(|_| self.enforce) else {
            return Ok(None);
        };
        let ctx = ViewCtx {
            info: self.info(),
            table: self.game.table.seen_by(Viewer::of(seat)),
            state: &self.game.state,
            active: &self.game.active,
            result: self.game.result.as_ref(),
        };
        call(rules, &ctx).map(Some).map_err(|e| Error::Hook {
            hook,
            message: e.to_string(),
        })
    }

    pub fn status(&self, seat: Option<&str>) -> Result<String, Error> {
        Ok(self
            .view_hook("status", seat, |r, ctx| r.status(seat, ctx))?
            .unwrap_or_default())
    }

    pub fn ui(&self, seat: Option<&str>) -> Result<Vec<Panel>, Error> {
        Ok(self
            .view_hook("ui", seat, |r, ctx| r.ui(seat, ctx))?
            .unwrap_or_default())
    }

    pub fn hints(&self, seat: &str, object: ObjectId) -> Result<Vec<Location>, Error> {
        Ok(self
            .view_hook("hints", Some(seat), |r, ctx| r.hints(seat, object, ctx))?
            .unwrap_or_default())
    }

    /// What a computer player in `seat` would do now. `None`: nothing, for now;
    /// or the pack has no computer player, the seat isn't active, the game is
    /// over or the rules are off. Nothing happens until it's given to
    /// [`Room::act`].
    pub fn bot(&mut self, seat: &str) -> Result<Option<Action>, Error> {
        if self.game.result.is_some() || !self.game.active.iter().any(|s| s == seat) {
            return Ok(None);
        }
        let mut random = self.bots.clone();
        let action = self.view_hook("bot", Some(seat), |r, ctx| r.bot(seat, &mut random, ctx));
        self.bots = random;
        Ok(action?.flatten())
    }

    /// The id `viewer` (`None`: a spectator) knows the object by right now.
    pub fn alias_of(&self, viewer: Option<&str>, object: ObjectId) -> Option<&str> {
        self.aliases.alias_of(&Viewer::of(viewer), object)
    }

    /// The object a viewer means by `alias`.
    pub fn resolve(&self, viewer: Option<&str>, alias: &str) -> Option<ObjectId> {
        self.aliases.resolve(&Viewer::of(viewer), alias)
    }

    /// What a viewer's client is sent: aliases, no face details it can't see, and
    /// in alias order, so not even the order says anything about engine ids.
    /// Except that a stack on a cell comes bottom first, in the places its
    /// aliases gave it: which is on top is there on the table for all to see.
    pub fn view(&self, viewer: Option<&str>) -> Vec<ClientObject> {
        let v = Viewer::of(viewer);
        let seen: TableView<'_> = self.game.table.seen_by(v.clone());
        let mut out: Vec<ClientObject> = self
            .game
            .table
            .ids()
            .map(|id| {
                let o = seen.object(id).expect("listed");
                ClientObject {
                    id: self
                        .aliases
                        .alias_of(&v, id)
                        .expect("every object has an alias")
                        .to_owned(),
                    proto: o.proto,
                    owner: o.owner,
                    state: o.state,
                    face_up: o.face_up,
                    value: o.value,
                    text: o.text,
                    location: o.location,
                }
            })
            .collect();
        out.sort_by(|a, b| a.id.cmp(&b.id));
        let mut stacks: BTreeMap<(String, i32, i32), Vec<usize>> = BTreeMap::new();
        for (i, o) in out.iter().enumerate() {
            if let Location::Cell { zone, cell } = &o.location {
                stacks
                    .entry((zone.clone(), cell.col, cell.row))
                    .or_default()
                    .push(i);
            }
        }
        for ((zone, col, row), slots) in stacks {
            if slots.len() < 2 {
                continue;
            }
            let bottom_up: Vec<&str> = seen
                .grid_at(&zone, Cell::new(col, row))
                .expect("a cell of a grid")
                .iter()
                .map(|o| {
                    self.aliases
                        .alias_of(&v, o.id)
                        .expect("every object has an alias")
                })
                .collect();
            let mut stack: Vec<ClientObject> = slots.iter().map(|&i| out[i].clone()).collect();
            stack.sort_by_key(|o| bottom_up.iter().position(|a| *a == o.id));
            for (slot, o) in slots.into_iter().zip(stack) {
                out[slot] = o;
            }
        }
        out
    }
}
