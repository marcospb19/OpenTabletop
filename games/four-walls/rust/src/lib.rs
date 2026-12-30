//! Four Walls: plays like Wall Go II, from the third season of The Devil's Plan.
//! Rules of play aren't anyone's to own, but a game's name and art are, so this
//! pack's are its own.
//!
//! Rules: a board of seven by seven squares. Players take turns to move one of their
//! pieces and then build a wall beside it, to close off land of their own.
//!
//! - Who goes first is drawn. Three players have a □ and a ○ each, and place them one
//!   at a time on any empty square, in the order 1-2-3-3-2-1. Two players have two of
//!   each: the ○ start on B2 and F6, and on F2 and B6, and the □ are placed, 1-2-2-1.
//! - On your turn you must move a piece: there is no staying put. A □ goes one or two
//!   squares in a straight line; a ○ goes one square, and then one more at a right
//!   angle if you like. Pieces and walls are in the way of both.
//! - Then you build a wall on a side of the square your piece is now on: one that has
//!   no wall, and isn't the edge of the board. (There always is one: the side it came
//!   in by.) Walls are there for good.
//! - With three players, each may once a game break a wall: a move goes through it,
//!   whoever built it, and it's gone. You build as usual afterwards.
//! - A player who can't move is passed over, but not if breaking a wall would let them.
//! - The game ends when no area has pieces of two players in it. One where they've shut
//!   each other in, so that none can move, stays shared for good: it doesn't hold up the
//!   end (unless a wall may still be broken), and it's nobody's. An area with one
//!   player's pieces only is theirs, a point a square. The most points win; if that's
//!   a tie, the largest single area; if that is too, they share it.
//! - Anyone may resign, at any time. Of two players, the other wins. Of three, their
//!   pieces are taken off, their walls stay, and the others play on.
//!
//! A turn, both parts of it, has 90 seconds. When they run out, what's left of it is
//! done at random. The rules can't set a timer while they lay out the table, so the
//! first piece of all is placed without one.
//!
//! The computer can play any seat, at three levels: see `think.rs`. It's the same game
//! as `../../game.ts`.

mod board;
mod think;

use std::cmp::Reverse;
use std::collections::{BTreeMap, VecDeque};

use opentabletop_sdk::{
    Action, BotCtx, ButtonIcon, ButtonOptions, Cell, Filter, Game, GameResult, HandleCtx, Intent,
    Location, Name, NoNames, Object, ObjectId, Panel, PanelPlace, Part, Rejection, SetupCtx,
    SpawnOptions, TableCell, Tone, UiNode, Value, ViewCtx, button, button_with, export_game, json,
    text, text_in,
};
use serde::{Deserialize, Serialize};

use board::{Kind, Land, Piece, Position, SIZE, Wall, land_of, square_name};
use think::{Done, Level, WIDE};

/// Between the centres of neighbouring squares, in cm.
const CELL: i32 = 6;
const ABOUT: &str = "Plays like Wall Go II, from The Devil's Plan.";

// ---------------------------------------------------------------- names

#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Name)]
enum Seat {
    Red,
    Blue,
    Yellow,
}

impl Seat {
    fn name(self) -> &'static str {
        match self {
            Seat::Red => "Red",
            Seat::Blue => "Blue",
            Seat::Yellow => "Yellow",
        }
    }

    fn color(self) -> &'static str {
        match self {
            Seat::Red => "#d23a32",
            Seat::Blue => "#2f6fd0",
            Seat::Yellow => "#e8b923",
        }
    }

    /// Where it sits, in degrees.
    fn side(self) -> i32 {
        match self {
            Seat::Red => 0,
            Seat::Blue => 180,
            Seat::Yellow => 90,
        }
    }
}

impl Part for Seat {
    fn describe(self) -> Value {
        json!({ "name": self.name(), "color": self.color(), "side": self.side() })
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Name)]
enum Grid {
    // Before the walls' grids, which lie over it: a loose drop means a square.
    Board,
    /// Walls between rows: (col, row) is between rows `row` and `row + 1`.
    WallsAcross,
    /// Walls between columns: the same, turned a quarter, and the walls in it with
    /// it. (col, row) is between the board's columns `row` and `row + 1`, on its row
    /// `SIZE - 1 - col`.
    WallsAlong,
}

impl Part for Grid {
    fn describe(self) -> Value {
        match self {
            Grid::Board => json!({ "at": [0, 0], "cols": SIZE, "rows": SIZE, "cell": CELL }),
            Grid::WallsAcross => {
                json!({ "at": [0, 0], "cols": SIZE, "rows": SIZE - 1, "cell": CELL })
            }
            Grid::WallsAlong => json!({
                "at": [0, 0],
                "cols": SIZE,
                "rows": SIZE - 1,
                "cell": CELL,
                "rotation": 90,
            }),
        }
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Name)]
enum Area {
    /// In front of its seat: pieces to place; then, for whoever has moved, the wall
    /// to build.
    #[name("{0}-tray")]
    Tray(Seat),
}

impl Part for Area {
    fn describe(self) -> Value {
        let Area::Tray(seat) = self;
        let at = match seat {
            Seat::Red => [0, 29],
            Seat::Blue => [0, -29],
            Seat::Yellow => [-29, 0],
        };
        json!({ "at": at, "size": [24, 6], "rotation": seat.side() })
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Name)]
enum Proto {
    Board,
    #[name("{0}-square")]
    Square(Seat),
    #[name("{0}-round")]
    Round(Seat),
    #[name("{0}-wall")]
    Wall(Seat),
}

impl Proto {
    fn piece(kind: Kind, seat: Seat) -> Proto {
        match kind {
            Kind::Square => Proto::Square(seat),
            Kind::Round => Proto::Round(seat),
        }
    }
}

impl Part for Proto {
    fn describe(self) -> Value {
        // Every prototype's image is called what it is.
        let image = self.id();
        match self {
            // The squares and a 2 cm border, with their names on it.
            Proto::Board => json!({
                "appearance": {
                    "shape": "board",
                    "size": [SIZE * CELL + 4, SIZE * CELL + 4],
                    "thickness": 1,
                    "image": image,
                },
                "fixed": true,
            }),
            // A block: a tile with four sides would stand on its corner.
            Proto::Square(seat) => json!({
                "appearance": {
                    "shape": "board",
                    "size": [3.8, 3.8],
                    "thickness": 1.5,
                    "image": image,
                    "color": seat.color(),
                },
                "physics": false,
            }),
            Proto::Round(seat) => json!({
                "appearance": {
                    "shape": "token",
                    "diameter": 4.1,
                    "height": 1.5,
                    "image": image,
                    "color": seat.color(),
                },
                "physics": false,
            }),
            Proto::Wall(seat) => json!({
                "appearance": {
                    "shape": "board",
                    "size": [5.6, 2.4],
                    "thickness": 0.7,
                    "image": image,
                    "color": seat.color(),
                    "upright": true,
                },
                // Having moved, you click where you want it.
                "ready": true,
                "physics": false,
            }),
        }
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Options {
    /// Seconds, or "none".
    turn_time: Value,
    level: Level,
}

#[derive(Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
enum Phase {
    Place,
    Move,
    /// A ○ moved to where either of two walls could have been in its way, and its
    /// player says which to break.
    Choose,
    Build,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct State {
    /// The seats playing, whoever goes first at the front.
    order: Vec<Seat>,
    /// Those who have resigned.
    resigned: Vec<Seat>,
    turn: Seat,
    /// What `turn` is to do.
    phase: Phase,
    /// Who places a piece after this one, in turn.
    to_place: VecDeque<Seat>,
    /// Where the piece that has just moved is.
    moved: Option<Cell>,
    /// The walls to choose between.
    choices: Vec<Wall>,
    /// The walls each seat may still break.
    breaks: BTreeMap<Seat, i32>,
    /// This move is to break a wall.
    breaking: bool,
    /// When the time for this turn runs out, by `ctx.now`; `None` if it doesn't.
    deadline: Option<u64>,
}

impl State {
    /// The seats in turn, from the one after `seat` round to `seat` itself.
    fn after(&self, seat: Seat) -> Vec<Seat> {
        let mut order = self.order.clone();
        let at = order.iter().position(|&s| s == seat);
        order.rotate_left(at.map_or(0, |at| at + 1));
        order
    }
}

type Ctx = HandleCtx<FourWalls>;
type SeenTable = opentabletop_sdk::SeenTable<FourWalls>;

// ---------------------------------------------------------------- the table

/// What's on a grid, and where.
fn on_grid(table: &SeenTable, grid: Grid) -> Vec<(Object<FourWalls>, Cell)> {
    let objects = table.objects(&Filter::new().grid(grid)).into_iter();
    objects
        .filter_map(|object| match object.location {
            Location::Cell { cell, .. } => Some((object, cell)),
            _ => None,
        })
        .collect()
}

/// The kind of piece it is, unless it's a wall.
fn kind_of(object: &Object<FourWalls>) -> Option<Kind> {
    match object.proto? {
        Proto::Square(_) => Some(Kind::Square),
        Proto::Round(_) => Some(Kind::Round),
        Proto::Board | Proto::Wall(_) => None,
    }
}

fn sign_of(piece: &Object<FourWalls>) -> &'static str {
    kind_of(piece).expect("it's a piece").sign()
}

fn position_of(table: &SeenTable) -> Position {
    let piece = |(object, at): (Object<FourWalls>, Cell)| {
        let (owner, kind) = (object.owner?, kind_of(&object)?);
        Some(Piece { owner, kind, at })
    };
    let pieces = on_grid(table, Grid::Board).into_iter();
    let walls = [Grid::WallsAcross, Grid::WallsAlong].into_iter();
    Position {
        pieces: pieces.filter_map(piece).collect(),
        walls: walls
            .flat_map(|zone| {
                let built = on_grid(table, zone).into_iter();
                built.map(move |(_, cell)| Wall { zone, cell })
            })
            .collect(),
    }
}

fn in_tray(object: &Object<FourWalls>, seat: Seat) -> bool {
    matches!(object.location, Location::Area { area, .. } if area == Area::Tray(seat))
}

/// What's first in a seat's tray: a piece to place, or the wall to build.
fn in_hand(table: &SeenTable, seat: Seat) -> ObjectId {
    let tray = table.area(Area::Tray(seat));
    tray.first().expect("there's something to put down").id
}

fn empty_squares(table: &SeenTable) -> Vec<Cell> {
    let taken: Vec<Cell> = on_grid(table, Grid::Board)
        .into_iter()
        .map(|(_, cell)| cell)
        .collect();
    let mut cells = table.grid(Grid::Board).cells();
    cells.retain(|cell| !taken.contains(cell));
    cells
}

fn square(at: Cell) -> Location<FourWalls> {
    Location::cell(Grid::Board, at)
}

// ---------------------------------------------------------------- turns

/// Starts the time `turn` has: to place a piece, or to move and build.
fn start_clock(ctx: &mut Ctx) {
    // "none" isn't a number.
    let seconds = ctx.options.turn_time.as_u64();
    ctx.state.deadline = seconds.map(|seconds| ctx.now + seconds * 1000);
    // A second at a time, so that everyone sees it run down.
    ctx.timer("tick", seconds.map(|_| 1000));
}

fn stop_clock(ctx: &mut Ctx) {
    ctx.state.deadline = None;
    ctx.timer("tick", None);
}

/// A piece has been placed: on to the next, or to the first move.
fn placed(ctx: &mut Ctx) {
    match ctx.state.to_place.pop_front() {
        Some(next) => {
            ctx.state.turn = next;
            ctx.set_active(&[next]);
            start_clock(ctx);
        }
        None => begin(ctx, &ctx.state.order.clone()),
    }
}

/// The turn of the first of `seats` that can move. If none can, the game is over.
fn begin(ctx: &mut Ctx, seats: &[Seat]) {
    let position = position_of(&ctx.table);
    let can_move = |seat, breaking| !position.moves_of(seat, breaking).is_empty();
    for (passed, &seat) in seats.iter().enumerate() {
        let free = can_move(seat, false);
        if free || (ctx.state.breaks[&seat] > 0 && can_move(seat, true)) {
            for passed in &seats[..passed] {
                ctx.log(format!("{} can't move, and is passed over", passed.name()));
            }
            ctx.state.turn = seat;
            ctx.state.phase = Phase::Move;
            // Walled in, with a wall left to break: it has to be now.
            ctx.state.breaking = !free;
            ctx.set_active(&[seat]);
            start_clock(ctx);
            return;
        }
    }
    finish(ctx, "Nobody can move.");
}

/// `turn` has moved, through `breaks` if there is one, and has a wall to build in the
/// time left.
fn moved(ctx: &mut Ctx, breaks: Option<Wall>) {
    let seat = ctx.state.turn;
    if let Some(wall) = breaks {
        let broken = ctx.table.grid(wall.zone).top(wall.cell);
        ctx.table.remove(broken.expect("a wall is there").id);
        *ctx.state.breaks.entry(seat).or_default() -= 1;
        ctx.log(format!(
            "{} breaks the wall between {}",
            seat.name(),
            wall.beside()
        ));
    }
    ctx.state.breaking = false;
    ctx.state.choices.clear();
    ctx.state.phase = Phase::Build;
    let options = SpawnOptions {
        owner: Some(seat),
        ..Default::default()
    };
    let tray = Location::area(Area::Tray(seat));
    ctx.table.spawn(Proto::Wall(seat), tray, &options);
}

/// Why the game is over, if it is.
fn why_over(ctx: &Ctx) -> Option<&'static str> {
    let position = position_of(&ctx.table);
    let mut areas = position.areas();
    areas.retain(|area| area.owners.len() > 1);
    if areas.is_empty() {
        return Some("Everyone is walled off.");
    }
    // Pieces keep to their area, so if none in it can move, none ever will, and
    // nobody can build there: only breaking a wall could change that.
    let mut pieces = areas.iter().flat_map(|area| &area.pieces);
    let stuck = pieces.all(|&at| position.moves_from(at, false).is_empty());
    let spent = ctx.state.order.iter().all(|s| ctx.state.breaks[s] == 0);
    (stuck && spent).then_some("Everyone is walled off or stuck.")
}

/// `turn`'s wall is up: the end, or the next player's turn.
fn built(ctx: &mut Ctx) {
    ctx.state.moved = None;
    match why_over(ctx) {
        Some(why) => finish(ctx, why),
        None => begin(ctx, &ctx.state.after(ctx.state.turn)),
    }
}

/// `seat` gives up: the last one left wins, or the others play on without them.
fn resign(ctx: &mut Ctx, seat: Seat) {
    let mut next = ctx.state.after(seat);
    next.retain(|&s| s != seat);
    ctx.state.order.retain(|&s| s != seat);
    ctx.state.resigned.push(seat);
    if let [winner] = next[..] {
        stop_clock(ctx);
        ctx.end(GameResult {
            winners: vec![winner],
            reason: format!("{} resigned.", seat.name()),
            points: vec![(winner, 1.0)],
            next: None,
        });
        return;
    }
    ctx.log(format!("{} resigns", seat.name()));
    // Their pieces go, and a wall they had yet to build; those they built stay.
    let theirs = || Filter::new().owner(seat);
    for filter in [theirs().grid(Grid::Board), theirs().area(Area::Tray(seat))] {
        for object in ctx.table.objects(&filter) {
            ctx.table.remove(object.id);
        }
    }
    let their_turn = ctx.state.turn == seat;
    if ctx.state.phase == Phase::Place {
        ctx.state.to_place.retain(|&s| s != seat);
        if their_turn {
            placed(ctx);
        }
        return;
    }
    // In the middle of someone else's turn: they still have their wall to build.
    if !their_turn && ctx.state.phase != Phase::Move {
        return;
    }
    if let Some(why) = why_over(ctx) {
        return finish(ctx, why);
    }
    if their_turn {
        ctx.state.moved = None;
        ctx.state.choices.clear();
        begin(ctx, &next);
    }
}

fn finish(ctx: &mut Ctx, why: &str) {
    stop_clock(ctx);
    let areas = position_of(&ctx.table).areas();
    let seats = ctx.state.order.iter();
    let mut land: Vec<(Seat, Land)> = seats.map(|&s| (s, land_of(&areas, s))).collect();
    land.sort_by_key(|(_, land)| Reverse((land.total, land.largest)));
    let Land { total, largest } = land[0].1;
    if total == 0 {
        ctx.end(GameResult {
            reason: format!("{why} Nobody has any land."),
            ..Default::default()
        });
        return;
    }
    let level = land.iter().filter(|(_, l)| l.total == total);
    let winners: Vec<Seat> = level
        .clone()
        .filter(|(_, l)| l.largest == largest)
        .map(|&(seat, _)| seat)
        .collect();
    let tally = land
        .iter()
        .map(|(s, l)| format!("{} {}", s.name(), l.total));
    let tally = tally.collect::<Vec<_>>().join(", ");
    let mut reason = format!("{why} {tally}.");
    if level.count() > winners.len() {
        reason += &format!(" The largest single area, of {largest}, decides it.");
    }
    ctx.end(GameResult {
        points: winners.iter().map(|&s| (s, 1.0)).collect(),
        winners,
        reason,
        next: None,
    });
}

fn log_placed(ctx: &Ctx, piece: &Object<FourWalls>, at: Cell) {
    let (name, sign) = (ctx.state.turn.name(), sign_of(piece));
    ctx.log(format!("{name} places {sign} on {}", square_name(at)));
}

fn log_moved(ctx: &Ctx, piece: &Object<FourWalls>, to: Cell) {
    let (name, sign) = (ctx.state.turn.name(), sign_of(piece));
    ctx.log(format!("{name} moves {sign} to {}", square_name(to)));
}

fn log_built(ctx: &Ctx, wall: Wall) {
    let name = ctx.state.turn.name();
    ctx.log(format!("{name} builds a wall between {}", wall.beside()));
}

/// Time's up: does at random what `turn` was to do, and builds a wall if that was a move.
fn play_for_them(ctx: &mut Ctx) {
    let seat = ctx.state.turn;
    ctx.log(format!("{} ran out of time", seat.name()));
    match ctx.state.phase {
        Phase::Place => {
            let tray = ctx.table.area(Area::Tray(seat));
            let piece = ctx.random.pick(&tray);
            let at = *ctx.random.pick(&empty_squares(&ctx.table));
            ctx.table.move_to(piece.id, square(at));
            log_placed(ctx, piece, at);
            return placed(ctx);
        }
        Phase::Move => {
            let position = position_of(&ctx.table);
            // Without breaking a wall, whatever they were about to do, if there's a way.
            let mut moves = position.moves_of(seat, false);
            if moves.is_empty() {
                moves = position.moves_of(seat, true);
            }
            let chosen = *ctx.random.pick(&moves);
            let piece = ctx.table.grid(Grid::Board).top(chosen.from);
            let piece = piece.expect("a piece is there");
            ctx.table.move_to(piece.id, square(chosen.to));
            ctx.state.moved = Some(chosen.to);
            log_moved(ctx, &piece, chosen.to);
            moved(ctx, chosen.breaks);
        }
        Phase::Choose => {
            let wall = *ctx.random.pick(&ctx.state.choices);
            moved(ctx, Some(wall));
        }
        Phase::Build => {}
    }
    let at = ctx.state.moved.expect("a piece has moved");
    let wall = *ctx.random.pick(&position_of(&ctx.table).free_sides(at));
    let object = in_hand(&ctx.table, seat);
    ctx.table.move_to(object, wall.location());
    log_built(ctx, wall);
    built(ctx);
}

// ---------------------------------------------------------------- the computer

// Squares and walls as `think.rs` numbers them.

fn square_number(at: Cell) -> i32 {
    at.col + at.row * WIDE
}

fn square_at(number: i32) -> Cell {
    Cell::new(number % WIDE, number / WIDE)
}

fn wall_number(wall: Wall) -> i32 {
    let [a, b] = wall.sides();
    2 * square_number(a) + i32::from(a.row != b.row)
}

fn wall_at(number: i32) -> Wall {
    let a = square_at(number / 2);
    let by = match number % 2 {
        0 => Cell::new(1, 0),
        _ => Cell::new(0, 1),
    };
    Wall::between(a, a.shifted(by))
}

/// The board as the computer sees it: a player is their place in `order`.
fn seen_by_computer(table: &SeenTable, state: &State) -> think::Position {
    let position = position_of(table);
    let place = |seat| state.order.iter().position(|&s| s == seat);
    let piece = |piece: &Piece| think::Piece {
        owner: place(piece.owner).expect("only players have pieces"),
        round: piece.kind == Kind::Round,
        at: square_number(piece.at),
    };
    think::Position {
        pieces: position.pieces.iter().map(piece).collect(),
        walls: position.walls.into_iter().map(wall_number).collect(),
        breaks: state.order.iter().map(|s| state.breaks[s]).collect(),
    }
}

// ---------------------------------------------------------------- the game

/// The button that breaks a wall, when there's a choice of two.
fn break_button(wall: Wall) -> String {
    let Cell { col, row } = wall.cell;
    format!("break:{}:{col},{row}", wall.zone.id())
}

struct FourWalls;

export_game!(FourWalls);

impl Game for FourWalls {
    type Seat = Seat;
    type Grid = Grid;
    type Area = Area;
    type Pile = NoNames;
    type Hand = NoNames;
    type Proto = Proto;
    type Look = NoNames;
    type Options = Options;
    type State = State;
    const COMPUTERS: bool = true;

    fn manifest() -> Value {
        let image = |path: String| json!({ "kind": "image", "path": path });
        let mut assets = json!({ "cover": image("cover.webp".into()) });
        for proto in Proto::ALL {
            assets[proto.id()] = image(format!("{}.svg", proto.id()));
        }
        json!({
            "id": "org.tabletop.four-walls",
            "name": "Four Walls",
            "about": ABOUT,
            "version": "0.1.0",
            "sdk": 0,
            "minPlayers": 2,
            "assets": assets,
            "objects": [{ "proto": Proto::Board, "at": { "free": [0, 0, 0] } }],
            "options": {
                "turnTime": {
                    "label": "Seconds a turn",
                    "choices": [60, 90, 120, "none"],
                    "default": 90,
                },
                "level": {
                    "label": "How well the computer plays",
                    "choices": Level::ALL,
                    "default": Level::Medium,
                },
            },
        })
    }

    fn setup(ctx: &SetupCtx<Self>) -> State {
        let mut order = ctx.seats.clone();
        let first = ctx.random.int(0, order.len() as i64 - 1);
        order.rotate_left(first as usize);
        let duel = order.len() < 3;
        // Where two players' ○ start: B2 and F6, and F2 and B6.
        let fixed = [
            [Cell::new(1, 5), Cell::new(5, 1)],
            [Cell::new(5, 5), Cell::new(1, 1)],
        ];
        for (i, &seat) in order.iter().enumerate() {
            let options = SpawnOptions {
                owner: Some(seat),
                ..Default::default()
            };
            let kinds = match duel {
                true => [Kind::Square, Kind::Square],
                false => [Kind::Square, Kind::Round],
            };
            for kind in kinds {
                let tray = Location::area(Area::Tray(seat));
                ctx.table.spawn(Proto::piece(kind, seat), tray, &options);
            }
            if duel {
                for at in fixed[i] {
                    ctx.table.spawn(Proto::Round(seat), square(at), &options);
                }
            }
        }
        ctx.set_active(&order[..1]);
        State {
            resigned: vec![],
            turn: order[0],
            phase: Phase::Place,
            to_place: order[1..]
                .iter()
                .chain(order.iter().rev())
                .copied()
                .collect(),
            moved: None,
            choices: vec![],
            breaks: order.iter().map(|&s| (s, i32::from(!duel))).collect(),
            breaking: false,
            deadline: None,
            order,
        }
    }

    fn handle(intent: &Intent<Self>, ctx: &mut HandleCtx<Self>) -> Result<(), Rejection> {
        let Some(player) = intent.seat() else {
            // The clock ticks.
            if let Some(deadline) = ctx.state.deadline {
                match deadline.saturating_sub(ctx.now) {
                    0 => play_for_them(ctx),
                    left => ctx.timer("tick", left.min(1000)),
                }
            }
            return Ok(());
        };
        let seat = ctx.state.turn;
        let (object, from, to) = match intent {
            // At any time, in anyone's turn.
            Intent::Button { button, .. } if button == "resign" => {
                resign(ctx, player);
                return Ok(());
            }
            _ if player != seat => return ctx.reject("It isn't your turn."),
            Intent::Button { button, .. } if button == "break" => {
                ctx.state.breaking = !ctx.state.breaking;
                return Ok(());
            }
            Intent::Button { button, .. } => {
                let mut choices = ctx.state.choices.iter();
                let wall = choices.find(|&&wall| break_button(wall) == *button);
                moved(ctx, wall.copied());
                return Ok(());
            }
            Intent::Move {
                object, from, to, ..
            } => (*object, from, to),
            _ => return ctx.reject("Move your pieces, and build walls."),
        };
        let object = match ctx.table.object(object) {
            Some(object) if object.owner == Some(seat) => object,
            _ => return ctx.reject("That isn't yours."),
        };
        let kind = kind_of(&object);
        let board = ctx.table.grid(Grid::Board);
        let (from, to_square) = (board.cell_of(from), board.cell_of(to));

        if ctx.state.phase == Phase::Choose {
            return ctx.reject("First choose which wall to break.");
        }

        if ctx.state.phase == Phase::Build {
            if kind.is_some() {
                return ctx.reject("You have moved: now build a wall.");
            }
            if !in_tray(&object, seat) {
                return ctx.reject("A wall stays where it was built.");
            }
            let at = ctx.state.moved.expect("a piece has moved");
            let mut free = position_of(&ctx.table).free_sides(at).into_iter();
            let built_on = free.find(|wall| match *to {
                Location::Cell { grid, cell } => wall.zone == grid && wall.cell == cell,
                _ => false,
            });
            let Some(wall) = built_on else {
                return ctx.reject("Build on a free side of the piece you moved.");
            };
            ctx.perform();
            log_built(ctx, wall);
            built(ctx);
            return Ok(());
        }

        let Some(kind) = kind else {
            return ctx.reject("A wall stays where it was built.");
        };
        if ctx.state.phase == Phase::Place {
            if from.is_some() {
                return ctx.reject("First everyone places their pieces.");
            }
            let Some(to) = to_square.filter(|&to| board.top(to).is_none()) else {
                return ctx.reject("Place it on an empty square.");
            };
            ctx.perform();
            log_placed(ctx, &object, to);
            placed(ctx);
            return Ok(());
        }

        let from = from.expect("every piece is on the board");
        let mut moves = position_of(&ctx.table).moves_from(from, ctx.state.breaking);
        moves.retain(|m| Some(m.to) == to_square);
        let Some(first) = moves.first() else {
            if ctx.state.breaking {
                return ctx.reject("This move has to go through exactly one wall.");
            }
            return ctx.reject(match kind {
                Kind::Square => {
                    "□ moves one or two squares in a straight line, with nothing in its way."
                }
                Kind::Round => {
                    "○ moves one square, and one more at a right angle if you like, \
                     with nothing in its way."
                }
            });
        };
        ctx.perform();
        log_moved(ctx, &object, first.to);
        ctx.state.moved = Some(first.to);
        if moves.len() > 1 {
            // Round either corner, through one wall or another. The time goes on.
            ctx.state.phase = Phase::Choose;
            ctx.state.choices = moves.iter().filter_map(|m| m.breaks).collect();
        } else {
            moved(ctx, first.breaks);
        }
        Ok(())
    }

    fn hints(seat: Seat, object: ObjectId, ctx: &ViewCtx<Self>) -> Vec<Location<Self>> {
        let (table, state) = (&ctx.table, &ctx.state);
        if ctx.result.is_some() || seat != state.turn {
            return vec![];
        }
        let Some(object) = table.object(object).filter(|o| o.owner == Some(seat)) else {
            return vec![];
        };
        match (state.phase, object.location) {
            (Phase::Place, _) if in_tray(&object, seat) => {
                empty_squares(table).into_iter().map(square).collect()
            }
            (
                Phase::Move,
                Location::Cell {
                    grid: Grid::Board,
                    cell,
                },
            ) => {
                let mut to: Vec<Cell> = vec![];
                for m in position_of(table).moves_from(cell, state.breaking) {
                    if !to.contains(&m.to) {
                        to.push(m.to);
                    }
                }
                to.into_iter().map(square).collect()
            }
            (Phase::Build, _) if in_tray(&object, seat) => {
                let at = state.moved.expect("a piece has moved");
                let free = position_of(table).free_sides(at).into_iter();
                free.map(Wall::location).collect()
            }
            _ => vec![],
        }
    }

    fn bot(seat: Seat, ctx: &BotCtx<Self>) -> Option<Action<Self>> {
        let (table, state) = (&ctx.table, &ctx.state);
        let level = ctx.options.level;
        let seen = seen_by_computer(table, state);
        let me = state.order.iter().position(|&s| s == seat)?;
        if state.phase == Phase::Place {
            let at = think::place(&seen, me, level, &ctx.random);
            return Some(Action::Move {
                object: in_hand(table, seat),
                to: square(square_at(at)),
            });
        }
        let press = |button| Some(Action::Button { button });
        let done = Done {
            moved: state.moved.map(square_number),
            breaking: state.breaking,
            choices: state.choices.iter().copied().map(wall_number).collect(),
        };
        let turn = think::choose(&seen, me, &done, level, &ctx.random);
        match (state.phase, turn) {
            (Phase::Build, Some(turn)) => Some(Action::Move {
                object: in_hand(table, seat),
                to: wall_at(turn.wall).location(),
            }),
            (Phase::Choose, Some(turn)) => press(break_button(wall_at(turn.breaks?))),
            (_, Some(turn)) if turn.breaks.is_some() == state.breaking => Some(Action::Move {
                object: table.grid(Grid::Board).top(square_at(turn.from))?.id,
                to: square(square_at(turn.to)),
            }),
            // Through a wall or not: the button says which, before the move.
            _ => press("break".into()),
        }
    }

    fn status(seat: Option<Seat>, ctx: &ViewCtx<Self>) -> String {
        let state = &ctx.state;
        if let Some(result) = &ctx.result {
            let names: Vec<_> = result.winners.iter().map(|s| s.name()).collect();
            return match names.len() {
                0 => "Draw".into(),
                1 => format!("{} wins", names[0]),
                _ => format!("{} win", names.join(" and ")),
            };
        }
        let mut status = if seat == Some(state.turn) {
            String::from(match state.phase {
                Phase::Place => "Place a piece",
                Phase::Move if state.breaking => "Move through a wall",
                Phase::Move => "Move a piece",
                Phase::Choose => "Choose a wall to break",
                Phase::Build => "Build a wall beside it",
            })
        } else {
            let doing = match state.phase {
                Phase::Place => "to place a piece",
                Phase::Move => "to move",
                Phase::Choose => "to break a wall",
                Phase::Build => "to build a wall",
            };
            format!("{} {doing}", state.turn.name())
        };
        if let Some(deadline) = state.deadline {
            let left = deadline.saturating_sub(ctx.now).div_ceil(1000);
            status += &format!(" · {left} s");
        }
        status
    }

    fn ui(seat: Option<Seat>, ctx: &ViewCtx<Self>) -> Vec<Panel> {
        let state = &ctx.state;
        let three = state.order.len() + state.resigned.len() > 2;
        let position = position_of(&ctx.table);
        let playing = ctx.result.is_none();
        let panel = |id: &str, title: Option<&str>, place, body| Panel {
            id: id.into(),
            title: title.map(Into::into),
            place,
            pinned: false,
            body,
        };
        let mut panels = vec![];

        if playing && seat.is_some_and(|seat| state.order.contains(&seat)) {
            let options = ButtonOptions {
                confirm: Some("Yes, resign".into()),
                icon: Some(ButtonIcon::Flag),
                ..Default::default()
            };
            let resign = button_with("resign", "Resign", options);
            panels.push(panel("resign", None, PanelPlace::Top, vec![resign]));
        }

        let areas = position.areas();
        let cell = |text: &str| TableCell::Text(text.into());
        let mut head = vec![cell(""), cell("Squares")];
        if three {
            head.push(cell("Wallbreak"));
        }
        let row = |&seat: &Seat| {
            // While pieces are still going down, the whole board would be the first one's.
            let squares = match state.phase {
                Phase::Place => 0,
                _ => land_of(&areas, seat).total,
            };
            let mut row = vec![cell(seat.name()), TableCell::Number(squares as f64)];
            if three {
                let left = state.breaks[&seat] > 0;
                row.push(cell(if left { "ready" } else { "used" }));
            }
            row
        };
        let rows = state.order.iter().map(row).collect();
        let mut land = vec![UiNode::Table { head, rows }];
        for seat in &state.resigned {
            land.push(text_in(Tone::Muted, format!("{} resigned.", seat.name())));
        }
        panels.push(panel("land", Some("Land"), PanelPlace::Left, land));

        if playing && seat == Some(state.turn) {
            let mut actions = vec![];
            if state.phase == Phase::Choose {
                actions.push(text_in(Tone::Strong, "Which wall do you break?"));
                for &wall in &state.choices {
                    let label = format!("Between {}", wall.beside());
                    actions.push(button(break_button(wall), label));
                }
            } else if state.phase == Phase::Move && state.breaks[&state.turn] > 0 {
                let can_move = |breaking| !position.moves_of(state.turn, breaking).is_empty();
                if !can_move(false) {
                    actions.push(text("You're walled in: move through a wall to break it."));
                } else if state.breaking {
                    actions.push(text("Move through any one wall."));
                    actions.push(button("break", "Don't break a wall"));
                } else {
                    let options = ButtonOptions {
                        disabled: !can_move(true),
                        ..Default::default()
                    };
                    actions.push(button_with("break", "Break a wall", options));
                }
            }
            if !actions.is_empty() {
                panels.push(panel("actions", None, PanelPlace::Bottom, actions));
            }
        }

        let mut rules = vec![
            text("Move a piece, then click a side of it to build a wall."),
            text("□ goes 1–2 squares straight. ○ goes 1, then 1 more round a corner if you like."),
        ];
        if three {
            rules.push(text("Once a game, break a wall by moving through it."));
        }
        rules.push(text(
            "Once everyone is walled off, the most land wins. Shared land is nobody's.",
        ));
        rules.push(text_in(Tone::Muted, ABOUT));
        panels.push(panel(
            "rules",
            Some("How to play"),
            PanelPlace::Right,
            rules,
        ));
        panels
    }
}
