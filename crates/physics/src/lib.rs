//! Dice thrown onto the table, simulated with Rapier.
//!
//! The server throws each roll once, when it starts, and sends every client the
//! path each die takes; clients replay it and never simulate. So the faces are
//! whatever the dice show when they stop, nothing else decides them, and every
//! client sees the same throw.
//!
//! Units are the table's: centimetres, +Y up, angles in degrees clockwise seen
//! from above (as a seat's `side` and a zone's `rotation`). Inside, Rapier works
//! in metres and seconds.
//!
//! A d6's faces, in its own frame: +Y shows 1, −Y 6, +X 2, −X 5, +Z 3, −Z 4.
//! Clients draw dice the same way, so a pose alone says which face is up. Other
//! dice tumble as cubes and land flat with a random face, until they have shapes
//! of their own.
//!
//! Anything else put down on the table loose (not in a zone) settles on whatever
//! is under it: see [`settle`].

use rapier3d::glamx::Quat;
use rapier3d::prelude::*;

mod settle;
pub use settle::{Drop, Placed, Shape, settle};

/// A pose on the table: position in cm, then a rotation quaternion `x, y, z, w`.
pub type Pose = [f32; 7];

/// Time between two poses of a path, in ms.
pub const FRAME_MS: u32 = 32;

/// Physics steps per frame of a path.
const STEPS_PER_FRAME: u32 = 8;
/// The longest a throw may take; dice that still move then stop where they are.
const LONGEST_MS: u32 = 8000;
/// Each die is nudged at most this often when it comes to rest on an edge.
const NUDGES: u32 = 6;
/// What pulls thrown dice down, in m/s²: about half the real thing. Dice this
/// small would stop too soon to follow otherwise.
const GRAVITY: f32 = 5.0;
/// How much of its speed a die keeps when it bounces.
const BOUNCE: f32 = 0.75;
/// How long the dice are shaken in the hand before the first one leaves it.
const SHAKE_MS: u32 = 320;
/// How long after it the last one may leave.
const STAGGER_MS: u32 = 120;
/// How fast the hand shakes, in radians per second: about seven times a second.
const SHAKE: f32 = 44.0;
/// How flat a die must lie for its face to count: the up face within ~8°.
const FLAT: f32 = 0.99;

/// Where dice are thrown: an area on the table, walled in.
#[derive(Clone, Copy, Debug)]
pub struct Tray {
    /// Its middle.
    pub at: [f32; 2],
    /// Width along its own x, depth along its own z.
    pub size: [f32; 2],
    /// How far it's turned.
    pub rotation: f32,
    /// Height of its floor: 0 on the cloth, or the top of a board under it.
    pub floor: f32,
}

#[derive(Clone, Copy, Debug)]
pub struct Die {
    pub sides: u32,
    /// Edge length.
    pub size: f32,
}

#[derive(Clone, Debug)]
pub struct Throw<'a> {
    pub tray: Tray,
    /// The thrower's side of the table: dice come in from there.
    pub from: f32,
    pub dice: &'a [Die],
    /// What's lying in the tray already (dice not thrown, say): the thrown
    /// ones bounce off it.
    pub lying: &'a [Placed],
    pub seed: u64,
}

/// A die in the hand: shaken there until it's let go.
struct Held {
    /// The step it leaves the hand on.
    release: u32,
    at: Vec3,
    turn: Quat,
    velocity: Vec3,
    spin: Vec3,
}

/// How a throw went, die by die in the throw's order.
#[derive(Clone, Debug, PartialEq)]
pub struct Flight {
    /// The face each die shows.
    pub faces: Vec<u32>,
    /// Each die's poses, one every [`FRAME_MS`]; the last is where it lies.
    pub paths: Vec<Vec<Pose>>,
}

impl Flight {
    /// How long the throw takes, shaking included, in ms.
    pub fn duration_ms(&self) -> u32 {
        let frames = self.paths.first().map_or(1, Vec::len);
        (frames.saturating_sub(1) as u32) * FRAME_MS
    }

    /// Where each die comes to rest.
    pub fn rests(&self) -> impl Iterator<Item = Pose> + '_ {
        self.paths.iter().filter_map(|p| p.last().copied())
    }
}

/// The face a d6 in this pose shows.
pub fn d6_face(pose: &Pose) -> u32 {
    let turn = Quat::from_xyzw(pose[3], pose[4], pose[5], pose[6]);
    up_face(turn).0
}

/// The d6 face most nearly up, and how nearly (1: flat).
fn up_face(turn: Quat) -> (u32, f32) {
    const FACES: [(Vec3, u32); 6] = [
        (Vec3::Y, 1),
        (Vec3::NEG_Y, 6),
        (Vec3::X, 2),
        (Vec3::NEG_X, 5),
        (Vec3::Z, 3),
        (Vec3::NEG_Z, 4),
    ];
    FACES
        .iter()
        .map(|&(axis, face)| (face, (turn * axis).y))
        .fold(
            (1, f32::MIN),
            |best, this| if this.1 > best.1 { this } else { best },
        )
}

pub(crate) const CM: f32 = 0.01;

/// A yaw of `degrees` clockwise seen from above.
pub(crate) fn yaw(degrees: f32) -> Quat {
    Quat::from_rotation_y(-degrees.to_radians())
}

/// Throws the dice. The same throw (seed included) always goes the same way.
pub fn throw(t: &Throw) -> Flight {
    let mut rng = fastrand::Rng::with_seed(t.seed);
    let mut world = PhysicsWorld::default();
    let world_dt = (FRAME_MS as f32 / STEPS_PER_FRAME as f32) / 1000.0;
    world.integration_parameters.dt = world_dt;
    world.gravity = Vec3::NEG_Y * GRAVITY;
    // Tolerances scale with this: dice are a couple of centimetres.
    world.integration_parameters.length_unit = 0.05;
    world.integration_parameters.num_solver_iterations = 8;

    let tray = t.tray;
    let turn = yaw(tray.rotation);
    let middle = Vec3::new(tray.at[0], tray.floor, tray.at[1]) * CM;
    let [hx, hz] = tray.size.map(|s| s * CM / 2.0);

    // The floor, and walls round the tray, taller than any bounce.
    let wall = 0.05;
    let high = 0.5;
    let fixed = |world: &mut PhysicsWorld, centre: Vec3, half: Vec3, restitution: f32| {
        world.colliders.insert(
            ColliderBuilder::cuboid(half.x, half.y, half.z)
                .position(Pose3::from_parts(middle + turn * centre, turn))
                .friction(0.5)
                .restitution(restitution),
        );
    };
    fixed(
        &mut world,
        Vec3::new(0.0, -wall, 0.0),
        Vec3::new(hx + wall * 2.0, wall, hz + wall * 2.0),
        0.65,
    );
    for (x, z, half) in [
        (hx + wall, 0.0, Vec3::new(wall, high, hz + wall * 2.0)),
        (-hx - wall, 0.0, Vec3::new(wall, high, hz + wall * 2.0)),
        (0.0, hz + wall, Vec3::new(hx + wall * 2.0, high, wall)),
        (0.0, -hz - wall, Vec3::new(hx + wall * 2.0, high, wall)),
    ] {
        fixed(&mut world, Vec3::new(x, high, z), half, 0.75);
    }
    for lying in t.lying {
        let (at, rotation) = from_pose(&lying.pose);
        world.colliders.insert(
            lying
                .shape
                .collider()
                .position(Pose3::from_parts(at, rotation))
                .friction(0.5)
                .restitution(0.35),
        );
    }

    // In from the thrower's side, along a line across the throw, a little apart.
    let toward = turn.inverse() * (yaw(t.from) * Vec3::Z);
    let toward = Vec3::new(toward.x, 0.0, toward.z).normalize_or(Vec3::Z);
    let across = Vec3::new(-toward.z, 0.0, toward.x);
    // How far the tray's edge is that way, and across it.
    let reach = |d: Vec3| {
        let x = if d.x.abs() > 1e-4 {
            hx / d.x.abs()
        } else {
            f32::MAX
        };
        let z = if d.z.abs() > 1e-4 {
            hz / d.z.abs()
        } else {
            f32::MAX
        };
        x.min(z)
    };
    let depth = reach(toward);
    let width = reach(across);
    let largest = t.dice.iter().map(|d| d.size).fold(1.0, f32::max) * CM;
    // Far enough apart to turn freely: in rows that fit the tray, one above another.
    let gap = largest * 1.8;
    let per_row = ((width * 2.0 / gap) as usize).clamp(1, t.dice.len().max(1));
    let back = (depth - largest * 1.5).max(0.0);

    // The hand goes up and down, and a little from side to side, dice and all.
    let shaken = |step: u32| {
        let angle = SHAKE * step as f32 * world_dt;
        (Vec3::Y * angle.sin() * 0.5 + across * (angle * 0.5).sin() * 0.3) * largest
    };

    let mut dice = Vec::with_capacity(t.dice.len());
    let mut held = Vec::with_capacity(t.dice.len());
    for (i, die) in t.dice.iter().enumerate() {
        let h = die.size * CM / 2.0;
        let (row, column) = (i / per_row, i % per_row);
        let in_row = per_row.min(t.dice.len() - row * per_row);
        let along = (column as f32 - (in_row as f32 - 1.0) / 2.0) * gap;
        let start = toward * back + across * along + Vec3::Y * (largest * 3.0 + row as f32 * gap);
        // At a point in the far half of the tray, some harder than others, but
        // never just dropped: a narrow tray gets a throw along it that rattles
        // round its walls.
        let target =
            -toward * depth * (0.2 + rng.f32() * 0.7) + across * width * (rng.f32() - 0.5) * 1.6;
        let flat = Vec3::new(target.x - start.x, 0.0, target.z - start.z);
        let speed = (flat.length() * (4.0 + rng.f32() * 3.0)).clamp(0.8 + rng.f32() * 0.5, 2.8);
        // Down at the floor, to bounce back up off it.
        let velocity = flat.normalize_or(-toward) * speed - Vec3::Y * (0.4 + rng.f32() * 0.6);
        // Tumbling, about a random axis.
        let axis =
            Vec3::new(rng.f32() - 0.5, rng.f32() - 0.5, rng.f32() - 0.5).normalize_or(Vec3::X);
        let spin = axis * (30.0 + rng.f32() * 25.0);
        // The lowest row leaves first, so that none falls onto one still held.
        let rows = t.dice.len().div_ceil(per_row) as f32;
        let late = (row as f32 + rng.f32()) / rows * STAGGER_MS as f32;
        let hand = Held {
            release: (SHAKE_MS + late as u32) * STEPS_PER_FRAME / FRAME_MS,
            at: start,
            turn: random_turn(&mut rng),
            velocity: turn * velocity,
            spin: turn * spin,
        };
        let body = RigidBodyBuilder::kinematic_position_based()
            .pose(hand.pose(0, middle, turn, shaken(0)))
            .ccd_enabled(true)
            .can_sleep(false)
            .linear_damping(0.05)
            .angular_damping(0.1);
        // Plastic: about 1.2 g/cm³. Rounded edges, as on real dice.
        let collider = ColliderBuilder::round_cuboid(h * 0.9, h * 0.9, h * 0.9, h * 0.1)
            .density(1200.0)
            .friction(0.4)
            .restitution(BOUNCE);
        dice.push(world.insert(body, collider).0);
        held.push(hand);
    }
    let all_thrown = held.iter().map(|h| h.release).max().unwrap_or(0);

    let pose = |world: &PhysicsWorld, i: usize| world.bodies[dice[i]].position().to_owned();
    let mut paths: Vec<Vec<Pose>> = (0..dice.len())
        .map(|i| vec![to_pose(&pose(&world, i))])
        .collect();
    let mut still = 0;
    let mut nudges = vec![0; dice.len()];
    let mut step = 0;
    loop {
        for (hand, &d) in held.iter().zip(&dice) {
            let body = &mut world.bodies[d];
            if step < hand.release {
                body.set_next_kinematic_position(hand.pose(
                    step + 1,
                    middle,
                    turn,
                    shaken(step + 1),
                ));
            } else if step == hand.release {
                body.set_body_type(RigidBodyType::Dynamic, true);
                body.set_linvel(hand.velocity, true);
                body.set_angvel(hand.spin, true);
            }
        }
        world.step();
        step += 1;
        if step % STEPS_PER_FRAME == 0 {
            for (i, path) in paths.iter_mut().enumerate() {
                path.push(to_pose(&pose(&world, i)));
            }
        }
        let elapsed = step * FRAME_MS / STEPS_PER_FRAME;
        if elapsed >= LONGEST_MS {
            break;
        }
        let moving = dice.iter().any(|&d| {
            let body = &world.bodies[d];
            body.linvel().length() > 0.01 || body.angvel().length() > 0.3
        });
        still = if moving || step <= all_thrown {
            0
        } else {
            still + 1
        };
        // Stopped for a tenth of a second, on whole frames: done, unless a die
        // has come to rest on an edge or a corner. That one gets a nudge.
        if still < 3 * STEPS_PER_FRAME || step % STEPS_PER_FRAME != 0 {
            continue;
        }
        let mut nudged = false;
        for (i, &d) in dice.iter().enumerate() {
            let body = &mut world.bodies[d];
            let flat = up_face(*body.rotation()).1 >= FLAT;
            if flat || t.dice[i].sides != 6 || nudges[i] >= NUDGES {
                continue;
            }
            nudges[i] += 1;
            let mass = body.mass();
            let size = t.dice[i].size * CM;
            body.apply_impulse(
                Vec3::new(rng.f32() - 0.5, 1.0, rng.f32() - 0.5) * mass * 0.15,
                true,
            );
            let axis = Vec3::new(rng.f32() - 0.5, 0.0, rng.f32() - 0.5).normalize_or(Vec3::X);
            body.apply_torque_impulse(axis * mass * size * 0.08, true);
            nudged = true;
        }
        if !nudged {
            break;
        }
        still = 0;
    }

    let mut faces = Vec::with_capacity(dice.len());
    for (i, path) in paths.iter_mut().enumerate() {
        let last = path.last_mut().expect("a path has its start");
        let (at, rotation) = from_pose(last);
        let die = t.dice[i];
        let (face, rest) = if die.sides == 6 {
            // Lie exactly flat: what's drawn is what's read.
            let (face, _) = up_face(rotation);
            let axis = [
                Vec3::Y,
                Vec3::NEG_Y,
                Vec3::X,
                Vec3::NEG_X,
                Vec3::Z,
                Vec3::NEG_Z,
            ][[1, 6, 2, 5, 3, 4]
                .iter()
                .position(|&f| f == face)
                .unwrap_or(0)];
            let level = Quat::from_rotation_arc(rotation * axis, Vec3::Y);
            (face, (level * rotation).normalize())
        } else {
            // Flat, turned the way it was going; the face is a fair draw.
            let forward = rotation * Vec3::Z;
            let heading = forward.x.atan2(forward.z);
            (
                rng.u32(1..=die.sides.max(1)),
                Quat::from_rotation_y(heading),
            )
        };
        let floor = middle.y + die.size * CM / 2.0;
        let at = Vec3::new(at.x, at.y.max(floor), at.z);
        *last = to_pose(&Pose3::from_parts(at, rest));
        faces.push(face);
    }
    Flight { faces, paths }
}

impl Held {
    /// Where it is in the hand at a step, `shaken` being how far the hand has
    /// moved: rocking to and fro, and turning as it will fly when it's let go.
    fn pose(&self, step: u32, middle: Vec3, tray: Quat, shaken: Vec3) -> Pose3 {
        let dt = FRAME_MS as f32 / STEPS_PER_FRAME as f32 / 1000.0;
        let before = (step as f32 - self.release as f32) * dt;
        let rock = Quat::from_scaled_axis(self.spin * (SHAKE * before).sin() / SHAKE);
        Pose3::from_parts(middle + tray * (self.at + shaken), rock * self.turn)
    }
}

/// A rotation picked evenly from all of them.
fn random_turn(rng: &mut fastrand::Rng) -> Quat {
    let (u1, u2, u3) = (
        rng.f32(),
        rng.f32() * std::f32::consts::TAU,
        rng.f32() * std::f32::consts::TAU,
    );
    let (a, b) = ((1.0 - u1).sqrt(), u1.sqrt());
    Quat::from_xyzw(a * u2.sin(), a * u2.cos(), b * u3.sin(), b * u3.cos()).normalize()
}

/// A pose for the table: centimetres, and few enough digits to send.
pub(crate) fn to_pose(p: &Pose3) -> Pose {
    let at = p.translation / CM;
    let r = p.rotation.normalize();
    let round = |v: f32, digits: f32| (v * digits).round() / digits;
    [
        round(at.x, 100.0),
        round(at.y, 100.0),
        round(at.z, 100.0),
        round(r.x, 10000.0),
        round(r.y, 10000.0),
        round(r.z, 10000.0),
        round(r.w, 10000.0),
    ]
}

/// A table pose in Rapier's units.
pub(crate) fn from_pose(p: &Pose) -> (Vec3, Quat) {
    (
        Vec3::new(p[0], p[1], p[2]) * CM,
        Quat::from_xyzw(p[3], p[4], p[5], p[6]).normalize(),
    )
}
