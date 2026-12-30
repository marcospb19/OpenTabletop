//! Checkers (American or English draughts).
//!
//! Rules: a board of eight by eight, played on the dark squares. Black moves first.
//! Men move and capture diagonally forward; kings both ways. Captures are compulsory,
//! and a capturing piece must keep jumping while it can, except that a man crowned by
//! a jump ends the turn. A player with no legal move on their turn loses. It's a draw
//! when the same position comes up for the third time, or after 40 moves each without
//! a capture or a man moved.
//!
//! The computer can play either side, at three levels: see `think.rs`.

mod think;

use opentabletop_sdk::{
    Action, BotCtx, Cell, Filter, Game, GameResult, HandleCtx, Intent, Location, Name, NoNames,
    Object, ObjectId, Part, Rejection, SetupCtx, SpawnOptions, Value, ViewCtx, export_game, json,
};
use serde::{Deserialize, Serialize};
use think::{Level, SIZE, Side, Squares};

const CELL: usize = 5;

/// How many moves, both sides' together, may go by without a capture or a man moved.
const QUIET: usize = 80;

// ---------------------------------------------------------------- names

#[derive(Clone, Copy, PartialEq, Eq, Name)]
enum Seat {
    Black,
    Red,
}

impl Seat {
    fn name(self) -> &'static str {
        match self {
            Seat::Black => "Black",
            Seat::Red => "Red",
        }
    }

    fn color(self) -> &'static str {
        match self {
            Seat::Black => "#222",
            Seat::Red => "#c22",
        }
    }

    fn other(self) -> Seat {
        match self {
            Seat::Black => Seat::Red,
            Seat::Red => Seat::Black,
        }
    }

    /// The seat as `think.rs` knows it.
    fn side(self) -> Side {
        match self {
            Seat::Black => think::BLACK,
            Seat::Red => think::RED,
        }
    }

    /// Which way its men go: up the rows, or down.
    fn forward(self) -> i32 {
        self.side().into()
    }

    /// The row where its men are crowned.
    fn crown_row(self) -> i32 {
        match self {
            Seat::Black => SIZE as i32 - 1,
            Seat::Red => 0,
        }
    }
}

impl Part for Seat {
    fn describe(self) -> Value {
        let side = match self {
            Seat::Black => 0,
            Seat::Red => 180,
        };
        json!({ "name": self.name(), "color": self.color(), "side": side })
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Name)]
enum Grid {
    Board,
}

impl Part for Grid {
    fn describe(self) -> Value {
        // Row 0 is black's back row; a1 is dark.
        let dark = |row| if row % 2 == 0 { "x." } else { ".x" };
        let rows = (0..SIZE).map(|row| dark(row).repeat(SIZE / 2));
        json!({
            "at": [0, 0],
            "cols": SIZE,
            "rows": SIZE,
            "cell": CELL,
            "mask": Value::from_iter(rows),
        })
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Name)]
enum Area {
    /// The pieces a seat has captured.
    #[name("taken-by-{0}")]
    TakenBy(Seat),
}

impl Part for Area {
    fn describe(self) -> Value {
        let at = match self {
            Area::TakenBy(Seat::Black) => [28, 10],
            Area::TakenBy(Seat::Red) => [-28, -10],
        };
        json!({ "at": at, "size": [10, 20] })
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Name)]
enum Proto {
    Board,
    #[name("{0}-piece")]
    Piece(Seat),
}

#[derive(Clone, Copy, PartialEq, Eq, Name)]
enum Look {
    Man,
    King,
}

impl Part for Proto {
    fn describe(self) -> Value {
        match self {
            Proto::Board => {
                let size = SIZE * CELL + 4;
                json!({
                    "appearance": { "shape": "board", "size": [size, size], "thickness": 1.5, "image": "board" },
                    "fixed": true,
                })
            }
            Proto::Piece(seat) => json!({
                "appearance": { "shape": "token", "diameter": 4, "height": 0.8, "color": seat.color() },
                // A crowned piece is two high, with a gold ring.
                "states": {
                    (Look::Man.id()): {},
                    (Look::King.id()): { "height": 1.6, "ring": "#d8b13a" },
                },
                "physics": false,
            }),
        }
    }
}

fn image(path: &str) -> Value {
    json!({ "kind": "image", "path": path })
}

#[derive(Deserialize)]
struct Options {
    level: Level,
}

#[derive(Serialize, Deserialize)]
struct State {
    turn: Seat,
    /// The piece that has to keep jumping this turn, if any.
    jumping: Option<ObjectId>,
    /// The positions since the last capture or man's move, by name: none from before
    /// can come up again.
    history: Vec<String>,
}

type Piece = Object<Checkers>;
type Board = opentabletop_sdk::Grid<Checkers>;
type SeenTable = opentabletop_sdk::SeenTable<Checkers>;

// ---------------------------------------------------------------- where pieces can go

/// The ways a piece goes, one square at a time.
fn directions(piece: &Piece) -> Vec<Cell> {
    let forward = piece.owner.map_or(0, Seat::forward);
    let mut ways = vec![Cell::new(-1, forward), Cell::new(1, forward)];
    if piece.state == Some(Look::King) {
        ways.extend([Cell::new(-1, -forward), Cell::new(1, -forward)]);
    }
    ways
}

/// Where a piece can jump to, over one of the other side's.
fn captures(board: &Board, piece: &Piece) -> Vec<Cell> {
    let Some(from) = board.cell_of(&piece.location) else {
        return vec![];
    };
    let mut cells = vec![];
    for way in directions(piece) {
        let over = from.shifted(way);
        let land = over.shifted(way);
        let theirs = board.top(over).is_some_and(|o| o.owner != piece.owner);
        if theirs && board.usable(land) && board.top(land).is_none() {
            cells.push(land);
        }
    }
    cells
}

/// Where a piece can go without a capture.
fn steps(board: &Board, piece: &Piece) -> Vec<Cell> {
    let Some(from) = board.cell_of(&piece.location) else {
        return vec![];
    };
    let mut cells: Vec<Cell> = directions(piece)
        .into_iter()
        .map(|way| from.shifted(way))
        .collect();
    cells.retain(|&to| board.usable(to) && board.top(to).is_none());
    cells
}

/// A seat's pieces that are still on the board.
fn pieces(table: &SeenTable, seat: Seat) -> Vec<Piece> {
    table.objects(&Filter::new().grid(Grid::Board).owner(seat))
}

fn must_capture(table: &SeenTable, seat: Seat) -> bool {
    let board = table.grid(Grid::Board);
    pieces(table, seat)
        .iter()
        .any(|piece| !captures(&board, piece).is_empty())
}

fn has_any_move(table: &SeenTable, seat: Seat) -> bool {
    let board = table.grid(Grid::Board);
    pieces(table, seat)
        .iter()
        .any(|piece| !steps(&board, piece).is_empty() || !captures(&board, piece).is_empty())
}

/// Where `piece` may go right now, given whose turn it is.
fn targets(table: &SeenTable, state: &State, piece: &Piece) -> Vec<Cell> {
    let another_is_jumping = state.jumping.is_some_and(|id| id != piece.id);
    if piece.owner != Some(state.turn) || another_is_jumping {
        return vec![];
    }
    let board = table.grid(Grid::Board);
    if state.jumping.is_some() || must_capture(table, state.turn) {
        captures(&board, piece)
    } else {
        steps(&board, piece)
    }
}

// ---------------------------------------------------------------- the board, for think.rs

fn square_of(cell: Cell) -> usize {
    cell.col as usize + cell.row as usize * SIZE
}

fn cell_of(square: usize) -> Cell {
    Cell::new((square % SIZE) as i32, (square / SIZE) as i32)
}

fn squares(table: &SeenTable) -> Squares {
    let mut squares = [0; SIZE * SIZE];
    for &seat in Seat::ALL {
        for piece in pieces(table, seat) {
            if let Location::Cell { cell, .. } = piece.location {
                let king = piece.state == Some(Look::King);
                squares[square_of(cell)] = seat.side() * if king { 2 } else { 1 };
            }
        }
    }
    squares
}

/// The name of the position, with `turn` to move.
fn position_name(table: &SeenTable, turn: Seat) -> String {
    think::position_name(&squares(table), turn.side())
}

// ---------------------------------------------------------------- the game

/// A square's name on the board: `a1` is in black's left corner.
fn cell_name(cell: Cell) -> String {
    format!("{}{}", (b'a' + cell.col as u8) as char, cell.row + 1)
}

fn draw(reason: impl Into<String>) -> GameResult<Checkers> {
    GameResult {
        reason: reason.into(),
        ..Default::default()
    }
}

struct Checkers;

export_game!(Checkers);

impl Game for Checkers {
    type Seat = Seat;
    type Grid = Grid;
    type Area = Area;
    type Pile = NoNames;
    type Hand = NoNames;
    type Proto = Proto;
    type Look = Look;
    type Options = Options;
    type State = State;
    const COMPUTERS: bool = true;

    fn manifest() -> Value {
        json!({
            "id": "org.tabletop.checkers",
            "name": "Checkers",
            "about": "Simple moves, forced jumps, and kings that go both ways!",
            "version": "0.1.0",
            "sdk": 0,
            "assets": {
                "cover": image("cover.webp"),
                "board": image("board.svg"),
            },
            "objects": [{ "proto": Proto::Board, "at": { "free": [0, 0, 0] } }],
            "options": {
                "level": {
                    "label": "How well the computer plays",
                    "choices": Level::ALL,
                    "default": Level::Medium,
                },
            },
        })
    }

    fn setup(ctx: &SetupCtx<Self>) -> State {
        let board = ctx.table.grid(Grid::Board);
        for (seat, rows) in [(Seat::Black, 0..=2), (Seat::Red, 5..=7)] {
            let options = SpawnOptions {
                owner: Some(seat),
                state: Some(Look::Man),
                ..Default::default()
            };
            for cell in board.cells().into_iter().filter(|c| rows.contains(&c.row)) {
                let at = Location::cell(Grid::Board, cell);
                ctx.table.spawn(Proto::Piece(seat), at, &options);
            }
        }
        ctx.set_active(&[Seat::Black]);
        State {
            turn: Seat::Black,
            jumping: None,
            history: vec![position_name(&ctx.table, Seat::Black)],
        }
    }

    fn handle(intent: &Intent<Self>, ctx: &mut HandleCtx<Self>) -> Result<(), Rejection> {
        let Intent::Move {
            seat: mover,
            object,
            from,
            to,
        } = intent
        else {
            return ctx.reject("In checkers you can only move pieces.");
        };
        let seat = ctx.state.turn;
        if *mover != seat {
            return ctx.reject("It isn't your turn.");
        }
        let piece = match ctx.table.object(*object) {
            Some(piece) if piece.owner == Some(seat) => piece,
            _ => return ctx.reject("That isn't your piece."),
        };
        let board = ctx.table.grid(Grid::Board);
        let Some(to) = board.cell_of(to) else {
            return ctx.reject("Pieces stay on the dark squares of the board.");
        };
        let allowed = targets(&ctx.table, &ctx.state, &piece).contains(&to);
        // A piece that was captured isn't on the board, and can't go anywhere either.
        let (true, Some(from)) = (allowed, board.cell_of(from)) else {
            return ctx.reject(if ctx.state.jumping.is_some() {
                "You must keep jumping with the same piece."
            } else if must_capture(&ctx.table, seat) {
                "A capture is available, so you must take it."
            } else {
                "Pieces move one square diagonally forward; kings move both ways."
            });
        };

        let jumped = (to.row - from.row).abs() == 2;
        if jumped {
            let over = Cell::new((from.col + to.col) / 2, (from.row + to.row) / 2);
            let taken = board.top(over).expect("it jumps over a piece");
            let area = Location::area(Area::TakenBy(seat));
            ctx.table.move_to(taken.id, area);
        }
        ctx.perform();

        let man = piece.state == Some(Look::Man);
        let crowned = man && to.row == seat.crown_row();
        if crowned {
            ctx.table.set_state(piece.id, Look::King);
        }
        ctx.log(format!(
            "{} {}{}{}{}",
            seat.name(),
            cell_name(from),
            if jumped { "×" } else { "–" },
            cell_name(to),
            if crowned { " (crowned)" } else { "" },
        ));

        if jumped && !crowned {
            let moved = ctx.table.object(piece.id);
            if moved.is_some_and(|piece| !captures(&board, &piece).is_empty()) {
                ctx.state.jumping = Some(piece.id);
                return Ok(());
            }
        }

        let next = seat.other();
        ctx.state.jumping = None;
        ctx.state.turn = next;
        ctx.set_active(&[next]);
        if !has_any_move(&ctx.table, next) {
            ctx.end(GameResult {
                winners: vec![seat],
                reason: format!("{} has no legal move.", next.name()),
                points: vec![(seat, 1.0)],
                next: None,
            });
            return Ok(());
        }

        let now = position_name(&ctx.table, next);
        if jumped || man {
            ctx.state.history.clear();
        }
        ctx.state.history.push(now.clone());
        let history = &ctx.state.history;
        if history.iter().filter(|&then| *then == now).count() == 3 {
            ctx.end(draw("The same position, three times."));
        } else if history.len() > QUIET {
            let each = QUIET / 2;
            ctx.end(draw(format!(
                "{each} moves each without a capture or a man moved."
            )));
        }
        Ok(())
    }

    fn hints(seat: Seat, object: ObjectId, ctx: &ViewCtx<Self>) -> Vec<Location<Self>> {
        match ctx.table.object(object) {
            Some(piece) if piece.owner == Some(seat) => targets(&ctx.table, &ctx.state, &piece)
                .into_iter()
                .map(|to| Location::cell(Grid::Board, to))
                .collect(),
            _ => vec![],
        }
    }

    fn bot(seat: Seat, ctx: &BotCtx<Self>) -> Option<Action<Self>> {
        let board = ctx.table.grid(Grid::Board);
        let jumper = ctx.state.jumping.and_then(|id| ctx.table.object(id));
        let jumping = jumper.and_then(|piece| board.cell_of(&piece.location));
        let (from, to) = think::choose(
            &squares(&ctx.table),
            seat.side(),
            jumping.map(square_of),
            &ctx.state.history,
            ctx.options.level,
            &ctx.random,
        );
        Some(Action::Move {
            object: board.top(cell_of(from))?.id,
            to: Location::cell(Grid::Board, cell_of(to)),
        })
    }

    fn status(seat: Option<Seat>, ctx: &ViewCtx<Self>) -> String {
        if let Some(result) = &ctx.result {
            return match result.winners.first() {
                Some(winner) => format!("{} wins", winner.name()),
                None => "Draw".into(),
            };
        }
        let turn = ctx.state.turn;
        if seat != Some(turn) {
            return format!("{} to move", turn.name());
        }
        match ctx.state.jumping {
            Some(_) => "Keep jumping".into(),
            None => "Your move".into(),
        }
    }
}
