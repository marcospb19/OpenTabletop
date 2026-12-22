//! A pack's manifest: the plain-data half of a game, as `manifest.json` has it.
//! Mirrors `sdk/src/manifest.ts`; see there for what each field means.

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
    #[serde(default)]
    pub min_players: Option<u32>,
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
}

#[derive(Clone, Debug, Deserialize)]
pub struct TableDef {
    pub size: [f64; 2],
    #[serde(default)]
    pub surface: Option<String>,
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

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Visibility {
    #[default]
    Public,
    Owner,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Faces {
    Up,
    Down,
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
pub struct GridZone {
    pub at: [f64; 2],
    #[serde(default)]
    pub rotation: Option<f64>,
    pub cols: u32,
    pub rows: u32,
    /// Square cells, or hexagons. The engine only tells them apart by name: a
    /// cell is a cell, and which are neighbours is the rules' business.
    #[serde(default)]
    pub shape: GridShape,
    pub cell: f64,
    #[serde(default)]
    pub capacity: Option<u32>,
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
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum GridShape {
    #[default]
    Square,
    Hex,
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
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HandZone {
    pub owner: String,
    #[serde(default)]
    pub take_by: TakeBy,
}

#[derive(Clone, Debug, Deserialize)]
pub struct AreaZone {
    pub at: [f64; 2],
    #[serde(default)]
    pub rotation: Option<f64>,
    pub size: [f64; 2],
    #[serde(default)]
    pub visibility: Visibility,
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
            match z {
                Zone::Grid(g) => {
                    if g.cols == 0 || g.rows == 0 {
                        return fail(format!("grid {id:?} has no cells"));
                    }
                    if g.upright && (g.shape == GridShape::Hex || g.capacity() > 1) {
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
            capacity: None,
            mask: mask.map(|m| m.iter().map(|r| r.to_string()).collect()),
            upright: false,
            elevation: None,
            drop: None,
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
