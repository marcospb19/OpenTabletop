//! Runs a pack's rules behind the engine's `Rules` trait. Rules are written in
//! TypeScript and bundled into one script, which runs in QuickJS; or, as an
//! experiment, in Rust and compiled to WebAssembly, which runs in Wasmtime.
//!
//! Each room's copy of a pack has a memory of its own, with a limit, and a time
//! limit per hook. The pack talks to the engine through one host function (see
//! `host`), wrapped into the SDK's contexts on the pack's side. For the length of
//! a hook the room's `Draft` (or, for the hooks that describe one seat's view, a
//! copy of that view) is lent to the host function; it goes back when the hook
//! returns.

mod host;
mod quickjs;
mod wasm;

use std::rc::Rc;
use std::sync::Arc;
use std::time::Duration;

use opentabletop_engine::{
    Action, HandleCtx, HookError, Intent, Location, Manifest, ManifestError, ObjectId, Panel, Rng,
    Rules, SetupCtx, ViewCtx,
};
use serde::de::DeserializeOwned;
use serde_json::{Map, Value, json};

use host::{Guest, Hooks, Init, Lent, Outcome, Shared, info_json, view_json};

/// What a pack may use. The defaults suit board games with room to spare.
#[derive(Clone, Copy, Debug)]
pub struct Limits {
    /// The pack's whole heap.
    pub memory: usize,
    /// Starting the pack: running a script's top level, and asking what it is.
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

/// A pack's program, from which each room starts a copy of its own.
#[derive(Clone, Debug)]
pub enum Program {
    /// A bundled script (see `scripts/packs.ts`), read anew by every room.
    Script(Arc<str>),
    /// A WebAssembly module, compiled once for all of them.
    Wasm(wasm::Compiled),
}

impl Program {
    /// Compiles a WebAssembly module, made with the Rust SDK in `crates/sdk`.
    /// This takes far longer than starting it does, and has no time limit: it's
    /// for when the server starts.
    pub fn compile(wasm: &[u8]) -> Result<Program, LoadError> {
        wasm::Compiled::new(wasm)
            .map(Program::Wasm)
            .map_err(LoadError::Script)
    }

    /// Starts a copy of the pack.
    pub fn start(&self, limits: Limits) -> Result<Pack, LoadError> {
        match self {
            Program::Script(source) => Pack::load(source, limits),
            Program::Wasm(compiled) => {
                let shared = Rc::new(Shared::new());
                let started = wasm::Module::start(compiled.clone(), limits, shared.clone());
                Pack::new(started, limits, shared)
            }
        }
    }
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
    /// Runs a bundled script, which must set `globalThis.pack` to the entry
    /// module (see `scripts/packs.ts`).
    pub fn load(source: &str, limits: Limits) -> Result<Pack, LoadError> {
        let shared = Rc::new(Shared::new());
        let started = quickjs::Script::start(source, limits, shared.clone());
        Pack::new(started, limits, shared)
    }

    /// From a program that has started, or why it didn't, and its `Init`.
    fn new<G: Guest + 'static>(
        started: Result<(G, String), String>,
        limits: Limits,
        shared: Rc<Shared>,
    ) -> Result<Pack, LoadError> {
        let (guest, init) = started.map_err(LoadError::Script)?;
        let init: Init =
            serde_json::from_str(&init).map_err(|e| LoadError::Script(e.to_string()))?;
        let manifest = Arc::new(Manifest::from_value(init.manifest.clone())?);
        let bots = init.hooks.bot;
        let rules = init.hooks.rules.then(|| ScriptRules {
            guest: Box::new(guest),
            shared,
            limits,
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

/// A pack's rules, run by its own copy of its program.
pub struct ScriptRules {
    guest: Box<dyn Guest>,
    shared: Rc<Shared>,
    limits: Limits,
    has: Hooks,
}

impl ScriptRules {
    /// Calls a hook. `lent` is lent to the host function for the length of the call.
    fn call<T: DeserializeOwned>(
        &self,
        hook: &str,
        payload: Value,
        lent: Lent,
        budget: Duration,
    ) -> (Lent, Result<T, HookError>) {
        *self.shared.lent.borrow_mut() = lent;
        let out = self.guest.run(hook, &payload.to_string(), budget);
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

    fn hook_ctx<T: DeserializeOwned>(
        &self,
        hook: &str,
        mut payload: Map<String, Value>,
        ctx: &mut SetupCtx<'_>,
    ) -> Result<T, HookError> {
        payload.insert("info".into(), info_json(&ctx.info));
        let out = ctx.lend(|draft| {
            let (lent, out) = self.call(
                hook,
                Value::Object(payload),
                Lent::Draft(Box::new(draft)),
                self.limits.hook,
            );
            let Lent::Draft(draft) = lent else {
                unreachable!("the host gives back what it was lent")
            };
            (*draft, out)
        });
        self.shared.flush_debug(&ctx.info);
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
        let (_, out) = self.call(hook, payload, lent, self.limits.view);
        self.shared.flush_debug(&ctx.info);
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
        let (lent, out) = self.call("bot", payload, lent, self.limits.bot);
        if let Lent::Bot(_, used) = lent {
            *random = *used;
        }
        self.shared.flush_debug(&ctx.info);
        out
    }
}
