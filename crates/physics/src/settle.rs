//! Something put down loose on the table, coming to rest on what's under it.

use rapier3d::prelude::*;

use crate::{CM, Pose, from_pose, to_pose, yaw};

/// An object's shape, as the client draws it, in cm. Its pose is its middle.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Shape {
    /// A box: width (x), height (y), depth (z). Cards and boards.
    Block([f32; 3]),
    /// An upright cylinder: tokens, and pieces modelled on a lathe.
    Cylinder { diameter: f32, height: f32 },
    /// A die: a cube with rounded edges.
    Cube(f32),
}

impl Shape {
    fn half_height(&self) -> f32 {
        match *self {
            Shape::Block([_, h, _]) => h / 2.0,
            Shape::Cylinder { height, .. } => height / 2.0,
            Shape::Cube(s) => s / 2.0,
        }
    }

    /// How far it reaches from its middle, across the table.
    pub fn reach(&self) -> f32 {
        match *self {
            Shape::Block([w, _, d]) => (w * w + d * d).sqrt() / 2.0,
            Shape::Cylinder { diameter, .. } => diameter / 2.0,
            Shape::Cube(s) => s * std::f32::consts::FRAC_1_SQRT_2,
        }
    }

    /// A collider for it, in metres.
    pub(crate) fn collider(&self) -> ColliderBuilder {
        match *self {
            Shape::Block([w, h, d]) => {
                ColliderBuilder::cuboid(w * CM / 2.0, h * CM / 2.0, d * CM / 2.0)
            }
            Shape::Cylinder { diameter, height } => {
                ColliderBuilder::cylinder(height * CM / 2.0, diameter * CM / 2.0)
            }
            Shape::Cube(s) => {
                let h = s * CM / 2.0;
                ColliderBuilder::round_cuboid(h * 0.9, h * 0.9, h * 0.9, h * 0.1)
            }
        }
    }
}

/// Something already on the table, in the way.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Placed {
    pub shape: Shape,
    pub pose: Pose,
}

#[derive(Clone, Debug)]
pub struct Drop<'a> {
    pub shape: Shape,
    /// Where it's let go of, on the table.
    pub at: [f32; 2],
    /// Its turn, in degrees clockwise seen from above.
    pub turn: f32,
    /// What's already there: it lands on these, and on the cloth.
    pub around: &'a [Placed],
    /// Kept level as it comes down (a prototype with `physics: false`): it
    /// can't tip over, and lies flat on the highest thing under it. What only
    /// touches its side isn't under it.
    pub level: bool,
}

/// The longest a drop is simulated for.
const LONGEST_MS: u32 = 3000;
/// How far above whatever is under it a drop starts.
const ABOVE: f32 = 0.3;
/// How much narrower than it is something level comes down, on each side: put down
/// right beside another, it would catch on that one's edge and stay on top of it.
const CLEAR: f32 = 0.05;

/// Where a dropped object comes to rest.
pub fn settle(drop: &Drop) -> Pose {
    let mut world = PhysicsWorld::default();
    world.integration_parameters.dt = 1.0 / 250.0;
    world.integration_parameters.length_unit = 0.02;
    world.integration_parameters.num_solver_iterations = 8;

    // The cloth, and everything on it.
    world.colliders.insert(
        ColliderBuilder::cuboid(5.0, 0.05, 5.0)
            .translation(Vec3::new(0.0, -0.05, 0.0))
            .friction(0.7),
    );
    let half = drop.shape.half_height();
    let mut under = 0.0f32;
    for placed in drop.around {
        let (at, rotation) = from_pose(&placed.pose);
        world.colliders.insert(
            placed
                .shape
                .collider()
                .position(Pose3::from_parts(at, rotation))
                .friction(0.7),
        );
        // Anything it might land on decides how high it starts.
        let apart =
            ((placed.pose[0] - drop.at[0]).powi(2) + (placed.pose[2] - drop.at[1]).powi(2)).sqrt();
        if apart < placed.shape.reach() + drop.shape.reach() {
            under =
                under.max(placed.pose[1] + placed.shape.reach().max(placed.shape.half_height()));
        }
    }

    let start = Vec3::new(drop.at[0], under + half + ABOVE, drop.at[1]) * CM;
    let mut body = RigidBodyBuilder::dynamic()
        .pose(Pose3::from_parts(start, yaw(drop.turn)))
        .ccd_enabled(true)
        .can_sleep(false)
        .angular_damping(0.5);
    if drop.level {
        body = body.lock_rotations();
    }
    let falling = match drop.shape {
        Shape::Block([w, h, d]) if drop.level => {
            Shape::Block([w - 2.0 * CLEAR, h, d - 2.0 * CLEAR])
        }
        shape => shape,
    };
    // Light, grippy and hardly bouncy: things are put down, not thrown.
    let (handle, _) = world.insert(
        body,
        falling
            .collider()
            .density(800.0)
            .friction(0.7)
            .restitution(0.05),
    );

    let steps = LONGEST_MS * 250 / 1000;
    let mut still = 0;
    for step in 0..steps {
        world.step();
        let body = &world.bodies[handle];
        let moving = body.linvel().length() > 0.002 || body.angvel().length() > 0.05;
        still = if moving || step < 10 { 0 } else { still + 1 };
        if still >= 15 {
            break;
        }
    }
    let body = &world.bodies[handle];
    let (at, rotation) = (body.translation(), *body.rotation());
    // Upright: exactly as it was put down, so stacks are neat and nothing is
    // drawn askew by a hair. Anything that tipped over stays as it fell.
    let rotation = if (rotation * Vec3::Y).y > 0.999 {
        yaw(drop.turn)
    } else {
        rotation
    };
    to_pose(&Pose3::from_parts(at, rotation))
}
