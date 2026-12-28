//! Runs a pack's rules, written in TypeScript and bundled into one script, in
//! QuickJS, behind the engine's `Rules` trait.
//!
//! Each pack gets a runtime of its own, with a memory limit and a time limit per
//! hook. The pack talks to the engine through one host function, wrapped by
//! `prelude.js` into the SDK's contexts. For the length of a hook the room's
//! `Draft` (or, for the hooks that describe one seat's view, a copy of that view)
//! is lent to the host function; it goes back when the hook returns.

use std::cell::{Cell, RefCell};
use std::rc::Rc;
use std::sync::Arc;
use std::time::{Duration, Instant};

use opentabletop_engine::{
    Action, Cell as GridCell, Draft, Filter, GameResult, HandleCtx, HookError, Info, Intent,
    Location, Manifest, ManifestError, ObjectId, OwnedView, Panel, Rng, Rules, SetupCtx,
    SpawnOptions, TableView, ViewCtx, manifest::Zone,
};
use rquickjs::context::EvalOptions;
use rquickjs::{Context, Ctx, Exception, Function, Runtime};
use serde::Deserialize;
use serde::de::DeserializeOwned;
use serde_json::{Map, Value, json};

const PRELUDE: &str = include_str!("prelude.js");

/// What a pack may use. The defaults suit board games with room to spare.
#[derive(Clone, Copy, Debug)]
pub struct Limits {
    /// The pack's whole heap.
    pub memory: usize,
    /// Running the pack's top level once, at load.
    pub load: Duration,
    /// `setup` and `handle`.
    pub hook: Duration,
    /// `hints`, `status` and `ui`, which run for every seat after every change.
    pub view: Duration,
    /// `bot`: every move of a computer player may take this long, and other
    /// rooms wait meanwhile. Far more than one should take, as a server that
    /// shares its processor can stand still for a while in the middle of it.
    pub bot: Duration,
}

impl Default for Limits {
    fn default() -> Self {
        Limits {
            memory: 64 << 20,
            load: Duration::from_secs(2),
            hook: Duration::from_millis(500),
            view: Duration::from_millis(250),
            bot: Duration::from_millis(500),
        }
    }
}

#[derive(Debug, thiserror::Error)]
pub enum LoadError {
    #[error("the pack's script failed: {0}")]
    Script(String),
    #[error("the pack's manifest: {0}")]
    Manifest(#[from] ManifestError),
}

/// A loaded pack: its manifest, and its rules if it has any (without, it plays
/// as a sandbox).
pub struct Pack {
    pub manifest: Arc<Manifest>,
    /// The manifest as the pack wrote it, for clients.
    pub manifest_json: Arc<Value>,
    pub rules: Option<ScriptRules>,
    /// Whether the computer can play it.
    pub bots: bool,
}

impl Pack {
    /// Runs the bundled script, which must set `globalThis.pack` to the entry
    /// module (see `scripts/packs.ts`).
    pub fn load(source: &str, limits: Limits) -> Result<Pack, LoadError> {
        let host = Host::new(limits).map_err(|e| LoadError::Script(e.to_string()))?;
        let init = host.load(source)?;
        let manifest = Arc::new(Manifest::from_value(init.manifest.clone())?);
        let bots = init.hooks.bot;
        let rules = init.hooks.rules.then(|| ScriptRules {
            host,
            has: init.hooks,
        });
        Ok(Pack {
            manifest,
            manifest_json: Arc::new(init.manifest),
            rules,
            bots,
        })
    }
}

#[derive(Clone, Copy, Debug, Deserialize)]
struct Hooks {
    rules: bool,
    handle: bool,
    hints: bool,
    status: bool,
    ui: bool,
    bot: bool,
}

#[derive(Deserialize)]
struct Init {
    manifest: Value,
    hooks: Hooks,
}

/// What a hook has lent the host function.
enum Lent {
    Nothing,
    Draft(Box<Draft>),
    View(OwnedView),
    /// One seat's view, and the computer players' numbers.
    Bot(OwnedView, Box<Rng>),
}

/// Shared between the host's Rust side and the closures QuickJS calls.
struct Shared {
    lent: RefCell<Lent>,
    debug: RefCell<Vec<Vec<Value>>>,
    deadline: Cell<Option<Instant>>,
}

struct Host {
    // Dropped in this order: the context before its runtime.
    context: Context,
    _runtime: Runtime,
    shared: Rc<Shared>,
    limits: Limits,
}

impl Host {
    fn new(limits: Limits) -> rquickjs::Result<Host> {
        let runtime = Runtime::new()?;
        runtime.set_memory_limit(limits.memory);
        runtime.set_max_stack_size(1 << 20);
        let shared = Rc::new(Shared {
            lent: RefCell::new(Lent::Nothing),
            debug: RefCell::new(Vec::new()),
            deadline: Cell::new(None),
        });
        let watch = shared.clone();
        runtime.set_interrupt_handler(Some(Box::new(move || {
            watch.deadline.get().is_some_and(|d| Instant::now() >= d)
        })));
        let context = Context::full(&runtime)?;
        let calls = shared.clone();
        context.with(|ctx| -> rquickjs::Result<()> {
            let host = Function::new(
                ctx.clone(),
                move |ctx: Ctx<'_>, op: String, args: String| -> rquickjs::Result<String> {
                    let args = serde_json::from_str(&args)
                        .map_err(|e| Exception::throw_type(&ctx, &e.to_string()))?;
                    match calls.op(&op, args) {
                        Ok(v) => Ok(v.to_string()),
                        Err(message) => Err(Exception::throw_message(&ctx, &message)),
                    }
                },
            )?;
            ctx.globals().set("__host", host)?;
            ctx.eval_with_options::<(), _>(PRELUDE, script("prelude.js"))
        })?;
        Ok(Host {
            context,
            _runtime: runtime,
            shared,
            limits,
        })
    }

    fn load(&self, source: &str) -> Result<Init, LoadError> {
        let out = self.timed(self.limits.load, |ctx| {
            ctx.eval_with_options::<(), _>(source, script("pack.js"))?;
            let init: Function = ctx.globals().get("__init")?;
            init.call::<_, String>(())
        });
        let json = out.map_err(LoadError::Script)?;
        serde_json::from_str(&json).map_err(|e| LoadError::Script(e.to_string()))
    }

    /// Runs `f` in the pack's context, stopping it once `budget` is spent.
    /// Errors come back as text.
    fn timed<R>(
        &self,
        budget: Duration,
        f: impl FnOnce(&Ctx<'_>) -> rquickjs::Result<R>,
    ) -> Result<R, String> {
        self.shared.deadline.set(Some(Instant::now() + budget));
        let out = self.context.with(|ctx| {
            f(&ctx).map_err(|e| match e {
                rquickjs::Error::Exception => {
                    let thrown = ctx.catch();
                    match thrown.as_exception() {
                        Some(ex) => ex.to_string(),
                        None => format!("{thrown:?}"),
                    }
                }
                e => e.to_string(),
            })
        });
        let late = self
            .shared
            .deadline
            .take()
            .is_some_and(|d| Instant::now() >= d);
        match out {
            Err(_) if late => Err(format!("took longer than {} ms", budget.as_millis())),
            out => out,
        }
    }

    /// Calls a hook. `lent` is lent to the host function for the length of the call.
    fn call<T: DeserializeOwned>(
        &self,
        hook: &str,
        payload: Value,
        lent: Lent,
        budget: Duration,
    ) -> (Lent, Result<T, HookError>) {
        *self.shared.lent.borrow_mut() = lent;
        let out = self.timed(budget, |ctx| {
            let run: Function = ctx.globals().get("__run")?;
            run.call::<_, String>((hook, payload.to_string()))
        });
        let lent = self.shared.lent.replace(Lent::Nothing);
        let out = out.map_err(HookError::Fault).and_then(|json| {
            match serde_json::from_str::<Outcome>(&json) {
                Ok(Outcome::Ok(v)) => {
                    T::deserialize(v).map_err(|e| HookError::Fault(format!("{hook} returned {e}")))
                }
                Ok(Outcome::Reject(reason)) => Err(HookError::Reject(reason)),
                Ok(Outcome::Fault(message)) => Err(HookError::Fault(message)),
                Err(e) => Err(HookError::Fault(e.to_string())),
            }
        });
        (lent, out)
    }

    /// Hands what the pack passed to `ctx.debug` to the room.
    fn flush_debug(&self, info: &Info<'_>) {
        for values in self.shared.debug.take() {
            info.debug(values);
        }
    }
}

/// How a script is run: as a plain script in strict mode (packs are ES modules,
/// which are strict), named in stack traces.
fn script(name: &str) -> EvalOptions {
    let mut options = EvalOptions::default();
    options.global = true;
    options.strict = true;
    options.filename = Some(name.into());
    options
}

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
enum Outcome {
    Ok(Value),
    Reject(String),
    Fault(String),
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
    /// One call from the pack.
    fn op(&self, op: &str, a: Value) -> Result<Value, String> {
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
fn info_json(info: &Info<'_>) -> Value {
    json!({
        "seats": info.seats,
        "players": info.players,
        "options": info.options,
        "match": {"game": info.game, "carry": info.carry, "history": info.history},
        "now": info.now,
    })
}

/// What the hooks that see one seat's view are called with.
fn view_json(seat: Option<&str>, object: Option<ObjectId>, ctx: &ViewCtx<'_>) -> Value {
    json!({
        "info": info_json(&ctx.info),
        "seat": seat,
        "object": object,
        "state": ctx.state,
        "active": ctx.active,
        "result": ctx.result,
    })
}

/// A pack's rules, run in its own QuickJS runtime.
pub struct ScriptRules {
    host: Host,
    has: Hooks,
}

impl ScriptRules {
    fn hook_ctx<T: DeserializeOwned>(
        &self,
        hook: &str,
        mut payload: Map<String, Value>,
        ctx: &mut SetupCtx<'_>,
    ) -> Result<T, HookError> {
        payload.insert("info".into(), info_json(&ctx.info));
        let out = ctx.lend(|draft| {
            let (lent, out) = self.host.call(
                hook,
                Value::Object(payload),
                Lent::Draft(Box::new(draft)),
                self.host.limits.hook,
            );
            let Lent::Draft(draft) = lent else {
                unreachable!("the host gives back what it was lent")
            };
            (*draft, out)
        });
        self.host.flush_debug(&ctx.info);
        out
    }

    fn view<T: DeserializeOwned>(
        &self,
        hook: &str,
        seat: Option<&str>,
        object: Option<ObjectId>,
        ctx: &ViewCtx<'_>,
    ) -> Result<T, HookError> {
        let payload = view_json(seat, object, ctx);
        let lent = Lent::View(ctx.table.to_owned_view());
        let (_, out) = self.host.call(hook, payload, lent, self.host.limits.view);
        self.host.flush_debug(&ctx.info);
        out
    }
}

impl Rules for ScriptRules {
    fn setup(&self, ctx: &mut SetupCtx<'_>) -> Result<Value, HookError> {
        self.hook_ctx("setup", Map::new(), ctx)
    }

    fn handle(&self, intent: &Intent, ctx: &mut HandleCtx<'_>) -> Result<(), HookError> {
        if !self.has.handle {
            return Ok(());
        }
        let mut payload = Map::new();
        payload.insert("intent".into(), json!(intent));
        payload.insert("state".into(), ctx.state().clone());
        let state: Value = self.hook_ctx("handle", payload, ctx)?;
        *ctx.state_mut() = state;
        Ok(())
    }

    fn hints(
        &self,
        seat: &str,
        object: ObjectId,
        ctx: &ViewCtx<'_>,
    ) -> Result<Vec<Location>, HookError> {
        match self.has.hints {
            true => self.view("hints", Some(seat), Some(object), ctx),
            false => Ok(Vec::new()),
        }
    }

    fn status(&self, seat: Option<&str>, ctx: &ViewCtx<'_>) -> Result<String, HookError> {
        match self.has.status {
            true => self.view("status", seat, None, ctx),
            false => Ok(String::new()),
        }
    }

    fn ui(&self, seat: Option<&str>, ctx: &ViewCtx<'_>) -> Result<Vec<Panel>, HookError> {
        match self.has.ui {
            true => self.view("ui", seat, None, ctx),
            false => Ok(Vec::new()),
        }
    }

    fn bot(
        &self,
        seat: &str,
        random: &mut Rng,
        ctx: &ViewCtx<'_>,
    ) -> Result<Option<Action>, HookError> {
        if !self.has.bot {
            return Ok(None);
        }
        let payload = view_json(Some(seat), None, ctx);
        let lent = Lent::Bot(ctx.table.to_owned_view(), Box::new(random.clone()));
        let (lent, out) = self.host.call("bot", payload, lent, self.host.limits.bot);
        if let Lent::Bot(_, used) = lent {
            *random = *used;
        }
        self.host.flush_debug(&ctx.info);
        out
    }
}
