//! Runs a pack compiled to WebAssembly, in Wasmtime. A module is compiled once,
//! and each room gets an instance of it with a memory of its own.
//!
//! What crosses the boundary is the same JSON as for a script. Text is passed as
//! an address in the module's memory and a length; two of those in one number
//! are `address << 32 | length`. The module exports
//!
//! - `memory`;
//! - `ot_alloc(length) -> address`: room for the host to write a text in;
//! - `ot_init() -> text`: the pack's `Init`;
//! - `ot_run(hook, payload) -> text`: runs a hook, and answers with an `Outcome`.
//!   Both arguments are texts made with `ot_alloc`, now the module's to free.
//!
//! and may import three functions from `opentabletop`, and nothing else:
//!
//! - `call(op, args) -> length`: one host call (see `Shared::op`). The answer
//!   waits on the host's side, `length` bytes long; `FAILED` is set in the
//!   number if it's an error message instead;
//! - `take(address)`: writes that answer to the module's memory;
//! - `fault(message)`: says why the module is about to trap.
//!
//! So a module has no clock, files, network or randomness but what the host
//! function gives it. One that traps, for whatever reason, may have left its
//! memory in any state: the room throws the instance away, and starts another
//! the next time it needs one.

use std::cell::RefCell;
use std::rc::Rc;
use std::sync::LazyLock;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::thread::{self, Thread};
use std::time::Duration;

use wasmtime::{
    Caller, Config, Engine, Extern, InstancePre, Linker, Memory, ResourceLimiter, Store, Trap,
    TypedFunc, UpdateDeadline, WasmBacktrace, bail, format_err,
};

use crate::Limits;
use crate::host::{Guest, Shared};

/// Set in what `call` returns when the answer is an error message.
const FAILED: u64 = 1 << 32;

/// Table entries a module may have, which its memory limit doesn't count.
const MAX_TABLE: usize = 100_000;

/// How late a module that has had its time may be stopped.
const TICK: Duration = Duration::from_millis(5);

/// What every module shares. Made when the first one is compiled, so a server
/// with none doesn't pay for it.
struct Runtime {
    engine: Engine,
    linker: Linker<State>,
    ticker: Thread,
}

/// Instances running now. While there are any, the ticker moves the engine's
/// epoch on, which is when they look at the time.
static RUNNING: AtomicUsize = AtomicUsize::new(0);

static RUNTIME: LazyLock<Result<Runtime, String>> =
    LazyLock::new(|| Runtime::new().map_err(|e| describe(&e)));

impl Runtime {
    fn get() -> Result<&'static Runtime, String> {
        RUNTIME.as_ref().map_err(Clone::clone)
    }

    fn new() -> wasmtime::Result<Runtime> {
        let mut config = Config::new();
        config.epoch_interruption(true);
        // The same answers on every computer.
        config.cranelift_nan_canonicalization(true);
        config.wasm_relaxed_simd(false);
        // One memory, which `Limits` is about.
        config.wasm_multi_memory(false);
        config.wasm_memory64(false);
        let engine = Engine::new(&config)?;

        let mut linker = Linker::new(&engine);
        linker.func_wrap("opentabletop", "call", call)?;
        linker.func_wrap("opentabletop", "take", take)?;
        linker.func_wrap("opentabletop", "fault", fault)?;

        let ticking = engine.clone();
        let ticker = thread::Builder::new()
            .name("wasm-ticker".into())
            .spawn(move || {
                loop {
                    while RUNNING.load(Ordering::SeqCst) == 0 {
                        thread::park();
                    }
                    thread::sleep(TICK);
                    ticking.increment_epoch();
                }
            })?;
        Ok(Runtime {
            engine,
            linker,
            ticker: ticker.thread().clone(),
        })
    }

    /// Keeps the ticker going until it's dropped.
    fn tick(&self) -> Ticking {
        if RUNNING.fetch_add(1, Ordering::SeqCst) == 0 {
            self.ticker.unpark();
        }
        Ticking
    }
}

struct Ticking;

impl Drop for Ticking {
    fn drop(&mut self) {
        RUNNING.fetch_sub(1, Ordering::SeqCst);
    }
}

/// A compiled module, ready to start in any room. Cheap to clone.
#[derive(Clone)]
pub struct Compiled(InstancePre<State>);

impl std::fmt::Debug for Compiled {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("Compiled(..)")
    }
}

impl Compiled {
    pub(crate) fn new(wasm: &[u8]) -> Result<Compiled, String> {
        let runtime = Runtime::get()?;
        wasmtime::Module::from_binary(&runtime.engine, wasm)
            .and_then(|module| runtime.linker.instantiate_pre(&module))
            .map(Compiled)
            .map_err(|e| describe(&e))
    }
}

/// What the host keeps for an instance.
struct State {
    shared: Rc<Shared>,
    /// Set once the instance has started: before that it can't call the host.
    memory: Option<Memory>,
    /// The answer to the last `call`, until it's taken.
    answer: String,
    /// What the module said was wrong with it.
    fault: Option<String>,
    most: Most,
}

/// Holds an instance to its memory limit.
struct Most {
    memory: usize,
}

impl ResourceLimiter for Most {
    fn memory_growing(
        &mut self,
        _current: usize,
        desired: usize,
        _maximum: Option<usize>,
    ) -> wasmtime::Result<bool> {
        // An error stops the module: one that carried on would only trap later,
        // for less obvious reasons.
        if desired > self.memory {
            bail!("out of memory");
        }
        Ok(true)
    }

    fn table_growing(
        &mut self,
        _current: usize,
        desired: usize,
        _maximum: Option<usize>,
    ) -> wasmtime::Result<bool> {
        Ok(desired <= MAX_TABLE)
    }

    fn instances(&self) -> usize {
        1
    }
    fn memories(&self) -> usize {
        1
    }
    fn tables(&self) -> usize {
        4
    }
}

/// The text at `at` in a module's memory.
fn text(memory: &[u8], at: u32, length: u32) -> wasmtime::Result<&str> {
    let bytes = memory
        .get(at as usize..)
        .and_then(|m| m.get(..length as usize))
        .ok_or_else(|| format_err!("a text outside the module's memory"))?;
    Ok(str::from_utf8(bytes)?)
}

/// The module's memory, and what the host keeps for it.
fn inside<'a>(
    caller: &'a mut Caller<'_, State>,
) -> wasmtime::Result<(&'a mut [u8], &'a mut State)> {
    let Some(memory) = caller.data().memory else {
        bail!("the host can't be called while the module starts");
    };
    Ok(memory.data_and_store_mut(caller))
}

fn call(
    mut caller: Caller<'_, State>,
    op: u32,
    op_length: u32,
    args: u32,
    args_length: u32,
) -> wasmtime::Result<u64> {
    let (memory, state) = inside(&mut caller)?;
    let op = text(memory, op, op_length)?;
    let args = serde_json::from_str(text(memory, args, args_length)?);
    let answer = args
        .map_err(|e| format!("{op}: {e}"))
        .and_then(|args| state.shared.op(op, args));
    let (answer, failed) = match answer {
        Ok(v) => (v.to_string(), 0),
        Err(message) => (message, FAILED),
    };
    let length = u32::try_from(answer.len())?;
    state.answer = answer;
    Ok(u64::from(length) | failed)
}

fn take(mut caller: Caller<'_, State>, to: u32) -> wasmtime::Result<()> {
    let (memory, state) = inside(&mut caller)?;
    let answer = std::mem::take(&mut state.answer);
    memory
        .get_mut(to as usize..)
        .and_then(|m| m.get_mut(..answer.len()))
        .ok_or_else(|| format_err!("an answer outside the module's memory"))?
        .copy_from_slice(answer.as_bytes());
    Ok(())
}

fn fault(mut caller: Caller<'_, State>, message: u32, length: u32) -> wasmtime::Result<()> {
    let (memory, state) = inside(&mut caller)?;
    state.fault = Some(text(memory, message, length)?.to_owned());
    Ok(())
}

/// What went wrong, and where in the module.
fn describe(e: &wasmtime::Error) -> String {
    let what = match e.downcast_ref::<Trap>() {
        Some(trap) => trap.to_string(),
        None => e.root_cause().to_string(),
    };
    match e.downcast_ref::<WasmBacktrace>() {
        Some(trace) => format!("{what}\n{trace}"),
        None => what,
    }
}

/// An instance, and what it exports.
struct Instance {
    store: Store<State>,
    memory: Memory,
    alloc: TypedFunc<u32, u32>,
    init: TypedFunc<(), u64>,
    run: TypedFunc<(u32, u32, u32, u32), u64>,
}

impl Instance {
    fn new(
        module: &InstancePre<State>,
        limits: Limits,
        shared: Rc<Shared>,
    ) -> wasmtime::Result<Self> {
        let state = State {
            shared,
            memory: None,
            answer: String::new(),
            fault: None,
            most: Most {
                memory: limits.memory,
            },
        };
        let mut store = Store::new(module.module().engine(), state);
        store.limiter(|state| &mut state.most);
        store.set_epoch_deadline(1);
        store.epoch_deadline_callback(|state| {
            Ok(match state.data().shared.late() {
                true => UpdateDeadline::Interrupt,
                false => UpdateDeadline::Continue(1),
            })
        });
        let instance = module.instantiate(&mut store)?;
        let Some(Extern::Memory(memory)) = instance.get_export(&mut store, "memory") else {
            bail!("the module exports no memory");
        };
        store.data_mut().memory = Some(memory);
        Ok(Instance {
            memory,
            alloc: instance.get_typed_func(&mut store, "ot_alloc")?,
            init: instance.get_typed_func(&mut store, "ot_init")?,
            run: instance.get_typed_func(&mut store, "ot_run")?,
            store,
        })
    }

    fn write(&mut self, text: &str) -> wasmtime::Result<(u32, u32)> {
        let length = u32::try_from(text.len())?;
        let at = self.alloc.call(&mut self.store, length)?;
        self.memory
            .write(&mut self.store, at as usize, text.as_bytes())?;
        Ok((at, length))
    }

    fn read(&self, packed: u64) -> wasmtime::Result<String> {
        let (at, length) = ((packed >> 32) as u32, packed as u32);
        text(self.memory.data(&self.store), at, length).map(str::to_owned)
    }

    fn init(&mut self) -> wasmtime::Result<String> {
        let init = self.init.call(&mut self.store, ())?;
        self.read(init)
    }

    fn run(&mut self, hook: &str, payload: &str) -> wasmtime::Result<String> {
        let (hook, hook_length) = self.write(hook)?;
        let (payload, payload_length) = self.write(payload)?;
        let args = (hook, hook_length, payload, payload_length);
        let out = self.run.call(&mut self.store, args)?;
        self.read(out)
    }

    /// Why a call into the module failed.
    fn why(&mut self, e: &wasmtime::Error) -> String {
        let said = self.store.data_mut().fault.take();
        said.unwrap_or_else(|| describe(e))
    }
}

/// One room's copy of a module.
pub(crate) struct Module {
    compiled: Compiled,
    limits: Limits,
    shared: Rc<Shared>,
    /// `None` after a trap, until it's needed again.
    instance: RefCell<Option<Instance>>,
}

impl Module {
    /// Starts an instance, and asks it what the pack is.
    pub fn start(
        compiled: Compiled,
        limits: Limits,
        shared: Rc<Shared>,
    ) -> Result<(Module, String), String> {
        let module = Module {
            compiled,
            limits,
            shared,
            instance: RefCell::new(None),
        };
        let init = module.timed(limits.load, Instance::init)?;
        Ok((module, init))
    }

    /// Runs `f` on the instance, stopping it once `budget` is spent.
    fn timed<R>(
        &self,
        budget: Duration,
        f: impl FnOnce(&mut Instance) -> wasmtime::Result<R>,
    ) -> Result<R, String> {
        let _ticking = Runtime::get()?.tick();
        self.shared.timed(budget, || {
            let kept = self.instance.take();
            let mut instance = match kept {
                Some(instance) => instance,
                None => Instance::new(&self.compiled.0, self.limits, self.shared.clone())
                    .map_err(|e| describe(&e))?,
            };
            let out = f(&mut instance).map_err(|e| instance.why(&e))?;
            // Only one that hasn't trapped is used again.
            self.instance.replace(Some(instance));
            Ok(out)
        })
    }
}

impl Guest for Module {
    fn run(&self, hook: &str, payload: &str, budget: Duration) -> Result<String, String> {
        self.timed(budget, |instance| instance.run(hook, payload))
    }
}
