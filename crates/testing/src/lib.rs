//! For testing the rules of a pack written in Rust, from its `tests` folder. The
//! pack is compiled to WebAssembly and plays on the real engine, within the limits
//! a server has: what's tested is what players get.
//!
//! ```ignore
//! static PACK: LazyLock<Program> = LazyLock::new(|| this_pack!());
//!
//! #[test]
//! fn red_goes_first() {
//!     let mut h = Harness::new(&PACK, RoomConfig::default());
//!     let disc = h.top("yellow-discs").unwrap().id;
//!     let refused = h.move_to("yellow", disc, Location::cell("frame", 3, 5));
//!     assert_eq!(refused.unwrap_err(), "It isn't your turn.");
//! }
//! ```

use std::path::Path;
use std::process::Command;

pub use opentabletop_engine::ui::{Panel, PanelPlace};
pub use opentabletop_engine::{
    Action, Cell, Filter, Location, ObjectId, ObjectView, Rng, Room, RoomConfig, Seed, SpawnOptions,
};
pub use opentabletop_script::Program;
pub use serde_json::{Value, json};

use opentabletop_engine::rng::Stream;
use opentabletop_engine::{Rules, ui};
use opentabletop_script::Limits;

/// Compiles the pack whose test this is in. It takes a while: once is enough for
/// all the tests in a file.
#[macro_export]
macro_rules! this_pack {
    () => {
        $crate::compile(
            env!("CARGO_MANIFEST_DIR"),
            env!("CARGO_PKG_NAME"),
            env!("CARGO_TARGET_TMPDIR"),
        )
    };
}

#[doc(hidden)]
pub fn compile(folder: &str, name: &str, target: &str) -> Program {
    // Not in the folder the tests were built in: another cargo may be using that.
    let target = Path::new(target).join("wasm");
    let out = Command::new(env!("CARGO"))
        .current_dir(folder)
        .args(["build", "--release", "--locked"])
        .args(["--target", "wasm32-unknown-unknown", "--target-dir"])
        .arg(&target)
        .output()
        .unwrap();
    let said = String::from_utf8_lossy(&out.stderr);
    assert!(out.status.success(), "{said}");
    let module = format!("{}.wasm", name.replace('-', "_"));
    let module = target.join("wasm32-unknown-unknown/release").join(module);
    Program::compile(&std::fs::read(module).unwrap()).unwrap()
}

/// Random numbers for the test itself, which aren't the ones the room uses.
pub fn random(seed: u32) -> Rng {
    Rng::new(&Seed::for_tests(1000 + seed), Stream::Game)
}

/// A room with a game in it. When the rules fail, rather than refuse something,
/// so does the test.
pub struct Harness {
    /// For what isn't below, and for setting up a position with [`Room::edit`].
    pub room: Room,
}

impl Harness {
    pub fn new(pack: &Program, config: RoomConfig) -> Harness {
        let pack = pack.start(Limits::default()).unwrap();
        let rules = pack.rules.map(|r| Box::new(r) as Box<dyn Rules>);
        let room = Room::new(pack.manifest, rules, config).unwrap();
        Harness { room }
    }

    /// Does something as `seat`. If it's refused, the error is what the player is told.
    pub fn act(&mut self, seat: &str, action: Action) -> Result<(), String> {
        let verdict = self.room.act(seat, action).unwrap();
        verdict.reason().map_or(Ok(()), |why| Err(why.into()))
    }

    pub fn move_to(&mut self, seat: &str, object: ObjectId, to: Location) -> Result<(), String> {
        self.act(seat, Action::Move { object, to })
    }

    pub fn press(&mut self, seat: &str, button: &str) -> Result<(), String> {
        let button = button.into();
        self.act(seat, Action::Button { button })
    }

    /// Lets time pass; timers that run out on the way do.
    pub fn wait(&mut self, ms: u64) {
        self.room.advance_to(self.room.now() + ms).unwrap();
    }

    /// What's in a pile, hand or area, from the bottom or the first.
    pub fn objects(&self, zone: &str) -> Vec<ObjectView> {
        self.room.table().pile(zone).unwrap()
    }

    /// The top of a pile, or the last in a hand or area.
    pub fn top(&self, zone: &str) -> Option<ObjectView> {
        self.objects(zone).pop()
    }

    pub fn state(&self) -> &Value {
        self.room.state()
    }

    /// `None` until the game is over, and empty for a draw.
    pub fn winners(&self) -> Option<&[String]> {
        self.room.result().map(|r| &r.winners[..])
    }

    pub fn hints(&self, seat: &str, object: ObjectId) -> Vec<Location> {
        self.room.hints(seat, object).unwrap()
    }

    pub fn status(&self, seat: &str) -> String {
        self.room.status(Some(seat)).unwrap()
    }

    pub fn ui(&self, seat: &str) -> Vec<Panel> {
        self.room.ui(Some(seat)).unwrap()
    }

    /// The buttons `seat` can press.
    pub fn buttons(&self, seat: &str) -> Vec<String> {
        let panels = self.ui(seat);
        let buttons = ui::buttons_in(&panels).into_iter().filter(|b| !b.disabled);
        buttons.map(|b| b.id.into()).collect()
    }

    /// What a computer player in `seat` would do.
    pub fn bot(&mut self, seat: &str) -> Option<Action> {
        self.room.bot(seat).unwrap()
    }
}
