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
    },
    Board {
        size: [f64; 2],
        thickness: f64,
        image: String,
    },
    Card {
        size: [f64; 2],
        sheet: String,
        index: u32,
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
    pub cell: f64,
    #[serde(default)]
    pub capacity: Option<u32>,
    #[serde(default)]
    pub mask: Option<Vec<String>>,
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
        }
        for (id, z) in &self.zones {
            match z {
                Zone::Grid(g) => {
                    if g.cols == 0 || g.rows == 0 {
                        return fail(format!("grid {id:?} has no cells"));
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
            cell: 1.0,
            capacity: None,
            mask: mask.map(|m| m.iter().map(|r| r.to_string()).collect()),
        }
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
