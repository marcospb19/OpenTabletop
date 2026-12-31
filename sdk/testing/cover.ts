// How a pack says what its cover shows: a moment of a real game, played on the
// harness, and where to look at it from. `npm run covers` draws it with the
// client's own table, so covers are redone when that changes. How steeply the
// camera looks, the light and the picture's size are the same for every pack.

import type { Location, ObjectId, Panel } from "../src/index.ts";
import { buttonsIn } from "../src/index.ts";
import { type ClientObject, seededRandom } from "./harness.ts";

/** What a cover needs of a game on the harness, whichever pack's it is. */
export interface Played {
  readonly result: unknown;
  readonly active: readonly string[];
  /** Who plays which seat: the table is laid for those seats. */
  readonly players: Readonly<Record<string, string>>;
  readonly table: { objects(): readonly { readonly id: ObjectId }[] };
  view(seat: string | null): ClientObject[];
  hints(seat: string, object: ObjectId): readonly Location[];
  ui(seat: string | null): Panel[];
  move(seat: string, object: ObjectId, to: Location): { ok: boolean };
  press(seat: string, button: string): { ok: boolean };
  clock(ms: number): void;
}

export interface Cover {
  /** Plays a game up to the moment to show. It must come out the same every time. */
  play(): Played;
  /** Whose eyes to see it through; by default a spectator's. */
  viewer?: string;
  /**
   * Where thrown six-sided dice came to rest, in the order the viewer has them: the
   * harness has no physics to throw them with. Without it, they lie in a row.
   */
  dice?: readonly { x: number; /** The top of what it lies on; by default the cloth. */ y?: number; z: number; /** In degrees. */ turn: number }[];
  camera: {
    /** The point in the middle of the picture, in cm: `y` is up. */
    at: readonly [x: number, y: number, z: number];
    /** How far away the camera is, in cm. */
    distance: number;
    /** Which side it looks from, in degrees, as in SeatDef.side. By default 0. */
    side?: number;
  };
}

/**
 * Plays on at random, as the hints and buttons allow, until `until` holds: good
 * enough a game for most covers, once a seed that looks well is found.
 */
export function playAtRandom<P extends Played>(h: P, seed: number, until: (h: P) => boolean): P {
  const random = seededRandom(seed, 100);
  for (let step = 0; step < 5000; step++) {
    if (until(h)) return h;
    if (h.result) throw new Error(`seed ${seed}: the game ended before the moment to show`);
    const moves = h.active.flatMap((seat) => [
      ...buttonsIn(h.ui(seat))
        .filter((b) => !b.disabled && !/resign|undo|double|(offer|accept|claim)-draw/.test(b.id))
        .map((b) => () => h.press(seat, b.id)),
      ...h.table.objects().flatMap((o) => h.hints(seat, o.id).map((to) => () => h.move(seat, o.id, to))),
    ]);
    if (moves.length) random.pick(moves)();
    // Nobody can do anything: the game waits on a timer.
    else h.clock(1000);
  }
  throw new Error(`seed ${seed}: the moment to show never came`);
}
