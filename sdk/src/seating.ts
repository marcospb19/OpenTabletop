// How the table is laid for the seats in play: see `Manifest.spread` and the `seat`
// of zones and objects. The engine does the same (`Manifest::laid_for` in
// crates/engine/src/manifest.rs), and the client lays its table so too, for the
// seats of the game it shows.

import type { Location, Manifest, SeatDef, Spawn, Vec2, Zone } from "./manifest.ts";

/** Degrees, from 0 up to 360. */
const normal = (degrees: number) => ((degrees % 360) + 360) % 360;

/** Near enough: so that the engine, which works it out in Rust, comes to the same numbers. */
const round = (n: number) => Math.floor(n * 1e6 + 0.5) / 1e6;

/** How a seat and what's its go round the table: `nearer` its middle from its `side`, then turned by `turn` degrees clockwise. */
interface Move {
  side: number;
  nearer: number;
  turn: number;
}

/** Where a point of a seat's goes. */
function moved([x, z]: Vec2, { side, nearer, turn }: Move): [number, number] {
  const s = (side * Math.PI) / 180;
  // Toward the middle, away from the seat.
  const [nx, nz] = [x + nearer * Math.sin(s), z - nearer * Math.cos(s)];
  const a = (-turn * Math.PI) / 180;
  return [round(nx * Math.cos(a) + nz * Math.sin(a)), round(-nx * Math.sin(a) + nz * Math.cos(a))];
}

/**
 * How each seat in play moves: with `spread`, so that they sit evenly round the table.
 * The first of them, in the manifest's order, stays where it is, and the others follow
 * it clockwise in the order they sit in.
 */
function moves(manifest: Manifest, taken: readonly SeatDef[]): Map<string, Move> {
  const by = new Map<string, Move>();
  const first = taken[0];
  if (!manifest.spread || !first) return by;
  const nearer = manifest.nearer?.[taken.length] ?? 0;
  const order = [...taken].sort((a, b) => normal(a.side - first.side) - normal(b.side - first.side));
  order.forEach((seat, i) => {
    const turn = (first.side + (i * 360) / taken.length - seat.side) % 360;
    if (turn || nearer) by.set(seat.id, { side: seat.side, nearer, turn });
  });
  return by;
}

/** Whether the table depends on which seats are taken. In most games it's always the same. */
export const laidBySeat = (manifest: Manifest) =>
  !!manifest.spread ||
  Object.values(manifest.zones).some((z) => z.kind !== "hand" && z.seat !== undefined) ||
  !!manifest.objects?.some((o) => o.seat !== undefined);

/**
 * The manifest as the table is laid for these seats: what's a seat's (by its `seat`)
 * is there only if someone sits in it, and with `spread`, the seats nobody took are
 * gone and the others sit evenly round the table, with all that's theirs.
 */
export function laidFor<M extends Manifest>(manifest: M, seats: readonly string[]): M {
  if (!laidBySeat(manifest)) return manifest;
  const taken = manifest.seats.filter((s) => seats.includes(s.id));
  const by = moves(manifest, taken);
  const kept = (of: string | undefined) => of === undefined || seats.includes(of);
  const moveOf = (of: string | undefined) => (of === undefined ? undefined : by.get(of));

  const seatsLaid = (manifest.spread ? taken : manifest.seats).map((seat): SeatDef => {
    const move = moveOf(seat.id);
    if (!move) return seat;
    const { focus } = seat;
    const there = focus && typeof focus !== "string" ? { ...focus, at: moved(focus.at, move), rotation: normal((focus.rotation ?? 0) + move.turn) } : focus;
    return { ...seat, side: normal(seat.side + move.turn), ...(there ? { focus: there } : {}) };
  });

  const zones: Record<string, Zone> = {};
  for (const [id, zone] of Object.entries(manifest.zones)) {
    if (zone.kind === "hand") zones[id] = zone;
    else if (kept(zone.seat)) {
      const move = moveOf(zone.seat);
      zones[id] = move ? { ...zone, at: moved(zone.at, move), rotation: normal((zone.rotation ?? 0) + move.turn) } : zone;
    }
  }

  const objects = manifest.objects
    ?.filter((o) => kept(o.seat))
    .map((o): Spawn => {
      const move = moveOf(o.seat);
      if (!move || !("free" in o.at)) return o;
      const [x, y, z] = o.at.free;
      const [mx, mz] = moved([x, z], move);
      const at: Location = { free: [mx, y, mz], turn: normal((o.at.turn ?? 0) + move.turn) };
      return { ...o, at };
    });

  return { ...manifest, seats: seatsLaid, zones, ...(objects ? { objects } : {}) } as M;
}
