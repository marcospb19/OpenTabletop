//! What a pack's rules see and do: intents, results, the hooks and their
//! contexts. Mirrors `sdk/src/rules.ts`. Packs are written in TypeScript; this is
//! the interface the script host implements, and what Rust tests use directly.

use std::cell::RefCell;
use std::collections::BTreeMap;
use std::ops::{Deref, DerefMut};

use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use crate::location::{Cell, Location, ObjectId};
use crate::rng::Rng;
use crate::room::Game;
use crate::table::{Table, TableError, TableView};
use crate::ui::Panel;

/// What a player does, before the engine fills in what it knows.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Action {
    /// Drop `object` at `to`. Where it came from is the engine's business.
    Move {
        object: ObjectId,
        to: Location,
    },
    /// Move these, all on one grid, by so many columns and rows.
    Shift {
        objects: Vec<ObjectId>,
        by: Cell,
    },
    Flip {
        object: ObjectId,
    },
    Roll {
        dice: Vec<ObjectId>,
    },
    Button {
        button: String,
    },
    /// Something written in a field, with one of its choices if it has any.
    Write {
        field: String,
        text: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        choice: Option<String>,
    },
}

/// One die's face once a throw has settled.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Face {
    pub object: ObjectId,
    pub value: u32,
}

/// What the rules' `handle` is asked about.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Intent {
    /// `from` is where the engine had the object, never what a client said.
    Move {
        seat: String,
        object: ObjectId,
        from: Location,
        to: Location,
    },
    /// Only on a grid that's the seat's to arrange, and each lands on it.
    Shift {
        seat: String,
        objects: Vec<ObjectId>,
        by: Cell,
    },
    Flip {
        seat: String,
        object: ObjectId,
    },
    Roll {
        seat: String,
        dice: Vec<ObjectId>,
    },
    /// Sent by the engine once a throw lands; `seat` threw it. Can't be rejected.
    Settled {
        seat: String,
        dice: Vec<Face>,
    },
    Button {
        seat: String,
        button: String,
    },
    /// One line, as long as the field takes at most, and never empty.
    Write {
        seat: String,
        field: String,
        text: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        choice: Option<String>,
    },
    /// Sent by the engine when a timer runs out. Can't be rejected.
    Timeout {
        timer: String,
    },
}

impl Intent {
    pub fn seat(&self) -> Option<&str> {
        match self {
            Intent::Move { seat, .. }
            | Intent::Shift { seat, .. }
            | Intent::Flip { seat, .. }
            | Intent::Roll { seat, .. }
            | Intent::Settled { seat, .. }
            | Intent::Button { seat, .. }
            | Intent::Write { seat, .. } => Some(seat),
            Intent::Timeout { .. } => None,
        }
    }

    /// The engine's own intents, which the rules can't refuse.
    pub fn from_engine(&self) -> bool {
        matches!(self, Intent::Settled { .. } | Intent::Timeout { .. })
    }

    pub fn kind(&self) -> &'static str {
        match self {
            Intent::Move { .. } => "move",
            Intent::Shift { .. } => "shift",
            Intent::Flip { .. } => "flip",
            Intent::Roll { .. } => "roll",
            Intent::Settled { .. } => "settled",
            Intent::Button { .. } => "button",
            Intent::Write { .. } => "write",
            Intent::Timeout { .. } => "timeout",
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GameResult {
    /// Empty for a draw. When this ends a match, the match's winners.
    pub winners: Vec<String>,
    pub reason: String,
    /// Points scored this game, per seat.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub points: Option<BTreeMap<String, f64>>,
    /// The match goes on with another game.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub next: Option<Next>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Next {
    /// Given to the next game's `setup` as `match.carry`.
    pub carry: Value,
    /// Move every player one seat along first.
    #[serde(default)]
    pub rotate_seats: bool,
}

/// A finished game of a match, and who sat where.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct GameRecord {
    pub result: GameResult,
    pub players: BTreeMap<String, String>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct LogEntry {
    pub text: String,
    /// `None`: everyone. Otherwise only these seats see the line.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub to: Option<Vec<String>>,
}

/// How a hook ends other than normally.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum HookError {
    /// The player's action is refused; everything the hook did is undone.
    #[error("rejected: {0}")]
    Reject(String),
    /// A bug in the pack. Everything is undone, and the room reports it.
    #[error("{0}")]
    Fault(String),
}

impl From<TableError> for HookError {
    fn from(e: TableError) -> Self {
        HookError::Fault(e.to_string())
    }
}

/// A pack's rules. Only `setup` is required.
///
/// Hooks must be deterministic: randomness from `ctx.random()`, time from
/// `info.now`, nothing else from outside.
pub trait Rules {
    /// Lays out the table and returns the rules' starting state (a JSON object).
    fn setup(&self, ctx: &mut SetupCtx<'_>) -> Result<Value, HookError>;

    /// One intent, as one transaction. See `HandleCtx`.
    fn handle(&self, _intent: &Intent, _ctx: &mut HandleCtx<'_>) -> Result<(), HookError> {
        Ok(())
    }

    /// Where the seat could put this object now.
    fn hints(
        &self,
        _seat: &str,
        _object: ObjectId,
        _ctx: &ViewCtx<'_>,
    ) -> Result<Vec<Location>, HookError> {
        Ok(Vec::new())
    }

    /// One line for the seat (`None`: a spectator).
    fn status(&self, _seat: Option<&str>, _ctx: &ViewCtx<'_>) -> Result<String, HookError> {
        Ok(String::new())
    }

    /// The seat's panels. Buttons can only be pressed while shown here, enabled.
    fn ui(&self, _seat: Option<&str>, _ctx: &ViewCtx<'_>) -> Result<Vec<Panel>, HookError> {
        Ok(Vec::new())
    }

    /// What a computer player in `seat` does next, given what that seat sees;
    /// `None` if it waits, or the pack has no computer player. `random` is apart
    /// from the game's own.
    fn bot(
        &self,
        _seat: &str,
        _random: &mut Rng,
        _ctx: &ViewCtx<'_>,
    ) -> Result<Option<Action>, HookError> {
        Ok(None)
    }
}

/// What every hook can read.
#[derive(Clone, Copy, Debug)]
pub struct Info<'a> {
    /// Seats with a player in them, in manifest order.
    pub seats: &'a [String],
    /// A stable id for the player in each seat. Seats can change between the
    /// games of a match: key what carries over by player.
    pub players: &'a BTreeMap<String, String>,
    pub options: &'a Map<String, Value>,
    /// This game's number in the match, from 1.
    pub game: u32,
    /// What the previous game passed on; null in the first.
    pub carry: &'a Value,
    pub history: &'a [GameRecord],
    /// Milliseconds since this game started.
    pub now: u64,
    pub(crate) debug: &'a RefCell<Vec<Vec<Value>>>,
}

impl Info<'_> {
    /// Shows values to the pack's developer; ignored in production.
    pub fn debug(&self, values: Vec<Value>) {
        self.debug.borrow_mut().push(values);
    }

    pub fn option(&self, name: &str) -> Option<&Value> {
        self.options.get(name)
    }
}

/// The player's own action, done by `perform`.
#[derive(Debug)]
pub(crate) enum Pending {
    Move { object: ObjectId, to: Location },
    Shift { objects: Vec<ObjectId>, by: Cell },
    Flip { object: ObjectId },
    Roll { dice: Vec<ObjectId> },
}

/// What a hook may change, owned. The room lends it to `setup` and `handle` and
/// takes it back afterwards; a script host can lend it on, by value, to callbacks
/// that can't hold a borrow (see `HookCtx::lend`).
#[derive(Debug)]
pub struct Draft {
    pub(crate) game: Game,
    pub(crate) rng: Rng,
    /// Lines logged by this hook; the room keeps them if it succeeds.
    pub(crate) log: Vec<LogEntry>,
    pub(crate) pending: Option<Pending>,
    pub(crate) provisional: bool,
    /// The room's clock, which timers are set against.
    pub(crate) clock: u64,
    pub(crate) seats: Vec<String>,
    pub(crate) in_setup: bool,
}

impl Draft {
    /// The whole table, hidden faces included.
    pub fn table(&self) -> TableView<'_> {
        self.game.table.reader()
    }

    pub fn table_mut(&mut self) -> &mut Table {
        &mut self.game.table
    }

    /// Reorders a pile with the room's generator. Seals take-backs.
    pub fn shuffle(&mut self, zone: &str) -> Result<(), HookError> {
        Ok(self.game.table.shuffle(zone, &mut self.rng)?)
    }

    /// The room's generator. Using it seals take-backs.
    pub fn random(&mut self) -> &mut Rng {
        &mut self.rng
    }

    /// Who is to act now: drives the turn display, and in time the default for timeouts.
    pub fn set_active<S: AsRef<str>>(&mut self, seats: &[S]) -> Result<(), HookError> {
        let seats: Vec<String> = seats.iter().map(|s| s.as_ref().to_owned()).collect();
        if let Some(s) = seats.iter().find(|s| !self.seats.contains(s)) {
            return Err(HookError::Fault(format!("setActive: {s:?} isn't seated")));
        }
        self.game.active = seats;
        Ok(())
    }

    pub fn active(&self) -> &[String] {
        &self.game.active
    }

    pub fn result(&self) -> Option<&GameResult> {
        self.game.result.as_ref()
    }

    /// The rules' state. `setup` returns the first one instead; until then it is `{}`.
    pub fn state(&self) -> &Value {
        &self.game.state
    }

    pub fn state_mut(&mut self) -> &mut Value {
        &mut self.game.state
    }

    /// The state as a typed value, for rules written in Rust.
    pub fn state_as<T: DeserializeOwned>(&self) -> Result<T, HookError> {
        T::deserialize(self.state()).map_err(|e| HookError::Fault(format!("state: {e}")))
    }

    pub fn set_state<T: Serialize>(&mut self, state: &T) -> Result<(), HookError> {
        *self.state_mut() =
            serde_json::to_value(state).map_err(|e| HookError::Fault(format!("state: {e}")))?;
        Ok(())
    }

    fn handle_only(&self, what: &str) -> Result<(), HookError> {
        match self.in_setup {
            true => Err(HookError::Fault(format!(
                "{what} can only be used in handle"
            ))),
            false => Ok(()),
        }
    }

    /// Carries out the player's own action: moves the dropped object, flips,
    /// throws. Before this the table is as the player found it. The engine calls
    /// it after the hook if the hook didn't. Does nothing the second time, and
    /// nothing for buttons, what's written and the engine's intents.
    pub fn perform(&mut self) -> Result<(), HookError> {
        let table = &mut self.game.table;
        match self.pending.take() {
            Some(Pending::Move { object, to }) => drop(table.move_to(object, &to)?),
            Some(Pending::Shift { objects, by }) => {
                for object in objects {
                    // One the hook took off the grid stays where it put it.
                    if let Some(Location::Cell { zone, cell }) = table.location_of(object) {
                        let cell = cell.shifted(by);
                        table.move_to(object, &Location::Cell { zone, cell })?;
                    }
                }
            }
            Some(Pending::Flip { object }) => drop(table.flip(object, None)?),
            Some(Pending::Roll { dice }) => table.roll(&dice)?,
            None => {}
        }
        Ok(())
    }

    /// Refuses the intent. Write `return ctx.reject(...)`.
    pub fn reject<T>(&self, reason: impl Into<String>) -> Result<T, HookError> {
        Err(HookError::Reject(reason.into()))
    }

    /// The acting player may take this action back, until someone else acts, an
    /// action that isn't provisional happens, the game ends, or anything is revealed.
    pub fn provisional(&mut self) -> Result<(), HookError> {
        self.handle_only("provisional")?;
        self.provisional = true;
        Ok(())
    }

    pub fn log(&mut self, text: impl Into<String>) -> Result<(), HookError> {
        self.push_log(text.into(), None)
    }

    /// A line only these seats see.
    pub fn log_to<S: AsRef<str>>(
        &mut self,
        text: impl Into<String>,
        seats: &[S],
    ) -> Result<(), HookError> {
        let to = seats.iter().map(|s| s.as_ref().to_owned()).collect();
        self.push_log(text.into(), Some(to))
    }

    fn push_log(&mut self, text: String, to: Option<Vec<String>>) -> Result<(), HookError> {
        self.handle_only("log")?;
        self.log.push(LogEntry { text, to });
        Ok(())
    }

    /// Ends the game; with `next`, the match goes on with another.
    pub fn end(&mut self, result: GameResult) -> Result<(), HookError> {
        self.handle_only("end")?;
        if self.game.result.is_some() {
            return Err(HookError::Fault("the game has already ended".into()));
        }
        let stranger = result
            .winners
            .iter()
            .chain(result.points.iter().flat_map(|p| p.keys()))
            .find(|s| !self.seats.contains(s));
        if let Some(s) = stranger {
            return Err(HookError::Fault(format!("end: {s:?} isn't seated")));
        }
        self.game.result = Some(result);
        Ok(())
    }

    /// Starts a timer, or with `None` cancels it. A `timeout` intent follows when it runs out.
    pub fn timer(&mut self, id: impl Into<String>, ms: Option<u64>) -> Result<(), HookError> {
        self.handle_only("timer")?;
        let id = id.into();
        match ms {
            Some(ms) => drop(self.game.timers.insert(id, self.clock + ms)),
            None => drop(self.game.timers.remove(&id)),
        }
        Ok(())
    }
}

/// The context of `setup` and `handle`: what every hook reads, and the draft
/// they change. Derefs to the `Draft`. `setup` can't log, time, end the game or
/// mark itself provisional.
pub struct HookCtx<'a> {
    pub info: Info<'a>,
    /// Only `None` while lent out, and `lend` holds `&mut self` then.
    pub(crate) draft: Option<Draft>,
}

pub type SetupCtx<'a> = HookCtx<'a>;
pub type HandleCtx<'a> = HookCtx<'a>;

impl HookCtx<'_> {
    /// Lends the draft out by value for the length of `f`, which hands it back.
    /// For script hosts, whose callbacks must own what they touch.
    pub fn lend<R>(&mut self, f: impl FnOnce(Draft) -> (Draft, R)) -> R {
        let draft = self.draft.take().expect("the draft is here");
        let (draft, r) = f(draft);
        self.draft = Some(draft);
        r
    }

    pub(crate) fn into_draft(self) -> Draft {
        self.draft.expect("the draft is here")
    }
}

impl Deref for HookCtx<'_> {
    type Target = Draft;
    fn deref(&self) -> &Draft {
        self.draft.as_ref().expect("the draft is here")
    }
}

impl DerefMut for HookCtx<'_> {
    fn deref_mut(&mut self) -> &mut Draft {
        self.draft.as_mut().expect("the draft is here")
    }
}

/// The context of `hints`, `status` and `ui`: one seat's view, read-only.
pub struct ViewCtx<'a> {
    pub info: Info<'a>,
    /// The table as this seat sees it: hidden faces have no `proto`.
    pub table: TableView<'a>,
    pub state: &'a Value,
    pub active: &'a [String],
    pub result: Option<&'a GameResult>,
}

impl ViewCtx<'_> {
    pub fn state_as<T: DeserializeOwned>(&self) -> Result<T, HookError> {
        T::deserialize(self.state).map_err(|e| HookError::Fault(format!("state: {e}")))
    }
}
