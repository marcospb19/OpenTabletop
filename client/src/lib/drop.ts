// Things that fall into an upright grid, such as discs into a frame: which one
// is a player's next, where it would land, and how it falls. The rules decide
// where it lands; the fall is only for show, so it always ends there. Plain
// numbers, so it's tested without a browser.

import { type Layout, isUpright } from "./layout.ts";
import type { ClientObject, Location } from "./protocol";

/** What a player has at hand to let fall. */
export interface Next {
  alias: string;
  /** The upright grid it falls into. */
  grid: string;
}

/**
 * The next thing `viewer` can let fall, if a grid takes theirs (its `drop`) and
 * they have any left: the last of its area, or the top of its pile.
 */
export function nextToDrop(layout: Layout, objects: readonly ClientObject[], viewer: string): Next | null {
  for (const [grid, zone] of Object.entries(layout.manifest.zones)) {
    const from = isUpright(zone) ? zone.drop?.[viewer] : undefined;
    if (from === undefined) continue;
    let last: { alias: string; index: number } | null = null;
    for (const [i, { id, location: l }] of objects.entries()) {
      if (!("zone" in l) || l.zone !== from) continue;
      // A pile's things say their places in it; an area's are laid out as they come.
      const index = "index" in l ? l.index : i;
      if (!last || index > last.index) last = { alias: id, index };
    }
    if (last) return { alias: last.alias, grid };
  }
  return null;
}

/** The cell the hints mark in the column `location` is in: where something let go over it lands. */
export function landing(hints: readonly Location[], location: Location): Location | null {
  if (!("cell" in location)) return null;
  return hints.find((h) => "cell" in h && h.zone === location.zone && h.cell.col === location.cell.col) ?? null;
}

/** In cm/s²: well under the real 981, or it'd be over too soon to see. */
const GRAVITY = 450;
/** How much of its speed something keeps when it lands. */
const BOUNCE = 0.3;
/** How many times it bounces before it lies still. */
const BOUNCES = 2;

/** How high above where it lands something is, `t` seconds after it's let go `height` above it. */
export function fallHeight(t: number, height: number): number {
  let left = t - Math.sqrt((2 * height) / GRAVITY);
  if (left < 0) return height - (GRAVITY * Math.max(t, 0) ** 2) / 2;
  let speed = Math.sqrt(2 * GRAVITY * height);
  for (let i = 0; i < BOUNCES; i++) {
    speed *= BOUNCE;
    const up = (2 * speed) / GRAVITY;
    if (left < up) return speed * left - (GRAVITY * left ** 2) / 2;
    left -= up;
  }
  return 0;
}

/** How long, in seconds, until it lies still. */
export function fallTime(height: number): number {
  const down = Math.sqrt((2 * height) / GRAVITY);
  let time = down;
  for (let i = 1; i <= BOUNCES; i++) time += 2 * down * BOUNCE ** i;
  return time;
}
