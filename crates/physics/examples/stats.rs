//! How throws go, for tuning: `cargo run -p opentabletop-physics --example stats`.
use opentabletop_physics::{Die, Throw, Tray, throw};
fn main() {
    for (name, tray, size) in [
        (
            "five dice",
            Tray {
                at: [0.0, 0.0],
                size: [40.0, 30.0],
                rotation: 0.0,
                floor: 0.0,
            },
            2.0,
        ),
        (
            "backgammon",
            Tray {
                at: [13.0, 0.0],
                size: [16.0, 6.0],
                rotation: 0.0,
                floor: 1.5,
            },
            1.5,
        ),
    ] {
        let dice = vec![Die { sides: 6, size }; if size == 2.0 { 5 } else { 2 }];
        let mut ms = vec![];
        let mut counts = [0; 6];
        let mut travel = 0.0;
        let t0 = std::time::Instant::now();
        for seed in 0..200 {
            let f = throw(&Throw {
                tray,
                from: 0.0,
                dice: &dice,
                lying: &[],
                seed,
            });
            ms.push(f.duration_ms());
            for x in &f.faces {
                counts[*x as usize - 1] += 1;
            }
            let p = &f.paths[0];
            travel += p
                .windows(2)
                .map(|w| ((w[1][0] - w[0][0]).powi(2) + (w[1][2] - w[0][2]).powi(2)).sqrt())
                .sum::<f32>();
        }
        ms.sort();
        println!(
            "{name}: {:?} per throw; air ms min {} median {} max {}; faces {counts:?}; die 0 travels {:.0} cm",
            t0.elapsed() / 200,
            ms[0],
            ms[100],
            ms[199],
            travel / 200.0
        );
    }
}
