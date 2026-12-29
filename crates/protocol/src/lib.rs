//! The messages between an OpenTabletop server and its clients, as JSON.
//!
//! 1. `GET /api/packs` lists the games, as [`PackInfo`]s.
//! 2. Open a room with `POST /api/rooms` ([`NewRoom`]), or join one with
//!    `POST /api/rooms/{code}/members` ([`JoinRoom`]). Both answer with a
//!    [`Joined`], or a [`JoinRefused`].
//! 3. Open a WebSocket at `/ws` and send [`ClientMessage::Hello`] first. From then
//!    on, [`ServerMessage`]s describe everything there is to show.
//!
//! Clients never see the engine's object ids: each seat (and the spectators) has
//! aliases of its own, which is what [`ClientObject::id`] holds and what
//! [`ClientAction`]s name. TypeScript gets these types in `sdk/client/protocol.ts`,
//! next to the SDK's own (`Location`, `Panel`, `Manifest`, ...).

pub use opentabletop_engine::{Cell, ClientObject, GameRecord, GameResult, Location, Panel};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::collections::{BTreeMap, BTreeSet};
use std::fmt;

/// A member's number in a room, from 1.
pub type MemberId = u32;

/// Proves that a connection belongs to a member. Whoever has it can play as them,
/// so it never goes in a URL.
#[derive(Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(transparent)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Token(pub String);

/// Doesn't print the token, so it can't end up in a log by accident.
impl fmt::Debug for Token {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("Token(..)")
    }
}

/// A game the server has.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct PackInfo {
    /// What [`NewRoom::pack`] names, e.g. `org.tabletop.chess`.
    pub id: String,
    pub name: String,
    /// One line about the game: where it comes from, say.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "ts", ts(optional))]
    pub about: Option<String>,
    pub version: String,
    #[cfg_attr(feature = "ts", ts(type = "SeatDef[]"))]
    pub seats: Value,
    /// How many seats must be taken to start.
    pub min_players: u32,
    #[cfg_attr(feature = "ts", ts(type = "Record<string, OptionDef>"))]
    pub options: Value,
    /// The pack's art, as its manifest declares it.
    #[cfg_attr(feature = "ts", ts(type = "Record<string, Asset>"))]
    pub assets: Value,
    /// Where the server has each asset, by name: as in `ServerMessage::Game`.
    pub asset_urls: BTreeMap<String, String>,
}

/// Opens a room for a game, with its first member, who is its host.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct NewRoom {
    /// The game to set the room up for. Missing, the host chooses one inside.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "ts", ts(optional))]
    pub pack: Option<String>,
    pub nickname: String,
}

/// A look into a room without joining it: what `GET /api/rooms/{code}` gives.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct RoomInfo {
    /// The room's code, as it should be shown.
    pub code: String,
    /// The game's name, or `null` while the host chooses one.
    pub game: Option<String>,
    pub stage: Stage,
    /// The host's nickname.
    pub host: String,
    /// Everyone's nickname, in the order they joined.
    pub members: Vec<String>,
    /// Whether there's no room for anyone else.
    pub full: bool,
}

/// Asks to join a room. Everyone joins as a spectator, then takes a seat.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct JoinRoom {
    pub nickname: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Joined {
    /// The room's code, e.g. `MIRU-KAFO`. Case, spaces and hyphens don't matter
    /// when it is typed in.
    pub code: String,
    pub you: MemberId,
    /// This member's secret. Keep it to reconnect.
    pub token: Token,
}

/// The body of every refused HTTP request.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct JoinRefused {
    pub error: JoinError,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum JoinError {
    /// Empty, too long, or not just letters, digits, spaces and `-_.'`.
    BadNickname,
    NicknameTaken,
    NoSuchRoom,
    NoSuchPack,
    RoomFull,
    /// The server has as many rooms as it allows, or has sent as much as it
    /// may for now.
    ServerFull,
    /// This address has opened or joined too many rooms just now, or downloaded
    /// too much: it should wait a minute.
    TooFast,
}

/// What a client may send. Every request with an `id` is answered by a message
/// with the same `id`: [`ServerMessage::Accepted`], [`ServerMessage::Refused`],
/// [`ServerMessage::Hints`] or [`ServerMessage::Pong`].
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case", deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum ClientMessage {
    /// Must come first, and only once.
    Hello { code: String, token: Token },
    /// Take a seat, or with `null`, get up and watch. Between games anyone may
    /// sit anywhere free; during one, only in a seat its player left.
    Sit { id: u32, seat: Option<String> },
    /// Put a computer player in a free seat, or take the one in it away. Host
    /// only, between games, for a game that has them ([`ServerMessage::Game`]),
    /// played by its rules: turning the rules off sends them away.
    SetComputer { id: u32, seat: String, plays: bool },
    /// Choose the game's options. Host only, between games.
    SetOptions {
        id: u32,
        #[cfg_attr(feature = "ts", ts(type = "Record<string, OptionValue>"))]
        options: Map<String, Value>,
    },
    /// Play by the pack's rules, or without them: a sandbox, where anything
    /// can be moved anywhere and taken back. Host only, between games.
    SetRules { id: u32, rules: bool },
    /// Start a match with whoever is seated. Host only, between games.
    Start { id: u32 },
    /// Set the room up for another game, or with `null`, for none while the
    /// host chooses. Host only, at any time: a game being played ends, and
    /// everyone gets up.
    ChooseGame { id: u32, pack: Option<String> },
    /// Stop the game being played, or the one just finished, and go back to
    /// the room. Host only. Players keep their seats.
    EndGame { id: u32 },
    Act {
        id: u32,
        /// The game this is for, from [`ServerMessage::Update`].
        game: u32,
        action: ClientAction,
    },
    /// Take back this seat's last action, if the rules and what others have seen
    /// since allow it.
    Undo { id: u32, game: u32 },
    /// Where an object may go. Ask when it is picked up.
    Hints { id: u32, game: u32, object: String },
    /// Ask for the time on the game's clock.
    Ping { id: u32 },
    /// Leave the room for good. The token stops working.
    Leave,
}

/// What a seated player does. Objects are named by this client's aliases.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum ClientAction {
    Move {
        object: String,
        #[cfg_attr(feature = "ts", ts(type = "Location"))]
        to: Location,
        /// For a free spot: how it's turned, in degrees clockwise seen from
        /// above. Missing: facing the mover.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[cfg_attr(feature = "ts", ts(optional))]
        turn: Option<f32>,
    },
    /// Move these, all on one grid that's this player's to arrange, by so many
    /// columns and rows.
    Shift {
        objects: Vec<String>,
        #[cfg_attr(feature = "ts", ts(type = "Cell"))]
        by: Cell,
    },
    Flip {
        object: String,
    },
    Roll {
        dice: Vec<String>,
    },
    Button {
        button: String,
    },
    /// Something written in a field of a panel, with one of its choices if it has any.
    Write {
        field: String,
        text: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[cfg_attr(feature = "ts", ts(optional))]
        choice: Option<String>,
    },
}

/// What the server sends.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum ServerMessage {
    /// The answer to [`ClientMessage::Hello`].
    Welcome {
        you: MemberId,
        /// The room's code, as it should be shown.
        code: String,
    },
    /// The game the room is set up for. After the welcome, and whenever the
    /// host chooses another: then everything about the last one is gone, the
    /// table and the seats too.
    Game {
        /// How to draw the game: zones, prototypes, assets. `null` while the
        /// host chooses one.
        #[cfg_attr(feature = "ts", ts(type = "Manifest | null"))]
        manifest: Option<Value>,
        /// Where the pack's assets are, by name: the ones the server has.
        /// Anything whose asset isn't here, the client draws itself.
        assets: BTreeMap<String, String>,
        /// Whether the computer can play it: see [`ClientMessage::SetComputer`].
        computers: bool,
    },
    /// Who is in the room and where they sit. After the game, and after every
    /// change.
    Room {
        /// Who may choose options and start.
        host: MemberId,
        /// Everyone, in the order they joined.
        members: Vec<Member>,
        stage: Stage,
        #[cfg_attr(feature = "ts", ts(type = "Record<string, OptionValue>"))]
        options: Map<String, Value>,
        /// Whether the pack's rules are on. Off, the table is a sandbox.
        rules: bool,
    },
    /// The game as this member may see it. After the welcome while a game is on,
    /// and after every change.
    Update(Box<Update>),
    /// A request was done.
    Accepted { id: u32 },
    /// A request changed nothing, and this is why.
    Refused {
        /// The request's, if it could be read.
        id: Option<u32>,
        reason: Refusal,
    },
    /// The answer to [`ClientMessage::Hints`]: where the object may go.
    Hints {
        id: u32,
        object: String,
        #[cfg_attr(feature = "ts", ts(type = "Location[]"))]
        to: Vec<Location>,
    },
    /// The answer to [`ClientMessage::Ping`].
    Pong {
        id: u32,
        /// The game's clock, if a game is on.
        #[cfg_attr(feature = "ts", ts(type = "number | null"))]
        now: Option<u64>,
    },
}

/// The game, as one member sees it. The parts that are `undefined` haven't
/// changed since the last update to this connection.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Update {
    /// Counts the games played in this room, from 1. Requests name it, so that
    /// one meant for a game that has ended is refused.
    pub game: u32,
    /// The game's clock in ms, which timers and clocks in the rules use.
    #[cfg_attr(feature = "ts", ts(type = "number"))]
    pub now: u64,
    /// The seat this member plays, or `null` to watch.
    pub seat: Option<String>,
    /// Whose move it is. Anyone may be: more than one, or nobody.
    pub active: Vec<String>,
    /// How the game ended, once it has.
    #[cfg_attr(feature = "ts", ts(type = "GameResult | null"))]
    pub result: Option<GameResult>,
    /// Whether [`ClientMessage::Undo`] would do something.
    pub can_undo: bool,
    /// A line for the top of the screen.
    pub status: String,
    /// Dice in the air, oldest throw first. They land on their own.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "ts", ts(optional))]
    pub rolling: Option<Vec<Rolling>>,
    /// Where things came to rest, by alias: thrown dice, and anything put down
    /// loose on the table. Everything else (and a die once it's moved) is where
    /// its location puts it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "ts", ts(optional, type = "Record<string, Pose>"))]
    pub poses: Option<BTreeMap<String, Pose>>,
    /// Every object this member knows about, in alias order. Sent whole at
    /// first, and when that's no longer than saying what changed.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "ts", ts(optional))]
    pub objects: Option<Vec<ClientObject>>,
    /// How the objects changed, when they aren't sent whole.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "ts", ts(optional))]
    pub changed: Option<ObjectsChange>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "ts", ts(optional, as = "Option<Vec<PanelTs>>"))]
    pub panels: Option<Vec<Panel>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "ts", ts(optional))]
    pub log: Option<LogChange>,
    /// Who plays which seat, by nickname.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "ts", ts(optional))]
    pub players: Option<BTreeMap<String, String>>,
    /// The match's finished games.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "ts", ts(optional, as = "Option<Vec<GameRecordTs>>"))]
    pub history: Option<Vec<GameRecord>>,
}

/// A pose on the table: where an object's middle is, in cm, then its rotation
/// as a quaternion `x, y, z, w`. A d6 with no rotation shows 1 up (+Y), 2 on
/// +X and 3 on +Z; opposite faces add up to 7.
pub type Pose = [f32; 7];

/// One throw of dice still in the air.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Rolling {
    pub seat: String,
    pub dice: Vec<String>,
    /// When it was thrown, on the game's clock.
    #[cfg_attr(feature = "ts", ts(type = "number"))]
    pub start: u64,
    /// Time between two poses of a path, in ms.
    pub frame_ms: u32,
    /// Each die's path, in the order of `dice`: a pose every `frame_ms` from
    /// `start`. The last is where it lands, and the dice land once every path
    /// has run out.
    #[cfg_attr(feature = "ts", ts(type = "Array<Array<Pose>>"))]
    pub paths: Vec<Vec<Pose>>,
}

/// How the log changed: keep the first `keep` lines, then add these. Taking
/// something back can take lines away.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct LogChange {
    pub keep: u32,
    pub add: Vec<String>,
}

/// How the objects changed: take the `gone` away, then for each of `now`,
/// replace the one with its id where it is, or if there is none, put it in
/// before the first with a greater id.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct ObjectsChange {
    pub gone: Vec<String>,
    pub now: Vec<ClientObject>,
}

impl ObjectsChange {
    /// What makes `new` of `old`, or `None` if sending `new` whole is better:
    /// most of it changed, or its order did (a stack's, say).
    pub fn between(old: &[ClientObject], new: &[ClientObject]) -> Option<ObjectsChange> {
        let before: BTreeMap<&str, &ClientObject> =
            old.iter().map(|o| (o.id.as_str(), o)).collect();
        let after: BTreeSet<&str> = new.iter().map(|o| o.id.as_str()).collect();
        let change = ObjectsChange {
            gone: old
                .iter()
                .filter(|o| !after.contains(o.id.as_str()))
                .map(|o| o.id.clone())
                .collect(),
            now: new
                .iter()
                .filter(|o| before.get(o.id.as_str()) != Some(o))
                .cloned()
                .collect(),
        };
        let shorter = change.gone.len() + change.now.len() < new.len();
        (shorter && change.apply(old) == new).then_some(change)
    }

    /// The objects after the change.
    pub fn apply(&self, old: &[ClientObject]) -> Vec<ClientObject> {
        let gone: BTreeSet<&str> = self.gone.iter().map(String::as_str).collect();
        let mut out: Vec<ClientObject> = old
            .iter()
            .filter(|o| !gone.contains(o.id.as_str()))
            .cloned()
            .collect();
        for object in &self.now {
            if let Some(there) = out.iter_mut().find(|o| o.id == object.id) {
                *there = object.clone();
            } else {
                let at = out.iter().position(|o| o.id > object.id);
                out.insert(at.unwrap_or(out.len()), object.clone());
            }
        }
        out
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Member {
    pub id: MemberId,
    pub nickname: String,
    /// Connected now, as a computer always is.
    pub here: bool,
    pub seat: Option<String>,
    /// The server plays this seat.
    pub computer: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Stage {
    /// No match yet: choose the game, take seats, choose options.
    Lobby,
    Playing,
    /// The last match is over. Seats and options may change before the next.
    Finished,
}

/// Why a request changed nothing.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub enum Refusal {
    /// Not a message this protocol has.
    Malformed,
    /// Too many messages at once.
    TooFast,
    NotHost,
    /// Not at this stage of the room, e.g. starting while playing.
    NotNow,
    /// Only players can do this.
    NotSeated,
    NoSuchSeat,
    SeatTaken,
    /// The server has no game by that id.
    NoSuchPack,
    /// Too few for the game, or only computers: someone has to play.
    NotEnoughPlayers,
    /// The request names a game that has ended.
    StaleGame,
    /// This client has no object by that name (any more).
    NoSuchObject,
    BadOptions {
        reason: String,
    },
    /// The game's rules refused, e.g. "It's not your turn."
    Rules {
        reason: String,
    },
    /// The pack failed while handling this; nothing changed. Say so to its
    /// author.
    Broken {
        reason: String,
    },
}

/// WebSocket close codes.
pub mod close {
    pub const LEFT: u16 = 1000;
    /// The server is shutting down.
    pub const SHUTDOWN: u16 = 1001;
    /// Too many messages, or too many that make no sense.
    pub const ABUSE: u16 = 1008;
    /// The room broke down.
    pub const FAILED: u16 = 1011;
    /// The same token connected elsewhere. Don't reconnect on your own, or two
    /// tabs would take turns forever.
    pub const REPLACED: u16 = 4001;
    /// No such room or token, or no hello in time.
    pub const NO_ENTRY: u16 = 4002;
    /// This client reads too slowly. Reconnecting gives a fresh view.
    pub const TOO_SLOW: u16 = 4003;
    /// The room closed because nobody used it.
    pub const CLOSED: u16 = 4004;
}

/// Stand-ins that give engine types their SDK names in TypeScript.
#[cfg(feature = "ts")]
mod sdk_names {
    macro_rules! sdk_type {
        ($($name:ident = $ts:literal),*) => {$(
            pub struct $name;
            impl ts_rs::TS for $name {
                type WithoutGenerics = Self;
                type OptionInnerType = Self;
                fn name(_: &ts_rs::Config) -> String {
                    $ts.into()
                }
                fn inline(_: &ts_rs::Config) -> String {
                    $ts.into()
                }
            }
        )*};
    }
    sdk_type!(PanelTs = "Panel", GameRecordTs = "GameRecord");
}
#[cfg(feature = "ts")]
use sdk_names::{GameRecordTs, PanelTs};
