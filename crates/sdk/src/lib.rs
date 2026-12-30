//! For writing a pack's rules in Rust instead of TypeScript. A pack is a
//! `cdylib` compiled for `wasm32-unknown-unknown`, with a type that implements
//! [`Game`] and is named in [`export_game!`].
//!
//! The hooks and their contexts are those of the TypeScript SDK; see
//! `sdk/src/rules.ts` for what each is for. What differs:
//!
//! - **A refusal is a value.** `return ctx.reject("...")` gives `handle` its
//!   `Err`; from inside a helper, pass it on with `?`.
//! - **A fault is a panic.** So is any mistake the engine objects to, such as
//!   moving an object that isn't there: the player's action is undone, and the
//!   message says where in the pack it happened.
//! - **Names are enums.** A pack lists its seats, zones, prototypes and looks (the
//!   states of its prototypes) as enums that derive [`Name`], and says what each is
//!   as a [`Part`]; the SDK writes that part of the manifest. Contexts take and give only
//!   those, so a name that doesn't exist, or a grid's where an area's belongs,
//!   doesn't compile. Nor does a pack that says nothing about one of its names.
//! - Everything else in the manifest is JSON, and is checked when the pack is loaded.
//! - A hidden object has no `proto`, in `handle` too as far as the types know,
//!   although there it always has one.
//!
//! Hooks must be deterministic. There is no clock, no files and no network to
//! use, and randomness comes from `ctx.random`. Nothing may be kept between hooks
//! but the state: each room has its own copy of the pack, which starts afresh
//! after a fault.
//!
//! To test a pack's rules, see `crates/testing`.
//!
//! This is an experiment, with what the games written with it need and little more.
//! Missing:
//!
//! - on the table: rolling and flipping objects, and changing an object's owner or
//!   value;
//! - on a grid: everything in a cell (there's only the top one);
//! - in `setup` and `handle`: reading back `active` and `result`;
//! - take-backs and `ctx.debug`;
//! - packs without rules.
//!
//! ```
//! use opentabletop_sdk::{
//!     Game, Location, Name, NoNames, Part, SetupCtx, SpawnOptions, Value, json,
//! };
//!
//! #[derive(Clone, Copy, PartialEq, Eq, Name)]
//! enum Seat { Red, Yellow }
//!
//! impl Part for Seat {
//!     fn describe(self) -> Value {
//!         match self {
//!             Seat::Red => json!({ "name": "Red", "color": "#d23a32", "side": 0 }),
//!             Seat::Yellow => json!({ "name": "Yellow", "color": "#e8b923", "side": 180 }),
//!         }
//!     }
//! }
//!
//! #[derive(Clone, Copy, PartialEq, Eq, Name)]
//! enum Area { Supply }
//!
//! impl Part for Area {
//!     fn describe(self) -> Value {
//!         json!({ "at": [0, 30], "size": [20, 10] })
//!     }
//! }
//!
//! #[derive(Clone, Copy, PartialEq, Eq, Name)]
//! enum Proto { #[name("{0}-disc")] Disc(Seat) }
//! #[derive(Clone, Copy, PartialEq, Eq, Name)]
//! enum Look { Plain, Won }
//!
//! impl Part for Proto {
//!     fn describe(self) -> Value {
//!         json!({
//!             "appearance": { "shape": "token", "diameter": 4, "height": 1 },
//!             "states": { (Look::Plain.id()): {}, (Look::Won.id()): { "color": "#fff" } },
//!         })
//!     }
//! }
//!
//! struct Pack;
//!
//! impl Game for Pack {
//!     type Seat = Seat;
//!     type Grid = NoNames;
//!     type Area = Area;
//!     type Pile = NoNames;
//!     type Hand = NoNames;
//!     type Proto = Proto;
//!     type Look = Look;
//!     type Options = Value;
//!     type State = Value;
//!     const COMPUTERS: bool = false;
//!
//!     fn manifest() -> Value {
//!         json!({ "id": "org.example.pack", "name": "Pack", "version": "0.1.0", "sdk": 0, "assets": {} })
//!     }
//!
//!     fn setup(ctx: &SetupCtx<Self>) -> Value {
//!         let options = SpawnOptions { owner: Some(Seat::Red), ..Default::default() };
//!         ctx.table.spawn(Proto::Disc(Seat::Red), Location::area(Area::Supply), &options);
//!         ctx.set_active(&[Seat::Red]);
//!         json!({})
//!     }
//! }
//! ```

#[doc(hidden)]
pub mod abi;
mod context;
mod names;
mod types;
mod ui;

// The derive's code names the SDK from outside, here too.
extern crate self as opentabletop_sdk;

use serde::Serialize;
use serde::de::DeserializeOwned;

pub use context::{
    BotCtx, Grid, HandleCtx, Info, Match, Random, SeenTable, SetupCtx, Table, ViewCtx,
};
pub use names::{Name, NoNames, Part};
pub use opentabletop_engine::{Cell, Face, Next, ObjectId};
pub use opentabletop_sdk_derive::Name;
pub use serde_json::{Value, json};
pub use types::{Action, Filter, GameRecord, GameResult, Intent, Location, Object, SpawnOptions};
pub use ui::{
    ButtonIcon, ButtonOptions, Panel, PanelPlace, TableCell, Tone, UiNode, button, button_with,
    primary_button, row, text, text_in,
};

#[doc(hidden)]
pub use names::{Texts, read_name};
#[doc(hidden)]
pub use serde;

/// Why an action is refused; made by [`HandleCtx::reject`].
#[derive(Debug)]
pub struct Rejection(pub(crate) String);

/// A pack: its manifest and its rules. Its hooks are functions and not methods,
/// since there is nothing to keep but the state.
pub trait Game: Sized {
    type Seat: Part;
    // The zones, by kind.
    type Grid: Part;
    type Area: Part;
    type Pile: Part;
    type Hand: Part;
    type Proto: Part;
    /// The states of the prototypes, all of them together.
    type Look: Name;

    /// The options in the manifest, as a struct with a field for each; if there are
    /// none, [`Value`] will do. An option's choices can be a [`Name`]'s `ALL`.
    type Options: DeserializeOwned;

    /// What the rules keep between hooks: something that is an object in JSON.
    type State: Serialize + DeserializeOwned;

    /// Whether the computer can play: whether there is a [`Game::bot`].
    const COMPUTERS: bool;

    /// The plain-data half of the pack, as `sdk/src/manifest.ts` describes it, but
    /// for the seats, zones and prototypes, which describe themselves.
    fn manifest() -> Value;

    /// Lays out the table and returns the first state. Runs at the start of every game.
    fn setup(ctx: &SetupCtx<Self>) -> Self::State;

    /// Every intent goes through here.
    fn handle(_intent: &Intent<Self>, _ctx: &mut HandleCtx<Self>) -> Result<(), Rejection> {
        Ok(())
    }

    /// Where `seat` could put `object`, which it just picked up.
    fn hints(_seat: Self::Seat, _object: ObjectId, _ctx: &ViewCtx<Self>) -> Vec<Location<Self>> {
        Vec::new()
    }

    /// One line for the top of the screen. `None` is a spectator.
    fn status(_seat: Option<Self::Seat>, _ctx: &ViewCtx<Self>) -> String {
        String::new()
    }

    /// The panels `seat` sees. `None` is a spectator.
    fn ui(_seat: Option<Self::Seat>, _ctx: &ViewCtx<Self>) -> Vec<Panel> {
        Vec::new()
    }

    /// What a computer player in `seat` does next, or `None` to wait.
    fn bot(_seat: Self::Seat, _ctx: &BotCtx<Self>) -> Option<Action<Self>> {
        None
    }
}

/// Makes a type that implements [`Game`] the pack this crate is.
#[macro_export]
macro_rules! export_game {
    ($game:ty) => {
        #[cfg(target_arch = "wasm32")]
        const _: () = {
            #[unsafe(no_mangle)]
            extern "C" fn ot_alloc(length: usize) -> *mut u8 {
                $crate::abi::alloc(length)
            }
            #[unsafe(no_mangle)]
            extern "C" fn ot_init() -> u64 {
                $crate::abi::init::<$game>()
            }
            #[unsafe(no_mangle)]
            unsafe extern "C" fn ot_run(
                hook: *mut u8,
                hook_length: usize,
                payload: *mut u8,
                payload_length: usize,
            ) -> u64 {
                unsafe { $crate::abi::run::<$game>((hook, hook_length), (payload, payload_length)) }
            }
        };
        // Elsewhere there's nobody to call it, but it's still checked, and used.
        #[cfg(not(target_arch = "wasm32"))]
        const _: fn() -> u64 = $crate::abi::check::<$game>;
    };
}
