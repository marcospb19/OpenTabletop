//! Throws as the packs make them: Five Dice's big tray, backgammon's small one
//! on its board.

use opentabletop_physics::{
    Die, FRAME_MS, Flight, Placed, Pose, Shape, Throw, Tray, d6_face, throw,
};

const FIVE_DICE: Tray = Tray {
    at: [0.0, 0.0],
    size: [40.0, 30.0],
    rotation: 0.0,
    floor: 0.0,
};

const BACKGAMMON: Tray = Tray {
    at: [13.0, 0.0],
    size: [16.0, 6.0],
    rotation: 0.0,
    floor: 1.5,
};

const D6: Die = Die {
    sides: 6,
    size: 2.0,
};

fn roll(tray: Tray, from: f32, dice: &[Die], seed: u64) -> Flight {
    throw(&Throw {
        tray,
        from,
        dice,
        lying: &[],
        seed,
    })
}

/// Where a point is in the tray's own frame.
fn local(tray: &Tray, x: f32, z: f32) -> (f32, f32) {
    let a = -tray.rotation.to_radians();
    let (dx, dz) = (x - tray.at[0], z - tray.at[1]);
    // The inverse of turning by the tray's rotation.
    (dx * a.cos() - dz * a.sin(), dx * a.sin() + dz * a.cos())
}

/// Every die ends inside the tray, on its floor, flat, showing what's reported.
fn check(tray: &Tray, dice: &[Die], flight: &Flight) {
    assert_eq!(flight.faces.len(), dice.len());
    assert_eq!(flight.paths.len(), dice.len());
    let frames = flight.paths[0].len();
    assert!(
        flight.paths.iter().all(|p| p.len() == frames),
        "paths of one length"
    );
    let ms = flight.duration_ms();
    assert!((300..=8000).contains(&ms), "in the air for {ms} ms");
    for ((die, face), rest) in dice.iter().zip(&flight.faces).zip(flight.rests()) {
        let (x, z) = local(tray, rest[0], rest[2]);
        let h = die.size / 2.0;
        assert!(
            x.abs() <= tray.size[0] / 2.0 - h * 0.8 && z.abs() <= tray.size[1] / 2.0 - h * 0.8,
            "{rest:?} is outside the tray"
        );
        // On the floor, or on another die.
        assert!(
            rest[1] >= tray.floor + h - 0.05,
            "{rest:?} is under the floor"
        );
        assert!(rest[1] <= tray.floor + h * 3.2, "{rest:?} floats");
        let turn =
            (rest[3] * rest[3] + rest[4] * rest[4] + rest[5] * rest[5] + rest[6] * rest[6]).sqrt();
        assert!((turn - 1.0).abs() < 1e-3, "{rest:?} has no rotation");
        if die.sides == 6 {
            assert_eq!(d6_face(&rest), *face, "{rest:?} shows another face");
            assert!(up_alignment(&rest) > 0.999, "{rest:?} isn't flat");
        } else {
            assert!((1..=die.sides).contains(face));
        }
    }
}

/// How nearly a d6's up face points up.
fn up_alignment(p: &Pose) -> f32 {
    let (x, y, z, w) = (p[3], p[4], p[5], p[6]);
    // The world y of each local axis: the second row of the rotation matrix.
    let row = [
        2.0 * (x * y + w * z),
        1.0 - 2.0 * (x * x + z * z),
        2.0 * (y * z - w * x),
    ];
    row.iter().map(|v| v.abs()).fold(0.0, f32::max)
}

#[test]
fn every_face_comes_up_about_as_often() {
    let dice = [D6; 5];
    let mut counts = [0u32; 6];
    let throws = 400;
    for seed in 0..throws {
        let flight = roll(FIVE_DICE, 0.0, &dice, seed);
        check(&FIVE_DICE, &dice, &flight);
        for face in flight.faces {
            counts[face as usize - 1] += 1;
        }
    }
    let expected = (throws * 5) as f64 / 6.0;
    let chi: f64 = counts
        .iter()
        .map(|&c| (c as f64 - expected).powi(2) / expected)
        .sum();
    // Five degrees of freedom: above 20.5 happens one time in a thousand.
    assert!(chi < 20.5, "faces {counts:?}, chi² {chi:.1}");
}

#[test]
fn the_same_throw_goes_the_same_way() {
    let dice = [D6; 2];
    let a = roll(BACKGAMMON, 0.0, &dice, 7);
    assert_eq!(a, roll(BACKGAMMON, 0.0, &dice, 7));
    let others = (8..20)
        .map(|s| roll(BACKGAMMON, 0.0, &dice, s).paths)
        .collect::<Vec<_>>();
    assert!(others.iter().all(|p| *p != a.paths));
}

#[test]
fn small_trays_on_boards_keep_their_dice() {
    let dice = [Die {
        sides: 6,
        size: 1.5,
    }; 2];
    let mut long = 0;
    for seed in 0..100 {
        let flight = roll(
            BACKGAMMON,
            if seed % 2 == 0 { 0.0 } else { 180.0 },
            &dice,
            seed,
        );
        check(&BACKGAMMON, &dice, &flight);
        long = long.max(flight.duration_ms());
    }
    assert!(long <= 5000, "the longest throw took {long} ms");
}

#[test]
fn dice_come_in_from_the_thrower() {
    for rotation in [0.0, 30.0, 90.0] {
        let tray = Tray {
            rotation,
            ..FIVE_DICE
        };
        for from in [0.0, 90.0, 180.0, 270.0] {
            let dice = [D6; 3];
            let flight = roll(tray, from, &dice, (rotation + from) as u64);
            check(&tray, &dice, &flight);
            // The thrower's direction, and where the dice start along it.
            let a = -from.to_radians();
            let toward = (a.sin(), a.cos());
            for path in &flight.paths {
                let start = path[0];
                let along = (start[0] - tray.at[0]) * toward.0 + (start[2] - tray.at[1]) * toward.1;
                assert!(
                    along > 5.0,
                    "turned {rotation}, from {from}: starts {along} cm toward the thrower"
                );
                // Shaken in the hand, then in: half a second later all are on their way.
                let later = path[(500 / FRAME_MS) as usize];
                let moving = (later[0] - start[0]) * toward.0 + (later[2] - start[2]) * toward.1;
                assert!(
                    moving < 0.0,
                    "turned {rotation}, from {from}: moves away from the middle"
                );
            }
        }
    }
}

#[test]
fn thrown_dice_bounce_off_dice_lying_there() {
    let lying: Vec<Placed> = [[-6.0, 0.0], [0.0, 0.0], [6.0, 0.0]]
        .iter()
        .map(|[x, z]| Placed {
            shape: Shape::Cube(2.0),
            pose: [*x, 1.0, *z, 0.0, 0.0, 0.0, 1.0],
        })
        .collect();
    let dice = [D6; 2];
    for seed in 0..30 {
        let flight = throw(&Throw {
            tray: FIVE_DICE,
            from: 0.0,
            dice: &dice,
            lying: &lying,
            seed,
        });
        check(&FIVE_DICE, &dice, &flight);
        let apart = |a: &Pose, b: &Pose| {
            ((a[0] - b[0]).powi(2) + (a[1] - b[1]).powi(2) + (a[2] - b[2]).powi(2)).sqrt()
        };
        for path in &flight.paths {
            // Contacts are a little soft: a hard knock can sink in a few
            // millimetres for a moment, never through.
            for pose in path {
                for l in &lying {
                    let d = apart(pose, &l.pose);
                    assert!(d > 1.6, "seed {seed}: went into a lying die ({d} cm apart)");
                }
            }
            let rest = path.last().unwrap();
            for l in &lying {
                let d = apart(rest, &l.pose);
                assert!(
                    d > 1.95,
                    "seed {seed}: came to rest in a lying die ({d} cm apart)"
                );
            }
        }
    }
}

#[test]
fn other_dice_land_flat_with_a_fair_face() {
    let dice = [Die {
        sides: 20,
        size: 2.4,
    }];
    let mut seen = [false; 20];
    for seed in 0..200 {
        let flight = roll(FIVE_DICE, 90.0, &dice, seed);
        check(&FIVE_DICE, &dice, &flight);
        let rest = flight.rests().next().unwrap();
        // Turned about the vertical only.
        assert!(rest[3].abs() < 1e-3 && rest[5].abs() < 1e-3, "{rest:?}");
        seen[flight.faces[0] as usize - 1] = true;
    }
    assert!(seen.iter().all(|&s| s), "every face of a d20 in 200 throws");
}

#[test]
fn paths_have_a_pose_per_frame() {
    let flight = roll(FIVE_DICE, 0.0, &[D6], 3);
    let ms = flight.duration_ms();
    assert_eq!(ms % FRAME_MS, 0);
    assert_eq!(flight.paths[0].len() as u32, ms / FRAME_MS + 1);
    // Moves between frames are what a die can do in 32 ms: under 15 cm.
    for pair in flight.paths[0].windows(2) {
        let d = ((pair[1][0] - pair[0][0]).powi(2) + (pair[1][2] - pair[0][2]).powi(2)).sqrt();
        assert!(d < 15.0, "jumped {d} cm");
    }
}
