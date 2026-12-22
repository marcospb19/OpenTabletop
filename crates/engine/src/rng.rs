//! The seeded generator behind `ctx.random` and the ids clients are given.
//!
//! What comes out of it is shown to players: every id they're sent, the cards
//! they're dealt. So it's a cryptographic one (ChaCha20) with a 256-bit seed:
//! however much of its output a player sees, they can't work out the seed, and
//! with it the cards they can't see.

use std::fmt;

use rand_chacha::ChaCha20Rng;
use rand_chacha::rand_core::{RngCore, SeedableRng};

/// What a room's randomness comes from. Whoever knows it knows every hidden
/// card, so it's never sent, logged or printed.
#[derive(Clone)]
pub struct Seed([u8; 32]);

impl Seed {
    /// For real games: `bytes` must come from the operating system's generator.
    pub fn secret(bytes: [u8; 32]) -> Self {
        Seed(bytes)
    }

    /// The harness's seed number `n`, for tests and replays. Easy to guess:
    /// never for a real game.
    pub fn for_tests(n: u32) -> Self {
        let mut bytes = [0; 32];
        bytes[..4].copy_from_slice(&n.to_le_bytes());
        Seed(bytes)
    }
}

impl fmt::Debug for Seed {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("Seed(..)")
    }
}

/// What the numbers are for. Each has a stream of its own: numbers drawn for one
/// never change another's, and say nothing about them.
#[derive(Clone, Copy, Debug)]
pub enum Stream {
    /// The rules' and the table's: shuffles, `ctx.random`.
    Game = 0,
    /// The ids clients are given.
    Aliases = 1,
}

/// ChaCha20, number for number the same as the TypeScript harness's, so a seed
/// plays the same game in both.
#[derive(Clone, Debug)]
pub struct Rng {
    chacha: ChaCha20Rng,
    used: bool,
}

impl Rng {
    pub fn new(seed: &Seed, stream: Stream) -> Self {
        let mut chacha = ChaCha20Rng::from_seed(seed.0);
        chacha.set_stream(stream as u64);
        Rng {
            chacha,
            used: false,
        }
    }

    /// 32 random bits.
    pub fn next_u32(&mut self) -> u32 {
        self.used = true;
        self.chacha.next_u32()
    }

    /// A float in [0, 1).
    pub fn next_f64(&mut self) -> f64 {
        f64::from(self.next_u32()) / 4_294_967_296.0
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
    pub fn save(&self) -> u128 {
        self.chacha.get_word_pos()
    }

    pub fn load(&mut self, position: u128) {
        self.chacha.set_word_pos(position);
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

    fn game(n: u32) -> Rng {
        Rng::new(&Seed::for_tests(n), Stream::Game)
    }

    #[test]
    fn matches_the_typescript_harness() {
        // The same numbers as in sdk/testing/harness.test.ts.
        let mut r = game(1);
        let ints: Vec<i64> = (0..8).map(|_| r.int(1, 6)).collect();
        assert_eq!(ints, EXPECTED_SEED_1);
        assert_eq!(
            game(42).shuffle(&(0..10).collect::<Vec<_>>()),
            EXPECTED_SHUFFLE_42
        );
        let mut r = Rng::new(&Seed::for_tests(1), Stream::Aliases);
        assert_eq!([r.next_u32(), r.next_u32()], EXPECTED_ALIASES_1);
    }

    #[test]
    fn save_and_load_replay_the_same_numbers() {
        // From inside a block, and over into the next (16 numbers each).
        let mut r = game(7);
        r.int(0, 100);
        let at = r.save();
        let a: Vec<i64> = (0..40).map(|_| r.int(0, 100)).collect();
        r.load(at);
        let b: Vec<i64> = (0..40).map(|_| r.int(0, 100)).collect();
        assert_eq!(a, b);
    }

    #[test]
    fn a_seed_is_not_printed() {
        let seed = Seed::secret([171; 32]);
        assert_eq!(format!("{seed:?}"), "Seed(..)");
        let rng = format!("{:?}", Rng::new(&seed, Stream::Game));
        assert!(!rng.contains("171") && !rng.contains("ab"), "{rng}");
    }

    const EXPECTED_SEED_1: [i64; 8] = [3, 4, 2, 4, 5, 3, 4, 5];
    const EXPECTED_SHUFFLE_42: [i32; 10] = [9, 7, 0, 5, 8, 6, 4, 2, 3, 1];
    const EXPECTED_ALIASES_1: [u32; 2] = [34_611_174, 849_373_392];
}
