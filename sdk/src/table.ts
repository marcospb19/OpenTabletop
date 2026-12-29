// The table as rules see it at run time. The engine owns it; rules change it only
// through `Table`'s commands, inside `handle`.
//
// `handle` and `setup` see everything, hidden faces included. The hooks that build
// what one seat is shown (`hints`, `status`, `ui`) see that seat's view instead:
// objects whose face the seat can't see are there, where they are, but with no
// prototype, state or value. So a panel can't leak a card by accident.
//
// Views (GridView, PileView) are live: they always read the current table.
// TableObjects are snapshots. Commands that change an object return its new snapshot.

import type { Cell, Location, Names } from "./manifest.ts";

/** Engine-assigned, stable for the life of the object. Server-side only: clients get per-seat aliases. */
export type ObjectId = string & { readonly __brand: "ObjectId" };

export interface TableObject<N extends Names = Names> {
  readonly id: ObjectId;
  readonly proto: N["proto"];
  readonly owner: N["seat"] | null;
  /** null for prototypes without states. */
  readonly state: N["state"] | null;
  readonly faceUp: boolean;
  readonly location: Location<N["zone"]>;
  /** For dice: the face up once it has settled, or been turned up; null before that and while rolling. */
  readonly value: number | null;
  /** What's written on it, if anything: given when it was spawned. */
  readonly text?: string;
}

/** An object as one seat sees it: if its face is hidden from them, `proto`, `state` and `value` are null, and `text` is missing. */
export interface SeenObject<N extends Names = Names> extends Omit<TableObject<N>, "proto"> {
  readonly proto: N["proto"] | null;
}

export interface ObjectFilter<N extends Names = Names> {
  readonly proto?: N["proto"];
  readonly owner?: N["seat"] | null;
  readonly state?: N["state"] | null;
  readonly zone?: N["zone"];
}

export interface GridView<N extends Names = Names, O = TableObject<N>> {
  readonly id: N["zone"];
  readonly cols: number;
  readonly rows: number;
  /** Inside the grid and not masked out. */
  usable(cell: Cell): boolean;
  /** Objects in the cell, bottom first. Empty for unusable or out-of-range cells. */
  at(cell: Cell): readonly O[];
  /** The topmost object in the cell, if any. */
  top(cell: Cell): O | undefined;
  /** If `loc` is a cell of this grid, that cell. */
  cellOf(loc: Location<N["zone"]>): Cell | undefined;
  /** Every usable cell, row by row. */
  cells(): readonly Cell[];
}

/** A pile, a hand, or an area (whose order is the order objects arrived in). */
export interface PileView<N extends Names = Names, O = TableObject<N>> {
  readonly id: N["zone"];
  /** Bottom (or first) first. */
  readonly objects: readonly O[];
  top(): O | undefined;
}

/**
 * Reading the table. `O` is what objects look like: full `TableObject`s in
 * `setup`/`handle`, `SeenObject`s in the per-seat hooks. Helpers that should work
 * in both take a `SeenTable`.
 */
export interface ReadonlyTable<N extends Names = Names, O = TableObject<N>> {
  object(id: ObjectId): O | undefined;
  /** A filter on `proto` or `state` never matches objects hidden from the reader. */
  objects(filter?: ObjectFilter<N>): readonly O[];
  grid(id: N["zone"]): GridView<N, O>;
  /** Piles, hands and areas. */
  pile(id: N["zone"]): PileView<N, O>;
}

/** The table as one seat sees it. A full table can be used wherever this is expected. */
export type SeenTable<N extends Names = Names> = ReadonlyTable<N, SeenObject<N>>;

export interface SpawnOptions<N extends Names = Names> {
  readonly owner?: N["seat"];
  readonly state?: N["state"];
  readonly faceUp?: boolean;
  /** Written on its face, for a card: a word, say. The same kind of card can then have any. */
  readonly text?: string;
}

/**
 * Commands. They apply in order, immediately: reads after a command see its effect.
 * If the hook rejects or throws, every command it issued is undone.
 */
export interface Table<N extends Names = Names> extends ReadonlyTable<N> {
  spawn(proto: N["proto"], at: Location<N["zone"]>, options?: SpawnOptions<N>): TableObject<N>;
  /**
   * Moves without physics; the client animates it. Into a pile or hand, `{zone}`
   * puts it on top and `{zone, index}` inserts it there. Zone `faces` rules apply.
   */
  move(id: ObjectId, to: Location<N["zone"]>): TableObject<N>;
  remove(id: ObjectId): void;
  setState(id: ObjectId, state: N["state"]): TableObject<N>;
  setOwner(id: ObjectId, owner: N["seat"] | null): TableObject<N>;
  /** Turns a die so that it shows `value`, without throwing it: a counter, or a copy of one that was thrown. */
  setValue(id: ObjectId, value: number): TableObject<N>;
  flip(id: ObjectId, faceUp?: boolean): TableObject<N>;
  /** Reorders a pile with the room's seeded RNG. Seals take-backs. */
  shuffle(pile: N["zone"]): void;
  /**
   * Throws the dice with physics. They are in the air (locked, value null) until
   * they stop; then the engine sends a `settled` intent, in a transaction of its own.
   */
  roll(dice: readonly ObjectId[]): void;
}
