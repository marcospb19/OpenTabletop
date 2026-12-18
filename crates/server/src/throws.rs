//! Throws, from the table as the engine has it to the physics and back.

use std::collections::HashMap;

use opentabletop_engine::manifest::{Appearance, Zone};
use opentabletop_engine::table::{Filter, TableView, Throw};
use opentabletop_engine::{Location, ObjectId, Room};
use opentabletop_physics::{self as physics, Die, Flight, Lying, Pose, Tray};

/// The size of the tray a die is thrown into when it's in no area: a hand's
/// width of table round it.
const LOOSE: f32 = 24.0;

/// Throws the dice, from the thrower's side into the area they're in. Dice
/// lying there (with `rests`) are in the way.
pub fn simulate(
    room: &Room,
    throw: &Throw,
    rests: &HashMap<ObjectId, (Location, Pose)>,
    seed: u64,
) -> Flight {
    let manifest = room.manifest();
    let table = room.table();
    let from = manifest
        .seats
        .iter()
        .find(|s| s.id == throw.seat)
        .map_or(0.0, |s| s.side as f32);
    let appearance = |id: ObjectId| {
        let proto = table.object(id)?.proto?;
        Some(&manifest.prototypes.get(&proto)?.appearance)
    };
    let dice: Vec<Die> = throw
        .dice
        .iter()
        .map(|&id| match appearance(id) {
            Some(&Appearance::Die { sides, size, .. }) => Die {
                sides,
                size: size as f32,
            },
            _ => Die {
                sides: 6,
                size: 2.0,
            },
        })
        .collect();
    let location = throw
        .dice
        .first()
        .and_then(|&d| table.object(d).map(|o| o.location));
    let tray = tray(room, &table, location.as_ref());
    let zone = location.as_ref().and_then(Location::zone);
    let lying: Vec<Lying> = rests
        .iter()
        .filter(|(id, (at, _))| !throw.dice.contains(id) && at.zone() == zone)
        .map(|(&id, (_, pose))| Lying {
            size: match appearance(id) {
                Some(&Appearance::Die { size, .. }) => size as f32,
                _ => 2.0,
            },
            pose: *pose,
        })
        .collect();
    physics::throw(&physics::Throw {
        tray,
        from,
        dice: &dice,
        lying: &lying,
        seed,
    })
}

/// Where dice at `location` are thrown: their area, or the table round them.
fn tray(room: &Room, table: &TableView, location: Option<&Location>) -> Tray {
    let zone = location
        .and_then(Location::zone)
        .and_then(|z| room.manifest().zones.get(z));
    let (at, size, rotation) = match (zone, location) {
        (Some(Zone::Area(a)), _) => (a.at, [a.size[0] as f32, a.size[1] as f32], a.rotation),
        (Some(Zone::Grid(g)), _) => (g.at, [LOOSE; 2], g.rotation),
        (Some(Zone::Pile(p)), _) => (p.at, [LOOSE; 2], p.rotation),
        (_, Some(Location::Free { free: [x, _, z] })) => ([*x, *z], [LOOSE; 2], None),
        // A hand, or nowhere: the middle of the table.
        _ => ([0.0, 0.0], [LOOSE; 2], None),
    };
    let at = [at[0] as f32, at[1] as f32];
    Tray {
        at,
        size,
        rotation: rotation.unwrap_or(0.0) as f32,
        floor: floor(room, table, at),
    }
}

/// The height of whatever is under a point: the cloth, or the top of a board
/// lying there. (The client works it out the same way.)
fn floor(room: &Room, table: &TableView, [x, z]: [f32; 2]) -> f32 {
    let manifest = room.manifest();
    let mut top = 0.0f32;
    for object in table.objects(&Filter::default()) {
        let Some(proto) = object
            .proto
            .as_ref()
            .and_then(|p| manifest.prototypes.get(p))
        else {
            continue;
        };
        if let (
            Appearance::Board {
                size, thickness, ..
            },
            Location::Free { free: [bx, by, bz] },
        ) = (&proto.appearance, &object.location)
        {
            let inside = (x - *bx as f32).abs() <= size[0] as f32 / 2.0
                && (z - *bz as f32).abs() <= size[1] as f32 / 2.0;
            if inside {
                top = top.max((by + thickness) as f32);
            }
        }
    }
    top
}
