// Where what's carried may go, and what putting it down means. The server
// gives hints (where an object may go); these find the one a drop is on, how
// a carried object turns over a marked spot, and whether a drop moves it at
// all. Plain numbers, so it's tested without a browser.

import { landing } from "./drop.ts";
import { type Layout, isWall, isWedge, turn } from "./layout.ts";
import type { Appearance, Location, Pose } from "./protocol";

/** How far past a marker's edge a drop still counts as on it. */
const REACH = 1.5;

export const sameLocation = (a: Location, b: Location) => JSON.stringify(a) === JSON.stringify(b);

export function sameZone(a: Location, b: Location) {
  return "zone" in a && "zone" in b && a.zone === b.zone;
}

const isHand = (location: Location, layout: Layout) => "zone" in location && layout.zone(location.zone)?.kind === "hand";

/** How many of `others` are where `location` is: in its zone, or on its cell. */
export function countAt(location: Location, others: Iterable<Location>): number {
  if (!("zone" in location)) return 0;
  let n = 0;
  for (const at of others) {
    if (!("zone" in at) || at.zone !== location.zone) continue;
    if (!("cell" in location) || ("cell" in at && at.cell.col === location.cell.col && at.cell.row === location.cell.row)) n++;
  }
  return n;
}

/**
 * The hint whose marker a drop at (x, z) is on, the nearest if it's on more
 * than one. `count` says how many things are at a hint already, which moves
 * its marker up a pile; `held` is what's carried, for the size of the marker.
 */
export function hintAt(
  hints: readonly Location[],
  [x, z]: readonly [number, number],
  layout: Layout,
  count: (location: Location) => number,
  held: Appearance | null,
): Location | null {
  let best: { location: Location; distance: number } | null = null;
  for (const hint of hints) {
    const anchor = layout.anchor(hint, count(hint));
    if (!anchor) continue;
    const [w, d] = layout.markerSize(hint, held);
    const distance = Math.hypot(anchor[0] - x, anchor[2] - z);
    // A wedge is much longer than it's wide, and there are more right beside it.
    const [dx, dz] = turn([x - anchor[0], z - anchor[2]], -markerTurn(hint, layout));
    const on =
      "cell" in hint && isWedge(layout.zone(hint.zone))
        ? Math.abs(dx) <= w / 2 + REACH && Math.abs(dz) <= d / 2 + REACH
        : distance <= Math.max(w, d) / 2 + REACH;
    if (on && (!best || distance < best.distance)) best = { location: hint, distance };
  }
  return best?.location ?? null;
}

/**
 * What a drop at `at` means, for something from `from`: the hint it's on, or else
 * `under`, the place that's there. Markers reach past their edges, over the cells
 * next to them, but not over the one it came from: that puts it back.
 */
export function dropOn(
  hints: readonly Location[],
  at: readonly [number, number],
  from: Location,
  under: Location,
  layout: Layout,
  count: (location: Location) => number,
  held: Appearance | null,
): Location {
  if ("cell" in under && sameLocation(under, from)) return under;
  return hintAt(hints, at, layout, count, held) ?? under;
}

/**
 * How something carried over a marked spot turns: as a loose spot the pack turns
 * says, and a wall as the cell it would stand in. Null if it's over neither.
 */
export function snapTurn(
  shown: readonly Location[],
  at: readonly [number, number],
  layout: Layout,
  held: Appearance | null,
): number | null {
  const turning = shown.filter((hint) => ("free" in hint ? hint.turn !== undefined : "cell" in hint && isWall(held)));
  const hint = hintAt(turning, at, layout, () => 0, held);
  return hint && markerTurn(hint, layout);
}

/** A drop on an upright grid's column lands on the cell marked in it, if one is. */
export function inColumn(hints: readonly Location[], location: Location): Location {
  return landing(hints, location) ?? location;
}

/**
 * Whether putting something at `from` down at `to` moves it: not if it's
 * where it was, nor somewhere else in the same pile or area. In a hand, it
 * changes its place in the hand; on a grid, its cell.
 */
export function isMove(to: Location, from: Location, layout: Layout): boolean {
  if (sameLocation(to, from)) return false;
  return !sameZone(to, from) || "cell" in to || isHand(to, layout);
}

/** Which way a hint's marker turns, in degrees: as the spot, as the hand's seat, or as the zone. */
export function markerTurn(hint: Location, layout: Layout): number {
  if ("free" in hint) return hint.turn ?? 0;
  const zone = layout.zone(hint.zone);
  if (zone?.kind === "hand") return layout.seatSide(zone.owner);
  return zone && "rotation" in zone ? (zone.rotation ?? 0) : 0;
}

/** How a pose lying flat is turned, in degrees clockwise seen from above. */
export function turnOf(pose: Pose): number {
  const degrees = (-2 * Math.atan2(pose[4], pose[6]) * 180) / Math.PI;
  return ((degrees % 360) + 360) % 360;
}
