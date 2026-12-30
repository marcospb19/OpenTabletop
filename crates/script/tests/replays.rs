//! Replays games recorded against the TypeScript harness (`npm run fixtures`,
//! see scripts/replays.ts) on the engine, with each pack running as
//! on the server: its bundle in QuickJS or, written in Rust, compiled. After every step every viewer must be shown what the harness showed:
//! verdicts, hints, computer players' choices, state, turn, result, match, take-backs, status lines and
//! panels; at the end, each viewer's objects (aliases included) and log.

mod common;

use std::collections::BTreeMap;
use std::fmt::Debug;
use std::path::Path;
use std::time::{Duration, Instant};

use opentabletop_engine::{
    Action, GameResult, Location, ObjectId, Panel, Room, RoomConfig, Rules, Seed, Verdict,
};
use opentabletop_script::{Limits, Program};
use serde::Deserialize;
use serde_json::{Map, Value};

#[derive(Deserialize)]
struct Replay {
    pack: String,
    seed: u32,
    seats: Vec<String>,
    options: Map<String, Value>,
    enforce: bool,
    start: Map<String, Value>,
    steps: Vec<Step>,
    views: BTreeMap<String, Value>,
    logs: BTreeMap<String, Vec<String>>,
}

#[derive(Deserialize)]
struct Step {
    #[serde(rename = "do")]
    what: Do,
    verdict: Option<Value>,
    hints: Option<Vec<Location>>,
    bot: Option<Action>,
    seen: Map<String, Value>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
enum Do {
    Act { seat: String, action: Action },
    Settle(Vec<Vec<u32>>),
    Clock(u64),
    Undo(String),
}

/// Numbers compare by value: the harness writes `3` where Rust may have `3.0`.
fn same(a: &Value, b: &Value) -> bool {
    match (a, b) {
        (Value::Number(x), Value::Number(y)) => x.as_f64() == y.as_f64(),
        (Value::Array(x), Value::Array(y)) => {
            x.len() == y.len() && x.iter().zip(y).all(|(a, b)| same(a, b))
        }
        (Value::Object(x), Value::Object(y)) => {
            x.len() == y.len() && x.iter().all(|(k, v)| y.get(k).is_some_and(|w| same(v, w)))
        }
        _ => a == b,
    }
}

fn verdict_json(v: &Verdict) -> Value {
    match v {
        Verdict::Accepted => serde_json::json!({"ok": true}),
        Verdict::Rejected(reason) => serde_json::json!({"ok": false, "reason": reason}),
    }
}

/// `""` is a spectator.
fn viewer(key: &str) -> Option<&str> {
    (!key.is_empty()).then_some(key)
}

fn typed<T: for<'de> Deserialize<'de>>(v: &Value) -> T {
    T::deserialize(v).unwrap_or_else(|e| panic!("{e}: {v}"))
}

struct Player {
    name: String,
    room: Room,
    /// What everyone should be shown now: the start, with each step's changes.
    expected: Map<String, Value>,
    seats: Vec<String>,
    /// Time spent in each kind of call, to see where QuickJS is slow.
    timings: Timings,
}

impl Player {
    fn time<T>(&mut self, what: &'static str, f: impl FnOnce(&mut Room) -> T) -> T {
        let t = Instant::now();
        let out = f(&mut self.room);
        let e = self.timings.entry(what).or_default();
        e.0 += 1;
        e.1 += t.elapsed();
        out
    }

    fn fail(&self, at: &str, what: &str, want: impl Debug, got: impl Debug) -> ! {
        let short = |s: String| match s.len() {
            n if n > 1500 => format!("{}…", &s[..s.floor_char_boundary(1500)]),
            _ => s,
        };
        panic!(
            "{}, {at}: {what} differs\n  harness: {}\n   engine: {}",
            self.name,
            short(format!("{want:?}")),
            short(format!("{got:?}"))
        );
    }

    fn merge(&mut self, seen: Map<String, Value>) {
        for (k, v) in seen {
            match (k.as_str(), self.expected.get_mut(&k)) {
                ("canUndo" | "status" | "ui", Some(Value::Object(m))) => {
                    m.extend(v.as_object().expect("a map per viewer").clone());
                }
                _ => drop(self.expected.insert(k, v)),
            }
        }
    }

    fn check(&mut self, at: &str) {
        let e = self.expected.clone();
        let state = self.room.state().clone();
        if !same(&e["state"], &state) {
            self.fail(at, "state", &e["state"], state);
        }
        let active = self.room.active().to_vec();
        if typed::<Vec<String>>(&e["active"]) != active {
            self.fail(at, "active", &e["active"], active);
        }
        let result = self.room.result().cloned();
        if typed::<Option<GameResult>>(&e["result"]) != result {
            self.fail(at, "result", &e["result"], result);
        }
        if e["game"].as_u64() != Some(u64::from(self.room.game_number())) {
            self.fail(at, "game number", &e["game"], self.room.game_number());
        }
        let players = self.room.players().clone();
        if typed::<BTreeMap<String, String>>(&e["players"]) != players {
            self.fail(at, "players", &e["players"], players);
        }
        for seat in self.seats.clone() {
            let can = self.room.can_undo(&seat);
            if e["canUndo"][&seat].as_bool() != Some(can) {
                self.fail(
                    at,
                    &format!("canUndo for {seat}"),
                    &e["canUndo"][&seat],
                    can,
                );
            }
        }
        let viewers: Vec<String> = e["status"].as_object().unwrap().keys().cloned().collect();
        for key in viewers {
            let v = viewer(&key);
            let status = self.time("status", |r| r.status(v)).unwrap();
            if e["status"][&key].as_str() != Some(status.as_str()) {
                self.fail(
                    at,
                    &format!("status for {key:?}"),
                    &e["status"][&key],
                    status,
                );
            }
            let ui = self.time("ui", |r| r.ui(v)).unwrap();
            if typed::<Vec<Panel>>(&e["ui"][&key]) != ui {
                self.fail(at, &format!("ui for {key:?}"), &e["ui"][&key], ui);
            }
        }
    }

    fn step(&mut self, n: usize, step: Step) {
        let at = format!("step {n} ({:?})", step.what);
        if let (
            Do::Act {
                seat,
                action: Action::Move { object, .. },
            },
            Some(want),
        ) = (&step.what, &step.hints)
        {
            let (seat, object): (String, ObjectId) = (seat.clone(), *object);
            let hints = self.time("hints", |r| r.hints(&seat, object)).unwrap();
            if *want != hints {
                self.fail(&at, "hints", want, hints);
            }
        }
        if let Do::Act { seat, .. } = &step.what {
            let bot = self.time("bot", |r| r.bot(seat)).unwrap();
            if step.bot != bot {
                self.fail(&at, "the computer's choice", &step.bot, bot);
            }
        }
        let verdict = match step.what {
            Do::Act { seat, action } => Some(
                self.time("act", |r| r.act(&seat, action))
                    .unwrap_or_else(|e| panic!("{}, {at}: {e}", self.name)),
            ),
            Do::Settle(throws) => {
                for faces in throws {
                    self.time("settle", |r| r.settle(&faces))
                        .unwrap_or_else(|e| panic!("{}, {at}: {e}", self.name));
                }
                None
            }
            Do::Clock(ms) => {
                self.time("clock", |r| r.advance_to(r.now() + ms))
                    .unwrap_or_else(|e| panic!("{}, {at}: {e}", self.name));
                None
            }
            Do::Undo(seat) => Some(self.room.undo(&seat)),
        };
        if let Some(want) = &step.verdict {
            let got = verdict.as_ref().map(verdict_json).unwrap_or_default();
            if !same(want, &got) {
                self.fail(&at, "verdict", want, got);
            }
        }
        self.merge(step.seen);
        self.check(&at);
    }
}

fn read(path: &Path) -> (String, Replay) {
    let name = path.file_stem().unwrap().to_string_lossy().into_owned();
    let replay: Replay = serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap();
    (name, replay)
}

/// The pack's bundle or, without one, the pack compiled from Rust.
fn program(pack: &str) -> Program {
    let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/packs");
    match std::fs::read_to_string(dir.join(format!("{pack}.js"))) {
        Ok(js) => Program::Script(js.into()),
        Err(_) => Program::compile(&common::game(pack)).unwrap(),
    }
}

type Timings = BTreeMap<&'static str, (u32, Duration)>;

fn play(name: String, replay: Replay, program: &Program) -> Timings {
    // What's checked is what's played, not how fast: a busy machine isn't a failure.
    let limits = Limits {
        load: Duration::from_secs(10),
        hook: Duration::from_secs(10),
        view: Duration::from_secs(10),
        bot: Duration::from_secs(10),
        ..Limits::default()
    };
    let t = Instant::now();
    let pack = program
        .start(limits)
        .unwrap_or_else(|e| panic!("{name}: {e}"));
    let load = t.elapsed();
    let rules = pack.rules.map(|r| Box::new(r) as Box<dyn Rules>);
    let config = RoomConfig {
        seats: Some(replay.seats.clone()),
        players: None,
        seed: Seed::for_tests(replay.seed),
        options: replay.options,
        enforce: replay.enforce,
    };
    let t = Instant::now();
    let room = Room::new(pack.manifest, rules, config).unwrap_or_else(|e| panic!("{name}: {e}"));
    let setup = t.elapsed();

    let mut p = Player {
        name: name.clone(),
        room,
        expected: replay.start,
        seats: replay.seats,
        timings: BTreeMap::new(),
    };
    p.timings.insert("load", (1, load));
    p.timings.insert("setup", (1, setup));
    p.check("the start");
    let steps = replay.steps.len();
    for (n, step) in replay.steps.into_iter().enumerate() {
        p.step(n, step);
    }

    for (key, want) in &replay.views {
        let view = serde_json::to_value(p.room.view(viewer(key))).unwrap();
        if !same(want, &view) {
            p.fail("the end", &format!("view for {key:?}"), want, view);
        }
    }
    for (key, want) in &replay.logs {
        let log = p.room.log_for(viewer(key));
        if *want != log {
            p.fail("the end", &format!("log for {key:?}"), want, log);
        }
    }
    println!("{name}: {steps} steps");
    p.timings
}

#[test]
fn every_replay_plays_the_same_on_the_engine() {
    let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/replays");
    let mut paths: Vec<_> = std::fs::read_dir(dir)
        .unwrap()
        .map(|e| e.unwrap().path())
        .filter(|p| p.extension().is_some_and(|e| e == "json"))
        .collect();
    paths.sort();
    assert!(!paths.is_empty(), "no replays: npm run fixtures");
    for path in paths {
        let (name, replay) = read(&path);
        let program = program(&replay.pack);
        report(play(name, replay, &program));
    }
}

/// A game there is in both is the same game, so its recordings are the same ones.
fn plays_the_same_in_rust(game: &str, recordings: &[&str]) {
    let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/replays");
    let program = Program::compile(&common::game(game)).unwrap();
    for recording in recordings {
        let (name, replay) = read(&dir.join(format!("{recording}.json")));
        assert_eq!(replay.pack, game);
        let choices = replay.steps.iter().filter(|s| s.bot.is_some()).count();
        assert!(choices > 10, "the computer chose {choices} times");
        report(play(format!("{name} in Rust"), replay, &program));
    }
}

#[test]
fn arcana_in_rust_plays_its_replays_the_same() {
    plays_the_same_in_rust("arcana", &["arcana", "arcana-stacking"]);
}

#[test]
fn four_walls_in_rust_plays_its_replays_the_same() {
    plays_the_same_in_rust("four-walls", &["four-walls", "four-walls-three"]);
}

fn report(timings: Timings) {
    for (what, (n, total)) in timings {
        println!(
            "  {what:>8}: {n:>4} calls, {:>8.3} ms each",
            total.as_secs_f64() * 1000.0 / f64::from(n)
        );
    }
}
