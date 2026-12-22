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
  /** Fewest seated players to start. Defaults to every seat. */
  readonly minPlayers?: number;
  readonly table?: { readonly size: Vec2; readonly surface?: string };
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
  /** Objects are dealt with physics by default; false keeps it kinematic. */
  readonly physics?: boolean;
}

/**
 * Who can see an object's face when it is face up. A face-down object's face is
 * seen by nobody. Positions and backs are always public.
 */
export type Visibility =
  | "public"
  | "owner"; // the object's owner (for a hand: the hand's owner)

interface ZoneBase {
  /** Centre of the zone on the table. */
  readonly at: Vec2;
  /**
   * Degrees clockwise seen from above, as `SeatDef.side`: a zone with its seat's
   * side faces that seat. Its cells, fan and contents turn with it.
   */
  readonly rotation?: number;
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
   */
  readonly shape?: "square" | "hex";
  /** Edge length of one square cell; for hexagons, the distance between neighbours' centres. */
  readonly cell: number;
  /**
   * Objects per cell; more than 1 stacks them (along a point on a square grid,
   * as in backgammon; straight up on a hex one). Default 1. Enforced by the engine.
   */
  readonly capacity?: number;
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
}

/**
 * An ordered stack at one spot: a deck, a discard pile, a backgammon point.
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
 * A seat's private hand, shown along that seat's table edge. Objects arrive face
 * up; their faces are visible to the hand's owner only. Any object in it can be
 * taken, and its owner may reorder it freely, without the rules being asked.
 */
export interface HandZone {
  readonly kind: "hand";
  readonly owner: string;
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
