//! The deck: four suits of thirteen ranks, and two wild Major Arcana.

use opentabletop_sdk::{Name, Part, Value, json};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Name)]
pub enum Suit {
    #[name("W")]
    Wands,
    #[name("C")]
    Cups,
    #[name("S")]
    Swords,
    #[name("P")]
    Pentacles,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Name)]
pub enum Rank {
    #[name("0")]
    Zero,
    #[name("1")]
    One,
    #[name("2")]
    Two,
    #[name("3")]
    Three,
    #[name("4")]
    Four,
    #[name("5")]
    Five,
    #[name("6")]
    Six,
    #[name("7")]
    Seven,
    #[name("8")]
    Eight,
    #[name("9")]
    Nine,
    #[name("SKIP")]
    Skip,
    #[name("REV")]
    Reverse,
    #[name("D2")]
    DrawTwo,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Name)]
pub enum Card {
    #[name("{0}_{1}")]
    Of(Suit, Rank),
    /// The Fool.
    #[name("WILD")]
    Wild,
    /// Wild too, and the next player draws four.
    #[name("W4")]
    Death,
}

/// Tall Tarot card proportions, in cm.
const SIZE: [f64; 2] = [5.8, 9.6];

impl Part for Card {
    fn describe(self) -> Value {
        // They're on the sheet in the same order.
        let index = Card::ALL.iter().position(|&c| c == self);
        json!({ "appearance": { "shape": "card", "size": SIZE, "sheet": "faces", "index": index } })
    }
}

impl Suit {
    pub fn name(self) -> &'static str {
        match self {
            Suit::Wands => "Wands",
            Suit::Cups => "Cups",
            Suit::Swords => "Swords",
            Suit::Pentacles => "Pentacles",
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            Suit::Wands => "Wands (Red)",
            Suit::Cups => "Cups (Blue)",
            Suit::Swords => "Swords (Green)",
            Suit::Pentacles => "Pentacles (Gold)",
        }
    }
}

impl Rank {
    pub fn is_number(self) -> bool {
        self < Rank::Skip
    }
}

impl Card {
    /// A wild has none.
    pub fn suit(self) -> Option<Suit> {
        match self {
            Card::Of(suit, _) => Some(suit),
            Card::Wild | Card::Death => None,
        }
    }

    /// A wild has none.
    pub fn rank(self) -> Option<Rank> {
        match self {
            Card::Of(_, rank) => Some(rank),
            Card::Wild | Card::Death => None,
        }
    }

    pub fn is_number(self) -> bool {
        self.rank().is_some_and(Rank::is_number)
    }

    pub fn label(self) -> String {
        let (suit, rank) = match self {
            Card::Wild => return "The Fool (Wild)".into(),
            Card::Death => return "Death (+4)".into(),
            Card::Of(suit, rank) => (suit.name(), rank),
        };
        match rank {
            Rank::Skip => format!("The Hermit (Skip) · {suit}"),
            Rank::Reverse => format!("Wheel of Fortune (Reverse) · {suit}"),
            Rank::DrawTwo => format!("The Tower (+2) · {suit}"),
            _ => format!("{} of {suit}", rank.id()),
        }
    }

    pub fn points(self) -> u32 {
        match self {
            Card::Wild | Card::Death => 50,
            Card::Of(_, rank) if rank.is_number() => rank as u32,
            Card::Of(..) => 20,
        }
    }

    /// Whether it may be played on `top`, where `suit` is to be followed and
    /// `pending` cards drawn unless a draw card is stacked on the last.
    pub fn fits(self, top: Card, suit: Option<Suit>, pending: usize) -> bool {
        match self {
            Card::Death => true,
            Card::Wild => pending == 0,
            Card::Of(_, rank) if pending > 0 => {
                rank == Rank::DrawTwo && top.rank() == Some(Rank::DrawTwo)
            }
            Card::Of(own, rank) => Some(own) == suit || Some(rank) == top.rank(),
        }
    }
}
