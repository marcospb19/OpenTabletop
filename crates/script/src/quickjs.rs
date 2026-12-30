//! Runs a pack's bundled script in a QuickJS runtime of its own. The script
//! talks to the engine through one host function, wrapped by `prelude.js` into
//! the SDK's contexts.

use std::rc::Rc;
use std::time::Duration;

use rquickjs::context::EvalOptions;
use rquickjs::{Context, Ctx, Exception, Function, Runtime};

use crate::Limits;
use crate::host::{Guest, Shared};

const PRELUDE: &str = include_str!("prelude.js");

pub(crate) struct Script {
    // Dropped in this order: the context before its runtime.
    context: Context,
    _runtime: Runtime,
    shared: Rc<Shared>,
}

impl Script {
    /// Runs the bundled script, which must set `globalThis.pack`, and asks it
    /// what the pack is.
    pub fn start(
        source: &str,
        limits: Limits,
        shared: Rc<Shared>,
    ) -> Result<(Script, String), String> {
        let script = Script::new(limits, shared).map_err(|e| e.to_string())?;
        let init = script.timed(limits.load, |ctx| {
            ctx.eval_with_options::<(), _>(source, named("pack.js"))?;
            let init: Function = ctx.globals().get("__init")?;
            init.call(())
        })?;
        Ok((script, init))
    }

    fn new(limits: Limits, shared: Rc<Shared>) -> rquickjs::Result<Script> {
        let runtime = Runtime::new()?;
        runtime.set_memory_limit(limits.memory);
        runtime.set_max_stack_size(1 << 20);
        let watch = shared.clone();
        runtime.set_interrupt_handler(Some(Box::new(move || watch.late())));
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
            ctx.eval_with_options::<(), _>(PRELUDE, named("prelude.js"))
        })?;
        Ok(Script {
            context,
            _runtime: runtime,
            shared,
        })
    }

    /// Runs `f` in the pack's context, stopping it once `budget` is spent.
    /// Errors come back as text.
    fn timed<R>(
        &self,
        budget: Duration,
        f: impl FnOnce(&Ctx<'_>) -> rquickjs::Result<R>,
    ) -> Result<R, String> {
        self.shared.timed(budget, || {
            self.context.with(|ctx| {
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
            })
        })
    }
}

impl Guest for Script {
    fn run(&self, hook: &str, payload: &str, budget: Duration) -> Result<String, String> {
        self.timed(budget, |ctx| {
            let run: Function = ctx.globals().get("__run")?;
            run.call((hook, payload))
        })
    }
}

/// How a script is run: as a plain script in strict mode (packs are ES modules,
/// which are strict), named in stack traces.
fn named(name: &str) -> EvalOptions {
    let mut options = EvalOptions::default();
    options.global = true;
    options.strict = true;
    options.filename = Some(name.into());
    options
}
