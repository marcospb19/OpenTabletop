//! Things put down loose: on the cloth, on each other, on boards.

use opentabletop_physics::{Drop, Placed, Pose, Shape, settle};

const CARD: Shape = Shape::Block([6.3, 0.06, 8.8]);
const TOKEN: Shape = Shape::Cylinder {
    diameter: 3.0,
    height: 0.6,
};
/// A chess piece, as tall and wide as it's drawn.
const PIECE: Shape = Shape::Cylinder {
    diameter: 3.0,
    height: 5.0,
};
const BOARD: Placed = Placed {
    shape: Shape::Block([40.0, 1.5, 40.0]),
    pose: [0.0, 0.75, 0.0, 0.0, 0.0, 0.0, 1.0],
};

fn drop(shape: Shape, at: [f32; 2], turn: f32, around: &[Placed]) -> Pose {
    settle(&Drop {
        shape,
        at,
        turn,
        around,
        level: false,
    })
}

fn near(a: f32, b: f32, within: f32) {
    assert!((a - b).abs() <= within, "{a} isn't {b}");
}

/// Degrees clockwise seen from above, of a pose lying flat.
fn turn_of(p: &Pose) -> f32 {
    assert!(p[3].abs() < 1e-3 && p[5].abs() < 1e-3, "{p:?} isn't flat");
    let degrees = -2.0 * p[4].atan2(p[6]).to_degrees();
    (degrees + 360.0) % 360.0
}

#[test]
fn a_card_lies_where_it_was_let_go_turned_as_it_was_held() {
    let p = drop(CARD, [10.0, -5.0], 90.0, &[]);
    near(p[0], 10.0, 0.05);
    near(p[2], -5.0, 0.05);
    near(p[1], 0.03, 0.02);
    near(turn_of(&p), 90.0, 0.5);
}

#[test]
fn cards_stack_on_cards() {
    let mut around = Vec::new();
    for i in 0..10 {
        let p = drop(CARD, [0.5 * i as f32, 0.0], 0.0, &around);
        near(p[1], 0.03 + 0.06 * i as f32, 0.03);
        turn_of(&p);
        around.push(Placed {
            shape: CARD,
            pose: p,
        });
    }
}

#[test]
fn pieces_stand_on_boards_and_tokens_on_tokens() {
    let p = drop(PIECE, [3.0, 3.0], 180.0, &[BOARD]);
    near(p[1], 1.5 + 2.5, 0.03);
    near(turn_of(&p), 180.0, 0.5);
    let first = drop(TOKEN, [-10.0, 0.0], 0.0, &[BOARD]);
    near(first[1], 1.5 + 0.3, 0.03);
    let second = drop(
        TOKEN,
        [-9.5, 0.0],
        0.0,
        &[
            BOARD,
            Placed {
                shape: TOKEN,
                pose: first,
            },
        ],
    );
    near(second[1], 1.5 + 0.9, 0.05);
}

#[test]
fn a_piece_let_go_over_a_boards_edge_falls_off_it() {
    // Mostly off the board: it doesn't hang in the air on the edge.
    let p = drop(PIECE, [20.8, 0.0], 0.0, &[BOARD]);
    assert!(p[1] < 3.9, "{p:?} is still standing on the board");
}

#[test]
fn level_things_lie_flat_on_the_highest_thing_under_them() {
    let p = settle(&Drop {
        shape: CARD,
        at: [20.0, 0.0],
        turn: 0.0,
        around: &[BOARD],
        level: true,
    });
    turn_of(&p);
    near(p[1], 1.5 + 0.03, 0.03);
}

#[test]
fn the_same_drop_lands_the_same_way() {
    let around = [BOARD];
    let a = drop(PIECE, [20.5, 1.0], 30.0, &around);
    assert_eq!(a, drop(PIECE, [20.5, 1.0], 30.0, &around));
}

#[test]
fn level_things_put_down_edge_to_edge_lie_side_by_side() {
    // Cards twice as long as they're wide, as on squares of 4 cm, each way round.
    let shape = Shape::Block([8.0, 0.3, 4.0]);
    let flat = |at: [f32; 2], turn: f32, around: &[Placed]| {
        settle(&Drop {
            shape,
            at,
            turn,
            around,
            level: true,
        })
    };
    let mut raised = Vec::new();
    // Far from the middle of the table, too, where numbers are coarser.
    for (x, z) in [(0.0, 0.0), (36.0, -28.0), (-52.0, 44.0), (4.0, 92.0)] {
        for under in [0.0, 90.0, 180.0, 270.0] {
            let first = Placed {
                shape,
                pose: flat([x, z], under, &[]),
            };
            for turn in [0.0, 90.0, 180.0, 270.0] {
                let half = |turn: f32| {
                    if turn % 180.0 == 0.0 {
                        [4.0, 2.0]
                    } else {
                        [2.0, 4.0]
                    }
                };
                let ([aw, ad], [bw, bd]) = (half(under), half(turn));
                // To its right, to its left, below it and above it; and as far along as squares allow.
                for at in [
                    [x + aw + bw, z + ad - bd],
                    [x - aw - bw, z + bd - ad],
                    [x + aw - bw, z + ad + bd],
                    [x + bw - aw, z - ad - bd],
                ] {
                    let pose = flat(at, turn, &[first]);
                    let off = (pose[0] - at[0]).abs().max((pose[2] - at[1]).abs());
                    if (pose[1] - 0.15).abs() > 0.01 || off > 0.01 {
                        raised.push((x, z, under, turn, at, pose));
                    }
                }
            }
        }
    }
    assert!(
        raised.is_empty(),
        "{} of 256 not beside it: {:?}",
        raised.len(),
        &raised[..raised.len().min(4)]
    );
}
