//! How the computer chooses a column. It plays the next few moves out in its head,
//! both sides at their best (a negamax search with alpha-beta pruning), and judges
//! where that leads by the lines of four each side could still fill.
//!
//! Only the holes in and a column out, so it can be tried without a table.

use std::cmp::Ordering;
use std::sync::LazyLock;

use opentabletop_sdk::{Name, Random};

pub const COLS: usize = 7;
pub const ROWS: usize = 6;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Hole {
    Empty,
    /// The computer's.
    Mine,
    /// Its opponent's.
    Theirs,
}

/// What's in each hole, by `[col][row]`.
pub type Holes = [[Hole; ROWS]; COLS];

#[derive(Clone, Copy, PartialEq, Eq, Name)]
pub enum Level {
    Easy,
    Medium,
    Hard,
}

/// How a level thinks.
struct Thinking {
    /// How many moves ahead it looks, at most.
    ahead: usize,
    /// How many positions it may look at in all: a count and not a time, so
    /// that it plays the same anywhere.
    positions: u32,
    /// How often, in 100 moves, it plays one it hasn't thought about.
    slips: i64,
}

impl Level {
    fn thinking(self) -> Thinking {
        let (ahead, positions, slips) = match self {
            Level::Easy => (2, 1_000, 30),
            Level::Medium => (4, 3_000, 0),
            Level::Hard => (COLS * ROWS, 6_000, 0),
        };
        Thinking {
            ahead,
            positions,
            slips,
        }
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Side {
    Mine,
    Theirs,
}

impl Side {
    fn other(self) -> Side {
        match self {
            Side::Mine => Side::Theirs,
            Side::Theirs => Side::Mine,
        }
    }

    /// A worth to the computer, as this side sees it.
    fn sees(self, worth: i32) -> i32 {
        match self {
            Side::Mine => worth,
            Side::Theirs => -worth,
        }
    }

    /// What one of its discs adds to a line.
    fn disc(self) -> usize {
        match self {
            Side::Mine => 1,
            Side::Theirs => THEIRS,
        }
    }
}

/// Every line of four holes.
struct Lines {
    count: usize,
    /// For each hole, by `[col][row]`, the lines it's on.
    at: [[Vec<usize>; ROWS]; COLS],
}

static LINES: LazyLock<Lines> = LazyLock::new(|| {
    let mut lines = Lines {
        count: 0,
        at: Default::default(),
    };
    for (dc, dr) in [(1, 0), (0, 1), (1, 1), (1, -1)] {
        for col in 0..COLS as i32 {
            for row in 0..ROWS as i32 {
                let (end_col, end_row) = (col + 3 * dc, row + 3 * dr);
                if end_col >= COLS as i32 || !(0..ROWS as i32).contains(&end_row) {
                    continue;
                }
                for k in 0..4 {
                    lines.at[(col + k * dc) as usize][(row + k * dr) as usize].push(lines.count);
                }
                lines.count += 1;
            }
        }
    }
    lines
});

/// What's on a line is one number: the computer's discs on it, and five for each
/// of its opponent's. This is what each such line is worth to the computer:
/// nothing once both have a disc on it, as neither can fill it.
const THEIRS: usize = 5;
const WORTH: [i32; 4 * THEIRS + 5] = {
    let mut worth = [0; 4 * THEIRS + 5];
    [worth[1], worth[2], worth[3]] = [1, 5, 25];
    [worth[THEIRS], worth[2 * THEIRS], worth[3 * THEIRS]] = [-1, -5, -25];
    worth
};
/// Winning now; each move it takes to get there costs one.
const WIN: i32 = 100_000;
/// The middle columns are on the most lines, so they're looked at first: it saves looking at others.
const ORDER: [usize; COLS] = [3, 2, 4, 1, 5, 0, 6];

/// A frame that discs go into and come out of again.
struct Frame {
    heights: [usize; COLS],
    discs: usize,
    /// What all the lines are worth to the computer.
    worth: i32,
    /// What's on each line.
    lines: Vec<usize>,
    lines_at: &'static [[Vec<usize>; ROWS]; COLS],
}

impl Frame {
    fn new(holes: &Holes) -> Frame {
        let mut frame = Frame {
            heights: [0; COLS],
            discs: 0,
            worth: 0,
            lines: vec![0; LINES.count],
            lines_at: &LINES.at,
        };
        for (col, column) in holes.iter().enumerate() {
            for hole in column {
                let side = match hole {
                    Hole::Empty => continue,
                    Hole::Mine => Side::Mine,
                    Hole::Theirs => Side::Theirs,
                };
                let worth = frame.after(col, side).unwrap_or(0);
                frame.drop(col, side, worth);
            }
        }
        frame
    }

    fn full(&self, col: usize) -> bool {
        self.heights[col] == ROWS
    }

    /// What `worth` would be with a disc of `side`'s in this column, or `None`
    /// if that makes four in a line.
    fn after(&self, col: usize, side: Side) -> Option<i32> {
        let mut worth = self.worth;
        for &line in &self.lines_at[col][self.heights[col]] {
            let on = self.lines[line];
            if on == 3 * side.disc() {
                return None;
            }
            worth += WORTH[on + side.disc()] - WORTH[on];
        }
        Some(worth)
    }

    /// Drops a disc for `side`, which makes the lines worth `worth`: see `after`.
    fn drop(&mut self, col: usize, side: Side, worth: i32) {
        for &line in &self.lines_at[col][self.heights[col]] {
            self.lines[line] += side.disc();
        }
        self.heights[col] += 1;
        self.discs += 1;
        self.worth = worth;
    }

    /// Takes the top disc of a column, which is `side`'s, out again; the lines
    /// were worth `worth` before it.
    fn lift(&mut self, col: usize, side: Side, worth: i32) {
        self.heights[col] -= 1;
        for &line in &self.lines_at[col][self.heights[col]] {
            self.lines[line] -= side.disc();
        }
        self.discs -= 1;
        self.worth = worth;
    }
}

/// The search has looked at as many positions as it may.
struct Enough;

struct Search {
    frame: Frame,
    /// How many more positions it may look at.
    positions: u32,
}

impl Search {
    /// What dropping a disc in `col` is worth to `side`, looking `ahead` moves on
    /// from there; between `low` and `high` exactly.
    fn drop(
        &mut self,
        col: usize,
        side: Side,
        ahead: usize,
        low: i32,
        high: i32,
    ) -> Result<i32, Enough> {
        let Some(after) = self.frame.after(col, side) else {
            return Ok(WIN - self.frame.discs as i32);
        };
        if self.frame.discs == COLS * ROWS - 1 {
            return Ok(0);
        }
        if ahead == 0 {
            return Ok(side.sees(after));
        }
        let before = self.frame.worth;
        self.frame.drop(col, side, after);
        let worth = -self.best_reply(side.other(), ahead, -high, -low)?;
        self.frame.lift(col, side, before);
        Ok(worth)
    }

    /// What the position is worth to `side`, who is to move, `ahead` moves on.
    fn best_reply(
        &mut self,
        side: Side,
        ahead: usize,
        mut low: i32,
        high: i32,
    ) -> Result<i32, Enough> {
        self.positions = self.positions.checked_sub(1).ok_or(Enough)?;
        for col in ORDER {
            if self.frame.full(col) {
                continue;
            }
            let worth = self.drop(col, side, ahead - 1, low, high)?;
            if worth >= high {
                return Ok(worth);
            }
            low = low.max(worth);
        }
        Ok(low)
    }

    /// Which of `columns` turn out best for the computer, looking `depth` moves
    /// ahead, and what they're worth.
    fn look(&mut self, columns: &[usize], depth: usize) -> Result<(i32, Vec<usize>), Enough> {
        let mut top = -WIN;
        let mut equal = Vec::new();
        for &col in columns {
            // From just below the best, so that one as good is told apart from a worse one.
            let worth = self.drop(col, Side::Mine, depth - 1, top - 1, WIN)?;
            match worth.cmp(&top) {
                Ordering::Greater => (top, equal) = (worth, vec![col]),
                Ordering::Equal => equal.push(col),
                Ordering::Less => {}
            }
        }
        Ok((top, equal))
    }
}

/// The best columns for the computer, whose move it is: all that turn out equally well.
fn best(holes: &Holes, ahead: usize, positions: u32) -> Vec<usize> {
    let frame = Frame::new(holes);
    // The columns, the best of the last look first.
    let mut columns: Vec<usize> = ORDER.into_iter().filter(|&c| !frame.full(c)).collect();
    let mut found = columns.clone();
    let deepest = ahead.min(COLS * ROWS - frame.discs);
    let mut search = Search { frame, positions };
    // One move ahead, then two, and so on: when it has to stop, it has the last whole look.
    for depth in 1..=deepest {
        let Ok((top, equal)) = search.look(&columns, depth) else {
            break;
        };
        // The best first; otherwise as they were.
        columns.sort_by_key(|c| !equal.contains(c));
        found = equal;
        // Won or lost whatever happens: looking further won't change it.
        if top.abs() > WIN / 2 {
            break;
        }
    }
    found
}

/// The column the computer drops its disc into; there must be one with room.
pub fn choose(holes: &Holes, level: Level, random: &Random) -> usize {
    let Thinking {
        ahead,
        positions,
        slips,
    } = level.thinking();
    if random.int(1, 100) <= slips {
        let open: Vec<usize> = ORDER
            .into_iter()
            .filter(|&col| holes[col].contains(&Hole::Empty))
            .collect();
        return *random.pick(&open);
    }
    *random.pick(&best(holes, ahead, positions))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A frame drawn from the top row down: `x` for the computer's discs, `o`
    /// for its opponent's.
    fn drawn(rows: &[&str]) -> Holes {
        std::array::from_fn(|col| {
            std::array::from_fn(|row| match rows.iter().rev().nth(row) {
                Some(line) if line.as_bytes()[col] == b'x' => Hole::Mine,
                Some(line) if line.as_bytes()[col] == b'o' => Hole::Theirs,
                _ => Hole::Empty,
            })
        })
    }

    #[test]
    fn the_computer_takes_a_win_and_otherwise_stops_one() {
        for ahead in [2, 4, 42] {
            let look = |rows: &[&str]| best(&drawn(rows), ahead, 6_000);
            assert_eq!(look(&["ooo....", "xxx...."]), [3]);
            assert_eq!(look(&["x......", "x......", "ooo...x"]), [3]);
            assert_eq!(look(&["..o....", "..o....", "x.o...x"]), [2]);
        }
    }

    /// Two in the open are stopped before they're three.
    #[test]
    fn the_computer_sees_a_trap_coming() {
        let cols = best(&drawn(&["..oo..."]), 4, 6_000);
        assert!(cols.iter().all(|col| [1, 4].contains(col)), "{cols:?}");
    }

    #[test]
    fn the_computer_thinks_no_longer_than_it_may_and_still_answers() {
        assert!(!best(&drawn(&[]), 42, 1).is_empty());
    }
}
