//! What the host refuses a pack: running forever, eating memory, randomness and
//! time from outside, and changing the game from a hook that only describes it.
//! And what it reports: a pack's errors with their stack, and its rejections.

use std::time::{Duration, Instant};

use opentabletop_engine::{Action, Error, Room, RoomConfig, Rules, Verdict};
use opentabletop_script::{Limits, LoadError, Pack};

const MANIFEST: &str = r##"{
  "id": "org.tabletop.limits", "name": "Limits", "version": "0.0.0", "sdk": 0,
  "seats": [{"id": "a", "name": "A", "color": "#f00", "side": 0}],
  "assets": {},
  "prototypes": {"token": {"appearance": {"shape": "token", "diameter": 2, "height": 0.5}}},
  "zones": {"table": {"kind": "area", "at": [0, 0], "size": [20, 10]}},
  "objects": [{"proto": "token", "at": {"zone": "table"}}]
}"##;

/// A pack as the bundler would write it, with these rules.
fn source(rules: &str) -> String {
    format!("var pack = {{ default: {{ manifest: {MANIFEST}, rules: {rules} }} }};")
}

fn limits() -> Limits {
    Limits {
        memory: 16 << 20,
        load: Duration::from_millis(500),
        hook: Duration::from_millis(100),
        view: Duration::from_millis(100),
    }
}

fn room(rules: &str) -> Result<Room, Error> {
    let pack = Pack::load(&source(rules), limits()).unwrap();
    let rules = pack.rules.map(|r| Box::new(r) as Box<dyn Rules>);
    Room::new(pack.manifest, rules, RoomConfig::default())
}

fn press(room: &mut Room) -> Result<Verdict, Error> {
    room.act(
        "a",
        Action::Button {
            button: "go".into(),
        },
    )
}

/// Rules whose `handle` runs `body`, with a "go" button to press.
fn handling(body: &str) -> String {
    format!(
        r#"{{
          setup: () => ({{ n: 0 }}),
          handle(intent, ctx) {{ {body} }},
          ui: () => [{{ id: "p", place: "bottom", body: [{{ kind: "button", id: "go", label: "Go" }}] }}],
        }}"#
    )
}

fn hook_error(e: Error) -> String {
    match e {
        Error::Hook { message, .. } => message,
        e => panic!("not a hook error: {e}"),
    }
}

#[test]
fn a_hook_that_runs_forever_is_stopped_and_rolled_back() {
    let mut room = room(&handling("ctx.state.n = 1; for (;;) {}")).unwrap();
    let t = Instant::now();
    let message = hook_error(press(&mut room).unwrap_err());
    assert!(message.contains("took longer than 100 ms"), "{message}");
    assert!(t.elapsed() < Duration::from_secs(2));
    assert_eq!(room.state()["n"], 0, "rolled back");
    // The runtime still works afterwards.
    let mut room2 = room;
    assert!(hook_error(press(&mut room2).unwrap_err()).contains("took longer"));
}

#[test]
fn a_view_hook_that_runs_forever_is_stopped() {
    let room = room("{ setup: () => ({}), status() { for (;;) {} } }").unwrap();
    let message = hook_error(room.status(Some("a")).unwrap_err());
    assert!(message.contains("took longer"), "{message}");
}

#[test]
fn loading_a_pack_that_never_finishes_fails() {
    let js = format!("for (;;) {{}}\n{}", source("{ setup: () => ({}) }"));
    let Err(LoadError::Script(message)) = Pack::load(&js, limits()) else {
        panic!("loaded")
    };
    assert!(message.contains("took longer"), "{message}");
}

#[test]
fn a_hook_that_eats_memory_fails_and_the_room_carries_on() {
    let mut room = room_of(
        r#"{
          setup: () => ({ n: 0 }),
          handle(intent, ctx) {
            ctx.state.n++;
            if (intent.button === "eat") { const a = []; for (;;) a.push(new Array(1e5).fill(1)); }
          },
          ui: () => [{ id: "p", place: "bottom", body: [
            { kind: "button", id: "eat", label: "Eat" }, { kind: "button", id: "go", label: "Go" },
          ] }],
        }"#,
    );
    let eat = room.act(
        "a",
        Action::Button {
            button: "eat".into(),
        },
    );
    let message = hook_error(eat.unwrap_err());
    assert!(message.contains("out of memory"), "{message}");
    assert_eq!(room.state()["n"], 0);
    // The garbage is collectable: the next press works.
    assert_eq!(press(&mut room).unwrap(), Verdict::Accepted);
    assert_eq!(room.state()["n"], 1);
}

#[test]
fn randomness_and_time_only_come_from_the_context() {
    for (body, hint) in [
        ("Math.random()", "use ctx.random"),
        ("Date.now()", "use ctx.now"),
        ("new Date()", "use ctx.now"),
        ("Date()", "use ctx.now"),
    ] {
        let mut room = room(&handling(body)).unwrap();
        let message = hook_error(press(&mut room).unwrap_err());
        assert!(message.contains(hint), "{body}: {message}");
    }
    // A date from a known time is fine.
    let mut room = room(&handling("ctx.state.y = new Date(0).getUTCFullYear();")).unwrap();
    assert_eq!(press(&mut room).unwrap(), Verdict::Accepted);
    assert_eq!(room.state()["y"], 1970);
}

#[test]
fn hooks_that_describe_the_game_cannot_change_it() {
    let room = room(
        r#"{ setup: () => ({}), status(seat, ctx) {
            ctx.table.move(ctx.table.objects()[0].id, { zone: "table" }); return "moved";
        } }"#,
    )
    .unwrap();
    let message = hook_error(room.status(Some("a")).unwrap_err());
    assert!(message.contains("not a function"), "{message}");

    // Nor by calling the host behind the context's back: it is gone.
    let room = room_of("{ setup: () => ({}), status: () => typeof __host }");
    assert_eq!(room.status(Some("a")).unwrap(), "undefined");
}

fn room_of(rules: &str) -> Room {
    room(rules).unwrap()
}

#[test]
fn setup_cannot_end_the_game_or_log() {
    // The SDK's setup context has no `end`; a pack can't reach one either.
    let room = room("{ setup(ctx) { ctx.end({ winners: [], reason: 'x' }); return {}; } }");
    let message = hook_error(room.err().unwrap());
    assert!(message.contains("not a function"), "{message}");
}

#[test]
fn errors_say_where_and_rejections_are_verdicts() {
    let mut room = room(&handling(
        "if (intent.kind === 'button') return ctx.reject('Not now.'); null.x;",
    ))
    .unwrap();
    assert_eq!(
        press(&mut room).unwrap(),
        Verdict::Rejected("Not now.".into())
    );

    let mut room = room_of(&handling("function deep() { null.x; } deep();"));
    let message = hook_error(press(&mut room).unwrap_err());
    assert!(message.starts_with("TypeError"), "{message}");
    assert!(message.contains("at deep (pack.js:"), "{message}");

    // An engine error inside a hook is the pack's bug, with the engine's message.
    let mut room = room_of(&handling("ctx.table.move('o99', { zone: 'table' });"));
    let message = hook_error(press(&mut room).unwrap_err());
    assert!(message.contains("o99"), "{message}");

    // A bad argument is reported, not a crash.
    let mut room = room_of(&handling("ctx.table.move(undefined, { zone: 'table' });"));
    let message = hook_error(press(&mut room).unwrap_err());
    assert!(message.contains("move:"), "{message}");
}

#[test]
fn a_pack_without_rules_is_a_sandbox() {
    let js = format!("var pack = {{ default: {{ manifest: {MANIFEST} }} }};");
    let pack = Pack::load(&js, limits()).unwrap();
    assert!(pack.rules.is_none());
    assert_eq!(pack.manifest.id, "org.tabletop.limits");
}

#[test]
fn a_script_that_isnt_a_pack_is_refused() {
    for js in [
        "var x = 1;",
        "var pack = { default: {} };",
        "syntax error here(",
    ] {
        assert!(Pack::load(js, limits()).is_err(), "{js}");
    }
    let bad = "var pack = { default: { manifest: {} } };";
    assert!(matches!(
        Pack::load(bad, limits()),
        Err(LoadError::Manifest(_))
    ));
}
