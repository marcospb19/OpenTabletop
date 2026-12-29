// Made from the Rust types in crates/protocol and crates/engine. Don't edit this by hand:
//   UPDATE_TYPES=1 cargo test -p opentabletop-protocol --test typescript

import type {
  Asset,
  Cell,
  GameRecord,
  GameResult,
  Location,
  Manifest,
  OptionDef,
  OptionValue,
  Panel,
  SeatDef,
} from "../src/index.ts";

/**
 * A pose on the table: where an object's middle is, in cm, then its rotation
 * as a quaternion `x, y, z, w`. A d6 with no rotation shows 1 up (+Y), 2 on
 * +X and 3 on +Z; opposite faces add up to 7.
 */
export type Pose = [number, number, number, number, number, number, number];

/**
 * What a seated player does. Objects are named by this client's aliases.
 */
export type ClientAction = { "kind": "move", object: string, to: Location, 
/**
 * For a free spot: how it's turned, in degrees clockwise seen from
 * above. Missing: facing the mover.
 */
turn?: number, } | { "kind": "shift", objects: Array<string>, by: Cell, } | { "kind": "flip", object: string, } | { "kind": "roll", dice: Array<string>, } | { "kind": "button", button: string, } | { "kind": "write", field: string, text: string, choice?: string, };

/**
 * What a client may send. Every request with an `id` is answered by a message
 * with the same `id`: [`ServerMessage::Accepted`], [`ServerMessage::Refused`],
 * [`ServerMessage::Hints`] or [`ServerMessage::Pong`].
 */
export type ClientMessage = { "type": "hello", code: string, token: Token, } | { "type": "sit", id: number, seat: string | null, } | { "type": "set_computer", id: number, seat: string, plays: boolean, } | { "type": "set_options", id: number, options: Record<string, OptionValue>, } | { "type": "set_rules", id: number, rules: boolean, } | { "type": "start", id: number, } | { "type": "choose_game", id: number, pack: string | null, } | { "type": "end_game", id: number, } | { "type": "act", id: number, 
/**
 * The game this is for, from [`ServerMessage::Update`].
 */
game: number, action: ClientAction, } | { "type": "undo", id: number, game: number, } | { "type": "hints", id: number, game: number, object: string, } | { "type": "ping", id: number, } | { "type": "leave" };

/**
 * What one seat's client is sent about one object.
 */
export type ClientObject = { 
/**
 * This viewer's alias for the object.
 */
id: string, 
/**
 * Missing (`null`) when the face is hidden from this viewer; so are `state`
 * and `value`, and there's no `text`.
 */
proto: string | null, owner: string | null, state: string | null, faceUp: boolean, value: number | null, 
/**
 * What's written on it, if anything.
 */
text?: string, 
/**
 * The SDK's type: a hand shows only its zone to everyone but its owner.
 */
location: Location, };

export type JoinError = "bad_nickname" | "nickname_taken" | "no_such_room" | "no_such_pack" | "room_full" | "server_full" | "too_fast";

/**
 * The body of every refused HTTP request.
 */
export type JoinRefused = { error: JoinError, };

/**
 * Asks to join a room. Everyone joins as a spectator, then takes a seat.
 */
export type JoinRoom = { nickname: string, };

export type Joined = { 
/**
 * The room's code, e.g. `MIRU-KAFO`. Case, spaces and hyphens don't matter
 * when it is typed in.
 */
code: string, you: number, 
/**
 * This member's secret. Keep it to reconnect.
 */
token: Token, };

/**
 * How the log changed: keep the first `keep` lines, then add these. Taking
 * something back can take lines away.
 */
export type LogChange = { keep: number, add: Array<string>, };

export type Member = { id: number, nickname: string, 
/**
 * Connected now, as a computer always is.
 */
here: boolean, seat: string | null, 
/**
 * The server plays this seat.
 */
computer: boolean, };

/**
 * Opens a room for a game, with its first member, who is its host.
 */
export type NewRoom = { 
/**
 * The game to set the room up for. Missing, the host chooses one inside.
 */
pack?: string, nickname: string, };

/**
 * How the objects changed: take the `gone` away, then for each of `now`,
 * replace the one with its id where it is, or if there is none, put it in
 * before the first with a greater id.
 */
export type ObjectsChange = { gone: Array<string>, now: Array<ClientObject>, };

/**
 * A game the server has.
 */
export type PackInfo = { 
/**
 * What [`NewRoom::pack`] names, e.g. `org.tabletop.chess`.
 */
id: string, name: string, 
/**
 * One line about the game: where it comes from, say.
 */
about?: string, version: string, seats: SeatDef[], 
/**
 * How many seats must be taken to start.
 */
minPlayers: number, options: Record<string, OptionDef>, 
/**
 * The pack's art, as its manifest declares it.
 */
assets: Record<string, Asset>, 
/**
 * Where the server has each asset, by name: as in `ServerMessage::Game`.
 */
assetUrls: { [key in string]: string }, };

/**
 * Why a request changed nothing.
 */
export type Refusal = { "kind": "malformed" } | { "kind": "too_fast" } | { "kind": "not_host" } | { "kind": "not_now" } | { "kind": "not_seated" } | { "kind": "no_such_seat" } | { "kind": "seat_taken" } | { "kind": "no_such_pack" } | { "kind": "not_enough_players" } | { "kind": "stale_game" } | { "kind": "no_such_object" } | { "kind": "bad_options", reason: string, } | { "kind": "rules", reason: string, } | { "kind": "broken", reason: string, };

/**
 * One throw of dice still in the air.
 */
export type Rolling = { seat: string, dice: Array<string>, 
/**
 * When it was thrown, on the game's clock.
 */
start: number, 
/**
 * Time between two poses of a path, in ms.
 */
frameMs: number, 
/**
 * Each die's path, in the order of `dice`: a pose every `frame_ms` from
 * `start`. The last is where it lands, and the dice land once every path
 * has run out.
 */
paths: Array<Array<Pose>>, };

/**
 * A look into a room without joining it: what `GET /api/rooms/{code}` gives.
 */
export type RoomInfo = { 
/**
 * The room's code, as it should be shown.
 */
code: string, 
/**
 * The game's name, or `null` while the host chooses one.
 */
game: string | null, stage: Stage, 
/**
 * The host's nickname.
 */
host: string, 
/**
 * Everyone's nickname, in the order they joined.
 */
members: Array<string>, 
/**
 * Whether there's no room for anyone else.
 */
full: boolean, };

/**
 * What the server sends.
 */
export type ServerMessage = { "type": "welcome", you: number, 
/**
 * The room's code, as it should be shown.
 */
code: string, } | { "type": "game", 
/**
 * How to draw the game: zones, prototypes, assets. `null` while the
 * host chooses one.
 */
manifest: Manifest | null, 
/**
 * Where the pack's assets are, by name: the ones the server has.
 * Anything whose asset isn't here, the client draws itself.
 */
assets: { [key in string]: string }, 
/**
 * Whether the computer can play it: see [`ClientMessage::SetComputer`].
 */
computers: boolean, } | { "type": "room", 
/**
 * Who may choose options and start.
 */
host: number, 
/**
 * Everyone, in the order they joined.
 */
members: Array<Member>, stage: Stage, options: Record<string, OptionValue>, 
/**
 * Whether the pack's rules are on. Off, the table is a sandbox.
 */
rules: boolean, } | { "type": "update" } & Update | { "type": "accepted", id: number, } | { "type": "refused", 
/**
 * The request's, if it could be read.
 */
id: number | null, reason: Refusal, } | { "type": "hints", id: number, object: string, to: Location[], } | { "type": "pong", id: number, 
/**
 * The game's clock, if a game is on.
 */
now: number | null, };

export type Stage = "lobby" | "playing" | "finished";

/**
 * Proves that a connection belongs to a member. Whoever has it can play as them,
 * so it never goes in a URL.
 */
export type Token = string;

/**
 * The game, as one member sees it. The parts that are `undefined` haven't
 * changed since the last update to this connection.
 */
export type Update = { 
/**
 * Counts the games played in this room, from 1. Requests name it, so that
 * one meant for a game that has ended is refused.
 */
game: number, 
/**
 * The game's clock in ms, which timers and clocks in the rules use.
 */
now: number, 
/**
 * The seat this member plays, or `null` to watch.
 */
seat: string | null, 
/**
 * Whose move it is. Anyone may be: more than one, or nobody.
 */
active: Array<string>, 
/**
 * How the game ended, once it has.
 */
result: GameResult | null, 
/**
 * Whether [`ClientMessage::Undo`] would do something.
 */
canUndo: boolean, 
/**
 * A line for the top of the screen.
 */
status: string, 
/**
 * Dice in the air, oldest throw first. They land on their own.
 */
rolling?: Array<Rolling>, 
/**
 * Where things came to rest, by alias: thrown dice, and anything put down
 * loose on the table. Everything else (and a die once it's moved) is where
 * its location puts it.
 */
poses?: Record<string, Pose>, 
/**
 * Every object this member knows about, in alias order. Sent whole at
 * first, and when that's no longer than saying what changed.
 */
objects?: Array<ClientObject>, 
/**
 * How the objects changed, when they aren't sent whole.
 */
changed?: ObjectsChange, panels?: Array<Panel>, log?: LogChange, 
/**
 * Who plays which seat, by nickname.
 */
players?: { [key in string]: string }, 
/**
 * The match's finished games.
 */
history?: Array<GameRecord>, };

/** WebSocket close codes */
export const CLOSE = {
  left: 1000,
  shutdown: 1001,
  abuse: 1008,
  failed: 1011,
  replaced: 4001,
  noEntry: 4002,
  tooSlow: 4003,
  closed: 4004,
} as const;
