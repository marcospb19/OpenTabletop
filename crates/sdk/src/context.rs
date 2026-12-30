//! What hooks are given, on top of the one host function. The Rust side of
//! `crates/script/src/prelude.js`.

use std::collections::BTreeMap;
use std::marker::PhantomData;
use std::ops::Deref;

use opentabletop_engine as engine;
use opentabletop_engine::{Cell, ObjectId};
use serde::de::DeserializeOwned;
use serde::{Deserialize, Deserializer, Serialize};
use serde_json::{Map, Value, json};

use crate::names::{Name, Part};
use crate::types::{Filter, GameRecord, GameResult, Location, Object, SpawnOptions, by_seat};
use crate::{Game, Rejection, abi};

/// One host call. The engine's objections are the pack's mistakes, so they panic,
/// where the pack made the call.
#[track_caller]
fn call<T: DeserializeOwned>(op: &str, args: impl Serialize) -> T {
    let args = serde_json::to_string(&args).expect("arguments are plain data");
    match abi::host(op, &args) {
        Ok(answer) => serde_json::from_str(&answer).expect("the host answers as agreed"),
        Err(message) => panic!("{message}"),
    }
}

/// One host call that answers with an object.
#[track_caller]
fn object<G: Game>(op: &str, args: impl Serialize) -> Object<G> {
    call::<engine::ObjectView>(op, args).into()
}

#[track_caller]
fn objects<G: Game>(op: &str, args: impl Serialize) -> Vec<Object<G>> {
    let found: Vec<engine::ObjectView> = call(op, args);
    found.into_iter().map(Into::into).collect()
}

/// What every hook can read; contexts deref to it.
#[derive(Deserialize)]
#[serde(bound = "")]
pub struct Info<G: Game> {
    /// Seats with a player in them, in manifest order.
    pub seats: Vec<G::Seat>,
    /// A stable id for the player in each seat.
    #[serde(deserialize_with = "players")]
    pub players: Vec<(G::Seat, String)>,
    /// The table's options, as chosen when it was made.
    pub options: G::Options,
    pub r#match: Match<G>,
    /// Milliseconds since the game started.
    pub now: u64,
}

fn players<'de, D: Deserializer<'de>, S: Name>(d: D) -> Result<Vec<(S, String)>, D::Error> {
    BTreeMap::deserialize(d).map(by_seat)
}

#[derive(Deserialize)]
#[serde(bound = "")]
pub struct Match<G: Game> {
    /// 1 for the first game of a match.
    pub game: u32,
    /// What the previous game passed on; null in the first.
    pub carry: Value,
    pub history: Vec<GameRecord<G>>,
}

/// The table, to read. In the hooks that describe the game to one seat, it's as
/// that seat sees it.
pub struct SeenTable<G>(PhantomData<G>);

impl<G: Game> SeenTable<G> {
    #[track_caller]
    pub fn object(&self, id: ObjectId) -> Option<Object<G>> {
        call::<Option<engine::ObjectView>>("object", (id,)).map(Into::into)
    }

    #[track_caller]
    pub fn objects(&self, filter: &Filter<G>) -> Vec<Object<G>> {
        objects("objects", (filter.to_engine(),))
    }

    /// What's in a pile, the bottom one first: its top is the last.
    #[track_caller]
    pub fn pile(&self, pile: G::Pile) -> Vec<Object<G>> {
        objects("pile", (pile,))
    }

    /// What's in a hand, in its order.
    #[track_caller]
    pub fn hand(&self, hand: G::Hand) -> Vec<Object<G>> {
        objects("pile", (hand,))
    }

    /// What's in an area, in the order it arrived in.
    #[track_caller]
    pub fn area(&self, area: G::Area) -> Vec<Object<G>> {
        objects("pile", (area,))
    }

    #[track_caller]
    pub fn grid(&self, grid: G::Grid) -> Grid<G> {
        #[derive(Deserialize)]
        struct Size {
            cols: i32,
            rows: i32,
        }
        let Size { cols, rows } = call("grid", (grid,));
        Grid { grid, cols, rows }
    }
}

/// A grid zone. What's on it is read from the table each time.
pub struct Grid<G: Game> {
    grid: G::Grid,
    pub cols: i32,
    pub rows: i32,
}

impl<G: Game> Grid<G> {
    /// The topmost object in the cell, if any.
    #[track_caller]
    pub fn top(&self, cell: Cell) -> Option<Object<G>> {
        call::<Option<engine::ObjectView>>("gridTop", (self.grid, cell)).map(Into::into)
    }

    /// Inside the grid and not masked out.
    #[track_caller]
    pub fn usable(&self, cell: Cell) -> bool {
        call("usable", (self.grid, cell))
    }

    /// Every usable cell, row by row.
    #[track_caller]
    pub fn cells(&self) -> Vec<Cell> {
        call("cells", (self.grid,))
    }

    /// If `location` is a cell of this grid, that cell.
    #[track_caller]
    pub fn cell_of(&self, location: &Location<G>) -> Option<Cell> {
        match *location {
            Location::Cell { grid, cell } if grid == self.grid && self.usable(cell) => Some(cell),
            _ => None,
        }
    }
}

/// The whole table, to read and to change. Commands apply at once: reads after
/// one see what it did.
pub struct Table<G>(SeenTable<G>);

impl<G> Deref for Table<G> {
    type Target = SeenTable<G>;
    fn deref(&self) -> &SeenTable<G> {
        &self.0
    }
}

impl<G: Game> Table<G> {
    #[track_caller]
    pub fn spawn(&self, proto: G::Proto, at: Location<G>, options: &SpawnOptions<G>) -> Object<G> {
        object("spawn", (proto, at, options.to_engine()))
    }

    /// Moves without physics. (`move` is a word of Rust's.)
    #[track_caller]
    pub fn move_to(&self, id: ObjectId, to: Location<G>) -> Object<G> {
        object("move", (id, to))
    }

    #[track_caller]
    pub fn remove(&self, id: ObjectId) {
        call("remove", (id,))
    }

    #[track_caller]
    pub fn set_state(&self, id: ObjectId, state: G::Look) -> Object<G> {
        object("setState", (id, state))
    }

    /// Reorders a pile with the room's random numbers.
    #[track_caller]
    pub fn shuffle(&self, pile: G::Pile) {
        call("shuffle", (pile,))
    }
}

/// The room's random numbers; for [`Game::bot`], the computer players' own.
#[derive(Debug)]
pub struct Random(());

impl Random {
    /// An integer in [min, max].
    #[track_caller]
    pub fn int(&self, min: i64, max: i64) -> i64 {
        call("int", (min, max))
    }

    /// One of `items`, which must not be empty.
    #[track_caller]
    pub fn pick<'a, T>(&self, items: &'a [T]) -> &'a T {
        &items[self.int(0, items.len() as i64 - 1) as usize]
    }

    /// A shuffled copy: the same one the TypeScript SDK gives.
    #[track_caller]
    pub fn shuffle<T: Clone>(&self, items: &[T]) -> Vec<T> {
        let mut out = items.to_vec();
        for i in (1..out.len()).rev() {
            let j = self.int(0, i as i64) as usize;
            out.swap(i, j);
        }
        out
    }
}

pub struct SetupCtx<G: Game> {
    info: Info<G>,
    pub table: Table<G>,
    pub random: Random,
}

impl<G: Game> SetupCtx<G> {
    fn new(info: Info<G>) -> Self {
        SetupCtx {
            info,
            table: Table(seen()),
            random: Random(()),
        }
    }

    /// Whose move it is.
    #[track_caller]
    pub fn set_active(&self, seats: &[G::Seat]) {
        call("setActive", (seats,))
    }
}

impl<G: Game> Deref for SetupCtx<G> {
    type Target = Info<G>;
    fn deref(&self) -> &Info<G> {
        &self.info
    }
}

/// [`SetupCtx`], with what only `handle` can do.
pub struct HandleCtx<G: Game> {
    setup: SetupCtx<G>,
    /// Change it freely: it's saved when the hook returns.
    pub state: G::State,
}

impl<G: Game> Deref for HandleCtx<G> {
    type Target = SetupCtx<G>;
    fn deref(&self) -> &SetupCtx<G> {
        &self.setup
    }
}

impl<G: Game> HandleCtx<G> {
    /// Carries out the player's own action. Until then the table is as they found it.
    #[track_caller]
    pub fn perform(&self) {
        call("perform", ())
    }

    /// Refuses the intent: `return ctx.reject("...")`. Everything the hook did is undone.
    pub fn reject<T>(&self, reason: impl Into<String>) -> Result<T, Rejection> {
        Err(Rejection(reason.into()))
    }

    /// A line in the game log.
    #[track_caller]
    pub fn log(&self, text: impl AsRef<str>) {
        call("log", (text.as_ref(), ()))
    }

    /// A line in the log that only these seats see.
    #[track_caller]
    pub fn log_to(&self, seats: &[G::Seat], text: impl AsRef<str>) {
        call("log", (text.as_ref(), seats))
    }

    /// Starts a timer: an [`Intent::Timeout`](crate::Intent::Timeout) follows when it
    /// runs out. One that has this name starts again; `None` cancels it.
    #[track_caller]
    pub fn timer(&self, id: &str, ms: impl Into<Option<u64>>) {
        call("timer", (id, ms.into()))
    }

    /// Ends the game, or with `next` this game of the match.
    #[track_caller]
    pub fn end(&self, result: GameResult<G>) {
        call("end", (result.into_engine(),))
    }
}

/// For the hooks that describe the game to one seat: only what it can see.
#[derive(Deserialize)]
#[serde(bound = "")]
pub struct ViewCtx<G: Game> {
    info: Info<G>,
    #[serde(skip, default = "seen")]
    pub table: SeenTable<G>,
    pub state: G::State,
    pub active: Vec<G::Seat>,
    pub result: Option<GameResult<G>>,
}

fn seen<G>() -> SeenTable<G> {
    SeenTable(PhantomData)
}

impl<G: Game> Deref for ViewCtx<G> {
    type Target = Info<G>;
    fn deref(&self) -> &Info<G> {
        &self.info
    }
}

pub struct BotCtx<G: Game> {
    view: ViewCtx<G>,
    /// The computer players' own numbers: drawing them changes nothing in the game.
    pub random: Random,
}

impl<G: Game> Deref for BotCtx<G> {
    type Target = ViewCtx<G>;
    fn deref(&self) -> &ViewCtx<G> {
        &self.view
    }
}

// ---- what the host calls

/// The whole manifest: what the pack says of itself, and of each of its names.
fn manifest<G: Game>() -> Value {
    fn object(value: Value) -> Map<String, Value> {
        match value {
            Value::Object(map) => map,
            other => panic!("the manifest has {other} where an object belongs"),
        }
    }
    /// What `value` has, after a `key` that the SDK fills in.
    fn with(key: &str, id: &str, value: Value) -> Value {
        let mut map = Map::from_iter([(key.to_owned(), id.into())]);
        map.extend(object(value));
        map.into()
    }

    fn zones<Z: Part>(kind: &str) -> impl Iterator<Item = (&'static str, Value)> {
        let zones = Z::ALL.iter();
        zones.map(move |zone| (zone.id(), with("kind", kind, zone.describe())))
    }

    let seats = G::Seat::ALL.iter();
    let seats = seats.map(|seat| with("id", seat.id(), seat.describe()));
    let prototypes = G::Proto::ALL.iter().map(|p| (p.id(), p.describe()));
    let all = zones::<G::Grid>("grid")
        .chain(zones::<G::Area>("area"))
        .chain(zones::<G::Pile>("pile"))
        .chain(zones::<G::Hand>("hand"));
    let mut zones = Map::new();
    for (id, zone) in all {
        let twice = zones.insert(id.to_owned(), zone).is_some();
        assert!(!twice, "two zones are both called {id:?}");
    }

    let mut manifest = object(G::manifest());
    for (part, of) in [
        ("seats", seats.collect()),
        ("prototypes", Value::from_iter(prototypes)),
        ("zones", zones.into()),
    ] {
        let twice = manifest.insert(part.to_owned(), of).is_some();
        assert!(
            !twice,
            "the SDK writes the manifest's {part:?} from the pack's names"
        );
    }
    manifest.into()
}

pub(crate) fn init<G: Game>() -> String {
    json!({
        "manifest": manifest::<G>(),
        "hooks": {
            "rules": true, "handle": true, "hints": true, "status": true, "ui": true,
            "bot": G::COMPUTERS,
        },
    })
    .to_string()
}

fn read<'a, T: Deserialize<'a>>(hook: &str, payload: &'a str) -> T {
    serde_json::from_str(payload).unwrap_or_else(|e| panic!("{hook} was called with {e}"))
}

fn ok(answer: impl Serialize) -> String {
    #[derive(Serialize)]
    struct Ok<T> {
        ok: T,
    }
    serde_json::to_string(&Ok { ok: answer })
        .unwrap_or_else(|e| panic!("what the hook returned can't be written as JSON: {e}"))
}

pub(crate) fn run<G: Game>(hook: &str, payload: &str) -> String {
    #[derive(Deserialize)]
    #[serde(bound = "")]
    struct Setup<G: Game> {
        info: Info<G>,
    }
    #[derive(Deserialize)]
    #[serde(bound = "")]
    struct Handle<G: Game> {
        info: Info<G>,
        intent: engine::Intent,
        state: G::State,
    }
    /// Beside the context's own fields.
    #[derive(Deserialize)]
    #[serde(bound = "")]
    struct Asked<S: Name> {
        seat: Option<S>,
        object: Option<ObjectId>,
    }

    let view = || -> (Asked<G::Seat>, ViewCtx<G>) { (read(hook, payload), read(hook, payload)) };
    match hook {
        "setup" => {
            let Setup::<G> { info } = read(hook, payload);
            ok(G::setup(&SetupCtx::new(info)))
        }
        "handle" => {
            let Handle::<G> {
                info,
                intent,
                state,
            } = read(hook, payload);
            let mut ctx = HandleCtx {
                setup: SetupCtx::new(info),
                state,
            };
            match G::handle(&intent.into(), &mut ctx) {
                Ok(()) => ok(ctx.state),
                Err(Rejection(reason)) => json!({ "reject": reason }).to_string(),
            }
        }
        "hints" => {
            let (asked, ctx) = view();
            let (Some(seat), Some(object)) = (asked.seat, asked.object) else {
                panic!("hints was called without a seat and an object");
            };
            ok(G::hints(seat, object, &ctx))
        }
        "status" => {
            let (asked, ctx) = view();
            ok(G::status(asked.seat, &ctx))
        }
        "ui" => {
            let (asked, ctx) = view();
            ok(G::ui(asked.seat, &ctx))
        }
        "bot" => {
            let (asked, view) = view();
            let Some(seat) = asked.seat else {
                panic!("bot was called without a seat");
            };
            let random = Random(());
            ok(G::bot(seat, &BotCtx { view, random }).map(engine::Action::from))
        }
        _ => panic!("no such hook: {hook}"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{Action, Intent, NoNames};

    #[derive(Clone, Copy, Debug, PartialEq, Eq, crate::Name)]
    enum Seat {
        Red,
        Blue,
    }
    #[derive(Clone, Copy, Debug, PartialEq, Eq, crate::Name)]
    enum Board {
        MainBoard,
    }
    #[derive(Clone, Copy, Debug, PartialEq, Eq, crate::Name)]
    enum Area {
        Tray,
    }
    #[derive(Clone, Copy, Debug, PartialEq, Eq, crate::Name)]
    enum Proto {
        #[name("d6")]
        SixSided,
    }

    #[derive(Clone, Copy, Debug, PartialEq, Eq, crate::Name)]
    enum Pile {
        Deck,
    }
    #[derive(Clone, Copy, Debug, PartialEq, Eq, crate::Name)]
    enum Hand {
        #[name("hand-{0}")]
        Of(Seat),
    }

    impl Part for Seat {
        fn describe(self) -> Value {
            json!({ "name": format!("{self:?}") })
        }
    }
    impl Part for Board {
        fn describe(self) -> Value {
            json!({ "cols": 3 })
        }
    }
    impl Part for Area {
        fn describe(self) -> Value {
            json!({ "size": [1, 2] })
        }
    }
    impl Part for Pile {
        fn describe(self) -> Value {
            json!({ "faces": "down" })
        }
    }
    impl Part for Hand {
        fn describe(self) -> Value {
            let Hand::Of(owner) = self;
            json!({ "owner": owner })
        }
    }
    impl Part for Proto {
        fn describe(self) -> Value {
            json!({ "fixed": true })
        }
    }

    struct Pack;

    impl Game for Pack {
        type Seat = Seat;
        type Grid = Board;
        type Area = Area;
        type Pile = Pile;
        type Hand = Hand;
        type Proto = Proto;
        type Look = NoNames;
        type Options = Value;
        type State = Value;
        const COMPUTERS: bool = false;

        fn manifest() -> Value {
            json!({ "name": "Pack" })
        }
        fn setup(_: &SetupCtx<Self>) -> Value {
            json!({})
        }
    }

    #[test]
    fn a_manifest_has_every_name_in_order() {
        let expected = json!({
            "name": "Pack",
            "seats": [{ "id": "red", "name": "Red" }, { "id": "blue", "name": "Blue" }],
            "prototypes": { "d6": { "fixed": true } },
            "zones": {
                "main-board": { "kind": "grid", "cols": 3 },
                "tray": { "kind": "area", "size": [1, 2] },
                "deck": { "kind": "pile", "faces": "down" },
                "hand-red": { "kind": "hand", "owner": "red" },
                "hand-blue": { "kind": "hand", "owner": "blue" },
            },
        });
        assert_eq!(manifest::<Pack>().to_string(), expected.to_string());
    }

    #[test]
    fn locations_read_and_write_as_the_engines() {
        for at in [
            json!({ "zone": "main-board", "cell": { "col": 1, "row": 2 } }),
            json!({ "zone": "tray", "index": 3 }),
            json!({ "zone": "tray" }),
            json!({ "zone": "deck", "index": 0 }),
            json!({ "zone": "deck" }),
            json!({ "zone": "hand-blue", "index": 1 }),
            json!({ "free": [1.0, 0.0, -2.5], "turn": 90.0 }),
        ] {
            let location: Location<Pack> = serde_json::from_value(at.clone()).unwrap();
            assert_eq!(serde_json::to_value(location).unwrap(), at);
        }
    }

    #[test]
    fn what_the_engine_says_comes_with_the_packs_names() {
        let intent = json!({
            "kind": "move", "seat": "blue", "object": "o4",
            "from": { "zone": "tray", "index": 0 },
            "to": { "zone": "main-board", "cell": { "col": 0, "row": 1 } },
        });
        let intent: engine::Intent = serde_json::from_value(intent).unwrap();
        let Intent::<Pack>::Move { seat, from, to, .. } = intent.into() else {
            panic!("not a move");
        };
        assert_eq!(seat, Seat::Blue);
        assert!(matches!(
            from,
            Location::Area {
                area: Area::Tray,
                index: Some(0)
            }
        ));
        assert!(matches!(
            to,
            Location::Cell {
                grid: Board::MainBoard,
                ..
            }
        ));

        let view = json!({
            "id": "o4", "proto": "d6", "owner": "red", "state": null, "faceUp": true,
            "value": 5, "location": { "zone": "tray", "index": 0 },
        });
        let view: engine::ObjectView = serde_json::from_value(view).unwrap();
        let die: Object<Pack> = view.into();
        assert_eq!(
            (die.proto, die.owner),
            (Some(Proto::SixSided), Some(Seat::Red))
        );

        let result =
            json!({ "winners": ["blue"], "reason": "Won.", "points": { "blue": 2.0, "red": 1.0 } });
        let result: GameResult<Pack> = serde_json::from_value(result).unwrap();
        assert_eq!(result.winners, [Seat::Blue]);
        assert_eq!(result.points, [(Seat::Red, 1.0), (Seat::Blue, 2.0)]);
    }

    #[test]
    fn what_the_pack_says_reaches_the_engine_as_text() {
        let filter = Filter::<Pack>::new().area(Area::Tray).owner(None);
        assert_eq!(
            serde_json::to_value(filter.to_engine()).unwrap(),
            json!({ "proto": null, "owner": null, "zone": "tray" })
        );

        let to = Location::cell(Board::MainBoard, Cell::new(0, 1));
        let action = Action::<Pack>::Move {
            object: ObjectId(4),
            to,
        };
        assert_eq!(
            engine::Action::from(action),
            engine::Action::Move {
                object: ObjectId(4),
                to: engine::Location::cell("main-board", 0, 1)
            }
        );

        let result = GameResult::<Pack> {
            winners: vec![Seat::Red],
            points: vec![(Seat::Red, 1.0)],
            ..Default::default()
        };
        assert_eq!(
            serde_json::to_value(result.into_engine()).unwrap(),
            json!({ "winners": ["red"], "reason": "", "points": { "red": 1.0 } })
        );
    }

    #[test]
    fn names_made_of_others_are_there_in_order() {
        #[derive(Clone, Copy, Debug, PartialEq, Eq, crate::Name)]
        enum Card {
            Joker,
            #[name("{1}_{0}")]
            Of(Seat, Board),
            #[name("{0}!")]
            Loud(Seat),
        }
        let ids: Vec<_> = Card::ALL.iter().map(|c| c.id()).collect();
        assert_eq!(
            ids,
            [
                "joker",
                "main-board_red",
                "main-board_blue",
                "red!",
                "blue!"
            ]
        );
        for &card in Card::ALL {
            assert_eq!(Card::from_id(card.id()), Some(card));
        }
        assert_eq!(Card::from_id("red"), None);
    }

    #[test]
    #[should_panic(expected = "two names are both \"red\"")]
    fn names_made_of_others_that_are_alike_are_a_fault() {
        #[derive(Clone, Copy, Debug, PartialEq, Eq, crate::Name)]
        enum Disc {
            Red,
            #[name("{0}")]
            Of(Seat),
        }
        Disc::Red.id();
    }

    #[test]
    fn a_name_the_pack_doesnt_have_is_an_error() {
        let wrong = serde_json::from_value::<Seat>("green".into()).unwrap_err();
        assert_eq!(wrong.to_string(), "\"green\" is not one of red, blue");
        assert!(serde_json::from_value::<NoNames>("red".into()).is_err());
    }
}
