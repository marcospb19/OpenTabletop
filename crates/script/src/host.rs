//! What a pack's program may ask of the engine while one of its hooks runs, and
//! what the hooks are told. The same for every kind of program: `quickjs` and
//! `wasm` only carry the questions and answers across.

use std::cell::{Cell, RefCell};
use std::time::{Duration, Instant};

use opentabletop_engine::{
    Cell as GridCell, Draft, Filter, GameResult, HookError, Info, Location, ObjectId, OwnedView,
    Rng, SpawnOptions, TableView, ViewCtx, manifest::Zone,
};
use serde::Deserialize;
use serde::de::DeserializeOwned;
use serde_json::{Value, json};

/// A program that has been started: something that can run a pack's hooks.
pub(crate) trait Guest {
    /// Runs a hook on its payload, for at most `budget`. The answer is an
    /// `Outcome`; an error is the program itself failing.
    fn run(&self, hook: &str, payload: &str, budget: Duration) -> Result<String, String>;
}

/// Which hooks a pack has.
#[derive(Clone, Copy, Debug, Deserialize)]
pub(crate) struct Hooks {
    pub rules: bool,
    pub handle: bool,
    pub hints: bool,
    pub status: bool,
    pub ui: bool,
    pub bot: bool,
}

/// What a pack says it is when it starts.
#[derive(Deserialize)]
pub(crate) struct Init {
    pub manifest: Value,
    pub hooks: Hooks,
}

/// How a hook ended.
#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum Outcome {
    Ok(Value),
    Reject(String),
    Fault(String),
}

/// What a hook has lent the host function.
pub(crate) enum Lent {
    Nothing,
    Draft(Box<Draft>),
    View(OwnedView),
    /// One seat's view, and the computer players' numbers.
    Bot(OwnedView, Box<Rng>),
}

/// Shared between the pack's rules and the host function its program calls.
pub(crate) struct Shared {
    pub lent: RefCell<Lent>,
    debug: RefCell<Vec<Vec<Value>>>,
    deadline: Cell<Option<Instant>>,
}

fn args<T: DeserializeOwned>(op: &str, args: Value) -> Result<T, String> {
    serde_json::from_value(args).map_err(|e| format!("{op}: {e}"))
}

fn to_json(v: impl serde::Serialize) -> Result<Value, String> {
    serde_json::to_value(v).map_err(|e| e.to_string())
}

fn fault(e: HookError) -> String {
    match e {
        HookError::Fault(m) | HookError::Reject(m) => m,
    }
}

impl Shared {
    pub fn new() -> Self {
        Shared {
            lent: RefCell::new(Lent::Nothing),
            debug: RefCell::new(Vec::new()),
            deadline: Cell::new(None),
        }
    }

    /// Runs `f`, which must give up once [`Shared::late`] says so: `budget`
    /// from now.
    pub fn timed<R>(
        &self,
        budget: Duration,
        f: impl FnOnce() -> Result<R, String>,
    ) -> Result<R, String> {
        self.deadline.set(Some(Instant::now() + budget));
        let out = f();
        let late = self.late();
        self.deadline.set(None);
        match out {
            Err(_) if late => Err(format!("took longer than {} ms", budget.as_millis())),
            out => out,
        }
    }

    /// Whether what's running has had its time.
    pub fn late(&self) -> bool {
        self.deadline.get().is_some_and(|d| Instant::now() >= d)
    }

    /// Hands what the pack passed to `ctx.debug` to the room.
    pub fn flush_debug(&self, info: &Info<'_>) {
        for values in self.debug.take() {
            info.debug(values);
        }
    }

    /// One call from the pack.
    pub fn op(&self, op: &str, a: Value) -> Result<Value, String> {
        match op {
            "object" => {
                let (id,): (ObjectId,) = args(op, a)?;
                self.read(|t| to_json(t.object(id)))
            }
            "objects" => {
                let (filter,): (Filter,) = args(op, a)?;
                self.read(|t| to_json(t.objects(&filter)))
            }
            "grid" => {
                let (zone,): (String,) = args(op, a)?;
                self.read(|t| match t.zone(&zone) {
                    Ok(Zone::Grid(g)) => Ok(json!({"cols": g.cols, "rows": g.rows})),
                    Ok(_) => Err(format!("zone {zone:?} is not a grid")),
                    Err(e) => Err(e.to_string()),
                })
            }
            "usable" => {
                let (zone, cell): (String, GridCell) = args(op, a)?;
                self.read(|t| Ok(Value::Bool(t.usable(&zone, cell))))
            }
            "gridAt" => {
                let (zone, cell): (String, GridCell) = args(op, a)?;
                self.read(|t| to_json(t.grid_at(&zone, cell).map_err(|e| e.to_string())?))
            }
            "gridTop" => {
                let (zone, cell): (String, GridCell) = args(op, a)?;
                self.read(|t| to_json(t.grid_top(&zone, cell).map_err(|e| e.to_string())?))
            }
            "cells" => {
                let (zone,): (String,) = args(op, a)?;
                self.read(|t| to_json(t.cells(&zone).map_err(|e| e.to_string())?))
            }
            "pile" => {
                let (zone,): (String,) = args(op, a)?;
                self.read(|t| to_json(t.pile(&zone).map_err(|e| e.to_string())?))
            }
            "spawn" => {
                let (proto, at, opts): (String, Location, SpawnOptions) = args(op, a)?;
                self.write(|d| Ok(to_json(d.table_mut().spawn(&proto, &at, &opts)?)))
            }
            "move" => {
                let (id, to): (ObjectId, Location) = args(op, a)?;
                self.write(|d| Ok(to_json(d.table_mut().move_to(id, &to)?)))
            }
            "remove" => {
                let (id,): (ObjectId,) = args(op, a)?;
                self.write(|d| Ok(to_json(d.table_mut().remove(id)?)))
            }
            "setState" => {
                let (id, state): (ObjectId, String) = args(op, a)?;
                self.write(|d| Ok(to_json(d.table_mut().set_state(id, &state)?)))
            }
            "setOwner" => {
                let (id, owner): (ObjectId, Option<String>) = args(op, a)?;
                self.write(|d| Ok(to_json(d.table_mut().set_owner(id, owner.as_deref())?)))
            }
            "setValue" => {
                let (id, value): (ObjectId, u32) = args(op, a)?;
                self.write(|d| Ok(to_json(d.table_mut().set_value(id, value)?)))
            }
            "flip" => {
                let (id, face_up): (ObjectId, Option<bool>) = args(op, a)?;
                self.write(|d| Ok(to_json(d.table_mut().flip(id, face_up)?)))
            }
            "shuffle" => {
                let (zone,): (String,) = args(op, a)?;
                self.write(|d| Ok(to_json(d.shuffle(&zone)?)))
            }
            "roll" => {
                let (dice,): (Vec<ObjectId>,) = args(op, a)?;
                self.write(|d| Ok(to_json(d.table_mut().roll(&dice)?)))
            }
            "int" => {
                let (min, max): (i64, i64) = args(op, a)?;
                if min > max {
                    return Err(format!("random.int: {min} is more than {max}"));
                }
                if let Lent::Bot(_, random) = &mut *self.lent.borrow_mut() {
                    return to_json(random.int(min, max));
                }
                self.write(|d| Ok(to_json(d.random().int(min, max))))
            }
            "setActive" => {
                let (seats,): (Vec<String>,) = args(op, a)?;
                self.write(|d| Ok(to_json(d.set_active(&seats)?)))
            }
            "active" => self.write(|d| Ok(to_json(d.active()))),
            "result" => self.write(|d| Ok(to_json(d.result()))),
            "perform" => self.write(|d| Ok(to_json(d.perform()?))),
            "provisional" => self.write(|d| Ok(to_json(d.provisional()?))),
            "log" => {
                let (text, to): (String, Option<Vec<String>>) = args(op, a)?;
                self.write(|d| {
                    match to {
                        Some(to) => d.log_to(text, &to)?,
                        None => d.log(text)?,
                    }
                    Ok(Ok(Value::Null))
                })
            }
            "end" => {
                let (result,): (GameResult,) = args(op, a)?;
                self.write(|d| Ok(to_json(d.end(result)?)))
            }
            "timer" => {
                let (id, ms): (String, Option<f64>) = args(op, a)?;
                let ms = match ms {
                    Some(ms) if !(ms.is_finite() && ms >= 0.0) => {
                        return Err(format!("timer {id:?}: {ms} isn't a number of milliseconds"));
                    }
                    // Whole milliseconds; a fraction rounds up so a timer never fires early.
                    ms => ms.map(|ms| ms.ceil() as u64),
                };
                self.write(|d| Ok(to_json(d.timer(id, ms)?)))
            }
            "debug" => {
                let (values,): (Vec<Value>,) = args(op, a)?;
                self.debug.borrow_mut().push(values);
                Ok(Value::Null)
            }
            _ => Err(format!("no such host call: {op}")),
        }
    }

    fn read(
        &self,
        f: impl FnOnce(TableView<'_>) -> Result<Value, String>,
    ) -> Result<Value, String> {
        match &*self.lent.borrow() {
            Lent::Draft(d) => f(d.table()),
            Lent::View(v) | Lent::Bot(v, _) => f(v.view()),
            Lent::Nothing => Err("the table can only be read during a hook".into()),
        }
    }

    fn write(
        &self,
        f: impl FnOnce(&mut Draft) -> Result<Result<Value, String>, HookError>,
    ) -> Result<Value, String> {
        match &mut *self.lent.borrow_mut() {
            Lent::Draft(d) => f(d).map_err(fault)?,
            _ => Err("only setup and handle can change the game".into()),
        }
    }
}

/// What every hook reads, as the SDK's contexts have it.
pub(crate) fn info_json(info: &Info<'_>) -> Value {
    json!({
        "seats": info.seats,
        "players": info.players,
        "options": info.options,
        "match": {"game": info.game, "carry": info.carry, "history": info.history},
        "now": info.now,
    })
}

/// What the hooks that see one seat's view are called with.
pub(crate) fn view_json(seat: Option<&str>, object: Option<ObjectId>, ctx: &ViewCtx<'_>) -> Value {
    json!({
        "info": info_json(&ctx.info),
        "seat": seat,
        "object": object,
        "state": ctx.state,
        "active": ctx.active,
        "result": ctx.result,
    })
}
