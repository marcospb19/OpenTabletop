//! A pack that does what the buttons and options say, most of it wrong, for
//! `crates/script/tests/wasm.rs`.

use opentabletop_sdk::{
    Action, BotCtx, Filter, Game, HandleCtx, Intent, Location, Name, NoNames, Panel, PanelPlace,
    Part, Rejection, SetupCtx, Value, ViewCtx, button, export_game, json,
};
use serde::{Deserialize, Serialize};
use std::cell::Cell;
use std::hint::black_box;

const BUTTONS: [&str; 11] = [
    "count", "spin", "eat", "recurse", "panic", "refuse", "stranger", "clock", "thread", "draw",
    "remember",
];

#[derive(Clone, Copy, PartialEq, Eq, Name)]
enum Seat {
    A,
}

#[derive(Clone, Copy, PartialEq, Eq, Name)]
enum Area {
    Table,
}

#[derive(Clone, Copy, PartialEq, Eq, Name)]
enum Proto {
    Token,
}

impl Part for Seat {
    fn describe(self) -> Value {
        json!({ "name": "A", "color": "#f00", "side": 0 })
    }
}

impl Part for Area {
    fn describe(self) -> Value {
        json!({ "at": [0, 0], "size": [20, 10] })
    }
}

impl Part for Proto {
    fn describe(self) -> Value {
        json!({ "appearance": { "shape": "token", "diameter": 2, "height": 0.5 } })
    }
}

#[derive(Deserialize)]
struct Options {
    status: String,
    bot: String,
}

#[derive(Serialize, Deserialize)]
struct State {
    n: i64,
    drawn: Vec<i64>,
}

struct Misbehaving;

export_game!(Misbehaving);

fn spin() -> ! {
    let mut n = 0u64;
    loop {
        n = black_box(n.wrapping_add(1));
    }
}

fn eat() {
    let mut eaten = Vec::new();
    loop {
        eaten.push(black_box(vec![1u8; 1 << 20]));
    }
}

#[allow(unconditional_recursion)] // on purpose
fn recurse(n: u64) -> u64 {
    let kept = black_box([n; 64]);
    recurse(n + 1) + kept[(n % 64) as usize]
}

thread_local! {
    /// What a pack mustn't do: keep something outside the state.
    static KEPT: Cell<i64> = const { Cell::new(0) };
}

impl Game for Misbehaving {
    type Seat = Seat;
    type Grid = NoNames;
    type Area = Area;
    type Pile = NoNames;
    type Hand = NoNames;
    type Proto = Proto;
    type Look = NoNames;
    type Options = Options;
    type State = State;
    const COMPUTERS: bool = true;

    fn manifest() -> Value {
        let does = |choices: &[&str]| json!({ "label": "Does", "choices": choices, "default": choices[0] });
        json!({
            "id": "org.tabletop.misbehaving", "name": "Misbehaving", "version": "0.0.0", "sdk": 0,
            "assets": {},
            "objects": [{ "proto": Proto::Token, "at": { "zone": Area::Table } }],
            "options": {
                "status": does(&["count", "spin", "panic"]),
                "bot": does(&["draw", "spin", "wait"]),
            },
        })
    }

    fn setup(ctx: &SetupCtx<Self>) -> State {
        ctx.set_active(&[Seat::A]);
        State {
            n: 0,
            drawn: vec![],
        }
    }

    fn handle(intent: &Intent<Self>, ctx: &mut HandleCtx<Self>) -> Result<(), Rejection> {
        let Intent::Button { button, .. } = intent else {
            return ctx.reject("Press something.");
        };
        // Whatever goes wrong below, none of this may be seen.
        ctx.state.n += 1;
        ctx.log("Pressed");
        let token = ctx.table.objects(&Filter::new().proto(Proto::Token))[0].id;
        ctx.table.move_to(token, Location::free([1.0, 0.0, 1.0]));
        match button.as_str() {
            "spin" => spin(),
            "eat" => eat(),
            "recurse" => ctx.state.n = recurse(0) as i64,
            "panic" => panic!("it broke at {}", ctx.state.n),
            "refuse" => return ctx.reject("Not now."),
            "stranger" => {
                let nobody = "o99".parse().unwrap();
                ctx.table.move_to(nobody, Location::area(Area::Table));
            }
            "clock" => {
                black_box(std::time::Instant::now());
            }
            "thread" => {
                std::thread::spawn(|| ()).join().unwrap();
            }
            "draw" => {
                let ten: Vec<i64> = (0..10).collect();
                ctx.state.drawn = ctx.random.shuffle(&ten);
                ctx.state.drawn.push(*ctx.random.pick(&ten));
            }
            "remember" => {
                KEPT.set(KEPT.get() + 1);
                ctx.state.n = KEPT.get();
            }
            _ => {}
        }
        Ok(())
    }

    fn status(_seat: Option<Seat>, ctx: &ViewCtx<Self>) -> String {
        match ctx.options.status.as_str() {
            "spin" => spin(),
            "panic" => panic!("no status"),
            _ => ctx.state.n.to_string(),
        }
    }

    fn ui(_seat: Option<Seat>, _ctx: &ViewCtx<Self>) -> Vec<Panel> {
        vec![Panel {
            id: "buttons".into(),
            title: None,
            place: PanelPlace::Bottom,
            pinned: false,
            body: BUTTONS.map(|id| button(id, id)).into(),
        }]
    }

    fn bot(_seat: Seat, ctx: &BotCtx<Self>) -> Option<Action<Self>> {
        match ctx.options.bot.as_str() {
            "spin" => spin(),
            "wait" => None,
            _ => Some(Action::Button {
                button: ctx.random.int(1, 1_000_000_000).to_string(),
            }),
        }
    }
}
