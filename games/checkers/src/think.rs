//! How the computer chooses a move. It plays the next few turns out in its head,
//! both sides at their best (a negamax search with alpha-beta pruning), never
//! stopping while something can be captured, and judges where that leads by the
//! pieces left and where they stand.
//!
//! Only numbers in and out, so it can be tried without a table.

use std::cmp::Reverse;
use std::sync::LazyLock;

use opentabletop_sdk::{Name, Random};

pub const SIZE: usize = 8;

/// Whose turn it is: `BLACK`, who goes up the rows, or `RED`. The other side is `-side`.
pub type Side = i8;
pub const BLACK: Side = 1;
pub const RED: Side = -1;

/// What's on each square, `col + row * SIZE`: 1 is a man and 2 a king, below 0 if
/// they're red's, and 0 is nothing. So a piece is `side`'s if `piece * side > 0`.
pub type Squares = [i8; SIZE * SIZE];

#[derive(Clone, Copy, PartialEq, Eq, Name)]
pub enum Level {
    Easy,
    Medium,
    Hard,
}

/// How a level thinks.
struct Thinking {
    /// How many turns ahead it looks, at most.
    ahead: u32,
    /// How many positions it may look at in all: a count and not a time, so that
    /// it plays the same anywhere.
    positions: u32,
    /// How often, in 100 moves, it plays one it hasn't thought about.
    slips: i64,
}

impl Level {
    fn thinking(self) -> Thinking {
        let (ahead, positions, slips) = match self {
            Level::Easy => (1, 500, 25),
            Level::Medium => (3, 1_000, 0),
            Level::Hard => (30, 1_200, 0),
        };
        Thinking {
            ahead,
            positions,
            slips,
        }
    }
}

/// A position and whose turn it is, in a few letters: the same for two that are the same.
pub fn position_name(squares: &Squares, side: Side) -> String {
    let dark = (0..squares.len()).filter(|i| (i + i / SIZE).is_multiple_of(2));
    let mut name: String = dark
        .map(|i| match squares[i] {
            0 => 'o',
            1 => 'b',
            2 => 'B',
            -1 => 'r',
            _ => 'R',
        })
        .collect();
    name.push(if side == BLACK { 'b' } else { 'r' });
    name
}

// ---------------------------------------------------------------- the board

/// The board has a border one square wide, which saves looking out for the edges.
const WIDE: usize = SIZE + 2;
/// What's on the squares of the border.
const EDGE: i8 = 9;

/// The squares with the border round them. It's small, so each turn is played on a
/// copy of it: then there's nothing to take back.
type Board = [i8; WIDE * WIDE];

/// Where one of the `Squares` is on the board, and back.
const fn to_board(square: usize) -> usize {
    (square / SIZE + 1) * WIDE + square % SIZE + 1
}
const fn to_square(c: usize) -> usize {
    row_of(c) * SIZE + col_of(c)
}

const fn row_of(c: usize) -> usize {
    c / WIDE - 1
}
const fn col_of(c: usize) -> usize {
    c % WIDE - 1
}

/// The dark squares, which are all that's played on.
const DARK: [usize; SIZE * SIZE / 2] = {
    let mut dark = [0; SIZE * SIZE / 2];
    let mut i = 0;
    while i < dark.len() {
        let row = i / (SIZE / 2);
        // The first dark square is in column 0 on even rows, and in column 1 on odd ones.
        dark[i] = to_board(2 * i + row % 2);
        i += 1;
    }
    dark
};

fn board_of(squares: &Squares) -> Board {
    let mut board = [EDGE; WIDE * WIDE];
    for (i, &piece) in squares.iter().enumerate() {
        board[to_board(i)] = piece;
    }
    board
}

fn squares_of(board: &Board) -> Squares {
    std::array::from_fn(|i| board[to_board(i)])
}

/// The ways `side`'s `piece` goes: a man forward, and a king both ways, forward first.
fn ways(side: Side, piece: i8) -> &'static [isize] {
    const UP: isize = WIDE as isize;
    const BLACKS: [isize; 4] = [UP - 1, UP + 1, -UP - 1, -UP + 1];
    const REDS: [isize; 4] = [-UP - 1, -UP + 1, UP - 1, UP + 1];
    let ways = if side == BLACK { &BLACKS } else { &REDS };
    if piece == side { &ways[..2] } else { ways }
}

/// The square one step from `c`.
fn step(c: usize, way: isize) -> usize {
    c.wrapping_add_signed(way)
}

/// Whether arriving at `c` makes a king of `piece`.
fn crowned(side: Side, piece: i8, c: usize) -> bool {
    piece == side && row_of(c) == if side == BLACK { SIZE - 1 } else { 0 }
}

// ---------------------------------------------------------------- turns

/// A whole turn, with all its jumps.
#[derive(Clone)]
struct Turn {
    from: usize,
    /// Where the piece goes first; in a turn of several jumps, it goes on from there.
    to: usize,
    /// The board once it's done.
    after: Board,
}

/// Something that can be captured from `c`: the square it's on, and the one behind it.
fn jumps(board: &Board, side: Side, piece: i8, c: usize) -> impl Iterator<Item = (usize, usize)> {
    ways(side, piece).iter().filter_map(move |&way| {
        let over = step(c, way);
        let theirs = board[over] != EDGE && board[over] * side < 0;
        (theirs && board[step(over, way)] == 0).then(|| (over, step(over, way)))
    })
}

/// Adds the turns in which `piece` captures something from `c`. It has been taken off
/// the board, so that it isn't in its own way. `begun` is where it started and where
/// it went first, if this isn't the first jump.
fn add_captures(
    board: &Board,
    side: Side,
    piece: i8,
    c: usize,
    begun: Option<(usize, usize)>,
    turns: &mut Vec<Turn>,
) {
    let mut ends = true;
    for (over, to) in jumps(board, side, piece, c) {
        ends = false;
        let (from, first) = begun.unwrap_or((c, to));
        let mut after = *board;
        after[over] = 0;
        if crowned(side, piece, to) {
            // That ends the turn, even if it could jump on as a king.
            after[to] = 2 * side;
            turns.push(Turn {
                from,
                to: first,
                after,
            });
        } else {
            add_captures(&after, side, piece, to, Some((from, first)), turns);
        }
    }
    if let (true, Some((from, to))) = (ends, begun) {
        let mut after = *board;
        after[c] = piece;
        turns.push(Turn { from, to, after });
    }
}

/// The turns in which `side` captures something, with a piece on one of these squares.
fn captures(board: &Board, side: Side, from: &[usize]) -> Vec<Turn> {
    let mut turns = vec![];
    for &c in from {
        let piece = board[c];
        if piece * side <= 0 || jumps(board, side, piece, c).next().is_none() {
            continue;
        }
        let mut without = *board;
        without[c] = 0;
        add_captures(&without, side, piece, c, None, &mut turns);
    }
    turns
}

/// The turns `side` can take when it can't capture anything.
fn steps(board: &Board, side: Side) -> Vec<Turn> {
    let mut turns = vec![];
    for from in DARK {
        let piece = board[from];
        if piece * side <= 0 {
            continue;
        }
        for &way in ways(side, piece) {
            let to = step(from, way);
            if board[to] != 0 {
                continue;
            }
            let mut after = *board;
            after[from] = 0;
            after[to] = if crowned(side, piece, to) {
                2 * side
            } else {
                piece
            };
            turns.push(Turn { from, to, after });
        }
    }
    turns
}

// ---------------------------------------------------------------- what a position is worth

const MAN: i32 = 100;
const KING: i32 = 150;
/// Winning now; each turn it takes to get there costs one.
const WIN: i32 = 100_000;
/// Moves worth this little less than the best are as good: it makes for games that aren't all the same.
const AS_GOOD: i32 = 3;

/// What a man and a king are worth on each square of the board, as black sees it.
struct Worths {
    man: [i32; WIDE * WIDE],
    king: [i32; WIDE * WIDE],
}

/// Men are worth more the further they are, and on the back row, where they keep the
/// other side from crowning; kings, in the middle.
static WORTHS: LazyLock<Worths> = LazyLock::new(|| {
    let mut worths = Worths {
        man: [0; _],
        king: [0; _],
    };
    for c in DARK {
        let (col, row) = (col_of(c), row_of(c));
        let further = match row {
            0 => 10,
            // About to be crowned.
            6 => 2 * 6 + 8,
            _ => 2 * row as i32,
        };
        let central = if (2..=5).contains(&col) { 3 } else { 0 };
        worths.man[c] = MAN + further + central;
        let from_edge = col.min(SIZE - 1 - col).min(row).min(SIZE - 1 - row);
        worths.king[c] = KING + 4 * from_edge as i32;
    }
    worths
});

/// What a position is worth to black, by what's on it.
fn judge(board: &Board) -> i32 {
    let worths = &*WORTHS;
    let (mut black, mut red) = (0, 0);
    for c in DARK {
        // The same square, as red sees it.
        let turned = WIDE * WIDE - 1 - c;
        match board[c] {
            0 => {}
            1 => black += worths.man[c],
            2 => black += worths.king[c],
            -1 => red += worths.man[turned],
            _ => red += worths.king[turned],
        }
    }
    let ahead = black - red;
    let all = black + red;
    // A lead counts for more the less there is left: whoever has it does well to trade.
    let worth = ahead + rounded(ahead * MAN * 4, all + MAN);
    // With few left, whoever is ahead has to go and get the others.
    if all > 10 * MAN || ahead.abs() < MAN / 2 {
        return worth;
    }
    let leader = if ahead > 0 { BLACK } else { RED };
    worth - ahead.signum() * distance(board, leader)
}

/// `a / b` to the nearest whole number, and up from halfway between two.
fn rounded(a: i32, b: i32) -> i32 {
    (2 * a + b).div_euclid(2 * b)
}

/// How far the kings of the side that's ahead are from the other side's pieces, all told.
fn distance(board: &Board, side: Side) -> i32 {
    let mut total = 0;
    for king in DARK.into_iter().filter(|&c| board[c] == 2 * side) {
        for other in DARK.into_iter().filter(|&c| board[c] * side < 0) {
            let rows = row_of(king).abs_diff(row_of(other));
            let cols = col_of(king).abs_diff(col_of(other));
            total += rows.max(cols) as i32;
        }
    }
    total
}

// ---------------------------------------------------------------- the search

/// The search has looked at as many positions as it may.
struct Enough;

struct Search {
    /// How many more positions it may look at.
    positions: u32,
    /// For each turn from the real position, the last step there that was too good
    /// for the other side to allow. It's likely to be again, so it's looked at first.
    killers: Vec<Option<(usize, usize)>>,
}

impl Search {
    /// What the position is worth to `side`, who is to move, looking `ahead` turns on;
    /// between `low` and `high` exactly. `far` is how many turns it is from the real one.
    fn worth(
        &mut self,
        board: &Board,
        side: Side,
        ahead: u32,
        far: usize,
        mut low: i32,
        high: i32,
    ) -> Result<i32, Enough> {
        self.positions = self.positions.checked_sub(1).ok_or(Enough)?;
        let mut turns = captures(board, side, &DARK);
        let quiet = turns.is_empty();
        if quiet {
            // A position is only judged once nothing's about to be taken.
            if ahead == 0 {
                return Ok(i32::from(side) * judge(board));
            }
            turns = steps(board, side);
            if turns.is_empty() {
                return Ok(far as i32 - WIN);
            }
            let killer = self.killers[far];
            if let Some(i) = turns.iter().position(|t| Some((t.from, t.to)) == killer) {
                turns.swap(0, i);
            }
        }
        for turn in &turns {
            let next = ahead.saturating_sub(1);
            let worth = -self.worth(&turn.after, -side, next, far + 1, -high, -low)?;
            if worth >= high {
                if quiet {
                    self.killers[far] = Some((turn.from, turn.to));
                }
                return Ok(worth);
            }
            low = low.max(worth);
        }
        Ok(low)
    }
}

/// A turn the computer could take now.
struct Candidate {
    turn: Turn,
    /// It leads to a position there has been.
    repeats: bool,
    /// What it's worth, by the last look.
    worth: i32,
}

/// The best of `turns` for `side`, whose turn it is: all that turn out about equally
/// well. A turn that leads to one of the positions `before` is worth a draw.
fn best(side: Side, turns: Vec<Turn>, thinking: &Thinking, before: &[String]) -> Vec<Turn> {
    let mut search = Search {
        positions: thinking.positions,
        killers: vec![None; thinking.ahead as usize],
    };
    let mut found = turns.clone();
    let mut candidates: Vec<Candidate> = turns
        .into_iter()
        .map(|turn| Candidate {
            repeats: before.contains(&position_name(&squares_of(&turn.after), -side)),
            turn,
            worth: 0,
        })
        .collect();
    // One turn ahead, then two, and so on: when it has to stop, it has the last whole look.
    for depth in 1..=thinking.ahead {
        let Ok(top) = look(&mut search, side, &mut candidates, depth) else {
            break;
        };
        // Won or lost: then only the quickest way there, or the slowest, will do.
        let settled = top.abs() > WIN / 2;
        let enough = if settled { top } else { top - AS_GOOD };
        let good = candidates.iter().filter(|c| c.worth >= enough);
        found = good.map(|c| c.turn.clone()).collect();
        // Looking further won't change it.
        if settled {
            break;
        }
        // The next look starts with the best of this one; equals stay as they were.
        candidates.sort_by_key(|c| Reverse(c.worth));
    }
    found
}

/// Works out what each candidate is worth, looking `depth` turns ahead, and returns the most.
fn look(
    search: &mut Search,
    side: Side,
    candidates: &mut [Candidate],
    depth: u32,
) -> Result<i32, Enough> {
    let mut top = -WIN;
    for candidate in candidates {
        candidate.worth = if candidate.repeats {
            0
        } else {
            // From a little below the best, so that those about as good are told apart
            // from worse ones.
            let high = AS_GOOD + 1 - top;
            -search.worth(&candidate.turn.after, -side, depth - 1, 1, -WIN, high)?
        };
        top = top.max(candidate.worth);
    }
    Ok(top)
}

/// The turns `side` can take. With `jumping`, the piece on that square has to go on jumping.
fn turns(board: &Board, side: Side, jumping: Option<usize>) -> Vec<Turn> {
    let captures = match jumping {
        Some(square) => captures(board, side, &[to_board(square)]),
        None => captures(board, side, &DARK),
    };
    if captures.is_empty() {
        steps(board, side)
    } else {
        captures
    }
}

/// The move the computer makes for `side`: from one square to another. There must be
/// one. With `jumping`, the piece on that square has to go on jumping. `before` has
/// the names of the positions there have been.
pub fn choose(
    squares: &Squares,
    side: Side,
    jumping: Option<usize>,
    before: &[String],
    level: Level,
    random: &Random,
) -> (usize, usize) {
    let thinking = level.thinking();
    let mut turns = turns(&board_of(squares), side, jumping);
    // With only one, there's nothing to think about.
    if turns.len() > 1 && random.int(1, 100) > thinking.slips {
        turns = best(side, turns, &thinking, before);
    }
    let Turn { from, to, .. } = *random.pick(&turns);
    (to_square(from), to_square(to))
}

#[cfg(test)]
mod tests {
    use super::*;

    const LEVELS: &[Level] = Level::ALL;

    /// A board drawn from the top row down: `b` and `r` are men, `B` and `R` kings.
    fn drawn(rows: [&str; SIZE]) -> Squares {
        std::array::from_fn(|i| match rows[SIZE - 1 - i / SIZE].as_bytes()[i % SIZE] {
            b'b' => 1,
            b'B' => 2,
            b'r' => -1,
            b'R' => -2,
            _ => 0,
        })
    }

    fn square_name(c: usize) -> String {
        format!("{}{}", (b'a' + col_of(c) as u8) as char, row_of(c) + 1)
    }

    /// The turns a level picks from, by the names of where they start and first go.
    fn answers(squares: &Squares, side: Side, level: Level, jumping: Option<usize>) -> Vec<String> {
        let turns = turns(&board_of(squares), side, jumping);
        best(side, turns, &level.thinking(), &[])
            .iter()
            .map(|t| format!("{}-{}", square_name(t.from), square_name(t.to)))
            .collect()
    }

    #[test]
    fn of_two_captures_the_computer_takes_the_one_that_goes_on_to_a_second() {
        let squares = drawn([
            "........", //
            "........", ".r......", "........", ".r.r....", "..b.....", "........", "........",
        ]);
        for &level in LEVELS {
            let id = level.id();
            assert_eq!(answers(&squares, BLACK, level, None), ["c3-a5"], "{id}");
        }
        // In the middle of it, only the piece that's jumping can go on.
        let squares = drawn([
            "........", //
            "........", ".r......", "b.......", "...r....", "..b.....", "........", "........",
        ]);
        let a5 = 4 * SIZE;
        assert_eq!(answers(&squares, BLACK, Level::Hard, Some(a5)), ["a5-c7"]);
    }

    #[test]
    fn the_computer_gives_a_piece_away_to_take_two() {
        // To d4, where e5 has to take it and lands on c3: from d2 it's then taken, and
        // c5 after it.
        let squares = drawn([
            ".......r", //
            "........", "........", "..r.r...", "........", "..b.b...", "...b....", "....b...",
        ]);
        for level in [Level::Medium, Level::Hard] {
            let id = level.id();
            assert_eq!(answers(&squares, BLACK, level, None), ["c3-d4"], "{id}");
        }
        // The same for red, with the board turned round.
        let mut turned = squares.map(|piece| -piece);
        turned.reverse();
        assert_eq!(answers(&turned, RED, Level::Hard, None), ["f6-e5"]);
    }

    #[test]
    fn a_computer_thats_ahead_doesnt_go_back_to_a_position_there_has_been() {
        let squares = drawn([
            "........", //
            "........", "........", "........", "...B....", "........", ".B......", "R.......",
        ]);
        let turns = turns(&board_of(&squares), BLACK, None);
        let hard = Level::Hard.thinking();
        let first = best(BLACK, turns.clone(), &hard, &[]).remove(0);
        let before = position_name(&squares_of(&first.after), RED);
        let then = best(BLACK, turns, &hard, &[before]);
        assert!(!then.is_empty());
        assert!(then.iter().all(|turn| turn.after != first.after));
    }

    #[test]
    fn the_computer_thinks_no_longer_than_it_may_and_still_answers() {
        let mut start = [0; SIZE * SIZE];
        for c in DARK {
            start[to_square(c)] = match row_of(c) {
                0..=2 => 1,
                5..=7 => -1,
                _ => 0,
            };
        }
        let thinking = Thinking {
            ahead: 30,
            positions: 1,
            slips: 0,
        };
        let turns = turns(&board_of(&start), BLACK, None);
        assert_eq!(best(BLACK, turns, &thinking, &[]).len(), 7);
    }

    #[test]
    fn halves_are_rounded_up_on_either_side_of_nothing() {
        let halves = [(-7, 2), (-5, 2), (-1, 3), (1, 2), (5, 2), (7, 3)];
        assert_eq!(halves.map(|(a, b)| rounded(a, b)), [-3, -2, 0, 1, 3, 2]);
    }
}
