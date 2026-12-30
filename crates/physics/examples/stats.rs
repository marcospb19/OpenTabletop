//! How throws go in each game's tray, for tuning:
//! `cargo run -p opentabletop-physics --example stats`.
use opentabletop_physics::{Die, Throw, Tray, throw};

fn main() {
    // Trays as their game has them; dice come in along each one's own z.
    for (name, size, floor, dice, edge) in [
        ("five dice", [18.0, 12.0], 0.0, 5, 2.4),
        ("risky dice", [11.6, 18.8], 0.0, 6, 2.4),
        ("backgammon", [22.0, 6.5], 1.5, 2, 1.5),
        ("ludo", [8.0, 8.0], 1.5, 1, 1.9),
    ] {
        let tray = Tray {
            at: [0.0, 0.0],
            size,
            rotation: 0.0,
            floor,
        };
        let dice = vec![
            Die {
                sides: 6,
                size: edge
            };
            dice
        ];
        let mut ms = vec![];
        let mut peaks = vec![];
        let mut counts = [0; 6];
        let mut travel = 0.0;
        let t0 = std::time::Instant::now();
        for seed in 0..1000 {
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
            let heights = f.paths.iter().flatten().map(|p| p[1] - floor);
            peaks.push(heights.fold(0.0, f32::max));
            travel += f.paths[0]
                .windows(2)
                .map(|w| ((w[1][0] - w[0][0]).powi(2) + (w[1][2] - w[0][2]).powi(2)).sqrt())
                .sum::<f32>();
        }
        ms.sort_unstable();
        peaks.sort_by(f32::total_cmp);
        println!(
            "{name}: {:?} per throw; ms min {} median {} 95% {} max {}; highest median {:.0} max {:.0} cm; faces {counts:?}; die 0 travels {:.0} cm",
            t0.elapsed() / 1000,
            ms[0],
            ms[500],
            ms[950],
            ms[999],
            peaks[500],
            peaks[999],
            travel / 1000.0
        );
    }
}
