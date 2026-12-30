// The static half of a game pack: everything that is plain data.
//
// A manifest must be JSON-serialisable. The pack build evaluates it once and writes
// `manifest.json`; the server and the client read that file and never run the pack's
// code to learn what is on the table. A pack with a manifest and no rules is a
// complete, playable sandbox (like an unscripted Tabletop Simulator mod).
//
// Units: centimetres. The table is the XZ plane, origin at its centre, +Y up.

export type Vec2 = readonly [x: number, z: number];
export type Vec3 = readonly [x: number, y: number, z: number];

export interface Manifest {
  /** Stable, unique id, e.g. "org.example.checkers". */
  readonly id: string;
  readonly name: string;
  /**
   * One line about the game, shown with its name: where it comes from, say
   * ("Plays like X, a game by Y").
   */
  readonly about?: string;
  /** The pack's own semver. */
  readonly version: string;
  /** SDK major version the pack was built against. */
  readonly sdk: 0;
  readonly seats: readonly SeatDef[];
  /**
   * The camera goes to the `focus` of whoever's turn it is, and everyone sees that
   * from their own side of the table; spectators too. They can switch to the whole
   * table and back. Every seat then needs a `focus`.
   */
  readonly followTurn?: boolean;
  /**
   * The seats nobody took aren't at the table, and those taken sit evenly round it:
   * two face each other, three sit 120° apart. The first of them, in this order, stays
   * where it is, and the others follow it clockwise, in the order their `side`s go.
   * What's a seat's (zones and objects with its `seat`) goes round with it, and so
   * does its `focus`. The rules see the manifest as written.
   */
  readonly spread?: boolean;
  /**
   * With `spread`, by how many players there are: how much nearer the middle of the
   * table each seat's things come, in cm. Two can sit closer than four, say.
   */
  readonly nearer?: Readonly<Record<number, number>>;
  /** Fewest seated players to start. Defaults to every seat. */
  readonly minPlayers?: number;
  /** Everyone's on one side: they win together, and when nobody has won, they've lost. Without it, that's a draw. */
  readonly together?: boolean;
  readonly table?: {
    readonly size: Vec2;
    readonly surface?: string;
    /**
     * For a game that starts small and spreads: everyone sits as near the middle as what's
     * lying loose leaves room for, and further back as that spreads, their hands and
     * cameras with them. Without it, they sit at the edge of `size` from the start.
     */
    readonly close?: boolean;
  };
  /** Paths are relative to the pack root and are served content-hashed. */
  readonly assets: Readonly<Record<string, Asset>>;
  /** Kinds of object. Instances are spawned from these. */
  readonly prototypes: Readonly<Record<string, Prototype>>;
  /** Named places with logical addresses: grids, piles, hands, areas. */
  readonly zones: Readonly<Record<string, Zone>>;
  /** Objects present before any script runs (the board, say). */
  readonly objects?: readonly Spawn[];
  /**
   * Choices made when a table is created (match length, house rules), shown in
   * the lobby and given to the rules, typed, as `ctx.options`.
   */
  readonly options?: Readonly<Record<string, OptionDef>>;
}

export type OptionValue = string | number | boolean;

export interface OptionDef {
  readonly label: string;
  readonly choices: readonly OptionValue[];
  readonly default: OptionValue;
}

export interface SeatDef {
  readonly id: string;
  readonly name: string;
  /** CSS colour, used for the seat's name, hand and highlights. */
  readonly color: string;
  /** Where the seat sits, in degrees: 0 is the +Z edge ("south"), clockwise. */
  readonly side: number;
  /** The game can't start without someone in this seat, however many there are in the others. */
  readonly needed?: boolean;
  /**
   * A zone to start this seat's camera on, close enough to read it, instead of on
   * the whole table: its player's own mat, on a table with a mat for everyone.
   * They can switch between the two. Not a hand.
   *
   * Or a part of the table, shown as large as fits. If every seat has the same,
   * that's what everyone sees, spectators too, and there's nothing to switch to.
   */
  readonly focus?: string | { readonly at: Vec2; readonly size: Vec2; /** Degrees clockwise, as a zone's `rotation`. */ readonly rotation?: number };
}

export type Asset =
  | { readonly kind: "image"; readonly path: string }
  | { readonly kind: "model"; readonly path: string } // glTF / GLB
  | {
      readonly kind: "cardSheet";
      readonly path: string;
      readonly cols: number;
      readonly rows: number;
      /** Faces actually used, if the last row is not full. */
      readonly count?: number;
      readonly back: string;
    };

/** What an object looks like. A prototype's `states` override parts of it. */
export type Appearance =
  | {
      readonly shape: "token";
      /** Across, corner to corner when it has `sides`. */
      readonly diameter: number;
      readonly height: number;
      readonly color?: string;
      readonly image?: string;
      /** The colour of the ring on top, which one with an `image` doesn't have. Default: grey. */
      readonly ring?: string;
      /**
       * A tile with this many straight sides instead of a disc. 6 is a hexagon
       * with corners toward ±Z, as the cells of a hex grid are.
       */
      readonly sides?: number;
    }
  | {
      readonly shape: "board";
      /** Width and depth; standing up, width and height. */
      readonly size: Vec2;
      readonly thickness: number;
      /** Its top; standing up, its front and back. Transparent parts are holes. */
      readonly image: string;
      /** Its edges' colour. Default: wood. */
      readonly color?: string;
      /**
       * Stands on its bottom edge instead of lying flat, its front toward +Z (the
       * seat at side 0): a frame for an upright grid in the same place.
       */
      readonly upright?: boolean;
    }
  | {
      readonly shape: "card";
      readonly size: Vec2;
      readonly sheet: string;
      readonly index: number;
      /**
       * A tile rather than a card, this thick: a domino. It is still dealt,
       * held and hidden as cards are, and its sheet's back is its underside.
       */
      readonly thickness?: number;
      /** The colour of what's written on it (its object's `text`). Default: near black. */
      readonly ink?: string;
    }
  | { readonly shape: "die"; readonly sides: 4 | 6 | 8 | 10 | 12 | 20; readonly size: number; readonly color?: string }
  | { readonly shape: "model"; readonly model: string; readonly scale?: number };

export interface Prototype {
  readonly appearance: Appearance;
  /**
   * Named looks, as in TTS's multi-state objects: a checkers man and king.
   * Each overrides the base appearance. The first key is the default state.
   * Objects of a prototype without states have state `null`.
   */
  readonly states?: Readonly<Record<string, Partial<Appearance>>>;
  /** Players cannot pick it up (boards, tables, scenery). */
  readonly fixed?: boolean;
  /**
   * Whenever a player has one of these waiting in an area and it can go somewhere,
   * it's chosen for them: the places are marked at once, and one click puts it there.
   */
  readonly ready?: boolean;
  /**
   * One click is enough: something with only one place to go goes there, without
   * its player having to click the marked place too. A die with nowhere to go is thrown.
   */
  readonly quick?: boolean;
  /**
   * It goes down just where it's let go, turned as it's held (its move's `to` says both),
   * for the rules to say how it comes to lie: marked places show where it could go, but
   * don't draw it to them. Q and E turn it by this many degrees while it's carried.
   */
  readonly freehand?: number;
  /** Objects are dealt with physics by default; false keeps it kinematic. */
  readonly physics?: boolean;
}

/**
 * Who can see an object's face when it is face up. A face-down object's face is
 * seen by nobody. Positions and backs are always public.
 */
export type Visibility =
  | "public"
  | "owner" // the object's owner (for a hand: the hand's owner)
  | readonly string[]; // these seats: what some of the players know, and the others don't

interface ZoneBase {
  /** Centre of the zone on the table. */
  readonly at: Vec2;
  /**
   * Degrees clockwise seen from above, as `SeatDef.side`: a zone with its seat's
   * side faces that seat. Its cells, fan and contents turn with it.
   */
  readonly rotation?: number;
  /**
   * The seat it belongs to: it's on the table only if someone sits there, and with
   * `Manifest.spread` it goes round the table with its seat.
   */
  readonly seat?: string;
}

/** Cells addressed by {col, row}. Row 0 is nearest the table's +Z edge. */
export interface GridZone extends ZoneBase {
  readonly kind: "grid";
  readonly cols: number;
  readonly rows: number;
  /**
   * "square" (the default) or "hex": hexagons with corners toward ±Z, so the
   * cells of a row share flat sides; odd rows sit half a cell toward higher
   * columns. `hexNeighbours` gives a hex cell's six neighbours.
   *
   * Or "wedge": long and narrow, coming to a tip, as the points of a backgammon
   * board. One row of them, or two with their tips toward each other.
   */
  readonly shape?: "square" | "hex" | "wedge";
  /**
   * Edge length of one square cell; for hexagons, the distance between
   * neighbours' centres; for wedges, how wide their wide end is.
   */
  readonly cell: number;
  /** For wedges, which need one: how long they are. */
  readonly length?: number;
  /** For two rows of wedges: how far apart their tips are. Default 0. */
  readonly gap?: number;
  /**
   * Objects per cell; more than 1 stacks them straight up, or on a wedge in a
   * line from its wide end, and on top of those once it's full. Default 1.
   * Enforced by the engine.
   */
  readonly capacity?: number;
  /** Default "public". */
  readonly visibility?: Visibility;
  /**
   * Things on the same cell stand side by side in it, as pieces of a race game
   * share a square, instead of in a line or a stack.
   */
  readonly share?: boolean;
  /**
   * Ways that things go along the grid, each a list of cells. Something moved from
   * one cell of a way to a later one is seen to go there cell by cell, unless a
   * player carried it; anything else that comes to the grid, or leaves it, does
   * so in one leap. For show only: the rules say what may move where.
   */
  readonly routes?: readonly (readonly Cell[])[];
  /**
   * The cells stand in a wall instead of lying on the table: a vertical plane
   * through `at`, facing the zone's rotation (the +Z edge at 0). Row 0 is at
   * the bottom, columns run left to right seen from the front, and what's in a
   * cell stands on edge in the plane, facing the front. A drop anywhere over a
   * column, even above it, is a drop on that column (the top cell, if above).
   * Square grids only, one object a cell.
   */
  readonly upright?: boolean;
  /** For an upright grid: how high above the table its bottom edge is. Default 0. */
  readonly elevation?: number;
  /**
   * For an upright grid that things fall into: the area or pile each seat's
   * come from, by seat. On a seat's turn its next one is then at hand: it hangs
   * over the column the player points at, with a shadow in the cell it would
   * land in, and a click lets it fall. (The rules' `hints` for it say whether it
   * may move, and which cell in each column it lands in.) What's put in the grid
   * by any means is seen to fall down its column.
   */
  readonly drop?: Readonly<Record<string, string>>;
  /**
   * Which cells can hold anything: one string per row, starting at row 0,
   * "x" usable and "." not. Objects never snap to an unusable cell.
   * Omitted: every cell is usable.
   */
  readonly mask?: readonly string[];
  /** Its cells aren't drawn: things on it lie straight on the cloth, though they still snap to it. */
  readonly unmarked?: boolean;
  /**
   * The seat whose grid this is to arrange as they like, as tiles laid out in
   * front of them. They can draw a box around several things on it and move them
   * together (a `shift` intent), and what they chose there goes to the next cell
   * they click. Flat square grids only.
   */
  readonly arrangedBy?: string;
}

/**
 * An ordered stack at one spot: a deck, a discard pile.
 * Players can only take the top object.
 */
export interface PileZone extends ZoneBase {
  readonly kind: "pile";
  /** Default "public". */
  readonly visibility?: Visibility;
  /** Turn objects this way as they arrive. Omitted: leave them as they are. */
  readonly faces?: "up" | "down";
  /** Spread the pile out along this vector (in the zone's frame) instead of stacking it. */
  readonly fan?: Vec2;
  readonly capacity?: number;
}

/**
 * Who can see the faces and order of a hand. "owner" (the default): only the
 * hand's owner. "others": everyone except its owner (teammates and spectators),
 * as in Hanabi.
 */
export type HandVisibility = "owner" | "others";

/**
 * A seat's hand, shown along that seat's table edge. Objects arrive face up;
 * `visibility` decides who sees their faces and order. Any object in it can be
 * taken, and its owner may reorder it freely, without the rules being asked.
 */
export interface HandZone {
  readonly kind: "hand";
  readonly owner: string;
  /** Default "owner". */
  readonly visibility?: HandVisibility;
  /**
   * Who may take from this hand. "owner" (the default): only its owner. "rules":
   * anyone, and the rules decide (Old Maid: your left neighbour, on your turn);
   * with rules off, that means anyone.
   */
  readonly takeBy?: "owner" | "rules";
}

/** A free rectangle; the engine arranges what is put in it. */
export interface AreaZone extends ZoneBase {
  readonly kind: "area";
  readonly size: Vec2;
  /** Not outlined or named on the table: the art of the board under it shows where it is. */
  readonly unmarked?: boolean;
  /**
   * What's in it lies about in a loose heap, every which way, instead of in
   * rows. Shuffling it stirs the heap.
   */
  readonly scatter?: boolean;
  /**
   * What's in it stands on edge in a line from its near end, one against the
   * next, as chips in a rack: pieces taken or brought home.
   */
  readonly rack?: boolean;
  readonly visibility?: Visibility;
}

export type Zone = GridZone | PileZone | HandZone | AreaZone;

export interface Cell {
  readonly col: number;
  readonly row: number;
}

/** Where an object is. Objects in a zone have a logical address. */
export type Location<Z extends string = string> =
  | { readonly zone: Z; readonly cell: Cell } // grid
  | { readonly zone: Z; readonly index: number } // pile or hand; 0 = bottom / first
  | { readonly zone: Z } // area (or the top of a pile, when moving there)
  /**
   * Anywhere else on the table. `turn`: degrees clockwise seen from above, as a
   * pack lays a domino. Omitted: as the player put it down, or facing them.
   */
  | { readonly free: Vec3; readonly turn?: number };

export interface Spawn {
  readonly proto: string;
  readonly at: Location;
  readonly owner?: string;
  readonly state?: string;
  readonly faceUp?: boolean;
  readonly text?: string;
  /** The seat it belongs to, as a zone's `seat`. */
  readonly seat?: string;
}

// ---------------------------------------------------------------- names

/**
 * The names a game uses, and the type of its options. Rules are typed by what
 * their manifest declares, so `"taken-by-blak"` or a seat that doesn't exist is a
 * type error.
 */
export interface Names {
  seat: string;
  zone: string;
  proto: string;
  state: string;
  options: { readonly [name: string]: OptionValue };
}

type StatesOf<P> = {
  [K in keyof P]: P[K] extends { readonly states: infer S } ? Extract<keyof S, string> : never;
}[keyof P];

export interface NamesOf<M extends Manifest> {
  seat: M["seats"][number]["id"];
  zone: Extract<keyof M["zones"], string>;
  proto: Extract<keyof M["prototypes"], string>;
  state: StatesOf<M["prototypes"]>;
  options: OptionsOf<M>;
}

export type OptionsOf<M extends Manifest> = M["options"] extends Readonly<Record<string, OptionDef>>
  ? { readonly [K in keyof M["options"]]: M["options"][K]["choices"][number] }
  : { readonly [name: string]: never };
