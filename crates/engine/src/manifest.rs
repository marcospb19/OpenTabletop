//! A pack's manifest: the plain-data half of a game, as `manifest.json` has it.
//! Mirrors `sdk/src/manifest.ts`; see there for what each field means.

use std::collections::BTreeMap;
use std::sync::Arc;

use indexmap::IndexMap;
use serde::Deserialize;
use serde_json::Value;

use crate::location::{Cell, Location};

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Manifest {
    pub id: String,
    pub name: String,
    /// One line about the game, shown with its name.
    #[serde(default)]
    pub about: Option<String>,
    pub version: String,
    pub sdk: u32,
    pub seats: Vec<SeatDef>,
    /// The camera goes to the focus of whoever's turn it is. Only the client cares.
    #[serde(default)]
    pub follow_turn: bool,
    /// The seats nobody took aren't at the table, and the others sit evenly round
    /// it, with what's theirs: see [`Manifest::laid_for`].
    #[serde(default)]
    pub spread: bool,
    /// With `spread`, by how many play: how much nearer the middle each seat's things come.
    #[serde(default)]
    pub nearer: IndexMap<u32, f64>,
    #[serde(default)]
    pub min_players: Option<u32>,
    /// Whether nobody winning means everyone has lost; only the client cares.
    #[serde(default)]
    pub together: bool,
    #[serde(default)]
    pub table: Option<TableDef>,
    pub assets: IndexMap<String, Asset>,
    /// In the pack's order: it decides nothing yet, but packs read it as written.
    pub prototypes: IndexMap<String, Prototype>,
    pub zones: IndexMap<String, Zone>,
    #[serde(default)]
    pub objects: Vec<Spawn>,
    #[serde(default)]
    pub options: IndexMap<String, OptionDef>,
}

#[derive(Clone, Debug, Deserialize)]
pub struct SeatDef {
    pub id: String,
    pub name: String,
    pub color: String,
    pub side: f64,
    /// The game can't start without someone in it.
    #[serde(default)]
    pub needed: bool,
    /// What its camera starts on. Only the client cares.
    #[serde(default)]
    pub focus: Option<Focus>,
}

/// A zone, by name, or a part of the table.
#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(untagged)]
pub enum Focus {
    Zone(String),
    Part {
        at: [f64; 2],
        size: [f64; 2],
        /// Degrees clockwise, as a zone's rotation.
        #[serde(default)]
        rotation: Option<f64>,
    },
}

#[derive(Clone, Debug, Deserialize)]
pub struct TableDef {
    pub size: [f64; 2],
    #[serde(default)]
    pub surface: Option<String>,
    /// Everyone sits as near the middle as what's on it lets them; only the client cares.
    #[serde(default)]
    pub close: bool,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Asset {
    Image {
        path: String,
    },
    Model {
        path: String,
    },
    CardSheet {
        path: String,
        cols: u32,
        rows: u32,
        #[serde(default)]
        count: Option<u32>,
        back: String,
    },
}

#[derive(Clone, Debug, Deserialize)]
#[serde(tag = "shape", rename_all = "camelCase")]
pub enum Appearance {
    Token {
        diameter: f64,
        height: f64,
        #[serde(default)]
        color: Option<String>,
        #[serde(default)]
        image: Option<String>,
        /// A tile with straight sides (6: a hexagon) instead of a disc.
        #[serde(default)]
        sides: Option<u32>,
    },
    Board {
        size: [f64; 2],
        thickness: f64,
        image: String,
        /// Its edges' colour; only the client cares.
        #[serde(default)]
        color: Option<String>,
        /// Stands on its bottom edge: `size` is then its width and height.
        #[serde(default)]
        upright: bool,
    },
    Card {
        size: [f64; 2],
        sheet: String,
        index: u32,
        /// A tile rather than a card (a domino): this thick.
        #[serde(default)]
        thickness: Option<f64>,
    },
    Die {
        sides: u32,
        size: f64,
        #[serde(default)]
        color: Option<String>,
    },
    Model {
        model: String,
        #[serde(default)]
        scale: Option<f64>,
    },
}

#[derive(Clone, Debug, Deserialize)]
pub struct Prototype {
    pub appearance: Appearance,
    /// Named looks; the first is the default state. Each partly overrides the
    /// appearance, which only the client cares about.
    #[serde(default)]
    pub states: IndexMap<String, Value>,
    #[serde(default)]
    pub fixed: bool,
    /// Chosen for its owner as soon as it can go somewhere; only the client cares.
    #[serde(default)]
    pub ready: bool,
    /// One click moves it, if it can go to one place only, or throws it; only the
    /// client cares.
    #[serde(default)]
    pub quick: bool,
    /// Goes down where it's let go, not on the nearest mark, and is turned by this many
    /// degrees at a time; only the client cares.
    #[serde(default)]
    pub freehand: Option<f64>,
    #[serde(default)]
    pub physics: Option<bool>,
}

impl Prototype {
    /// The number of faces, if this is a die.
    pub fn die_sides(&self) -> Option<u32> {
        match self.appearance {
            Appearance::Die { sides, .. } => Some(sides),
            _ => None,
        }
    }
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Visibility {
    #[default]
    Public,
    Owner,
    /// These seats: written as a list, without a name.
    #[serde(untagged)]
    Seats(Vec<String>),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Faces {
    Up,
    Down,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum HandVisibility {
    #[default]
    Owner,
    Others,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum TakeBy {
    #[default]
    Owner,
    Rules,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Zone {
    Grid(GridZone),
    Pile(PileZone),
    Hand(HandZone),
    Area(AreaZone),
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GridZone {
    pub at: [f64; 2],
    #[serde(default)]
    pub rotation: Option<f64>,
    pub cols: u32,
    pub rows: u32,
    /// Square cells, hexagons or wedges. The engine only tells them apart by name: a
    /// cell is a cell, and which are neighbours is the rules' business.
    #[serde(default)]
    pub shape: GridShape,
    pub cell: f64,
    /// For wedges: how long one is, and how far apart two rows' tips are.
    #[serde(default)]
    pub length: Option<f64>,
    #[serde(default)]
    pub gap: Option<f64>,
    #[serde(default)]
    pub capacity: Option<u32>,
    #[serde(default)]
    pub visibility: Visibility,
    /// Things on one cell stand side by side in it. Only the client cares.
    #[serde(default)]
    pub share: bool,
    /// Ways along the grid that things are seen to go, cell by cell. Only the
    /// client cares: the rules say what may move where.
    #[serde(default)]
    pub routes: Vec<Vec<Cell>>,
    #[serde(default)]
    pub mask: Option<Vec<String>>,
    /// The cells stand in a wall facing the zone's rotation, instead of lying
    /// on the table. Only the client cares where; to the engine a cell is a cell.
    #[serde(default)]
    pub upright: bool,
    /// How high an upright grid's bottom edge is.
    #[serde(default)]
    pub elevation: Option<f64>,
    /// For an upright grid that things fall into: the zone each seat's come
    /// from. Like `upright`, only the client's business.
    #[serde(default)]
    pub drop: Option<IndexMap<String, String>>,
    /// Its cells aren't drawn. Only the client cares.
    #[serde(default)]
    pub unmarked: bool,
    /// The seat that may move several things on it together.
    #[serde(default)]
    pub arranged_by: Option<String>,
    /// The seat it belongs to: it's on the table only if someone sits there.
    #[serde(default)]
    pub seat: Option<String>,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum GridShape {
    #[default]
    Square,
    Hex,
    /// Long and narrowing to a tip, as a backgammon board's points.
    Wedge,
}

impl GridZone {
    /// Whether `c` is on the grid and not masked out.
    pub fn usable(&self, c: Cell) -> bool {
        let on =
            c.col >= 0 && c.row >= 0 && (c.col as u32) < self.cols && (c.row as u32) < self.rows;
        on && self
            .mask
            .as_ref()
            .and_then(|m| m.get(c.row as usize))
            .is_none_or(|row| row.as_bytes().get(c.col as usize) == Some(&b'x'))
    }

    pub fn capacity(&self) -> u32 {
        self.capacity.unwrap_or(1)
    }
}

#[derive(Clone, Debug, Deserialize)]
pub struct PileZone {
    pub at: [f64; 2],
    #[serde(default)]
    pub rotation: Option<f64>,
    #[serde(default)]
    pub visibility: Visibility,
    #[serde(default)]
    pub faces: Option<Faces>,
    #[serde(default)]
    pub fan: Option<[f64; 2]>,
    #[serde(default)]
    pub capacity: Option<u32>,
    /// The seat it belongs to.
    #[serde(default)]
    pub seat: Option<String>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HandZone {
    pub owner: String,
    #[serde(default)]
    pub visibility: HandVisibility,
    #[serde(default)]
    pub take_by: TakeBy,
}

#[derive(Clone, Debug, Deserialize)]
pub struct AreaZone {
    pub at: [f64; 2],
    #[serde(default)]
    pub rotation: Option<f64>,
    pub size: [f64; 2],
    /// Not outlined or named on the table; only the client cares.
    #[serde(default)]
    pub unmarked: bool,
    /// Its things lie about in a heap; only the client cares.
    #[serde(default)]
    pub scatter: bool,
    /// Its things stand on edge in a line; only the client cares.
    #[serde(default)]
    pub rack: bool,
    #[serde(default)]
    pub visibility: Visibility,
    /// The seat it belongs to.
    #[serde(default)]
    pub seat: Option<String>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Spawn {
    pub proto: String,
    pub at: Location,
    #[serde(default)]
    pub owner: Option<String>,
    #[serde(default)]
    pub state: Option<String>,
    #[serde(default)]
    pub face_up: Option<bool>,
    #[serde(default)]
    pub text: Option<String>,
    /// The seat it belongs to, as a zone's.
    #[serde(default)]
    pub seat: Option<String>,
}

#[derive(Clone, Debug, Deserialize)]
pub struct OptionDef {
    pub label: String,
    /// Strings, numbers or booleans.
    pub choices: Vec<Value>,
    pub default: Value,
}

#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
#[error("invalid manifest: {0}")]
pub struct ManifestError(pub String);

impl Manifest {
    /// Parses and checks a `manifest.json`.
    pub fn from_json(json: &str) -> Result<Self, ManifestError> {
        let m: Manifest = serde_json::from_str(json).map_err(|e| ManifestError(e.to_string()))?;
        m.validate()?;
        Ok(m)
    }

    /// Every option, as chosen or by default. An option the pack doesn't have, or a
    /// value that isn't one of its choices, is refused with a reason.
    pub fn options_with_defaults(
        &self,
        given: &serde_json::Map<String, serde_json::Value>,
    ) -> Result<serde_json::Map<String, serde_json::Value>, String> {
        if let Some(name) = given.keys().find(|n| !self.options.contains_key(*n)) {
            return Err(format!("the pack has no option {name:?}"));
        }
        let mut options = serde_json::Map::new();
        for (name, def) in &self.options {
            let value = given.get(name).unwrap_or(&def.default);
            if !def.choices.contains(value) {
                let choices: Vec<String> = def.choices.iter().map(|c| c.to_string()).collect();
                return Err(format!(
                    "option {name}: {value} is not one of {}",
                    choices.join(", ")
                ));
            }
            options.insert(name.clone(), value.clone());
        }
        Ok(options)
    }

    pub fn from_value(json: serde_json::Value) -> Result<Self, ManifestError> {
        let m: Manifest = serde_json::from_value(json).map_err(|e| ManifestError(e.to_string()))?;
        m.validate()?;
        Ok(m)
    }

    /// What serde can't check: references between parts, and sizes that must agree.
    pub fn validate(&self) -> Result<(), ManifestError> {
        let fail = |msg: String| Err(ManifestError(msg));
        if self.sdk != 0 {
            return fail(format!(
                "sdk {} is not supported (this engine runs sdk 0)",
                self.sdk
            ));
        }
        if self.seats.is_empty() {
            return fail("a pack needs at least one seat".into());
        }
        for (i, s) in self.seats.iter().enumerate() {
            if self.seats[..i].iter().any(|t| t.id == s.id) {
                return fail(format!("seat {:?} is declared twice", s.id));
            }
            if self.follow_turn && s.focus.is_none() {
                return fail(format!(
                    "seat {:?}: the camera follows the turn, but has nothing to go to on this seat's",
                    s.id
                ));
            }
            if let Some(Focus::Part { size, .. }) = &s.focus
                && size.iter().any(|&s| s.is_nan() || s <= 0.0)
            {
                return fail(format!(
                    "seat {:?}: its camera starts on a part of the table of no size",
                    s.id
                ));
            }
            if let Some(Focus::Zone(focus)) = &s.focus
                && !matches!(self.zones.get(focus), Some(z) if !matches!(z, Zone::Hand(_)))
            {
                return fail(format!(
                    "seat {:?}: its camera starts on {focus:?}, which isn't a place on the table",
                    s.id
                ));
            }
        }
        for (id, p) in &self.prototypes {
            if let Some(sides) = p.die_sides()
                && ![4, 6, 8, 10, 12, 20].contains(&sides)
            {
                return fail(format!("prototype {id:?}: a die can't have {sides} sides"));
            }
            if let Appearance::Token {
                sides: Some(sides), ..
            } = p.appearance
                && !(3..=12).contains(&sides)
            {
                return fail(format!(
                    "prototype {id:?}: a tile has 3 to 12 sides, not {sides}"
                ));
            }
        }
        for (id, z) in &self.zones {
            let visibility = match z {
                Zone::Grid(g) => &g.visibility,
                Zone::Pile(p) => &p.visibility,
                Zone::Area(a) => &a.visibility,
                Zone::Hand(_) => &Visibility::Public,
            };
            if let Visibility::Seats(seats) = visibility
                && let Some(seat) = seats.iter().find(|s| !self.seat_ids().any(|t| t == *s))
            {
                return fail(format!(
                    "zone {id:?}: {seat:?} sees what's in it, but isn't a seat"
                ));
            }
            match z {
                Zone::Grid(g) => {
                    if g.cols == 0 || g.rows == 0 {
                        return fail(format!("grid {id:?} has no cells"));
                    }
                    if (g.shape == GridShape::Wedge) != g.length.is_some() {
                        return fail(format!("grid {id:?}: wedges, and only they, have a length"));
                    }
                    if g.shape == GridShape::Wedge && g.rows > 2 {
                        return fail(format!(
                            "grid {id:?}: wedges stand in one row, or two with their tips together"
                        ));
                    }
                    if g.gap.is_some() && g.shape != GridShape::Wedge {
                        return fail(format!("grid {id:?}: only wedges have a gap"));
                    }
                    if g.upright && (g.shape != GridShape::Square || g.capacity() > 1) {
                        return fail(format!(
                            "grid {id:?}: an upright grid has square cells, one object each"
                        ));
                    }
                    if g.elevation.is_some() && !g.upright {
                        return fail(format!(
                            "grid {id:?}: only an upright grid has an elevation"
                        ));
                    }
                    if let Some(drop) = &g.drop {
                        if !g.upright {
                            return fail(format!(
                                "grid {id:?}: things only fall into an upright grid"
                            ));
                        }
                        for (seat, from) in drop {
                            if !self.seats.iter().any(|s| s.id == *seat) {
                                return fail(format!(
                                    "grid {id:?}: {seat:?} drops into it, but isn't a seat"
                                ));
                            }
                            if !matches!(self.zones.get(from), Some(Zone::Area(_) | Zone::Pile(_)))
                            {
                                return fail(format!(
                                    "grid {id:?}: what {seat:?} drops comes from {from:?}, which isn't an area or a pile"
                                ));
                            }
                        }
                    }
                    if let Some(seat) = &g.arranged_by {
                        if !self.seats.iter().any(|s| s.id == *seat) {
                            return fail(format!(
                                "grid {id:?}: {seat:?} arranges it, but isn't a seat"
                            ));
                        }
                        if g.upright || g.shape != GridShape::Square || g.capacity() > 1 {
                            return fail(format!(
                                "grid {id:?}: a grid to arrange is flat, with square cells, one object each"
                            ));
                        }
                    }
                    if let Some(mask) = &g.mask {
                        let fits = mask.len() == g.rows as usize
                            && mask.iter().all(|r| {
                                r.len() == g.cols as usize
                                    && r.bytes().all(|b| b == b'x' || b == b'.')
                            });
                        if !fits {
                            return fail(format!(
                                "grid {id:?}: the mask needs {} rows of {} 'x' or '.'",
                                g.rows, g.cols
                            ));
                        }
                    }
                    if let Some(c) = g.routes.iter().flatten().find(|c| !g.usable(**c)) {
                        return fail(format!(
                            "grid {id:?}: a route goes over column {}, row {}, which isn't a usable cell",
                            c.col, c.row
                        ));
                    }
                }
                Zone::Hand(h) if !self.seats.iter().any(|s| s.id == h.owner) => {
                    return fail(format!(
                        "hand {id:?} belongs to {:?}, which isn't a seat",
                        h.owner
                    ));
                }
                _ => {}
            }
        }
        let owners = self
            .zones
            .iter()
            .filter_map(|(id, z)| Some((format!("zone {id:?}"), z.seat()?)))
            .chain(
                self.objects
                    .iter()
                    .filter_map(|o| Some((format!("object {:?}", o.proto), o.seat.as_deref()?))),
            );
        for (what, seat) in owners {
            if !self.seat_ids().any(|s| s == seat) {
                return fail(format!("{what} belongs to {seat:?}, which isn't a seat"));
            }
        }
        for (name, o) in &self.options {
            if o.choices.is_empty() || !o.choices.contains(&o.default) {
                return fail(format!(
                    "option {name:?}: the default must be one of the choices"
                ));
            }
            if !o
                .choices
                .iter()
                .all(|c| c.is_string() || c.is_number() || c.is_boolean())
            {
                return fail(format!(
                    "option {name:?}: choices are strings, numbers or booleans"
                ));
            }
        }
        Ok(())
    }

    pub fn seat_ids(&self) -> impl Iterator<Item = &str> {
        self.seats.iter().map(|s| s.id.as_str())
    }

    /// The manifest as the table is laid for these seats: what's a seat's is there only
    /// if someone sits in it, and with `spread`, the seats nobody took are gone and the
    /// others sit evenly round the table, with all that's theirs. The first of them, in
    /// the manifest's order, stays where it is; the others follow it clockwise, in the
    /// order they sit in. As `laidFor` in `sdk/src/seating.ts`, to the same numbers.
    pub fn laid_for(self: &Arc<Self>, seats: &[String]) -> Arc<Manifest> {
        let owned = self.zones.values().any(|z| z.seat().is_some())
            || self.objects.iter().any(|o| o.seat.is_some());
        if !self.spread && !owned {
            return self.clone();
        }
        let taken: Vec<&SeatDef> = self
            .seats
            .iter()
            .filter(|s| seats.contains(&s.id))
            .collect();
        let kept = |of: &Option<String>| of.as_ref().is_none_or(|s| seats.contains(s));
        let mut moves: BTreeMap<&str, Move> = BTreeMap::new();
        if let (true, Some(first)) = (self.spread, taken.first()) {
            let n = taken.len();
            let nearer = self.nearer.get(&(n as u32)).copied().unwrap_or(0.0);
            let mut order = taken.clone();
            order.sort_by(|a, b| {
                normal(a.side - first.side).total_cmp(&normal(b.side - first.side))
            });
            for (i, seat) in order.iter().enumerate() {
                let turn = (first.side + (i as f64 * 360.0) / n as f64 - seat.side) % 360.0;
                if turn != 0.0 || nearer != 0.0 {
                    let side = seat.side;
                    moves.insert(&seat.id, Move { side, nearer, turn });
                }
            }
        }
        let move_of = |of: &Option<String>| of.as_deref().and_then(|s| moves.get(s));

        let mut laid = Manifest::clone(self);
        if self.spread {
            laid.seats.retain(|s| seats.contains(&s.id));
        }
        for seat in &mut laid.seats {
            let Some(m) = moves.get(seat.id.as_str()) else {
                continue;
            };
            seat.side = normal(seat.side + m.turn);
            if let Some(Focus::Part { at, rotation, .. }) = &mut seat.focus {
                *at = m.point(*at);
                *rotation = Some(normal(rotation.unwrap_or(0.0) + m.turn));
            }
        }
        laid.zones.retain(|_, z| kept(&z.seat().map(str::to_owned)));
        for zone in laid.zones.values_mut() {
            let Some(m) = move_of(&zone.seat().map(str::to_owned)) else {
                continue;
            };
            let (at, rotation) = match zone {
                Zone::Grid(g) => (&mut g.at, &mut g.rotation),
                Zone::Pile(p) => (&mut p.at, &mut p.rotation),
                Zone::Area(a) => (&mut a.at, &mut a.rotation),
                Zone::Hand(_) => continue,
            };
            *at = m.point(*at);
            *rotation = Some(normal(rotation.unwrap_or(0.0) + m.turn));
        }
        laid.objects.retain(|o| kept(&o.seat));
        for o in &mut laid.objects {
            let Some(m) = move_of(&o.seat) else {
                continue;
            };
            if let Location::Free {
                free: [x, _, z],
                turn,
            } = &mut o.at
            {
                [*x, *z] = m.point([*x, *z]);
                *turn = Some(normal(turn.unwrap_or(0.0) + m.turn));
            }
        }
        Arc::new(laid)
    }
}

impl Zone {
    /// The seat it belongs to, if any. A hand is its owner's anyway.
    pub fn seat(&self) -> Option<&str> {
        match self {
            Zone::Grid(g) => g.seat.as_deref(),
            Zone::Pile(p) => p.seat.as_deref(),
            Zone::Area(a) => a.seat.as_deref(),
            Zone::Hand(_) => None,
        }
    }
}

/// Degrees, from 0 up to 360.
fn normal(degrees: f64) -> f64 {
    ((degrees % 360.0) + 360.0) % 360.0
}

/// How a seat and what's its go round the table: `nearer` its middle from its `side`,
/// then turned by `turn` degrees clockwise.
struct Move {
    side: f64,
    nearer: f64,
    turn: f64,
}

impl Move {
    /// Where a point of the seat's goes, to a millionth.
    fn point(&self, [x, z]: [f64; 2]) -> [f64; 2] {
        let s = self.side * std::f64::consts::PI / 180.0;
        let (nx, nz) = (x + self.nearer * s.sin(), z - self.nearer * s.cos());
        let a = -self.turn * std::f64::consts::PI / 180.0;
        let round = |n: f64| (n * 1e6 + 0.5).floor() / 1e6;
        [
            round(nx * a.cos() + nz * a.sin()),
            round(-nx * a.sin() + nz * a.cos()),
        ]
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn grid(mask: Option<&[&str]>) -> GridZone {
        GridZone {
            at: [0.0, 0.0],
            rotation: None,
            cols: 3,
            rows: 2,
            shape: GridShape::Square,
            cell: 1.0,
            length: None,
            gap: None,
            capacity: None,
            visibility: Visibility::Public,
            mask: mask.map(|m| m.iter().map(|r| r.to_string()).collect()),
            upright: false,
            elevation: None,
            drop: None,
            share: false,
            routes: Vec::new(),
            unmarked: false,
            arranged_by: None,
            seat: None,
        }
    }

    /// A one-seat pack with one grid, as given.
    fn with_grid(grid: serde_json::Value) -> Result<Manifest, ManifestError> {
        Manifest::from_value(serde_json::json!({
            "id": "test", "name": "Test", "version": "0.1.0", "sdk": 0,
            "seats": [{"id": "a", "name": "A", "color": "#000", "side": 0}],
            "assets": {}, "prototypes": {},
            "zones": {"wall": grid},
        }))
    }

    #[test]
    fn upright_grids_are_square_with_one_object_a_cell() {
        let base =
            serde_json::json!({"kind": "grid", "at": [0, 0], "cols": 7, "rows": 6, "cell": 5});
        let with = |extra: serde_json::Value| {
            let mut g = base.clone();
            g.as_object_mut()
                .unwrap()
                .extend(extra.as_object().unwrap().clone());
            with_grid(g)
        };
        let ok = with(serde_json::json!({"upright": true, "elevation": 2})).unwrap();
        let Zone::Grid(g) = &ok.zones["wall"] else {
            panic!("not a grid")
        };
        assert!(g.upright);
        assert_eq!(g.elevation, Some(2.0));
        assert!(with(serde_json::json!({"upright": true, "shape": "hex"})).is_err());
        assert!(with(serde_json::json!({"upright": true, "capacity": 2})).is_err());
        assert!(with(serde_json::json!({"elevation": 2})).is_err());
    }

    #[test]
    fn wedges_have_a_length_and_stand_in_two_rows_at_most() {
        let with = |shape: &str, rows: u32, extra: serde_json::Value| {
            let mut g = serde_json::json!({"kind": "grid", "at": [0, 0], "cols": 12, "rows": rows,
                                           "cell": 4, "shape": shape, "capacity": 15});
            g.as_object_mut()
                .unwrap()
                .extend(extra.as_object().unwrap().clone());
            with_grid(g)
        };
        let ok = with("wedge", 2, serde_json::json!({"length": 17, "gap": 5})).unwrap();
        let Zone::Grid(g) = &ok.zones["wall"] else {
            panic!("not a grid")
        };
        assert_eq!((g.length, g.gap), (Some(17.0), Some(5.0)));
        assert!(with("wedge", 1, serde_json::json!({"length": 17})).is_ok());
        assert!(with("wedge", 2, serde_json::json!({})).is_err());
        assert!(with("wedge", 3, serde_json::json!({"length": 17})).is_err());
        assert!(with("square", 2, serde_json::json!({"length": 17})).is_err());
        assert!(with("square", 2, serde_json::json!({"gap": 5})).is_err());
    }

    #[test]
    fn what_falls_into_a_grid_comes_from_a_seats_area_or_pile() {
        let with = |upright: bool, drop: serde_json::Value| {
            Manifest::from_value(serde_json::json!({
                "id": "test", "name": "Test", "version": "0.1.0", "sdk": 0,
                "seats": [{"id": "a", "name": "A", "color": "#000", "side": 0}],
                "assets": {}, "prototypes": {},
                "zones": {
                    "wall": {"kind": "grid", "at": [0, 0], "cols": 7, "rows": 6, "cell": 5,
                             "upright": upright, "drop": drop},
                    "discs": {"kind": "area", "at": [0, 10], "size": [5, 5]},
                },
            }))
        };
        assert!(with(true, serde_json::json!({"a": "discs"})).is_ok());
        assert!(with(false, serde_json::json!({"a": "discs"})).is_err());
        assert!(with(true, serde_json::json!({"b": "discs"})).is_err());
        assert!(with(true, serde_json::json!({"a": "wall"})).is_err());
        assert!(with(true, serde_json::json!({"a": "nowhere"})).is_err());
    }

    #[test]
    fn a_grid_to_arrange_is_a_seats_and_flat_and_a_camera_starts_on_the_table() {
        let on = |focus: serde_json::Value, extra: serde_json::Value| {
            let mut mat =
                serde_json::json!({"kind": "grid", "at": [0, 0], "cols": 7, "rows": 6, "cell": 5});
            mat.as_object_mut()
                .unwrap()
                .extend(extra.as_object().unwrap().clone());
            Manifest::from_value(serde_json::json!({
                "id": "test", "name": "Test", "version": "0.1.0", "sdk": 0,
                "seats": [{"id": "a", "name": "A", "color": "#000", "side": 0, "focus": focus}],
                "assets": {}, "prototypes": {},
                "zones": {"mat": mat, "hand": {"kind": "hand", "owner": "a"}},
            }))
        };
        let with = |focus: &str, extra| on(focus.into(), extra);
        let ok = with("mat", serde_json::json!({"arrangedBy": "a"})).unwrap();
        assert_eq!(ok.seats[0].focus, Some(Focus::Zone("mat".into())));
        assert!(matches!(&ok.zones["mat"], Zone::Grid(g) if g.arranged_by.as_deref() == Some("a")));
        assert!(with("mat", serde_json::json!({"arrangedBy": "b"})).is_err());
        assert!(
            with(
                "mat",
                serde_json::json!({"arrangedBy": "a", "shape": "hex"})
            )
            .is_err()
        );
        assert!(with("mat", serde_json::json!({"arrangedBy": "a", "capacity": 2})).is_err());
        assert!(with("hand", serde_json::json!({})).is_err());
        assert!(with("nowhere", serde_json::json!({})).is_err());
        let part = |size| {
            on(
                serde_json::json!({"at": [0, 1], "size": size}),
                serde_json::json!({}),
            )
        };
        assert!(part([20.5, 18.0]).is_ok());
        assert!(part([20.5, 0.0]).is_err());
    }

    #[test]
    fn a_camera_that_follows_the_turn_has_somewhere_to_go_on_everyones() {
        let with = |seat: serde_json::Value| {
            Manifest::from_value(serde_json::json!({
                "id": "test", "name": "Test", "version": "0.1.0", "sdk": 0, "followTurn": true,
                "seats": [seat], "assets": {}, "prototypes": {}, "zones": {},
            }))
        };
        let focus = serde_json::json!({"at": [0, 1], "size": [2, 3]});
        let seat = serde_json::json!({"id": "a", "name": "A", "color": "#000", "side": 0});
        let mut focused = seat.clone();
        focused["focus"] = focus;
        assert!(with(focused).unwrap().follow_turn);
        assert!(with(seat).is_err());
    }

    /// Four seats round a square, each with a mat in front of it and a board on that.
    fn round_a_square(spread: bool) -> Arc<Manifest> {
        let sides = [("a", 0), ("b", 180), ("c", 90), ("d", 270)];
        // Each one's at 20 from the middle, toward its seat.
        let at = |side: i32| match side {
            0 => [0.0, 20.0],
            180 => [0.0, -20.0],
            90 => [-20.0, 0.0],
            _ => [20.0, 0.0],
        };
        let seats: Vec<_> = sides
            .iter()
            .map(|(id, side)| {
                serde_json::json!({"id": id, "name": id, "color": "#000", "side": side,
                                   "focus": {"at": at(*side), "size": [10, 10], "rotation": side}})
            })
            .collect();
        let mut zones = serde_json::Map::new();
        for (id, side) in sides {
            zones.insert(
                format!("mat-{id}"),
                serde_json::json!({"kind": "area", "at": at(side), "rotation": side, "size": [10, 10], "seat": id}),
            );
        }
        let objects: Vec<_> = sides
            .iter()
            .map(|(id, side)| {
                let [x, z] = at(*side);
                serde_json::json!({"proto": "board", "at": {"free": [x, 0, z], "turn": side}, "seat": id})
            })
            .collect();
        Arc::new(
            Manifest::from_value(serde_json::json!({
                "id": "test", "name": "Test", "version": "0.1.0", "sdk": 0,
                "spread": spread, "nearer": {"2": 5},
                "seats": seats, "assets": {},
                "prototypes": {"board": {"appearance": {"shape": "board", "size": [10, 10], "thickness": 1, "image": "x"}, "fixed": true}},
                "zones": zones, "objects": objects,
            }))
            .unwrap(),
        )
    }

    #[test]
    fn the_seats_taken_spread_evenly_round_the_table_with_what_is_theirs() {
        let seats = |s: &[&str]| s.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        let sides = |m: &Manifest| {
            m.seats
                .iter()
                .map(|s| (s.id.clone(), s.side))
                .collect::<Vec<_>>()
        };
        let mat = |m: &Manifest, id: &str| match &m.zones[&format!("mat-{id}")] {
            Zone::Area(a) => (a.at, a.rotation),
            _ => panic!("not an area"),
        };

        // Everyone: as written.
        let all = round_a_square(true);
        assert!(
            Arc::ptr_eq(&all.laid_for(&seats(&["a", "b", "c", "d"])), &all)
                || sides(&all.laid_for(&seats(&["a", "b", "c", "d"]))) == sides(&all)
        );
        assert_eq!(all.laid_for(&seats(&["a", "b", "c", "d"])).objects.len(), 4);

        // Three, 120° apart, clockwise from the first: a, c, b.
        let three = all.laid_for(&seats(&["a", "b", "c"]));
        assert_eq!(
            sides(&three),
            [("a".into(), 0.0), ("b".into(), 240.0), ("c".into(), 120.0)]
        );
        assert_eq!(three.objects.len(), 3);
        assert!(!three.zones.contains_key("mat-d"));
        let (at, rotation) = mat(&three, "c");
        assert_eq!(rotation, Some(120.0));
        assert_eq!(at, [-17.320508, -10.0]);
        let Location::Free { free, turn } = &three.objects[2].at else {
            panic!("not free")
        };
        assert_eq!((free[0], free[2], *turn), (-17.320508, -10.0, Some(120.0)));
        let Some(Focus::Part { at, rotation, .. }) = &three.seats[2].focus else {
            panic!("no focus")
        };
        assert_eq!((*at, *rotation), ([-17.320508, -10.0], Some(120.0)));

        // Two face each other, whichever they took, and come nearer.
        let two = all.laid_for(&seats(&["d", "c"]));
        assert_eq!(sides(&two), [("c".into(), 90.0), ("d".into(), 270.0)]);
        assert_eq!(mat(&two, "c"), ([-15.0, 0.0], Some(90.0)));
        assert_eq!(mat(&two, "d"), ([15.0, 0.0], Some(270.0)));
        let two = all.laid_for(&seats(&["a", "c"]));
        assert_eq!(sides(&two), [("a".into(), 0.0), ("c".into(), 180.0)]);
        assert_eq!(mat(&two, "c"), ([0.0, -15.0], Some(180.0)));

        // Without spread, what's an empty seat's is gone, and nothing moves.
        let still = round_a_square(false).laid_for(&seats(&["a", "c"]));
        assert_eq!(still.seats.len(), 4);
        assert_eq!(still.objects.len(), 2);
        assert_eq!(mat(&still, "c"), ([-20.0, 0.0], Some(90.0)));
    }

    #[test]
    fn what_is_a_seats_belongs_to_a_seat() {
        let with = |seat: &str| {
            Manifest::from_value(serde_json::json!({
                "id": "test", "name": "Test", "version": "0.1.0", "sdk": 0,
                "seats": [{"id": "a", "name": "A", "color": "#000", "side": 0}],
                "assets": {}, "prototypes": {},
                "zones": {"mat": {"kind": "area", "at": [0, 0], "size": [5, 5], "seat": seat}},
            }))
        };
        assert!(with("a").is_ok());
        assert!(with("b").is_err());
    }

    #[test]
    fn masks_and_edges_decide_usable_cells() {
        let open = grid(None);
        assert!(open.usable(Cell::new(2, 1)));
        assert!(!open.usable(Cell::new(3, 1)));
        assert!(!open.usable(Cell::new(-1, 0)));
        let masked = grid(Some(&["x.x", "xx."]));
        assert!(!masked.usable(Cell::new(1, 0)));
        assert!(masked.usable(Cell::new(1, 1)));
        assert!(!masked.usable(Cell::new(2, 1)));
    }
}
