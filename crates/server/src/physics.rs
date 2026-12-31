//! The table as the physics sees it: shapes for objects, trays for throws, and
//! where things put down loose come to rest.

use std::collections::HashMap;

use opentabletop_engine::manifest::{Appearance, Zone};
use opentabletop_engine::table::{Filter, Throw};
use opentabletop_engine::{Location, ObjectId, Room};
use opentabletop_physics::{self as physics, Die, Drop, Flight, Placed, Pose, Shape, Tray};

/// Where objects came to rest, and where they were then: a pose holds while
/// the object stays there.
pub type Poses = HashMap<ObjectId, (Location, Pose)>;

/// The size of the tray a die is thrown into when it's in no area: a hand's
/// width of table round it.
const LOOSE: f32 = 24.0;

/// How the client draws a card: this thick.
const CARD: f32 = 0.06;

fn appearance(room: &Room, id: ObjectId) -> Option<&Appearance> {
    let proto = room.table().object(id)?.proto?;
    Some(&room.manifest().prototypes.get(&proto)?.appearance)
}

/// An object's shape, as the client draws it.
fn shape(appearance: &Appearance) -> Shape {
    match *appearance {
        Appearance::Card {
            size, thickness, ..
        } => Shape::Block([
            size[0] as f32,
            thickness.map_or(CARD, |t| t as f32),
            size[1] as f32,
        ]),
        Appearance::Board {
            size,
            thickness,
            upright: false,
            ..
        } => Shape::Block([size[0] as f32, thickness as f32, size[1] as f32]),
        // A frame, standing on its bottom edge.
        Appearance::Board {
            size,
            thickness,
            upright: true,
            ..
        } => Shape::Block([size[0] as f32, size[1] as f32, thickness as f32]),
        Appearance::Token {
            diameter, height, ..
        } => Shape::Cylinder {
            diameter: diameter as f32,
            height: height as f32,
        },
        Appearance::Die { size, .. } => Shape::Cube(size as f32),
        // A piece turned on a lathe: about this wide at its foot, this tall.
        Appearance::Model { scale, .. } => {
            let scale = scale.unwrap_or(1.0) as f32;
            Shape::Cylinder {
                diameter: 3.0 * scale,
                height: 5.0 * scale,
            }
        }
    }
}

/// Everything solid on the table: boards, and whatever has a pose. Not `except`.
fn placed(
    room: &Room,
    poses: &Poses,
    except: &[ObjectId],
    zone: Option<Option<&str>>,
) -> Vec<Placed> {
    let mut placed = Vec::new();
    for object in room.table().objects(&Filter::default()) {
        if except.contains(&object.id) {
            continue;
        }
        let Some(look) = appearance(room, object.id) else {
            continue;
        };
        let shape = shape(look);
        if let Some((at, pose)) = poses.get(&object.id) {
            if zone.is_none_or(|z| at.zone() == z) {
                placed.push(Placed { shape, pose: *pose });
            }
        } else if let (
            Appearance::Board { .. },
            Location::Free {
                free: [x, y, z],
                turn,
            },
        ) = (look, &object.location)
        {
            // Boards lie (or stand) where the pack puts them, their base at `y`.
            let Shape::Block([_, h, _]) = shape else {
                continue;
            };
            // `turn` is clockwise seen from above.
            let (sin, cos) = (-turn.unwrap_or(0.0).to_radians() as f32 / 2.0).sin_cos();
            let pose = [
                *x as f32,
                *y as f32 + h / 2.0,
                *z as f32,
                0.0,
                sin,
                0.0,
                cos,
            ];
            placed.push(Placed { shape, pose });
        }
    }
    placed
}

/// Throws the dice, from the thrower's side into the area they're in. Whatever
/// is lying there is in the way.
pub fn throw(room: &Room, throw: &Throw, poses: &Poses, seed: u64) -> Flight {
    let manifest = room.manifest();
    let from = manifest
        .seats
        .iter()
        .find(|s| s.id == throw.seat)
        .map_or(0.0, |s| s.side as f32);
    let dice: Vec<Die> = throw
        .dice
        .iter()
        .map(|&id| match appearance(room, id) {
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
        .and_then(|&d| room.table().object(d).map(|o| o.location));
    let zone = location.as_ref().and_then(Location::zone);
    let tray = tray(room, poses, location.as_ref());
    let lying: Vec<Placed> = placed(room, poses, &throw.dice, Some(zone))
        .into_iter()
        .filter(|p| zone.is_some() || inside(&tray, p.pose))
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
fn tray(room: &Room, poses: &Poses, location: Option<&Location>) -> Tray {
    let zone = location
        .and_then(Location::zone)
        .and_then(|z| room.manifest().zones.get(z));
    let (at, size, rotation) = match (zone, location) {
        (Some(Zone::Area(a)), _) => (a.at, [a.size[0] as f32, a.size[1] as f32], a.rotation),
        (Some(Zone::Grid(g)), _) => (g.at, [LOOSE; 2], g.rotation),
        (Some(Zone::Pile(p)), _) => (p.at, [LOOSE; 2], p.rotation),
        (
            _,
            Some(Location::Free {
                free: [x, _, z], ..
            }),
        ) => ([*x, *z], [LOOSE; 2], None),
        // A hand, or nowhere: the middle of the table.
        _ => ([0.0, 0.0], [LOOSE; 2], None),
    };
    let at = [at[0] as f32, at[1] as f32];
    let boards = placed(room, poses, &[], Some(None))
        .into_iter()
        .filter(|p| matches!(p.shape, Shape::Block([_, h, _]) if h > CARD));
    Tray {
        at,
        size,
        rotation: rotation.unwrap_or(0.0) as f32,
        floor: floor(boards, at),
    }
}

/// The height of the top of the boards under a point, or the cloth.
fn floor(boards: impl Iterator<Item = Placed>, [x, z]: [f32; 2]) -> f32 {
    boards
        .filter_map(|b| match b.shape {
            Shape::Block([w, h, d]) => {
                // From its middle, in its own frame.
                let (sin, cos) = (2.0 * b.pose[4].atan2(b.pose[6])).sin_cos();
                let (dx, dz) = (x - b.pose[0], z - b.pose[2]);
                let (across, along) = (dx * cos - dz * sin, dx * sin + dz * cos);
                (across.abs() <= w / 2.0 && along.abs() <= d / 2.0).then_some(b.pose[1] + h / 2.0)
            }
            Shape::Cylinder { .. } | Shape::Cube(_) => None,
        })
        .fold(0.0, f32::max)
}

/// Whether a pose is over a tray's square of table (loose throws only: unturned).
fn inside(tray: &Tray, pose: Pose) -> bool {
    (pose[0] - tray.at[0]).abs() <= tray.size[0] / 2.0
        && (pose[2] - tray.at[1]).abs() <= tray.size[1] / 2.0
}

/// Forgets where `moved` came to rest, and so where anything lying on them
/// did: it comes down again, onto whatever is left.
pub fn forget(room: &Room, poses: &mut Poses, moved: &[ObjectId]) {
    let mut gone: Vec<Placed> = Vec::new();
    let mut moved = moved.to_vec();
    while !moved.is_empty() {
        for id in moved.drain(..) {
            if let (Some((_, pose)), Some(look)) = (poses.remove(&id), appearance(room, id)) {
                gone.push(Placed {
                    shape: shape(look),
                    pose,
                });
            }
        }
        for (&id, (_, pose)) in poses.iter() {
            let Some(look) = appearance(room, id) else {
                continue;
            };
            let it = Placed {
                shape: shape(look),
                pose: *pose,
            };
            if gone.iter().any(|under| lies_on(&it, under)) {
                moved.push(id);
            }
        }
    }
}

/// Whether `top` was resting on (or against) `under`: above it, and over it.
fn lies_on(top: &Placed, under: &Placed) -> bool {
    let apart =
        ((top.pose[0] - under.pose[0]).powi(2) + (top.pose[2] - under.pose[2]).powi(2)).sqrt();
    top.pose[1] > under.pose[1] && apart < top.shape.reach() + under.shape.reach()
}

/// Gives everything lying loose on the table a pose: what was just put down
/// settles on what's under it, turned as the pack said (its location's `turn`),
/// or as it was put down (`turns`), or else square to the table. In id order,
/// so a stack builds the same way every time. Boards (fixed) stay where the
/// pack puts them, and dice keep to their locations, which say which face
/// they show.
pub fn settle_loose(room: &Room, poses: &mut Poses, turns: &HashMap<ObjectId, f32>) {
    let table = room.table();
    let mut loose: Vec<(ObjectId, Location)> = table
        .objects(&Filter::default())
        .into_iter()
        .filter(|o| matches!(o.location, Location::Free { .. }))
        .filter(|o| {
            let look = o
                .proto
                .as_ref()
                .and_then(|p| room.manifest().prototypes.get(p));
            !poses.contains_key(&o.id)
                && look.is_some_and(|p| !p.fixed && !matches!(p.appearance, Appearance::Die { .. }))
        })
        .map(|o| (o.id, o.location))
        .collect();
    loose.sort_by_key(|(id, _)| *id);
    let manifest = room.manifest();
    for (id, at) in loose {
        let (
            Some(look),
            Location::Free {
                free: [x, _, z],
                turn,
            },
        ) = (appearance(room, id), &at)
        else {
            continue;
        };
        let proto = table
            .object(id)
            .and_then(|o| o.proto)
            .and_then(|p| manifest.prototypes.get(&p));
        let around = placed(room, poses, &[id], None);
        let pose = physics::settle(&Drop {
            shape: shape(look),
            at: [*x as f32, *z as f32],
            // As the pack turned it, else as it was put down.
            turn: turn.map_or_else(|| turns.get(&id).copied().unwrap_or(0.0), |t| t as f32),
            around: &around,
            // Packs may ask for things to be kept level.
            level: proto.is_some_and(|p| p.physics == Some(false)),
        });
        poses.insert(id, (at, pose));
    }
}
