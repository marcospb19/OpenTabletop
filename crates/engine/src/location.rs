//! Object ids and where objects are.

use std::fmt;
use std::str::FromStr;

use serde::{Deserialize, Deserializer, Serialize, Serializer};

/// An object's id in the engine. Written `o17`, as packs see it. Clients never see
/// these: each seat gets its own aliases (see [`crate::Room::alias_of`]).
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct ObjectId(pub u32);

impl fmt::Display for ObjectId {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "o{}", self.0)
    }
}

impl FromStr for ObjectId {
    type Err = String;

    fn from_str(s: &str) -> Result<Self, Self::Err> {
        s.strip_prefix('o')
            .and_then(|n| n.parse().ok())
            .map(ObjectId)
            .ok_or_else(|| format!("{s:?} is not an object id"))
    }
}

impl Serialize for ObjectId {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        s.collect_str(self)
    }
}

impl<'de> Deserialize<'de> for ObjectId {
    fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        String::deserialize(d)?
            .parse()
            .map_err(serde::de::Error::custom)
    }
}

/// A square of a grid zone. Signed, so a drop off the edge can be described and refused.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub struct Cell {
    pub col: i32,
    pub row: i32,
}

impl Cell {
    pub const fn new(col: i32, row: i32) -> Self {
        Cell { col, row }
    }
}

/// Where an object is, or where it should go, in the shapes packs use.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(untagged, deny_unknown_fields)]
pub enum Location {
    /// A square of a grid.
    Cell { zone: String, cell: Cell },
    /// A position in a pile or hand (or area); 0 is the bottom, or first.
    Index { zone: String, index: usize },
    /// Anywhere else on the table, in centimetres; `turn`, if given, is how it's
    /// turned, in degrees clockwise seen from above.
    Free {
        free: [f64; 3],
        #[serde(default, skip_serializing_if = "Option::is_none")]
        turn: Option<f64>,
    },
    /// An area, or the top of a pile or end of a hand when moving there.
    Zone { zone: String },
}

impl Location {
    pub fn zone(&self) -> Option<&str> {
        match self {
            Location::Cell { zone, .. }
            | Location::Index { zone, .. }
            | Location::Zone { zone } => Some(zone),
            Location::Free { .. } => None,
        }
    }

    pub fn cell(zone: impl Into<String>, col: i32, row: i32) -> Self {
        Location::Cell {
            zone: zone.into(),
            cell: Cell::new(col, row),
        }
    }

    pub fn index(zone: impl Into<String>, index: usize) -> Self {
        Location::Index {
            zone: zone.into(),
            index,
        }
    }

    pub fn zone_of(zone: impl Into<String>) -> Self {
        Location::Zone { zone: zone.into() }
    }

    /// Anywhere on the table, turned as whoever puts it there likes.
    pub fn free(at: [f64; 3]) -> Self {
        Location::Free {
            free: at,
            turn: None,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn locations_read_and_write_as_packs_write_them() {
        for (value, loc) in [
            (
                json!({"zone": "board", "cell": {"col": 1, "row": 2}}),
                Location::cell("board", 1, 2),
            ),
            (
                json!({"zone": "deck", "index": 3}),
                Location::index("deck", 3),
            ),
            (json!({"zone": "tray"}), Location::zone_of("tray")),
            (
                json!({"free": [1.0, 0.0, -2.5]}),
                Location::free([1.0, 0.0, -2.5]),
            ),
            (
                json!({"free": [1.0, 0.0, -2.5], "turn": 90.0}),
                Location::Free {
                    free: [1.0, 0.0, -2.5],
                    turn: Some(90.0),
                },
            ),
        ] {
            assert_eq!(
                serde_json::from_value::<Location>(value.clone()).unwrap(),
                loc
            );
            assert_eq!(serde_json::to_value(&loc).unwrap(), value);
        }
        assert!(serde_json::from_value::<Location>(json!({"zone": "deck", "index": -1})).is_err());
        assert!(serde_json::from_value::<Location>(json!({"zone": "deck", "cell": 5})).is_err());
    }

    #[test]
    fn object_ids_are_strings() {
        assert_eq!(serde_json::to_value(ObjectId(17)).unwrap(), json!("o17"));
        assert_eq!(
            serde_json::from_value::<ObjectId>(json!("o17")).unwrap(),
            ObjectId(17)
        );
        assert!("17".parse::<ObjectId>().is_err());
        assert!("ox".parse::<ObjectId>().is_err());
    }
}
