//! The engine's types, with a pack's own names in them instead of text. Going to
//! and from the engine's own keeps the two in step: something new there doesn't
//! compile until it's here too.

use std::collections::BTreeMap;

use opentabletop_engine as engine;
use opentabletop_engine::{Cell, Face, Next, ObjectId};
use serde::{Deserialize, Serialize};

use crate::Game;
use crate::names::{Name, known};

/// Where an object is, or where it should go. Where there's an `index`, 0 is the
/// bottom, or the first; without one, it goes on top, or at the end.
#[derive(Serialize, Deserialize)]
#[serde(from = "engine::Location", into = "engine::Location", bound = "")]
pub enum Location<G: Game> {
    /// A cell of a grid.
    Cell {
        grid: G::Grid,
        cell: Cell,
    },
    Area {
        area: G::Area,
        index: Option<usize>,
    },
    Pile {
        pile: G::Pile,
        index: Option<usize>,
    },
    Hand {
        hand: G::Hand,
        index: Option<usize>,
    },
    /// Anywhere else on the table, in centimetres; `turn`, if given, is how it's
    /// turned, in degrees clockwise seen from above.
    Free {
        free: [f64; 3],
        turn: Option<f64>,
    },
}

impl<G: Game> Location<G> {
    pub fn cell(grid: G::Grid, cell: Cell) -> Self {
        Location::Cell { grid, cell }
    }

    pub fn area(area: G::Area) -> Self {
        Location::Area { area, index: None }
    }

    /// The top of a pile.
    pub fn pile(pile: G::Pile) -> Self {
        Location::Pile { pile, index: None }
    }

    /// The end of a hand.
    pub fn hand(hand: G::Hand) -> Self {
        Location::Hand { hand, index: None }
    }

    /// Anywhere on the table, turned as whoever puts it there likes.
    pub fn free(free: [f64; 3]) -> Self {
        Location::Free { free, turn: None }
    }

    /// The pile it's in, wherever in it.
    pub fn in_pile(&self) -> Option<G::Pile> {
        match *self {
            Location::Pile { pile, .. } => Some(pile),
            _ => None,
        }
    }

    /// The hand it's in, wherever in it.
    pub fn in_hand(&self) -> Option<G::Hand> {
        match *self {
            Location::Hand { hand, .. } => Some(hand),
            _ => None,
        }
    }

    /// Any zone but a grid.
    fn list(zone: &str, index: Option<usize>) -> Self {
        if let Some(area) = Name::from_id(zone) {
            Location::Area { area, index }
        } else if let Some(pile) = Name::from_id(zone) {
            Location::Pile { pile, index }
        } else {
            let hand = known(zone);
            Location::Hand { hand, index }
        }
    }
}

// Derived, these would ask it of the game and not of its names.
impl<G: Game> Clone for Location<G> {
    fn clone(&self) -> Self {
        *self
    }
}

impl<G: Game> Copy for Location<G> {}

impl<G: Game> From<engine::Location> for Location<G> {
    fn from(from: engine::Location) -> Self {
        match from {
            engine::Location::Cell { zone, cell } => Location::cell(known(&zone), cell),
            engine::Location::Index { zone, index } => Location::list(&zone, Some(index)),
            engine::Location::Free { free, turn } => Location::Free { free, turn },
            engine::Location::Zone { zone } => Location::list(&zone, None),
        }
    }
}

impl<G: Game> From<Location<G>> for engine::Location {
    fn from(from: Location<G>) -> Self {
        let (zone, index) = match from {
            Location::Cell { grid, cell } => {
                let zone = grid.id().into();
                return engine::Location::Cell { zone, cell };
            }
            Location::Free { free, turn } => return engine::Location::Free { free, turn },
            Location::Area { area, index } => (area.id(), index),
            Location::Pile { pile, index } => (pile.id(), index),
            Location::Hand { hand, index } => (hand.id(), index),
        };
        match index {
            Some(index) => engine::Location::index(zone, index),
            None => engine::Location::zone_of(zone),
        }
    }
}

/// An object as the hook sees it: with its face hidden, it has no `proto`,
/// `state`, `value` or `text`.
pub struct Object<G: Game> {
    pub id: ObjectId,
    pub proto: Option<G::Proto>,
    pub owner: Option<G::Seat>,
    pub state: Option<G::Look>,
    pub face_up: bool,
    pub value: Option<u32>,
    pub text: Option<String>,
    pub location: Location<G>,
}

impl<G: Game> From<engine::ObjectView> for Object<G> {
    fn from(from: engine::ObjectView) -> Self {
        let engine::ObjectView {
            id,
            proto,
            owner,
            state,
            face_up,
            value,
            text,
            location,
        } = from;
        Object {
            id,
            proto: proto.as_deref().map(known),
            owner: owner.as_deref().map(known),
            state: state.as_deref().map(known),
            face_up,
            value,
            text,
            location: location.into(),
        }
    }
}

/// Which objects [`SeenTable::objects`](crate::SeenTable::objects) returns: those
/// that are all it says, `Filter::new().area(Area::Supply).owner(seat)`.
pub struct Filter<G: Game> {
    zone: Option<&'static str>,
    proto: Option<G::Proto>,
    owner: Option<Option<G::Seat>>,
    state: Option<Option<G::Look>>,
}

impl<G: Game> Default for Filter<G> {
    fn default() -> Self {
        Filter {
            zone: None,
            proto: None,
            owner: None,
            state: None,
        }
    }
}

impl<G: Game> Filter<G> {
    /// Everything there is.
    pub fn new() -> Self {
        Self::default()
    }

    pub fn grid(self, grid: G::Grid) -> Self {
        let zone = Some(grid.id());
        Filter { zone, ..self }
    }

    pub fn area(self, area: G::Area) -> Self {
        let zone = Some(area.id());
        Filter { zone, ..self }
    }

    pub fn pile(self, pile: G::Pile) -> Self {
        let zone = Some(pile.id());
        Filter { zone, ..self }
    }

    pub fn hand(self, hand: G::Hand) -> Self {
        let zone = Some(hand.id());
        Filter { zone, ..self }
    }

    pub fn proto(self, proto: G::Proto) -> Self {
        let proto = Some(proto);
        Filter { proto, ..self }
    }

    /// `None`: what belongs to nobody.
    pub fn owner(self, owner: impl Into<Option<G::Seat>>) -> Self {
        let owner = Some(owner.into());
        Filter { owner, ..self }
    }

    /// `None`: things whose prototype has no states.
    pub fn state(self, state: impl Into<Option<G::Look>>) -> Self {
        let state = Some(state.into());
        Filter { state, ..self }
    }

    pub(crate) fn to_engine(&self) -> engine::Filter {
        engine::Filter {
            zone: self.zone.map(Into::into),
            proto: self.proto.map(|p| p.id().into()),
            owner: self.owner.map(|o| o.map(|o| o.id().into())),
            state: self.state.map(|s| s.map(|s| s.id().into())),
        }
    }
}

pub struct SpawnOptions<G: Game> {
    pub owner: Option<G::Seat>,
    pub state: Option<G::Look>,
    pub face_up: Option<bool>,
    /// Written on its face.
    pub text: Option<String>,
}

impl<G: Game> Default for SpawnOptions<G> {
    fn default() -> Self {
        SpawnOptions {
            owner: None,
            state: None,
            face_up: None,
            text: None,
        }
    }
}

impl<G: Game> SpawnOptions<G> {
    pub(crate) fn to_engine(&self) -> engine::SpawnOptions {
        engine::SpawnOptions {
            owner: self.owner.map(|o| o.id().into()),
            state: self.state.map(|s| s.id().into()),
            face_up: self.face_up,
            text: self.text.clone(),
        }
    }
}

/// What `handle` is asked about. Buttons, fields and timers go by the text that
/// the pack gave them.
pub enum Intent<G: Game> {
    /// `from` is where the engine had the object, never what a client said.
    Move {
        seat: G::Seat,
        object: ObjectId,
        from: Location<G>,
        to: Location<G>,
    },
    /// Only on a grid that's the seat's to arrange, and each lands on it.
    Shift {
        seat: G::Seat,
        objects: Vec<ObjectId>,
        by: Cell,
    },
    Flip {
        seat: G::Seat,
        object: ObjectId,
    },
    Roll {
        seat: G::Seat,
        dice: Vec<ObjectId>,
    },
    /// Sent by the engine once a throw lands; `seat` threw it. Can't be rejected.
    Settled {
        seat: G::Seat,
        dice: Vec<Face>,
    },
    Button {
        seat: G::Seat,
        button: String,
    },
    /// One line, as long as the field takes at most, and never empty.
    Write {
        seat: G::Seat,
        field: String,
        text: String,
        choice: Option<String>,
    },
    /// Sent by the engine when a timer runs out. Can't be rejected.
    Timeout {
        timer: String,
    },
}

impl<G: Game> Intent<G> {
    /// Whose doing it is; a timer's running out is nobody's.
    pub fn seat(&self) -> Option<G::Seat> {
        match *self {
            Intent::Move { seat, .. }
            | Intent::Shift { seat, .. }
            | Intent::Flip { seat, .. }
            | Intent::Roll { seat, .. }
            | Intent::Settled { seat, .. }
            | Intent::Button { seat, .. }
            | Intent::Write { seat, .. } => Some(seat),
            Intent::Timeout { .. } => None,
        }
    }
}

impl<G: Game> From<engine::Intent> for Intent<G> {
    fn from(from: engine::Intent) -> Self {
        use engine::Intent as E;
        match from {
            E::Move {
                seat,
                object,
                from,
                to,
            } => Intent::Move {
                seat: known(&seat),
                object,
                from: from.into(),
                to: to.into(),
            },
            E::Shift { seat, objects, by } => Intent::Shift {
                seat: known(&seat),
                objects,
                by,
            },
            E::Flip { seat, object } => Intent::Flip {
                seat: known(&seat),
                object,
            },
            E::Roll { seat, dice } => Intent::Roll {
                seat: known(&seat),
                dice,
            },
            E::Settled { seat, dice } => Intent::Settled {
                seat: known(&seat),
                dice,
            },
            E::Button { seat, button } => Intent::Button {
                seat: known(&seat),
                button,
            },
            E::Write {
                seat,
                field,
                text,
                choice,
            } => Intent::Write {
                seat: known(&seat),
                field,
                text,
                choice,
            },
            E::Timeout { timer } => Intent::Timeout { timer },
        }
    }
}

/// What a computer player does.
pub enum Action<G: Game> {
    Move {
        object: ObjectId,
        to: Location<G>,
    },
    Shift {
        objects: Vec<ObjectId>,
        by: Cell,
    },
    Flip {
        object: ObjectId,
    },
    Roll {
        dice: Vec<ObjectId>,
    },
    Button {
        button: String,
    },
    Write {
        field: String,
        text: String,
        choice: Option<String>,
    },
}

impl<G: Game> From<Action<G>> for engine::Action {
    fn from(from: Action<G>) -> Self {
        use engine::Action as E;
        match from {
            Action::Move { object, to } => E::Move {
                object,
                to: to.into(),
            },
            Action::Shift { objects, by } => E::Shift { objects, by },
            Action::Flip { object } => E::Flip { object },
            Action::Roll { dice } => E::Roll { dice },
            Action::Button { button } => E::Button { button },
            Action::Write {
                field,
                text,
                choice,
            } => E::Write {
                field,
                text,
                choice,
            },
        }
    }
}

#[derive(Deserialize)]
#[serde(from = "engine::GameResult", bound = "")]
pub struct GameResult<G: Game> {
    /// Empty for a draw. When this ends a match, the match's winners.
    pub winners: Vec<G::Seat>,
    pub reason: String,
    /// Points scored this game, if the game has them.
    pub points: Vec<(G::Seat, f64)>,
    /// The match goes on with another game.
    pub next: Option<Next>,
}

impl<G: Game> Default for GameResult<G> {
    fn default() -> Self {
        GameResult {
            winners: vec![],
            reason: String::new(),
            points: vec![],
            next: None,
        }
    }
}

impl<G: Game> GameResult<G> {
    pub(crate) fn into_engine(self) -> engine::GameResult {
        let points = self.points.iter().map(|&(s, p)| (s.id().into(), p));
        engine::GameResult {
            winners: self.winners.iter().map(|s| s.id().into()).collect(),
            points: (!self.points.is_empty()).then(|| points.collect()),
            reason: self.reason,
            next: self.next,
        }
    }
}

impl<G: Game> From<engine::GameResult> for GameResult<G> {
    fn from(from: engine::GameResult) -> Self {
        let engine::GameResult {
            winners,
            reason,
            points,
            next,
        } = from;
        GameResult {
            winners: winners.iter().map(|s| known(s)).collect(),
            reason,
            points: by_seat(points.unwrap_or_default()),
            next,
        }
    }
}

/// A finished game of a match, and the id of who sat where.
#[derive(Deserialize)]
#[serde(from = "engine::GameRecord", bound = "")]
pub struct GameRecord<G: Game> {
    pub result: GameResult<G>,
    pub players: Vec<(G::Seat, String)>,
}

impl<G: Game> From<engine::GameRecord> for GameRecord<G> {
    fn from(from: engine::GameRecord) -> Self {
        GameRecord {
            result: from.result.into(),
            players: by_seat(from.players),
        }
    }
}

/// In the manifest's order.
pub(crate) fn by_seat<S: Name, T>(mut of: BTreeMap<String, T>) -> Vec<(S, T)> {
    let taken = S::ALL.iter();
    taken
        .filter_map(|&seat| Some((seat, of.remove(seat.id())?)))
        .collect()
}
