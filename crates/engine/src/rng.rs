//! The seeded generator behind `ctx.random`.

/// mulberry32, bit for bit the same as the TypeScript harness's, so a seed plays
/// the same game in both. Small and fast; not for anything secret.
#[derive(Clone, Debug)]
pub struct Rng {
    state: u32,
    used: bool,
}

impl Rng {
    pub fn new(seed: u32) -> Self {
        Rng {
            state: seed,
            used: false,
        }
    }

    /// A float in [0, 1).
    pub fn next_f64(&mut self) -> f64 {
        self.used = true;
        self.state = self.state.wrapping_add(0x6d2b_79f5);
        let mut t = self.state;
        t = (t ^ (t >> 15)).wrapping_mul(t | 1);
        t ^= t.wrapping_add((t ^ (t >> 7)).wrapping_mul(t | 61));
        f64::from(t ^ (t >> 14)) / 4_294_967_296.0
    }

    /// An integer in [min, max].
    pub fn int(&mut self, min: i64, max: i64) -> i64 {
        // Exact: (max - min + 1) is far below 2^53 for anything a game asks.
        min + (self.next_f64() * (max - min + 1) as f64).floor() as i64
    }

    /// One of `items`, which must not be empty.
    pub fn pick<'a, T>(&mut self, items: &'a [T]) -> &'a T {
        let last = items.len() as i64 - 1;
        &items[self.int(0, last) as usize]
    }

    /// A shuffled copy (Fisher–Yates, from the end).
    pub fn shuffle<T: Clone>(&mut self, items: &[T]) -> Vec<T> {
        let mut out = items.to_vec();
        for i in (1..out.len()).rev() {
            let j = self.int(0, i as i64) as usize;
            out.swap(i, j);
        }
        out
    }

    /// The generator's position, for snapshots.
    pub fn save(&self) -> u32 {
        self.state
    }

    pub fn load(&mut self, position: u32) {
        self.state = position;
    }

    /// Whether a number was drawn since the last [`Rng::clear_used`]: a reveal, for take-backs.
    pub(crate) fn used(&self) -> bool {
        self.used
    }

    pub(crate) fn clear_used(&mut self) {
        self.used = false;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn matches_the_typescript_harness() {
        // From sdk/testing/harness.ts: seededRandom(1), then seededRandom(42).
        let mut r = Rng::new(1);
        let ints: Vec<i64> = (0..8).map(|_| r.int(1, 6)).collect();
        assert_eq!(ints, EXPECTED_SEED_1);
        let mut r = Rng::new(42);
        assert_eq!(r.shuffle(&(0..10).collect::<Vec<_>>()), EXPECTED_SHUFFLE_42);
    }

    #[test]
    fn save_and_load_replay_the_same_numbers() {
        let mut r = Rng::new(7);
        r.int(0, 100);
        let at = r.save();
        let a: Vec<i64> = (0..5).map(|_| r.int(0, 100)).collect();
        r.load(at);
        let b: Vec<i64> = (0..5).map(|_| r.int(0, 100)).collect();
        assert_eq!(a, b);
    }

    const EXPECTED_SEED_1: [i64; 8] = [4, 1, 4, 6, 6, 2, 4, 5];
    const EXPECTED_SHUFFLE_42: [i32; 10] = [0, 7, 3, 5, 2, 1, 8, 9, 4, 6];
}
