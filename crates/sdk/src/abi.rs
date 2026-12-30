//! The pack's side of what `crates/script/src/wasm.rs` describes: text passed to
//! and from the host as addresses and lengths. All the SDK's `unsafe` is here,
//! and in `export_game!`, which only passes the host's calls on to it.

#![allow(unsafe_code)]

use std::cell::RefCell;
use std::sync::Once;

use crate::{Game, context};

/// Set in what `call` returns when the answer is an error message.
const FAILED: u64 = 1 << 32;

#[cfg(target_arch = "wasm32")]
#[link(wasm_import_module = "opentabletop")]
unsafe extern "C" {
    fn call(op: *const u8, op_length: usize, args: *const u8, args_length: usize) -> u64;
    fn take(to: *mut u8);
    fn fault(message: *const u8, length: usize);
}

/// Outside a room there's no table, so only what doesn't touch it can be tested.
#[cfg(not(target_arch = "wasm32"))]
mod outside {
    pub unsafe fn call(_: *const u8, _: usize, _: *const u8, _: usize) -> u64 {
        panic!("contexts only work in a pack that a room is running");
    }
    pub unsafe fn take(_: *mut u8) {}
    pub unsafe fn fault(_: *const u8, _: usize) {}
}
#[cfg(not(target_arch = "wasm32"))]
use outside::{call, fault, take};

/// Asks the host for something. Both sides are JSON; an error is the engine's message.
pub(crate) fn host(op: &str, args: &str) -> Result<String, String> {
    // SAFETY: the host only reads the two texts, which outlive the call.
    let answer = unsafe { call(op.as_ptr(), op.len(), args.as_ptr(), args.len()) };
    let length = answer as u32 as usize;
    let mut text = Vec::<u8>::with_capacity(length);
    // SAFETY: the host writes exactly the `length` bytes it said it would, and
    // there's room for them.
    unsafe {
        take(text.as_mut_ptr());
        text.set_len(length);
    }
    let text = String::from_utf8(text).expect("the host speaks UTF-8");
    match answer & FAILED {
        0 => Ok(text),
        _ => Err(text),
    }
}

thread_local! {
    /// What the last `init` or `run` answered: the host reads it before it calls again.
    static ANSWER: RefCell<String> = const { RefCell::new(String::new()) };
}

fn answer(text: String) -> u64 {
    let packed = (text.as_ptr() as u64) << 32 | text.len() as u64;
    ANSWER.set(text);
    packed
}

/// Has panics tell the host why before they trap. Any call can be a pack's first:
/// after a fault it starts afresh, and isn't asked again what it is.
fn report_panics() {
    static ONCE: Once = Once::new();
    ONCE.call_once(|| {
        std::panic::set_hook(Box::new(|info| {
            let message = info.to_string();
            // SAFETY: the host only reads the message, which outlives the call.
            unsafe { fault(message.as_ptr(), message.len()) }
        }));
    });
}

pub fn alloc(length: usize) -> *mut u8 {
    Box::into_raw(vec![0u8; length].into_boxed_slice()).cast()
}

pub fn init<G: Game>() -> u64 {
    report_panics();
    answer(context::init::<G>())
}

/// # Safety
///
/// `hook` and `payload` are texts the host wrote in room it got from [`alloc`],
/// for exactly as many bytes, and doesn't use again.
pub unsafe fn run<G: Game>(hook: (*mut u8, usize), payload: (*mut u8, usize)) -> u64 {
    report_panics();
    // SAFETY: as above, this is a box that `alloc` made and gave up.
    let own =
        |(at, length)| unsafe { Box::from_raw(std::ptr::slice_from_raw_parts_mut(at, length)) };
    let text = |bytes: Box<[u8]>| String::from_utf8(bytes.into()).expect("the host speaks UTF-8");
    let (hook, payload) = (text(own(hook)), text(own(payload)));
    answer(context::run::<G>(&hook, &payload))
}

/// Uses all of a pack where it isn't exported, so that the compiler can tell
/// what in it is never used.
#[cfg(not(target_arch = "wasm32"))]
pub fn check<G: Game>() -> u64 {
    init::<G>();
    answer(context::run::<G>("", ""))
}
