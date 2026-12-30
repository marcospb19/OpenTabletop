//! Four in a Row: plays like Connect Four. The rules are old and nobody's to own;
//! the name "Connect Four" is a trademark, so this pack goes by the game's generic
//! one.
//!
//! Rules: a frame seven columns wide and six holes tall. Red goes first. On your
//! turn, drop one of your discs into a column with room in it; it falls to the
//! lowest empty hole. Four of your discs in a line (across, up or diagonally) wins.
//! A full frame with no line is a draw.
//!
//! The frame stands up on the table, facing the players, who both sit in front of
//! it. A disc dropped anywhere over a column falls to the bottom of it.
//!
//! The computer can play either side, at three levels: see `think.rs`.

mod think;

use opentabletop_sdk::{
    Action, BotCtx, Cell, Filter, Game, GameResult, HandleCtx, Intent, Location, Name, NoNames,
    ObjectId, Panel, PanelPlace, Part, Rejection, SetupCtx, SpawnOptions, Tone, Value, ViewCtx,
    export_game, json, text_in,
};
use serde::{Deserialize, Serialize};
use think::{COLS, Hole, Holes, Level, ROWS};

const CELL: usize = 5;
/// Discs each player has: enough to fill half the frame.
const DISCS: usize = COLS * ROWS / 2;
const ABOUT: &str = "Plays like Connect Four, a game by Howard Wexler and Ned Strongin.";

// ---------------------------------------------------------------- names

#[derive(Clone, Copy, PartialEq, Eq, Name)]
enum Seat {
    Red,
    Yellow,
}

impl Seat {
    fn name(self) -> &'static str {
        match self {
            Seat::Red => "Red",
            Seat::Yellow => "Yellow",
        }
    }

    fn other(self) -> Seat {
        match self {
            Seat::Red => Seat::Yellow,
            Seat::Yellow => Seat::Red,
        }
    }
}

impl Part for Seat {
    fn describe(self) -> Value {
        let color = match self {
            Seat::Red => "#d23a32",
            Seat::Yellow => "#e8b923",
        };
        // Both players sit in front of the frame.
        json!({ "name": self.name(), "color": color, "side": 0 })
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Name)]
enum Grid {
    Frame,
}

impl Part for Grid {
    fn describe(self) -> Value {
        let supplies = Seat::ALL.iter().map(|&s| (s.id(), Area::Discs(s).id()));
        // The holes of the frame, row 0 at the bottom, above its 2 cm border.
        json!({
            "upright": true,
            "elevation": 2,
            "at": [0, -4],
            "cols": COLS,
            "rows": ROWS,
            "cell": CELL,
            // On your turn, point at a column and click: your next disc falls in.
            "drop": Value::from_iter(supplies),
        })
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Name)]
enum Area {
    #[name("{0}-discs")]
    Discs(Seat),
}

impl Part for Area {
    fn describe(self) -> Value {
        // In front of the frame, where both players can reach them.
        let x = match self {
            Area::Discs(Seat::Red) => -10.5,
            Area::Discs(Seat::Yellow) => 10.5,
        };
        json!({ "at": [x, 12], "size": [18, 12] })
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Name)]
enum Proto {
    Frame,
    #[name("{0}-disc")]
    Disc(Seat),
}

impl Part for Proto {
    fn describe(self) -> Value {
        match self {
            Proto::Frame => json!({
                // Standing, with a 2 cm border round the holes; thick enough to hold a disc.
                "appearance": {
                    "shape": "board",
                    "size": [COLS * CELL + 4, ROWS * CELL + 4],
                    "thickness": 1.4,
                    "image": "frame",
                    "color": "#2456b0",
                    "upright": true,
                },
                "fixed": true,
            }),
            Proto::Disc(Seat::Red) => disc("#d23a32", "red", "red-won"),
            Proto::Disc(Seat::Yellow) => disc("#f0c23a", "yellow", "yellow-won"),
        }
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Name)]
enum Look {
    Disc,
    Won,
}

fn disc(color: &str, image: &str, win: &str) -> Value {
    json!({
        "appearance": { "shape": "token", "diameter": 4.4, "height": 0.9, "color": color, "image": image },
        // Lit up when the disc is part of the winning line.
        "states": { (Look::Disc.id()): {}, (Look::Won.id()): { "image": win } },
        "physics": false,
    })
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
}

type SeenTable = opentabletop_sdk::SeenTable<FourInARow>;

// ---------------------------------------------------------------- the frame

fn cell(col: usize, row: usize) -> Cell {
    Cell::new(col as i32, row as i32)
}

/// Who has a disc in each hole, by `[col][row]`.
type Discs = [[Option<Seat>; ROWS]; COLS];

fn discs(table: &SeenTable) -> Discs {
    let frame = table.grid(Grid::Frame);
    std::array::from_fn(|col| std::array::from_fn(|row| frame.top(cell(col, row))?.owner))
}

/// Where a disc dropped into `col` comes to rest, or `None` if the column is full.
fn landing(table: &SeenTable, col: usize) -> Option<Cell> {
    let row = discs(table)[col].iter().position(Option::is_none)?;
    Some(cell(col, row))
}

/// Every hole a disc can land in right now: one per column with room.
fn landings(table: &SeenTable) -> Vec<Cell> {
    (0..COLS).filter_map(|col| landing(table, col)).collect()
}

const LINES: [(i32, i32); 4] = [(1, 0), (0, 1), (1, 1), (1, -1)];

/// The longest line of `seat`'s discs through `at`, if it's four or more.
fn line(discs: &Discs, at: Cell, seat: Seat) -> Option<Vec<Cell>> {
    let mine = |c: Cell| {
        let hole = |(col, row): (usize, usize)| discs.get(col)?.get(row).copied()?;
        let on = usize::try_from(c.col).ok().zip(usize::try_from(c.row).ok());
        on.and_then(hole) == Some(seat)
    };
    LINES.iter().find_map(|(dc, dr)| {
        let mut cells = vec![at];
        for sign in [1, -1] {
            let along = (1..).map(|k| Cell::new(at.col + sign * k * dc, at.row + sign * k * dr));
            cells.extend(along.take_while(|&c| mine(c)));
        }
        (cells.len() >= 4).then_some(cells)
    })
}

// ---------------------------------------------------------------- the game

struct FourInARow;

export_game!(FourInARow);

impl Game for FourInARow {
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
            "id": "org.tabletop.four-in-a-row",
            "name": "Four in a Row",
            "about": ABOUT,
            "version": "0.1.0",
            "sdk": 0,
            "assets": {
                "cover": image("cover.webp"),
                "frame": image("frame.svg"),
                "red": image("red.svg"),
                "red-won": image("red-won.svg"),
                "yellow": image("yellow.svg"),
                "yellow-won": image("yellow-won.svg"),
            },
            "objects": [{ "proto": Proto::Frame, "at": { "free": [0, 0, -4] } }],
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
        for &seat in Seat::ALL {
            let supply = Location::area(Area::Discs(seat));
            let options = SpawnOptions {
                owner: Some(seat),
                state: Some(Look::Disc),
                ..Default::default()
            };
            for _ in 0..DISCS {
                ctx.table.spawn(Proto::Disc(seat), supply, &options);
            }
        }
        ctx.set_active(&[Seat::Red]);
        State { turn: Seat::Red }
    }

    fn handle(intent: &Intent<Self>, ctx: &mut HandleCtx<Self>) -> Result<(), Rejection> {
        let Intent::Move {
            seat: mover,
            object,
            from,
            to,
        } = intent
        else {
            return ctx.reject("Drop your discs into the frame.");
        };
        let seat = ctx.state.turn;
        if *mover != seat {
            return ctx.reject("It isn't your turn.");
        }
        let piece = match ctx.table.object(*object) {
            Some(piece) if piece.owner == Some(seat) => piece,
            _ => return ctx.reject("That isn't one of your discs."),
        };
        let frame = ctx.table.grid(Grid::Frame);
        if frame.cell_of(from).is_some() {
            return ctx.reject("A disc stays where it fell.");
        }
        let Some(to) = frame.cell_of(to) else {
            return ctx.reject("Drop it into one of the frame's columns.");
        };
        let Some(at) = landing(&ctx.table, to.col as usize) else {
            return ctx.reject("That column is full.");
        };

        ctx.perform();
        // It falls to the bottom of the column.
        if at.row != to.row {
            ctx.table.move_to(piece.id, Location::cell(Grid::Frame, at));
        }
        ctx.log(format!(
            "{} drops a disc in column {}",
            seat.name(),
            at.col + 1
        ));

        if let Some(won) = line(&discs(&ctx.table), at, seat) {
            for disc in won.into_iter().filter_map(|cell| frame.top(cell)) {
                ctx.table.set_state(disc.id, Look::Won);
            }
            ctx.end(GameResult {
                winners: vec![seat],
                reason: format!("{} connects four.", seat.name()),
                points: vec![(seat, 1.0)],
                next: None,
            });
            return Ok(());
        }
        if landings(&ctx.table).is_empty() {
            ctx.end(GameResult {
                reason: "The frame is full.".into(),
                ..Default::default()
            });
            return Ok(());
        }
        ctx.state.turn = seat.other();
        ctx.set_active(&[ctx.state.turn]);
        Ok(())
    }

    fn hints(seat: Seat, object: ObjectId, ctx: &ViewCtx<Self>) -> Vec<Location<Self>> {
        let table = &ctx.table;
        let playable = ctx.result.is_none()
            && seat == ctx.state.turn
            && table.object(object).is_some_and(|o| {
                o.owner == Some(seat) && table.grid(Grid::Frame).cell_of(&o.location).is_none()
            });
        if !playable {
            return vec![];
        }
        landings(table)
            .into_iter()
            .map(|at| Location::cell(Grid::Frame, at))
            .collect()
    }

    fn bot(seat: Seat, ctx: &BotCtx<Self>) -> Option<Action<Self>> {
        let holes: Holes = discs(&ctx.table).map(|column| {
            column.map(|who| match who {
                None => Hole::Empty,
                Some(who) if who == seat => Hole::Mine,
                Some(_) => Hole::Theirs,
            })
        });
        let col = think::choose(&holes, ctx.options.level, &ctx.random);
        let discs = ctx.table.objects(&Filter::new().area(Area::Discs(seat)));
        let disc = ctx.random.pick(&discs);
        let at = landing(&ctx.table, col)?;
        Some(Action::Move {
            object: disc.id,
            to: Location::cell(Grid::Frame, at),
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
        match seat == Some(turn) {
            true => "Your move".into(),
            false => format!("{} to move", turn.name()),
        }
    }

    fn ui(_seat: Option<Seat>, _ctx: &ViewCtx<Self>) -> Vec<Panel> {
        vec![Panel {
            id: "rules".into(),
            title: Some("How to play".into()),
            place: PanelPlace::Right,
            pinned: false,
            body: vec![
                text_in(
                    Tone::Muted,
                    "Take turns dropping a disc into a column. It falls to the lowest empty hole.",
                ),
                text_in(
                    Tone::Strong,
                    "Get four of your discs in a line, across, up or diagonally, to win.",
                ),
                text_in(Tone::Muted, "If the frame fills up first, it's a draw."),
                text_in(Tone::Muted, ABOUT),
            ],
        }]
    }
}
