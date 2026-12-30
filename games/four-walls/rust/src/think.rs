//! How the computer chooses its turn. It plays the next few turns out in its head,
//! its own and the others', each taking the turn that's best for themselves. A turn
//! is a move and the wall built after it: a move is only as good as its wall. There
//! are far too many to follow them all, so it follows the few that look best at once.
//!
//! It judges where that leads by who is nearest to each square: everyone's pieces
//! go a step at a time, all at once, and a square counts for whoever gets there
//! first. It counts double if they're first by two steps or more, or if nobody else
//! can get there at all. So land that's closed off is worth no more than land held
//! from a distance: closing it early only takes a piece out of the game. But a turn
//! that ends the game with the most land is the best there is.
//!
//! It's asked for the move and for the wall one at a time. Asked for the wall, it
//! looks again from where its piece now is, and finds the one that goes with the move.

use std::cmp::Reverse;

use opentabletop_sdk::{Name, Random};

use crate::board::SIZE;

/// A square is `col + row * WIDE`: each row has a spare eighth square, which saves
/// looking out for the edges.
pub const WIDE: i32 = 8;

/// A player is their place in the order of play, from 0.
#[derive(Clone, Copy)]
pub struct Piece {
    pub owner: usize,
    /// A ○, not a □.
    pub round: bool,
    pub at: i32,
}

pub struct Position {
    pub pieces: Vec<Piece>,
    /// A wall is `2 * square` when it's to the right of that square, and one more
    /// when it's below it, a row on.
    pub walls: Vec<i32>,
    /// How many walls each player may still break.
    pub breaks: Vec<i32>,
}

/// How much of the turn is done.
#[derive(Default)]
pub struct Done {
    /// The square the piece has moved to, if it has.
    pub moved: Option<i32>,
    /// The move has to go through a wall.
    pub breaking: bool,
    /// The walls it must choose between to have broken.
    pub choices: Vec<i32>,
}

/// A whole turn: a move, the wall it breaks if any, and the wall built after it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Turn {
    pub from: i32,
    pub to: i32,
    pub breaks: Option<i32>,
    pub wall: i32,
}

#[derive(Clone, Copy, PartialEq, Eq, Name)]
pub enum Level {
    Easy,
    Medium,
    Hard,
}

/// How a level thinks.
struct Thinking {
    /// How many turns it plays out, its own and the others'.
    ahead: u32,
    /// How many of the turns that look best it follows, at each of them.
    wide: usize,
    /// How many positions it may look at in all: a count and not a time, so that it
    /// plays the same anywhere.
    positions: i32,
    /// How often, in 100 turns, it takes any of its better few without looking further.
    slips: i64,
}

impl Level {
    /// With three players there's more to work out in every position, and less that
    /// can be left out, so it follows fewer turns.
    fn thinking(self, players: usize) -> Thinking {
        let (ahead, wide, positions, slips) = match self {
            Level::Easy => (1, 0, 0, 30),
            Level::Medium => (2, usize::MAX, 2_000, 0),
            Level::Hard if players == 2 => (4, 12, 8_000, 0),
            Level::Hard => (4, 4, 2_500, 0),
        };
        Thinking {
            ahead,
            wide,
            positions,
            slips,
        }
    }
}

/// What a wall still to break is worth: as much as three squares held for sure.
const KEEP: i32 = 6;
/// What winning is worth.
const WON: i32 = 1_000;
/// More than any lead.
const MOST: i32 = 1_000_000;

// ---------------------------------------------------------------- the board

/// A bit for each square.
type Squares = u64;

/// The moves to each side of a square; the way back is two further on.
const STEPS: [i32; 4] = [1, WIDE, -1, -WIDE];

fn on_board(square: i32) -> bool {
    (0..SIZE * WIDE).contains(&square) && square % WIDE < SIZE
}

/// The place for a wall on a side of a square.
fn side(square: i32, way: usize) -> i32 {
    match way {
        0 | 1 => 2 * square + way as i32,
        _ => 2 * (square + STEPS[way]) + way as i32 - 2,
    }
}

struct Board {
    /// The squares with no wall to their right.
    right: Squares,
    /// And those with none below them.
    below: Squares,
    /// Which piece is on each square.
    on: [Option<usize>; (SIZE * WIDE) as usize],
    pieces: Vec<Piece>,
    breaks: Vec<i32>,
}

/// The most players there can be.
const PLAYERS: usize = 3;

/// What a position is worth to each player.
type Worth = [i32; PLAYERS];

impl Board {
    fn new(position: &Position) -> Board {
        let mut board = Board {
            // There's no way over the edges.
            right: 0x3f3f3f3f3f3f3f,
            below: 0x7f7f7f7f7f7f,
            on: [None; _],
            pieces: position.pieces.clone(),
            breaks: position.breaks.clone(),
        };
        for (i, piece) in position.pieces.iter().enumerate() {
            board.on[piece.at as usize] = Some(i);
        }
        for &wall in &position.walls {
            board.toggle(wall);
        }
        board
    }

    fn players(&self) -> usize {
        self.breaks.len()
    }

    /// Whether there's no wall at a place for one. At the edge, there's no place.
    fn gap(&self, wall: i32) -> bool {
        let gaps = if wall & 1 == 0 {
            self.right
        } else {
            self.below
        };
        wall >= 0 && gaps >> (wall >> 1) & 1 == 1
    }

    /// Builds a wall where there's none, or breaks the one there is.
    fn toggle(&mut self, wall: i32) {
        let gaps = match wall & 1 {
            0 => &mut self.right,
            _ => &mut self.below,
        };
        *gaps ^= 1 << (wall >> 1);
    }

    /// The turns `player` could take, or the ways to go on with one that's partly `done`.
    fn turns(&self, player: usize, done: &Done) -> Vec<Turn> {
        let mut turns = vec![];
        if let Some(at) = done.moved {
            match &done.choices[..] {
                [] => self.build(&mut turns, at, at, None),
                choices => {
                    for &wall in choices {
                        self.build(&mut turns, at, at, Some(wall));
                    }
                }
            }
            return turns;
        }
        if !done.breaking {
            self.moves(&mut turns, player, false);
        }
        if done.breaking || self.breaks[player] > 0 {
            self.moves(&mut turns, player, true);
        }
        turns
    }

    /// A move with each wall that can follow it: any free side of where it ends up
    /// will do, and the wall it broke is one.
    fn build(&self, turns: &mut Vec<Turn>, from: i32, to: i32, breaks: Option<i32>) {
        let sides = (0..4).map(|way| side(to, way));
        let free = sides.filter(|&wall| self.gap(wall) || Some(wall) == breaks);
        turns.extend(free.map(|wall| Turn {
            from,
            to,
            breaks,
            wall,
        }));
    }

    /// The moves of every piece: those through no wall, or those through exactly one.
    fn moves(&self, turns: &mut Vec<Turn>, player: usize, breaking: bool) {
        // Where a step leads, and the wall it has broken by then.
        let step = |at: i32, way: usize, through: Option<i32>| {
            let to = at + STEPS[way];
            if !on_board(to) || self.on[to as usize].is_some() {
                return None;
            }
            let wall = side(at, way);
            match self.gap(wall) {
                true => Some((to, through)),
                false if breaking && through.is_none() => Some((to, Some(wall))),
                false => None,
            }
        };
        for piece in self.pieces.iter().filter(|piece| piece.owner == player) {
            // A ○ gets round a corner two ways.
            let mut seen = vec![];
            let mut add = |to: i32, through: Option<i32>| {
                if through.is_some() == breaking && !seen.contains(&(to, through)) {
                    seen.push((to, through));
                    self.build(turns, piece.at, to, through);
                }
            };
            for way in 0..4 {
                let Some((at, through)) = step(piece.at, way, None) else {
                    continue;
                };
                add(at, through);
                let onward: &[usize] = match piece.round {
                    false => &[way],
                    true => &[(way + 1) % 4, (way + 3) % 4],
                };
                for &way in onward {
                    if let Some((to, through)) = step(at, way, through) {
                        add(to, through);
                    }
                }
            }
        }
    }

    fn take(&mut self, turn: Turn) {
        let piece = self.on[turn.from as usize].take();
        self.on[turn.to as usize] = piece;
        let piece = &mut self.pieces[piece.expect("a piece is there")];
        piece.at = turn.to;
        if let Some(wall) = turn.breaks {
            self.breaks[piece.owner] -= 1;
            self.toggle(wall);
        }
        self.toggle(turn.wall);
    }

    fn undo(&mut self, turn: Turn) {
        self.toggle(turn.wall);
        let piece = self.on[turn.to as usize].take();
        self.on[turn.from as usize] = piece;
        let piece = &mut self.pieces[piece.expect("a piece is there")];
        piece.at = turn.from;
        if let Some(wall) = turn.breaks {
            self.breaks[piece.owner] += 1;
            self.toggle(wall);
        }
    }

    // ------------------------------------------------------------ judging

    /// A set of squares, and every square a step from one of them with no wall between.
    fn spread(&self, from: Squares) -> Squares {
        from | (from & self.right) << 1
            | from >> 1 & self.right
            | (from & self.below) << WIDE
            | from >> WIDE & self.below
    }

    /// What the position is worth to each player, and whether the game is over: it
    /// is when no land is shared.
    ///
    /// Everyone's pieces go a step at a time, all at once, with walls and the others'
    /// pieces in the way. A square counts for whoever gets there first, and once more
    /// if that's by two steps or more, or if nobody else gets there at all.
    fn judge(&self) -> (Worth, bool) {
        let players = self.players();
        // The squares each player has got to.
        let mut reached = [0; PLAYERS];
        for piece in &self.pieces {
            reached[piece.owner] |= 1 << piece.at;
        }
        let all = reached.iter().fold(0, |all, own| all | own);
        let open = reached.map(|own| !(all & !own));
        // Those they're first to get to, and those they are by two steps or more.
        let mut near = [0; PLAYERS];
        let mut sure = [0; PLAYERS];
        loop {
            let mut next = [0; PLAYERS];
            for p in 0..players {
                next[p] = self.spread(reached[p]) & open[p];
            }
            let (both, both_next) = (shared(&reached), shared(&next));
            for p in 0..players {
                near[p] |= reached[p] & !both;
                sure[p] |= reached[p] & !both_next;
            }
            if next == reached {
                break;
            }
            reached = next;
        }
        let mut worth = [0; PLAYERS];
        for p in 0..players {
            worth[p] = (near[p].count_ones() + sure[p].count_ones()) as i32;
        }
        if shared(&reached) == 0 {
            // Nobody can get to anyone else: but pieces may be all that's in the way,
            // and those don't close land off. So once more, with only the walls.
            for own in &mut reached[..players] {
                loop {
                    let more = self.spread(*own);
                    if more == *own {
                        break;
                    }
                    *own = more;
                }
            }
        }
        if shared(&reached) != 0 {
            for (worth, breaks) in worth.iter_mut().zip(&self.breaks) {
                *worth += KEEP * breaks;
            }
            return (worth, false);
        }
        // The game is over, and each has two for every square of their land. Whoever
        // has the most has won, which beats any lead. (Level, the largest single area
        // decides it: that's left to luck.)
        let most = worth.into_iter().max().unwrap_or(0);
        let mut first = worth[..players].iter_mut().filter(|w| **w == most);
        if let (Some(winner), None) = (first.next(), first.next()) {
            *winner += WON;
        }
        (worth, true)
    }

    /// How far ahead of the best of the others `player` is.
    fn lead(&self, player: usize, worth: &Worth) -> i32 {
        let others = (0..self.players()).filter(|&p| p != player);
        let best = others.map(|p| worth[p]).max();
        worth[player] - best.expect("nobody plays alone")
    }
}

/// The squares that are in the sets of two players or more.
fn shared(sets: &[Squares; PLAYERS]) -> Squares {
    let [a, b, c] = sets;
    a & b | a & c | b & c
}

// ---------------------------------------------------------------- choosing

/// A turn, and where it leads.
struct Found {
    turn: Turn,
    /// What that's worth to everyone.
    worth: Worth,
    /// How far ahead it leaves whoever took it.
    lead: i32,
    /// Whether the game is over.
    over: bool,
}

struct Search {
    board: Board,
    /// How many positions it may still look at.
    left: i32,
    /// How many turns it follows from each.
    wide: usize,
    /// The best answer to the turn looked at last.
    killer: Option<Turn>,
}

impl Search {
    /// Where a turn leaves `mover` at once.
    fn try_turn(&mut self, mover: usize, turn: Turn) -> Found {
        self.board.take(turn);
        let (worth, over) = self.board.judge();
        self.board.undo(turn);
        self.left -= 1;
        Found {
            turn,
            worth,
            lead: self.board.lead(mover, &worth),
            over,
        }
    }

    /// Where each of `turns` leaves `mover` at once, the best first.
    fn tried(&mut self, mover: usize, turns: &[Turn]) -> Vec<Found> {
        let tried = turns.iter().map(|&turn| self.try_turn(mover, turn));
        let mut all: Vec<Found> = tried.collect();
        all.sort_by_key(|found| Reverse(found.lead));
        all
    }

    /// The best of `turns` for `mover`, looking `ahead` turns in all: after this one,
    /// the others take theirs in turn, each the best for themselves by the same
    /// reckoning.
    ///
    /// With two players, what's good for one is as bad for the other, which saves a
    /// lot of looking: `low` is the lead `mover` is already sure of from a turn tried
    /// before, and `high` the most the other one would let them have. It stops as soon
    /// as it finds as much as `high`.
    fn best(
        &mut self,
        mover: usize,
        mut turns: Vec<Turn>,
        ahead: u32,
        low: i32,
        high: i32,
    ) -> Option<Found> {
        let mut top: Option<Found> = None;
        if ahead <= 1 {
            // The answer that was best a moment ago is likely to be again: that one first.
            if let Some(likely) = turns.iter().position(|&turn| Some(turn) == self.killer) {
                turns.swap(0, likely);
            }
            for turn in turns {
                let found = self.try_turn(mover, turn);
                if top.as_ref().is_some_and(|top| found.lead <= top.lead) {
                    continue;
                }
                let enough = found.lead >= high;
                top = Some(found);
                if enough {
                    break;
                }
            }
            if let Some(top) = &top {
                self.killer = Some(top.turn);
            }
            return top;
        }
        let tried = self.tried(mover, &turns).into_iter();
        for mut found in tried.take(self.wide) {
            if top.is_some() && self.left <= 0 {
                break;
            }
            // Once nothing is shared the game is over, and nobody answers.
            if !found.over {
                self.board.take(found.turn);
                let sure = top.as_ref().map_or(low, |top| low.max(top.lead));
                let answer = self.answer(mover, ahead - 1, sure, high);
                self.board.undo(found.turn);
                if let Some(answer) = answer {
                    found.worth = answer.worth;
                    found.lead = self.board.lead(mover, &answer.worth);
                }
                // Not looked at as closely as the ones before: it only seems better.
                if top.is_some() && self.left <= 0 {
                    break;
                }
            }
            if top.as_ref().is_none_or(|top| found.lead > top.lead) {
                top = Some(found);
            }
            if top.as_ref().is_some_and(|top| top.lead >= high) {
                break;
            }
        }
        top
    }

    /// The best turn of whoever is next after `mover`. Whoever can't move is passed over.
    fn answer(&mut self, mover: usize, ahead: u32, low: i32, high: i32) -> Option<Found> {
        let players = self.board.players();
        let (low, high) = match players {
            2 => (-high, -low),
            _ => (-MOST, MOST),
        };
        (1..players).find_map(|k| {
            let next = (mover + k) % players;
            let turns = self.board.turns(next, &Done::default());
            self.best(next, turns, ahead, low, high)
        })
    }
}

fn search(board: Board, thinking: &Thinking) -> Search {
    Search {
        board,
        left: thinking.positions,
        wide: thinking.wide,
        killer: None,
    }
}

/// How many of its better turns a slip chooses between, at most; and never the worse half.
const SLIP: usize = 6;

fn slipped(count: usize, random: &Random) -> usize {
    random.int(0, SLIP.min(count.div_ceil(2)) as i64 - 1) as usize
}

/// The turn the computer takes as `player`, or how it goes on with one that's partly
/// `done`. `None` if there's none: only when the move has to go through a wall.
pub fn choose(
    position: &Position,
    player: usize,
    done: &Done,
    level: Level,
    random: &Random,
) -> Option<Turn> {
    let board = Board::new(position);
    let thinking = level.thinking(board.players());
    let turns = random.shuffle(&board.turns(player, done));
    // Nothing to think about.
    if turns.len() < 2 {
        return turns.first().copied();
    }
    let mut search = search(board, &thinking);
    if random.int(1, 100) <= thinking.slips {
        let tried = search.tried(player, &turns);
        return Some(tried[slipped(turns.len(), random)].turn);
    }
    let best = search.best(player, turns, thinking.ahead, -MOST, MOST);
    best.map(|found| found.turn)
}

/// How far a square is from the edge.
fn inset(square: i32) -> i32 {
    let (col, row) = (square % WIDE, square / WIDE);
    col.min(row).min(SIZE - 1 - col).min(SIZE - 1 - row)
}

/// The square the computer puts a piece on, as `player`: where it's nearest to the
/// most squares, and toward the middle.
pub fn place(position: &Position, player: usize, level: Level, random: &Random) -> i32 {
    let mut board = Board::new(position);
    let empty = |&at: &i32| on_board(at) && board.on[at as usize].is_none();
    let empty: Vec<i32> = (0..SIZE * WIDE).filter(empty).collect();
    let mut squares = random.shuffle(&empty);
    let piece = board.pieces.len();
    board.pieces.push(Piece {
        owner: player,
        round: false,
        at: 0,
    });
    squares.sort_by_cached_key(|&at| {
        board.pieces[piece].at = at;
        let (worth, _) = board.judge();
        Reverse(board.lead(player, &worth) * 4 + inset(at))
    });
    let slip = random.int(1, 100) <= level.thinking(board.players()).slips;
    let one = match slip {
        true => slipped(squares.len(), random),
        false => 0,
    };
    squares[one]
}

#[cfg(test)]
mod tests {
    use super::*;

    const LEVELS: [Level; 3] = [Level::Easy, Level::Medium, Level::Hard];

    /// "C4" as a square: columns from A, rows from 1 at the top.
    fn square(name: &str) -> i32 {
        let name = name.as_bytes();
        i32::from(name[0] - b'A') + i32::from(b'7' - name[1]) * WIDE
    }

    fn wall(a: &str, b: &str) -> i32 {
        let (a, b) = (square(a), square(b));
        2 * a.min(b) + i32::from((a - b).abs() == WIDE)
    }

    /// The turn a level takes as the first of two players, unless it slips. A piece
    /// is its player, its sign and its square. With `moved`, the move is made, and
    /// this is the wall. `first` is which turn it happens to look at first.
    fn turn(
        level: Level,
        pieces: [(usize, char, &str); 4],
        walls: &[(&str, &str)],
        moved: Option<&str>,
        first: usize,
    ) -> Turn {
        let pieces = pieces.map(|(owner, sign, at)| Piece {
            owner,
            round: sign == '○',
            at: square(at),
        });
        let board = Board::new(&Position {
            pieces: pieces.into(),
            walls: walls.iter().map(|(a, b)| wall(a, b)).collect(),
            breaks: vec![0, 0],
        });
        let done = Done {
            moved: moved.map(square),
            ..Default::default()
        };
        let mut turns = board.turns(0, &done);
        let first = first % turns.len();
        turns.rotate_left(first);
        let thinking = level.thinking(2);
        let best = search(board, &thinking).best(0, turns, thinking.ahead, -MOST, MOST);
        best.unwrap().turn
    }

    /// A wall across the board between rows 3 and 4, but for the last square: 21
    /// squares on one side, 28 on the other.
    const ACROSS: [(&str, &str); 6] = [
        ("A3", "A4"),
        ("B3", "B4"),
        ("C3", "C4"),
        ("D3", "D4"),
        ("E3", "E4"),
        ("F3", "F4"),
    ];

    #[test]
    fn it_ends_the_game_when_that_wins_it_and_not_when_that_loses_it() {
        let last = wall("G4", "G3");
        for level in LEVELS {
            for first in [0, 7, 14, 21] {
                // On the larger side: to G4, and the last wall.
                let larger = [
                    (0, '□', "F4"),
                    (0, '○', "B6"),
                    (1, '□', "D2"),
                    (1, '○', "B1"),
                ];
                let wins = turn(level, larger, &ACROSS, None, first);
                assert_eq!(
                    (wins.from, wins.to, wins.wall),
                    (square("F4"), square("G4"), last)
                );
                // On the smaller side, the same wall would lose.
                let smaller = [
                    (0, '□', "F3"),
                    (0, '○', "B1"),
                    (1, '□', "D5"),
                    (1, '○', "B6"),
                ];
                assert_ne!(turn(level, smaller, &ACROSS, None, first).wall, last);
            }
        }
    }

    #[test]
    fn its_wall_goes_with_its_move_so_it_doesnt_wall_itself_in() {
        // Its □ has gone to A2, and can build toward B2 or toward A1. The first
        // shuts it in with A1.
        let pieces = [
            (0, '□', "A2"),
            (0, '○', "E5"),
            (1, '□', "D4"),
            (1, '○', "F2"),
        ];
        for level in LEVELS {
            for first in 0..2 {
                let walls = [("A2", "A3"), ("A1", "B1")];
                let turn = turn(level, pieces, &walls, Some("A2"), first);
                assert_eq!(turn.wall, wall("A2", "A1"));
            }
        }
    }
}
