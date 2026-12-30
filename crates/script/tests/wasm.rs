//! Packs compiled to WebAssembly: the same limits as a script's (see
//! `limits.rs`), nothing from outside but the host function, and the same games.

mod common;

use std::collections::BTreeMap;
use std::ops::Range;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};

use opentabletop_engine::{
    Action, Error, Filter, Location, ObjectId, Rng, Room, RoomConfig, Rules, Seed, Table, Verdict,
    rng::Stream, ui::buttons_in,
};
use opentabletop_script::{Limits, LoadError, Program};
use serde_json::{Map, Value, json};

fn limits() -> Limits {
    Limits {
        memory: 16 << 20,
        load: Duration::from_millis(500),
        hook: Duration::from_millis(100),
        view: Duration::from_millis(80),
        bot: Duration::from_millis(50),
    }
}

fn start(program: &Program, limits: Limits, seed: u32, options: Value) -> Result<Room, Error> {
    let pack = program.start(limits).unwrap();
    let rules = pack.rules.map(|r| Box::new(r) as Box<dyn Rules>);
    let config = RoomConfig {
        seed: Seed::for_tests(seed),
        options: options.as_object().unwrap().clone(),
        ..RoomConfig::default()
    };
    Room::new(pack.manifest, rules, config)
}

fn message<T: std::fmt::Debug>(out: Result<T, Error>) -> String {
    match out.unwrap_err() {
        Error::Hook { message, .. } => message,
        e => panic!("not a hook error: {e}"),
    }
}

// ---------------------------------------------------------------- packs made with the SDK

static MISBEHAVING: LazyLock<Program> =
    LazyLock::new(|| Program::compile(common::misbehaving()).unwrap());

fn misbehaving(options: Value) -> Room {
    start(&MISBEHAVING, limits(), 1, options).unwrap()
}

fn press(room: &mut Room, button: &str) -> Result<Verdict, Error> {
    let button = button.into();
    room.act("a", Action::Button { button })
}

/// All that the players can tell of the game.
fn seen(room: &Room) -> Value {
    json!([
        room.state(),
        room.view(Some("a")),
        room.log_for(Some("a")),
        room.active()
    ])
}

#[test]
fn whatever_goes_wrong_in_a_hook_is_undone_and_the_room_carries_on() {
    let mut room = misbehaving(json!({}));
    let mut n = 0;
    for (button, says) in [
        ("spin", "took longer than 100 ms"),
        ("eat", "out of memory"),
        ("recurse", ""),
        ("panic", "it broke at"),
        ("stranger", "o99"),
        ("clock", "time not implemented"),
        ("thread", "failed to spawn thread"),
    ] {
        let before = seen(&room);
        let t = Instant::now();
        let message = message(press(&mut room, button));
        assert!(message.contains(says), "{button}: {message}");
        assert!(t.elapsed() < Duration::from_secs(1), "{button}");
        assert_eq!(seen(&room), before, "{button} is undone");

        assert_eq!(press(&mut room, "count").unwrap(), Verdict::Accepted);
        n += 1;
        assert_eq!(room.state()["n"], n, "after {button}");
    }
}

#[test]
fn a_panic_says_where_in_the_pack_it_happened() {
    let mut room = misbehaving(json!({}));
    for button in ["panic", "stranger"] {
        let message = message(press(&mut room, button));
        assert!(message.contains("misbehaving.rs:"), "{message}");
    }
}

#[test]
fn a_refusal_is_a_verdict_and_undoes_everything() {
    let mut room = misbehaving(json!({}));
    let before = seen(&room);
    let refused = Verdict::Rejected("Not now.".into());
    assert_eq!(press(&mut room, "refuse").unwrap(), refused);
    assert_eq!(seen(&room), before);
}

#[test]
fn hooks_that_describe_the_game_are_stopped_too() {
    let room = misbehaving(json!({ "status": "spin" }));
    let late = message(room.status(Some("a")));
    assert!(late.contains("took longer than 80 ms"), "{late}");
    let room = misbehaving(json!({ "status": "panic" }));
    let panicked = message(room.status(Some("a")));
    assert!(panicked.contains("no status"), "{panicked}");
}

#[test]
fn a_computer_player_is_stopped_and_draws_its_own_numbers() {
    let mut room = misbehaving(json!({ "bot": "spin" }));
    let t = Instant::now();
    let late = message(room.bot("a"));
    assert!(late.contains("took longer than 50 ms"), "{late}");
    assert!(t.elapsed() < Duration::from_millis(500));
    assert_eq!(
        misbehaving(json!({ "bot": "wait" })).bot("a").unwrap(),
        None
    );

    // Drawing numbers leaves the game's own as they were.
    let (mut asked, mut left) = (misbehaving(json!({})), misbehaving(json!({})));
    let first = asked.bot("a").unwrap();
    assert!(first.is_some());
    assert_ne!(first, asked.bot("a").unwrap(), "its numbers go on");
    for room in [&mut asked, &mut left] {
        assert_eq!(press(room, "draw").unwrap(), Verdict::Accepted);
    }
    assert_eq!(asked.state(), left.state());
}

#[test]
fn random_numbers_are_drawn_as_the_other_sdk_draws_them() {
    // The engine's own `shuffle` and `pick` are checked against the harness's.
    let mut room = start(&MISBEHAVING, limits(), 7, json!({})).unwrap();
    press(&mut room, "draw").unwrap();
    let mut rng = Rng::new(&Seed::for_tests(7), Stream::Game);
    let ten: Vec<i64> = (0..10).collect();
    let mut drawn = rng.shuffle(&ten);
    drawn.push(*rng.pick(&ten));
    assert_eq!(room.state()["drawn"], json!(drawn));
}

#[test]
fn rooms_share_nothing() {
    // Each has a memory of its own, even for what a pack mustn't keep there.
    let (mut one, mut other) = (misbehaving(json!({})), misbehaving(json!({})));
    for n in 1..=3 {
        press(&mut one, "remember").unwrap();
        assert_eq!(one.state()["n"], n);
    }
    press(&mut other, "remember").unwrap();
    assert_eq!(other.state()["n"], 1);
}

#[test]
fn a_compiled_pack_starts_in_any_thread() {
    let program = MISBEHAVING.clone();
    let rooms: Vec<_> = (0..4)
        .map(|_| {
            let program = program.clone();
            std::thread::spawn(move || {
                let mut room = start(&program, limits(), 1, json!({})).unwrap();
                press(&mut room, "count").unwrap();
                room.state()["n"].clone()
            })
        })
        .collect();
    for room in rooms {
        assert_eq!(room.join().unwrap(), 1);
    }
}

// ---------------------------------------------------------------- modules nobody's SDK made

const INIT: &str = r##"{"hooks":{"rules":true,"handle":true,"hints":true,"status":true,"ui":true,"bot":true},"manifest":{
  "id": "org.tabletop.hostile", "name": "Hostile", "version": "0.0.0", "sdk": 0,
  "seats": [{"id": "a", "name": "A", "color": "#f00", "side": 0}],
  "assets": {}, "prototypes": {}, "zones": {}}}"##;

/// A module that starts well, and answers every hook with `run`, an expression
/// for a text (`address << 32 | length`). `more` goes beside its functions.
fn hostile(more: &str, run: &str) -> String {
    let quoted = |text: &str| {
        text.replace('\\', "\\\\")
            .replace('"', "\\\"")
            .replace('\n', " ")
    };
    let ok = r#"{"ok":{}}"#;
    format!(
        r#"(module
          (import "opentabletop" "call" (func $call (param i32 i32 i32 i32) (result i64)))
          (import "opentabletop" "take" (func $take (param i32)))
          (import "opentabletop" "fault" (func $fault (param i32 i32)))
          (memory (export "memory") 2)
          (data (i32.const 0) "{init}")
          (data (i32.const 4096) "{ok}")
          (global $ok i64 (i64.const {ok_at}))
          {more}
          (func (export "ot_alloc") (param i32) (result i32) (i32.const 65536))
          (func (export "ot_init") (result i64) (i64.const {length}))
          (func (export "ot_run") (param i32 i32 i32 i32) (result i64) {run}))"#,
        init = quoted(INIT),
        ok = quoted(ok),
        ok_at = 4096u64 << 32 | ok.len() as u64,
        length = INIT.len(),
    )
}

fn compile(wat: &str) -> Result<Program, LoadError> {
    Program::compile(&wat::parse_str(wat).unwrap())
}

/// Why a module's `setup` fails.
fn setup_fails(wat: &str) -> String {
    let started = start(&compile(wat).unwrap(), limits(), 1, json!({}));
    message(started.map(|_| ()))
}

fn load_fails(wat: &str) -> String {
    match compile(wat).and_then(|p| p.start(limits())) {
        Err(LoadError::Script(message)) => message,
        Err(e) => panic!("{e}"),
        Ok(_) => panic!("loaded"),
    }
}

#[test]
fn a_module_can_import_the_host_function_and_nothing_else() {
    start(
        &compile(&hostile("", "global.get $ok")).unwrap(),
        limits(),
        1,
        json!({}),
    )
    .unwrap();
    for (module, name) in [
        ("wasi_snapshot_preview1", "clock_time_get"),
        ("wasi_snapshot_preview1", "random_get"),
        ("wasi_snapshot_preview1", "path_open"),
        ("wasi_snapshot_preview1", "sock_send"),
        ("env", "getenv"),
        ("opentabletop", "exec"),
    ] {
        let import = format!(r#"(module (import "{module}" "{name}" (func)))"#);
        let message = load_fails(&import);
        assert!(message.contains(name), "{message}");
    }
}

#[test]
fn loading_is_held_to_its_limits() {
    let forever = "(func $f (loop (br 0))) (start $f)";
    let late = load_fails(&hostile(forever, "global.get $ok"));
    assert!(late.contains("took longer than 500 ms"), "{late}");

    let greedy = hostile("", "global.get $ok").replace(r#""memory") 2"#, r#""memory") 257"#);
    let message = load_fails(&greedy);
    assert!(message.contains("out of memory"), "{message}");

    let wide = hostile("(table 1000000 funcref)", "global.get $ok");
    load_fails(&wide);

    // The host has nothing to lend yet, nor any memory to read from.
    let early = "(func $f (call $take (i32.const 0))) (start $f)";
    let message = load_fails(&hostile(early, "global.get $ok"));
    assert!(message.contains("while the module starts"), "{message}");
}

#[test]
fn what_isnt_a_pack_is_refused() {
    assert!(matches!(
        Program::compile(b"var pack = {};"),
        Err(LoadError::Script(_))
    ));
    load_fails("(module)");
    load_fails(r#"(module (memory (export "memory") 1))"#);
}

#[test]
fn a_module_that_misuses_the_boundary_only_hurts_itself() {
    let far = "(i64.shl (i64.const 0xfffffff0) (i64.const 32))";
    for (what, run) in [
        (
            "answers from outside its memory",
            format!("(i64.or {far} (i64.const 100))"),
        ),
        (
            "answers with half the world",
            "(i64.const 0xffffffff)".into(),
        ),
        ("answers with nothing", "(i64.const 0)".into()),
        (
            "asks from outside its memory",
            "(call $call (i32.const -16) (i32.const 100) (i32.const 0) (i32.const 0))".into(),
        ),
        (
            "takes the answer outside its memory",
            "(drop (call $call (i32.const 0) (i32.const 1) (i32.const 0) (i32.const 1)))
             (call $take (i32.const -1)) (global.get $ok)"
                .into(),
        ),
        ("traps", "unreachable".into()),
    ] {
        let message = setup_fails(&hostile("", &run));
        assert!(!message.is_empty(), "{what}");
        println!("{what}: {message}");
    }
    // An allocator that lies.
    let lying = hostile("", "global.get $ok").replace("(i32.const 65536)", "(i32.const -8)");
    setup_fails(&lying);
}

#[test]
fn a_view_hook_cannot_change_the_game_behind_the_sdks_back() {
    // `status` asks the host to move something, and hands on what it's told.
    let ask = r#"(data (i32.const 5000) "remove") (data (i32.const 5010) "[\"o1\"]")
      (data (i32.const 6000) "{\"fault\":\"")
      (global $setup (mut i32) (i32.const 1))"#;
    let run = r#"(local $n i32)
      (if (global.get $setup) (then (global.set $setup (i32.const 0)) (return (global.get $ok))))
      (local.set $n (i32.wrap_i64
        (call $call (i32.const 5000) (i32.const 6) (i32.const 5010) (i32.const 6))))
      (call $take (i32.const 6010))
      (i32.store16 (i32.add (i32.const 6010) (local.get $n)) (i32.const 0x7d22))
      (i64.or (i64.shl (i64.const 6000) (i64.const 32))
              (i64.extend_i32_u (i32.add (i32.const 12) (local.get $n))))"#;
    let room = start(
        &compile(&hostile(ask, run)).unwrap(),
        limits(),
        1,
        json!({}),
    )
    .unwrap();
    let message = message(room.status(Some("a")));
    assert_eq!(message, "only setup and handle can change the game");
}

// ---------------------------------------------------------------- games there are twice

/// A game as a script and as a module.
struct Twice {
    programs: [Program; 2],
    /// Something a player might try, allowed or not.
    anything: fn(&mut Rng) -> Action,
}

static ARCANA: LazyLock<Twice> = LazyLock::new(|| Twice {
    programs: [
        Program::Script(include_str!("packs/arcana.js").into()),
        Program::compile(&common::game("arcana")).unwrap(),
    ],
    anything: |random| {
        const BUTTONS: [&str; 6] = [
            "call-arcana",
            "catch-arcana",
            "take-draw",
            "keep",
            "pass",
            "suit:S",
        ];
        const ZONES: [&str; 4] = ["discard", "discard", "stock", "hand-p1"];
        match random.int(0, 4) {
            0 | 1 => Action::Button {
                button: (*random.pick(&BUTTONS)).into(),
            },
            2 => Action::Flip {
                object: ObjectId(random.int(1, 108) as u32),
            },
            _ => Action::Move {
                object: ObjectId(random.int(1, 108) as u32),
                to: Location::zone_of(*random.pick(&ZONES)),
            },
        }
    },
});

static FOUR_WALLS: LazyLock<Twice> = LazyLock::new(|| Twice {
    programs: [
        Program::Script(include_str!("packs/four-walls.js").into()),
        Program::compile(&common::game("four-walls")).unwrap(),
    ],
    anything: |random| {
        const ZONES: [&str; 4] = ["board", "board", "walls-across", "walls-along"];
        let object = ObjectId(random.int(1, 14) as u32);
        let to = match random.int(0, 29) {
            0 | 1 => return Action::Flip { object },
            2 => {
                let button = "resign".into();
                return Action::Button { button };
            }
            3 | 4 => {
                let button = "break".into();
                return Action::Button { button };
            }
            5 => Location::zone_of("red-tray"),
            _ => Location::cell(
                *random.pick(&ZONES),
                random.int(0, 6) as i32,
                random.int(0, 5) as i32,
            ),
        };
        Action::Move { object, to }
    },
});

#[test]
fn both_versions_have_the_same_manifest() {
    for game in [&*ARCANA, &*FOUR_WALLS] {
        let [script, rust] = game
            .programs
            .each_ref()
            .map(|p| p.start(Limits::default()).unwrap());
        // Its parts can come in any order, but what's in them is compared as text:
        // there the order counts too.
        let parts = |manifest: &Value| -> BTreeMap<String, String> {
            let parts = manifest.as_object().unwrap().iter();
            parts.map(|(k, v)| (k.clone(), v.to_string())).collect()
        };
        assert_eq!(parts(&rust.manifest_json), parts(&script.manifest_json));
        assert_eq!(rust.bots, script.bots);
    }
}

/// What came of games played in both.
#[derive(Default)]
struct Played {
    games: u32,
    /// Games stopped at `TURNS`.
    unfinished: u32,
    /// Moves the computer chose.
    choices: u32,
    /// How often each thing was done, and refused for each reason.
    done: BTreeMap<String, u32>,
    refused: BTreeMap<String, u32>,
}

impl Played {
    fn add(&mut self, other: Played) {
        self.games += other.games;
        self.unfinished += other.unfinished;
        self.choices += other.choices;
        for (all, more) in [
            (&mut self.done, other.done),
            (&mut self.refused, other.refused),
        ] {
            for (what, n) in more {
                *all.entry(what).or_default() += n;
            }
        }
    }
}

/// An unoptimised QuickJS needs more time than the server gives it.
const PATIENT: Limits = Limits {
    memory: 64 << 20,
    load: Duration::from_secs(5),
    hook: Duration::from_secs(5),
    view: Duration::from_secs(5),
    bot: Duration::from_secs(10),
};

/// Players who do just anything may never finish.
const TURNS: u32 = 2000;

/// Plays whole games in both at once, with the computer in every seat but for now
/// and then another move that's allowed, or something that may well not be.
///
/// In `wild` turns of ten, anyone at the table does anything at all that they may,
/// which leads to places no sensible player would go.
fn play_both(
    game: &Twice,
    seats: &[&str],
    options: &Value,
    seeds: Range<u32>,
    wild: i64,
) -> Played {
    let mut played = Played::default();
    for seed in seeds {
        let mut random = Rng::new(&Seed::for_tests(1000 + seed), Stream::Game);
        let mut rooms = game.programs.each_ref().map(|program| {
            let pack = program.start(PATIENT).unwrap();
            let rules = pack.rules.map(|r| Box::new(r) as Box<dyn Rules>);
            let config = RoomConfig {
                seats: Some(seats.iter().map(|&s| s.into()).collect()),
                seed: Seed::for_tests(seed),
                options: options.as_object().unwrap().clone(),
                ..RoomConfig::default()
            };
            Room::new(pack.manifest, rules, config).unwrap()
        });
        played.games += 1;
        for turn in 0.. {
            if turn == TURNS {
                played.unfinished += 1;
                break;
            }
            // Sometimes nobody does anything for a while.
            if rooms[0].next_timer().is_some() && random.int(0, 9) == 0 {
                let until = rooms[0].now() + random.int(1, 100_000) as u64;
                for room in &mut rooms {
                    room.advance_to(until).unwrap();
                }
                *played.done.entry("wait".into()).or_default() += 1;
                if rooms[0].result().is_some() {
                    break;
                }
            }
            let mut seat = rooms[0].active()[0].clone();
            let at = format!("{options}, {seats:?}, seed {seed}, wild {wild}, turn {turn}");
            type Ask<'a> = &'a mut dyn FnMut(&mut Room) -> Result<Value, Error>;
            let mut both = |what: &str, ask: Ask| match rooms.each_mut().map(ask) {
                [Ok(script), Ok(rust)] => {
                    assert_eq!(rust, script, "{at}: {what}");
                    script
                }
                [script, rust] => {
                    panic!("{at}: {what} failed\n  script: {script:?}\n    rust: {rust:?}")
                }
            };
            let choice = both("the choice", &mut |r| Ok(json!(r.bot(&seat)?)));
            played.choices += 1;
            let mut action: Action = serde_json::from_value(choice).unwrap();
            if wild > 0 && random.int(0, 9) < wild {
                // Mostly whose turn it is, or little would happen.
                if random.int(0, 3) == 0 {
                    seat = (*random.pick(seats)).into();
                }
                let allowed = both("all that's allowed", &mut |r| Ok(json!(allowed(r, &seat)?)));
                let allowed: Vec<Action> = serde_json::from_value(allowed).unwrap();
                if !allowed.is_empty() {
                    action = random.pick(&allowed).clone();
                }
            }
            let way = random.int(0, 9);
            if way == 0 {
                action = (game.anything)(&mut random);
                seat = (*random.pick(seats)).into();
            }
            if let Action::Move { object, to } = &mut action {
                let hints = both("hints", &mut |r| Ok(json!(r.hints(&seat, *object)?)));
                let hints: Vec<Location> = serde_json::from_value(hints).unwrap();
                if way < 3 && !hints.is_empty() {
                    *to = random.pick(&hints).clone();
                }
            }
            let verdict = both("the verdict", &mut |r| {
                let verdict = r.act(&seat, action.clone())?;
                Ok(json!([verdict.reason(), r.state(), r.active(), r.result()]))
            });
            match verdict[0].as_str() {
                Some(reason) => *played.refused.entry(reason.into()).or_default() += 1,
                None => *played.done.entry(kind(&action)).or_default() += 1,
            }
            for viewer in seats.iter().map(|&s| Some(s)).chain([None]) {
                both("what they see", &mut |r| {
                    Ok(json!([
                        r.view(viewer),
                        r.status(viewer)?,
                        r.ui(viewer)?,
                        r.log_for(viewer),
                    ]))
                });
            }
            if let Some(result) = rooms[0].result() {
                let end = match result.winners.is_empty() {
                    true => "end in a draw",
                    false => "end with a winner",
                };
                *played.done.entry(end.into()).or_default() += 1;
                break;
            }
        }
    }
    played
}

/// Everything `seat` may do: the places there are for each thing, and the buttons.
/// Not resigning and the like, or few games would last.
fn allowed(room: &Room, seat: &str) -> Result<Vec<Action>, Error> {
    let mut all = Vec::new();
    for object in room.table().objects(&Filter::default()) {
        let object = object.id;
        let places = room.hints(seat, object)?.into_iter();
        all.extend(places.map(|to| Action::Move { object, to }));
    }
    let panels = room.ui(Some(seat))?;
    let buttons = buttons_in(&panels)
        .into_iter()
        .filter(|b| !b.disabled && !b.confirm);
    all.extend(buttons.map(|b| Action::Button {
        button: b.id.into(),
    }));
    Ok(all)
}

/// What was done, near enough to count how often.
fn kind(action: &Action) -> String {
    match action {
        Action::Button { button } => format!("press {button}"),
        Action::Move { to, .. } => format!("move to {}", to.zone().unwrap_or("the table")),
        other => format!("{other:?}"),
    }
}

/// A few games, for every run of the tests.
fn is_the_same_game(game: &Twice, seats: &[&str], options: Value, games: u32) {
    let played = play_both(game, seats, &options, 0..games, 0);
    assert!(!played.refused.is_empty());
}

#[test]
fn arcana_is_the_same_game_when_easy() {
    let options = json!({ "level": "easy", "stacking": "off" });
    is_the_same_game(&ARCANA, &["p1", "p2", "p3", "p4"], options, 4);
}

#[test]
fn arcana_is_the_same_game_when_medium() {
    let options = json!({ "level": "medium", "stacking": "on" });
    is_the_same_game(&ARCANA, &["p1", "p2", "p3"], options, 4);
}

/// Fewer, as the script thinks hard; the replays have more of it.
#[test]
fn arcana_is_the_same_game_when_hard() {
    let options = json!({ "level": "hard", "stacking": "off" });
    is_the_same_game(&ARCANA, &["p2", "p4"], options, 1);
}

/// No card can be flipped, but whose turn it is comes first.
#[test]
fn arcana_refuses_a_flip_in_the_same_words() {
    let refusals = ARCANA.programs.each_ref().map(|program| {
        let mut room = start(program, PATIENT, 1, json!({})).unwrap();
        let object = room.table().objects(&Filter::zone("discard"))[0].id;
        ["p1", "p2"].map(|seat| {
            let verdict = room.act(seat, Action::Flip { object }).unwrap();
            verdict.reason().unwrap().to_owned()
        })
    });
    assert_eq!(refusals[1], refusals[0]);
    assert_ne!(refusals[0][0], refusals[0][1]);
}

/// A new stock leaves only the top of the discard pile there. Drawing for a call
/// that was forgotten can bring that about while a wild waits for its suit.
#[test]
fn arcana_names_a_suit_with_nothing_under_the_wild() {
    for level in ["easy", "medium", "hard"] {
        let choices = ARCANA.programs.each_ref().map(|program| {
            let mut room = start(program, PATIENT, 1, json!({ "level": level })).unwrap();
            room.edit(|table, state| {
                let on = |table: &Table, filter| table.reader().objects(&filter)[0].id;
                let first = on(table, Filter::zone("discard"));
                table.move_to(first, &Location::zone_of("stock")).unwrap();
                let wild = on(table, Filter::proto("WILD"));
                table.move_to(wild, &Location::zone_of("discard")).unwrap();
                state["choosing"] = true.into();
            });
            let seat = room.active()[0].clone();
            room.bot(&seat).unwrap()
        });
        assert_eq!(choices[1], choices[0], "{level}");
        let Some(Action::Button { button }) = &choices[0] else {
            panic!("{level}: {choices:?}")
        };
        assert!(button.starts_with("suit:"), "{level}: {button}");
    }
}

#[test]
fn four_walls_is_the_same_game_when_easy() {
    let options = json!({ "level": "easy", "turnTime": 60 });
    is_the_same_game(&FOUR_WALLS, &["red", "blue"], options, 6);
}

#[test]
fn four_walls_is_the_same_game_when_medium() {
    let options = json!({ "level": "medium", "turnTime": "none" });
    is_the_same_game(&FOUR_WALLS, &["red", "blue", "yellow"], options, 2);
}

/// Hundreds of games, with every mix of level, players and options: too long for
/// every run. A difference is reported with the game's seed and turn.
///
///   cargo test --release -p opentabletop-script --test wasm -- --ignored --nocapture
///
/// `GAMES` is how many to play with each mix (12 unless it's set), and `SEED` is the
/// first one's seed (0): other seeds are other games. `GAME` plays only that one.
#[test]
#[ignore = "takes minutes"]
fn hundreds_of_games_are_the_same() {
    let number = |name, default| match std::env::var(name) {
        Ok(n) => n.parse::<u32>().unwrap(),
        Err(_) => default,
    };
    let (games, first) = (number("GAMES", 12), number("SEED", 0));

    let mut mixes: Vec<(&str, &Twice, &[&str], Value)> = Vec::new();
    for level in ["easy", "medium", "hard"] {
        for stacking in ["off", "on"] {
            for seats in [
                &["p1", "p2"][..],
                &["p2", "p4"],
                &["p1", "p2", "p3"],
                &["p1", "p2", "p3", "p4"],
            ] {
                let options = json!({ "level": level, "stacking": stacking });
                mixes.push(("arcana", &ARCANA, seats, options));
            }
        }
        for seats in [
            &["red", "blue"][..],
            &["blue", "yellow"],
            &["red", "blue", "yellow"],
        ] {
            let options = json!({ "level": level });
            mixes.push(("four-walls", &FOUR_WALLS, seats, options));
        }
    }

    if let Ok(only) = std::env::var("GAME") {
        mixes.retain(|(name, ..)| *name == only);
    }

    // One game each, so that no thread is left with all the long ones.
    let jobs = mixes.len() * games as usize;
    let next = AtomicUsize::new(0);
    let total: Mutex<BTreeMap<&str, Played>> = Mutex::default();
    std::thread::scope(|scope| {
        for _ in 0..std::thread::available_parallelism().map_or(1, |n| n.get().div_ceil(2)) {
            scope.spawn(|| {
                loop {
                    let job = next.fetch_add(1, Ordering::Relaxed);
                    if job >= jobs {
                        break;
                    }
                    let (name, game, seats, options) = &mixes[job % mixes.len()];
                    let seed = first + job as u32;
                    // Now sensible games, now ones where nobody has a plan.
                    let wild = [0, 3, 6, 9][(job % mixes.len() + job / mixes.len()) % 4];
                    let played = play_both(game, seats, options, seed..seed + 1, wild);
                    total.lock().unwrap().entry(name).or_default().add(played);
                }
            });
        }
    });

    for (name, played) in total.into_inner().unwrap() {
        let (games, unfinished, choices) = (played.games, played.unfinished, played.choices);
        println!("{name}: {games} games ({unfinished} cut short), {choices} choices");
        for (title, all) in [("done", played.done), ("refused", played.refused)] {
            println!("  {title}: {}", all.values().sum::<u32>());
            for (what, n) in all {
                println!("    {n:>7} {what}");
            }
        }
    }
}

#[test]
fn options_reach_the_pack() {
    let bad: Map<String, Value> = Map::from_iter([("level".into(), json!("unheard of"))]);
    let pack = ARCANA.programs[1].start(Limits::default()).unwrap();
    assert!(pack.manifest.options_with_defaults(&bad).is_err());
}
