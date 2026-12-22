//! The OpenTabletop engine: a table of objects in zones, a pack's rules hooks
//! run as transactions, and the engine's own rules around them (what can be
//! picked up, who sees which faces, take-backs, dice in flight, timers, matches).
//!
//! Pure and synchronous: no I/O, no clock, no physics. The server drives a
//! [`Room`] with players' actions, dice landings and the time; the script host
//! implements [`Rules`] for packs written against the TypeScript SDK in `sdk/`,
//! whose types these mirror.

mod aliases;
pub mod location;
pub mod manifest;
pub mod rng;
pub mod room;
pub mod rules;
pub mod table;
pub mod ui;

pub use location::{Cell, Location, ObjectId};
pub use manifest::{Manifest, ManifestError};
pub use rng::{Rng, Seed};
pub use room::{ClientObject, Error, Room, RoomConfig, Verdict};
pub use rules::{
    Action, Draft, Face, GameRecord, GameResult, HandleCtx, HookCtx, HookError, Info, Intent,
    LogEntry, Next, Rules, SetupCtx, ViewCtx,
};
pub use table::{
    Filter, ObjectView, OwnedView, SpawnOptions, Table, TableError, TableView, Throw, Viewer,
};
pub use ui::Panel;
