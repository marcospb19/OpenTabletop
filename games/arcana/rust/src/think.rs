//! How the computer chooses a card: the same way as `../../think.ts`, deal for
//! deal, so that both make the same choice. See there for how it works.

use opentabletop_sdk::{Name, Random};

use crate::cards::{Card, Rank, Suit};

/// The whole deck: one 0 and two of every other rank in each suit, and four of each wild.
pub fn deck() -> Vec<Card> {
    let copies = |card: Card| match card.rank() {
        None => 4,
        Some(Rank::Zero) => 1,
        Some(_) => 2,
    };
    let all = Card::ALL.iter();
    all.flat_map(|&card| std::iter::repeat_n(card, copies(card)))
        .collect()
}

/// What a player knows on their turn.
#[derive(Clone)]
pub struct Seen {
    pub hand: Vec<Card>,
    /// How many cards the others hold, in the order they're to play.
    pub others: Vec<usize>,
    /// The cards on the discard pile, the top one last.
    pub discard: Vec<Card>,
    /// The suit to follow.
    pub suit: Suit,
    /// Cards to draw unless a draw card is stacked on the last.
    pub pending: usize,
    pub stacking: bool,
    /// The card just drawn, if this is about playing or keeping it.
    pub drawn: Option<Card>,
}

#[derive(Clone, Copy, PartialEq, Eq, Name)]
pub enum Level {
    Easy,
    Medium,
    Hard,
}

impl Level {
    /// How often, in 100 times, it remembers to call Arcana.
    pub fn calls(self) -> i64 {
        match self {
            Level::Easy => 50,
            Level::Medium => 90,
            Level::Hard => 100,
        }
    }

    /// And to catch someone who didn't.
    pub fn catches(self) -> i64 {
        match self {
            Level::Easy => 25,
            Level::Medium => 75,
            Level::Hard => 100,
        }
    }
}

/// How many turns it may imagine in all for one choice: a count and not a time,
/// so that it plays the same anywhere.
const TURNS: u32 = 12_000;
/// How many turns ahead it plays each deal, at most.
const AHEAD: usize = 20;

impl Seen {
    fn top(&self) -> Card {
        *self.discard.last().expect("there's always a card on it")
    }

    /// The different cards that may be played now.
    fn choices(&self) -> Vec<Card> {
        if let Some(drawn) = self.drawn {
            return vec![drawn];
        }
        let mut cards = Vec::new();
        for &card in &self.hand {
            if !cards.contains(&card) && card.fits(self.top(), Some(self.suit), self.pending) {
                cards.push(card);
            }
        }
        cards
    }
}

/// How many cards of each suit there are.
fn suits_in(hand: &[Card]) -> [i32; 4] {
    let mut count = [0; 4];
    for suit in hand.iter().filter_map(|c| c.suit()) {
        count[suit as usize] += 1;
    }
    count
}

/// The first of the most.
fn first_best<T: Copy, W: PartialOrd>(of: &[T], worth: impl Fn(T) -> W) -> T {
    let better = |best, next| match worth(next) > worth(best) {
        true => next,
        false => best,
    };
    of.iter().copied().reduce(better).expect("there are some")
}

/// The suit most of these cards have.
fn most_of(hand: &[Card]) -> Suit {
    let count = suits_in(hand);
    first_best(Suit::ALL, |suit| count[suit as usize])
}

/// The card a sensible player goes for: from the suit they have most of, one that
/// does something rather than a number, and a wild only when there's nothing else;
/// but when the next player is nearly out, whatever stops them first.
fn by_rule(seen: &Seen, cards: &[Card]) -> Card {
    let count = suits_in(&seen.hand);
    let nearly_out = seen.others.first().is_some_and(|&held| held <= 2);
    first_best(cards, |card| match card {
        Card::Death if nearly_out => 5,
        Card::Wild | Card::Death => -10,
        Card::Of(suit, rank) => {
            let stops = match nearly_out {
                _ if rank.is_number() => 0,
                true => 10,
                false => 2,
            };
            count[suit as usize] + stops
        }
    })
}

/// Many deals of the cards it hasn't seen, each played on for a few turns.
struct Imagined<'a> {
    seen: &'a Seen,
    unseen: Vec<Card>,
    seed: u32,
    /// Where in the unseen cards the next one is drawn from.
    at: usize,
    /// Turns imagined so far.
    turns: u32,
    /// Everyone's cards, its own first; kept from one deal to the next for their room.
    hands: Vec<Vec<Card>>,
}

impl<'a> Imagined<'a> {
    fn new(seen: &'a Seen, random: &Random) -> Self {
        let mut unseen = deck();
        for card in seen.hand.iter().chain(&seen.discard) {
            let at = unseen.iter().position(|c| c == card);
            unseen.remove(at.expect("what it sees is in the deck"));
        }
        Imagined {
            seen,
            unseen,
            seed: random.int(1, 0x7fff_ffff) as u32,
            at: 0,
            turns: 0,
            hands: vec![vec![]; seen.others.len() + 1],
        }
    }

    /// Shuffles as many of the unseen cards as a deal is likely to need.
    fn shuffle(&mut self) {
        let cards = &mut self.unseen;
        let likely = self.seen.others.iter().sum::<usize>() + AHEAD;
        for i in 0..likely.min(cards.len().saturating_sub(1)) {
            self.seed = self
                .seed
                .wrapping_mul(1_664_525)
                .wrapping_add(1_013_904_223);
            let left = (cards.len() - i) as u64;
            cards.swap(i, i + ((u64::from(self.seed) * left) >> 32) as usize);
        }
    }

    fn draw(&mut self, player: usize, count: usize) {
        for _ in 0..count {
            if self.at == self.unseen.len() {
                self.at = 0;
            }
            self.hands[player].push(self.unseen[self.at]);
            self.at += 1;
        }
    }

    /// How it goes after playing `card` (naming `named`, for a wild), or drawing or
    /// keeping if there's none: from 0, lost, to 1, won.
    fn play(&mut self, card: Option<Card>, named: Option<Suit>) -> f64 {
        let seen = self.seen;
        let players = self.hands.len();
        self.at = 0;
        self.hands.iter_mut().for_each(Vec::clear);
        self.hands[0].extend_from_slice(&seen.hand);
        for (i, &count) in seen.others.iter().enumerate() {
            self.draw(i + 1, count);
        }
        let Seen {
            mut suit,
            mut pending,
            ..
        } = *seen;
        // The first card played covers what's there, which may be nothing: `choose_suit`
        // takes back the wild it is about.
        let mut top = card.unwrap_or_else(|| seen.top());
        let mut turn = 0;
        // One further, or one back.
        let mut step = 1;

        for ahead in 0..=AHEAD {
            self.turns += 1;
            let mut next = (turn + step) % players;
            let mine = &self.hands[turn];
            let mut at = match card {
                _ if ahead > 0 => quickly(mine, top, suit, pending),
                Some(card) => mine.iter().position(|&c| c == card),
                None => None,
            };
            if at.is_none() {
                let keeps = ahead == 0 && seen.drawn.is_some();
                if !keeps {
                    self.draw(turn, pending.max(1));
                }
                let mine = &self.hands[turn];
                let last = mine.len() - 1;
                if keeps || pending > 0 || !mine[last].fits(top, Some(suit), 0) {
                    pending = 0;
                    turn = next;
                    continue;
                }
                at = Some(last);
            }

            let mine = &mut self.hands[turn];
            top = mine.swap_remove(at.expect("it plays one"));
            if mine.is_empty() {
                return if turn == 0 { 1.0 } else { 0.0 };
            }
            suit = match (top.suit(), named) {
                (Some(suit), _) => suit,
                (None, Some(named)) if ahead == 0 => named,
                _ => most_of(mine),
            };

            let mut penalty = 0;
            match top {
                Card::Of(_, Rank::Reverse) => {
                    step = players - step;
                    next = match players {
                        2 => turn,
                        _ => (turn + step) % players,
                    };
                }
                Card::Of(_, Rank::Skip) => next = (next + step) % players,
                Card::Of(_, Rank::DrawTwo) => penalty = 2,
                Card::Death => penalty = 4,
                _ => {}
            }
            if seen.stacking {
                pending += penalty;
            } else if penalty > 0 {
                self.draw(next, penalty);
                next = (next + step) % players;
            }
            turn = next;
        }

        // Nobody's out yet: the fewer cards, the likelier to be first.
        let chance = |hand: &Vec<Card>| 1.0 / ((hand.len() + 1) * (hand.len() + 1)) as f64;
        chance(&self.hands[0]) / self.hands.iter().map(chance).sum::<f64>()
    }
}

/// Everyone plays quickly in what it imagines: something that does something, then
/// the suit, then the rank, then a wild. Where in the hand that is.
fn quickly(hand: &[Card], top: Card, suit: Suit, pending: usize) -> Option<usize> {
    let mut best = None;
    for (at, &card) in hand.iter().enumerate() {
        if !card.fits(top, Some(suit), pending) {
            continue;
        }
        let worth = match card {
            Card::Wild | Card::Death => 0,
            Card::Of(own, _) if own != suit => 1,
            Card::Of(_, rank) if rank.is_number() => 2,
            Card::Of(..) => 3,
        };
        if best.is_none_or(|(most, _)| worth > most) {
            best = Some((worth, at));
        }
    }
    best.map(|(_, at)| at)
}

/// The best of `options`, each tried on the same deals. `head` is what an option
/// starts ahead by, to settle what's nearly equal.
fn by_imagining<T: Copy>(
    seen: &Seen,
    random: &Random,
    options: &[T],
    head: impl Fn(T) -> f64,
    play: impl Fn(&mut Imagined, T) -> f64,
) -> T {
    if let [only] = options {
        return *only;
    }
    let mut imagined = Imagined::new(seen, random);
    let mut tried: Vec<(T, f64)> = options.iter().map(|&o| (o, head(o))).collect();
    while imagined.turns < TURNS {
        imagined.shuffle();
        for (option, total) in &mut tried {
            *total += play(&mut imagined, *option);
        }
    }
    first_best(&tried, |(_, total)| total).0
}

/// The card the computer plays, or `None` to draw instead (or to keep the one just
/// drawn, or take the penalty). `may_draw` is whether it can.
pub fn choose_card(seen: &Seen, level: Level, may_draw: bool, random: &Random) -> Option<Card> {
    let cards = seen.choices();
    if cards.is_empty() {
        return None;
    }
    if level == Level::Easy {
        return Some(*random.pick(&cards));
    }
    let rule = by_rule(seen, &cards);
    if level == Level::Medium {
        return Some(rule);
    }
    let mut options: Vec<Option<Card>> = cards.into_iter().map(Some).collect();
    options.extend(may_draw.then_some(None));
    let head = |option| match option {
        None => -1.0,
        Some(card) if card == rule => 1.0,
        Some(_) => 0.0,
    };
    by_imagining(seen, random, &options, head, |imagined, card| {
        imagined.play(card, None)
    })
}

/// The suit the computer names for the wild on top of the discard pile.
pub fn choose_suit(seen: &Seen, level: Level, random: &Random) -> Suit {
    let held = suits_in(&seen.hand);
    let suits = Suit::ALL.iter().copied();
    let suits: Vec<Suit> = suits.filter(|&suit| held[suit as usize] > 0).collect();
    if level == Level::Easy || suits.is_empty() {
        return *random.pick(Suit::ALL);
    }
    if level == Level::Medium {
        return most_of(&seen.hand);
    }
    // As if the wild were still to be played.
    let mut before = seen.clone();
    let wild = before.discard.pop().expect("the wild is on it");
    before.hand.push(wild);
    before.drawn = None;
    by_imagining(
        &before,
        random,
        &suits,
        |_| 0.0,
        |imagined, suit| imagined.play(Some(wild), Some(suit)),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_deck_has_108_cards() {
        assert_eq!(deck().len(), 108);
    }

    #[test]
    fn a_sensible_player_stops_one_who_is_nearly_out() {
        let [five, skip] = [Rank::Five, Rank::Skip].map(|r| Card::Of(Suit::Cups, r));
        let three = Card::Of(Suit::Wands, Rank::Three);
        let mut seen = Seen {
            hand: vec![five, five, five, five, three, skip, Card::Death],
            others: vec![7],
            discard: vec![Card::Of(Suit::Cups, Rank::Three)],
            suit: Suit::Cups,
            pending: 0,
            stacking: false,
            drawn: None,
        };
        assert_eq!(seen.choices(), [five, three, skip, Card::Death]);
        assert_eq!(by_rule(&seen, &seen.choices()), skip);
        assert_eq!(by_rule(&seen, &[three, Card::Death]), three);
        seen.others = vec![2];
        assert_eq!(by_rule(&seen, &[three, Card::Death]), Card::Death);
        seen.others = vec![];
        assert_eq!(by_rule(&seen, &[three, Card::Death]), three);
        seen.pending = 4;
        assert_eq!(seen.choices(), [Card::Death]);
    }
}
