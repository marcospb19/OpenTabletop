export type * from "./manifest.ts";
export type * from "./table.ts";
export type * from "./rules.ts";
export type * from "./ui.ts";
export { text, button, field, die, player, row, buttonsIn, fieldsIn } from "./ui.ts";
export { laidFor } from "./seating.ts";

import type { Cell, Location, Manifest, NamesOf } from "./manifest.ts";
import type { JsonObject, Rules } from "./rules.ts";

/** What a pack's entry module default-exports. */
export interface Game<M extends Manifest = Manifest, S extends JsonObject = JsonObject> {
  readonly manifest: M;
  readonly rules?: Rules<S, NamesOf<M>>;
}

/**
 * Keeps the manifest's literal names (seats, zones, prototypes, states, options),
 * which `NamesOf` turns into the types the rules are checked against.
 */
export function defineManifest<const M extends Manifest>(manifest: M): M {
  return manifest;
}

/** Identity at run time. Annotate `setup`'s return type to name the state type. */
export function defineGame<const M extends Manifest, S extends JsonObject>(
  manifest: M,
  rules?: Rules<S, NamesOf<M>>,
): Game<M, S> {
  return rules ? { manifest, rules } : { manifest };
}

export function sameCell(a: Cell, b: Cell): boolean {
  return a.col === b.col && a.row === b.row;
}

/** The zone a location is in; null for a free spot on the table. */
export function zoneOf<Z extends string>(loc: Location<Z>): Z | null {
  return "zone" in loc ? loc.zone : null;
}

/** The seat after `seat` in `seats`, wrapping around. */
export function nextSeat<S extends string>(seats: readonly S[], seat: S): S {
  return seats[(seats.indexOf(seat) + 1) % seats.length]!;
}

/** "a1"-style names: columns from "a", rows from 1. */
export function cellName(cell: Cell): string {
  return String.fromCharCode(97 + cell.col) + (cell.row + 1);
}

/**
 * The six cells around a cell of a hex grid, going round: right, then up-right
 * (toward row - 1) and so on. Some may be off the grid; check `usable`.
 */
export function hexNeighbours(cell: Cell): Cell[] {
  const { col, row } = cell;
  // Odd rows sit half a cell toward higher columns.
  const o = row & 1;
  return [
    { col: col + 1, row },
    { col: col + o, row: row - 1 },
    { col: col - 1 + o, row: row - 1 },
    { col: col - 1, row },
    { col: col - 1 + o, row: row + 1 },
    { col: col + o, row: row + 1 },
  ];
}
