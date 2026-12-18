//! Keeps the SDK's copy of the protocol, `sdk/client/protocol.ts`, the same as
//! the Rust types. After changing a message, write it again with
//!
//! ```sh
//! UPDATE_TYPES=1 cargo test -p opentabletop-protocol --test typescript
//! ```

use opentabletop_protocol::{
    ClientMessage, JoinRefused, JoinRoom, Joined, NewRoom, PackInfo, RoomInfo, ServerMessage, close,
};
use std::any::TypeId;
use std::collections::{BTreeMap, HashSet};
use std::fmt::Write;
use std::path::Path;
use ts_rs::{Config, TS, TypeVisitor};

/// Every type that a message can contain, by name.
#[derive(Default)]
struct Types {
    seen: HashSet<TypeId>,
    declarations: BTreeMap<String, String>,
}

impl TypeVisitor for Types {
    fn visit<T: TS + 'static + ?Sized>(&mut self) {
        if !self.seen.insert(TypeId::of::<T>()) {
            return;
        }
        // Only derived types have a declaration; the rest are built in, or the SDK's.
        if T::output_path().is_some() {
            let config = Config::default();
            let mut text = T::docs().unwrap_or_default();
            let _ = writeln!(text, "export {}", T::decl(&config));
            self.declarations.insert(T::ident(&config), text);
        }
        T::visit_dependencies(self);
    }
}

fn typescript() -> String {
    let mut types = Types::default();
    types.visit::<PackInfo>();
    types.visit::<NewRoom>();
    types.visit::<RoomInfo>();
    types.visit::<JoinRoom>();
    types.visit::<Joined>();
    types.visit::<JoinRefused>();
    types.visit::<ClientMessage>();
    types.visit::<ServerMessage>();

    let mut text = String::from(
        "// Made from the Rust types in crates/protocol and crates/engine. Don't edit this by hand:\n\
         //   UPDATE_TYPES=1 cargo test -p opentabletop-protocol --test typescript\n\n\
         import type {\n  Asset,\n  GameRecord,\n  GameResult,\n  Location,\n  Manifest,\n  OptionDef,\n  \
         OptionValue,\n  Panel,\n  SeatDef,\n} from \"../src/index.ts\";\n\n\
         /**\n * A pose on the table: where an object's middle is, in cm, then its rotation\n * \
         as a quaternion `x, y, z, w`. A d6 with no rotation shows 1 up (+Y), 2 on\n * +X and \
         3 on +Z; opposite faces add up to 7.\n */\nexport type Pose = [number, number, number, \
         number, number, number, number];\n\n",
    );
    for declaration in types.declarations.values() {
        text.push_str(declaration);
        text.push('\n');
    }
    text.push_str("/** WebSocket close codes */\nexport const CLOSE = {\n");
    for (name, code) in [
        ("left", close::LEFT),
        ("shutdown", close::SHUTDOWN),
        ("abuse", close::ABUSE),
        ("failed", close::FAILED),
        ("replaced", close::REPLACED),
        ("noEntry", close::NO_ENTRY),
        ("tooSlow", close::TOO_SLOW),
        ("closed", close::CLOSED),
    ] {
        let _ = writeln!(text, "  {name}: {code},");
    }
    text.push_str("} as const;\n");
    text
}

#[test]
fn the_sdk_has_the_same_types() {
    let file = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../sdk/client/protocol.ts");
    let expected = typescript();
    if std::env::var_os("UPDATE_TYPES").is_some() {
        std::fs::create_dir_all(file.parent().unwrap()).unwrap();
        std::fs::write(&file, &expected).unwrap();
    }
    let found = std::fs::read_to_string(&file).unwrap_or_default();
    assert!(
        found.replace("\r\n", "\n") == expected,
        "sdk/client/protocol.ts is out of date. Write it again with:\n  \
         UPDATE_TYPES=1 cargo test -p opentabletop-protocol --test typescript"
    );
}
