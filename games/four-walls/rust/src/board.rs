//! What's on the board, and where that lets pieces go and walls be built.

use opentabletop_sdk::{Cell, Location};
use serde::{Deserialize, Serialize};

use crate::{FourWalls, Grid, Seat};

/// Squares each way.
pub const SIZE: i32 = 7;

const STEPS: [Cell; 4] = [
    Cell::new(1, 0),
    Cell::new(0, 1),
    Cell::new(-1, 0),
    Cell::new(0, -1),
];

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    Square,
    Round,
}

impl Kind {
    pub fn sign(self) -> &'static str {
        match self {
            Kind::Square => "□",
            Kind::Round => "○",
        }
    }
}

/// A square's name: columns from A, rows from 1 at the top, as on the board.
pub fn square_name(square: Cell) -> String {
    let col = (b'A' + square.col as u8) as char;
    format!("{col}{}", SIZE - square.row)
}

fn on_board(square: Cell) -> bool {
    (0..SIZE).contains(&square.col) && (0..SIZE).contains(&square.row)
}

/// A place for a wall: a cell of one of the walls' grids.
#[derive(Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct Wall {
    pub zone: Grid,
    pub cell: Cell,
}

impl Wall {
    /// Where the wall between two neighbouring squares goes.
    pub fn between(a: Cell, b: Cell) -> Wall {
        if a.col == b.col {
            Wall {
                zone: Grid::WallsAcross,
                cell: Cell::new(a.col, a.row.min(b.row)),
            }
        } else {
            Wall {
                zone: Grid::WallsAlong,
                cell: Cell::new(SIZE - 1 - a.row, a.col.min(b.col)),
            }
        }
    }

    /// The two squares it's between.
    pub fn sides(self) -> [Cell; 2] {
        let Cell { col, row } = self.cell;
        match self.zone {
            Grid::WallsAlong => {
                let row = SIZE - 1 - col;
                let left = self.cell.row;
                [Cell::new(left, row), Cell::new(left + 1, row)]
            }
            _ => [self.cell, Cell::new(col, row + 1)],
        }
    }

    /// The squares it's between, as players are told.
    pub fn beside(self) -> String {
        self.sides().map(square_name).join(" and ")
    }

    pub fn location(self) -> Location<FourWalls> {
        Location::cell(self.zone, self.cell)
    }
}

pub struct Piece {
    pub owner: Seat,
    pub kind: Kind,
    pub at: Cell,
}

/// What's on the board.
pub struct Position {
    pub pieces: Vec<Piece>,
    pub walls: Vec<Wall>,
}

#[derive(Clone, Copy)]
pub struct Move {
    pub from: Cell,
    pub to: Cell,
    /// The wall it goes through.
    pub breaks: Option<Wall>,
}

/// A part of the board that walls close off.
pub struct Area {
    pub size: usize,
    /// Whose pieces are in it.
    pub owners: Vec<Seat>,
    /// Where they are.
    pub pieces: Vec<Cell>,
}

/// What a seat has closed off: its squares in all, and its largest single area.
pub struct Land {
    pub total: usize,
    pub largest: usize,
}

impl Position {
    fn piece(&self, at: Cell) -> Option<&Piece> {
        self.pieces.iter().find(|piece| piece.at == at)
    }

    /// Places for a wall around a square that have none.
    pub fn free_sides(&self, at: Cell) -> Vec<Wall> {
        let beside = STEPS.iter().map(|&step| at.shifted(step));
        beside
            .filter(|&next| on_board(next))
            .map(|next| Wall::between(at, next))
            .filter(|wall| !self.walls.contains(wall))
            .collect()
    }

    /// The moves of the piece at `from`: those through no wall or, when `breaking`,
    /// those through exactly one.
    pub fn moves_from(&self, from: Cell, breaking: bool) -> Vec<Move> {
        // One step, having come through a wall already or not: where to, and the
        // wall it has been through by then. `None` if something is in the way.
        let step = |at: Cell, by: Cell, through: Option<Wall>| {
            let to = at.shifted(by);
            if !on_board(to) || self.piece(to).is_some() {
                return None;
            }
            let wall = Wall::between(at, to);
            match self.walls.contains(&wall) {
                false => Some((to, through)),
                true if breaking && through.is_none() => Some((to, Some(wall))),
                true => None,
            }
        };
        let kind = self.piece(from).expect("a piece is there").kind;
        let mut moves: Vec<Move> = vec![];
        // A ○ gets round a corner two ways.
        let mut add = |to: Cell, breaks: Option<Wall>| {
            let found = moves.iter().any(|m| m.to == to && m.breaks == breaks);
            if breaks.is_some() == breaking && !found {
                moves.push(Move { from, to, breaks });
            }
        };
        for by in STEPS {
            let Some((at, through)) = step(from, by, None) else {
                continue;
            };
            add(at, through);
            let onward = match kind {
                Kind::Square => vec![by],
                Kind::Round => vec![Cell::new(by.row, by.col), Cell::new(-by.row, -by.col)],
            };
            for by in onward {
                if let Some((to, through)) = step(at, by, through) {
                    add(to, through);
                }
            }
        }
        moves
    }

    /// The moves of all of a seat's pieces.
    pub fn moves_of(&self, seat: Seat, breaking: bool) -> Vec<Move> {
        let theirs = self.pieces.iter().filter(|piece| piece.owner == seat);
        theirs
            .flat_map(|piece| self.moves_from(piece.at, breaking))
            .collect()
    }

    /// The board as the walls divide it. Pieces don't: they may move on.
    pub fn areas(&self) -> Vec<Area> {
        let mut seen = [[false; SIZE as usize]; SIZE as usize];
        let mut visit = |at: Cell| {
            let seen = &mut seen[at.col as usize][at.row as usize];
            !std::mem::replace(seen, true)
        };
        let mut areas = vec![];
        for start in (0..SIZE * SIZE).map(|i| Cell::new(i / SIZE, i % SIZE)) {
            if !visit(start) {
                continue;
            }
            let mut area = Area {
                size: 0,
                owners: vec![],
                pieces: vec![],
            };
            let mut to_visit = vec![start];
            while let Some(at) = to_visit.pop() {
                area.size += 1;
                if let Some(piece) = self.piece(at) {
                    area.pieces.push(at);
                    if !area.owners.contains(&piece.owner) {
                        area.owners.push(piece.owner);
                    }
                }
                for wall in self.free_sides(at) {
                    let beside = wall.sides().into_iter();
                    to_visit.extend(beside.filter(|&next| visit(next)));
                }
            }
            areas.push(area);
        }
        areas
    }
}

pub fn land_of(areas: &[Area], seat: Seat) -> Land {
    let sizes = areas.iter().filter(|a| a.owners == [seat]).map(|a| a.size);
    Land {
        total: sizes.clone().sum(),
        largest: sizes.max().unwrap_or(0),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_side_of_every_square_has_one_place_for_a_wall_and_its_back_between_them() {
        let mut places = vec![];
        for a in (0..SIZE * SIZE).map(|i| Cell::new(i / SIZE, i % SIZE)) {
            for b in [Cell::new(1, 0), Cell::new(0, 1)].map(|by| a.shifted(by)) {
                if !on_board(b) {
                    continue;
                }
                let wall = Wall::between(a, b);
                assert!(wall == Wall::between(b, a));
                assert_eq!(wall.sides(), [a, b]);
                assert!((0..SIZE).contains(&wall.cell.col));
                assert!((0..SIZE - 1).contains(&wall.cell.row));
                assert!(!places.contains(&wall));
                places.push(wall);
            }
        }
        assert_eq!(places.len(), 84);
    }
}
