// Where the camera starts: behind the viewer's seat, far enough back to see
// the whole table on whatever screen it's on. Plain numbers, so it's tested
// without a browser; the scene puts the camera there.

import { type Layout, toward, turn } from "./layout.ts";
import type { Manifest, SeatDef, Vec2 } from "./protocol";

/** What kind of screen the table is on, as far as the camera cares. */
export type Screen = "tall" | "short" | "usual";

/**
 * Tall and narrow (a phone held upright), short (a phone on its side, with
 * the top bar over the far edge), or anything else: a window, however square.
 * In CSS pixels; as wide as this, there are panels at the sides, not a drawer.
 */
export function screenOf(width: number, height: number): Screen {
  if (width <= 640 && width / height < 0.9) return "tall";
  return height < 520 ? "short" : "usual";
}

/** How much the camera sees from top to bottom, in degrees. */
export const FIELD = 38;

/** How far the camera may go from what it looks at. */
export const FARTHEST = 400;

/**
 * How near the camera something may be and still be drawn, with the camera this
 * far from the middle of the table: halfway to the table, or 1 cm among the things
 * on it. The farther this is, the finer the depth buffer tells apart what's behind
 * it. If it stayed at 1, then from afar cards lying on each other would flicker
 * through one another.
 */
export function nearest(distance: number, layout: Layout): number {
  const corner = layout.edge * Math.SQRT2;
  return Math.max(1, (distance - corner) / 2);
}

export interface Framing {
  /** Where the camera is. */
  position: [number, number, number];
  /** What it looks at. */
  target: [number, number, number];
}

/** Narrower than this (width by height), a window sees less across, and the camera backs off. */
const ROOMY = 1.25;

/** Behind the seat on `side` (degrees), looking across the table. */
export function framing(layout: Layout, side: number, aspect: number, screen: Screen): Framing {
  const [dx, dz] = toward(side);
  // With hands, back far enough to see one's own and everyone else's.
  const hands = Object.values(layout.manifest.zones).some((z) => z.kind === "hand");
  const r = hands ? layout.handDistance(side) : layout.reach * 0.85;
  // A phone upright sees little across, so it looks from farther and more from
  // above; on its side, it backs off a little. A window backs off just enough to
  // see as much across as a roomy one.
  const far = screen === "tall" ? Math.min(2.1, 0.95 / aspect) : screen === "short" ? 1.2 : Math.max(1, ROOMY / aspect);
  const out = (r * 1.6 + 26) * (screen === "tall" ? far * 0.7 : far);
  // An upright grid is looked at more from the front, and at its middle.
  const wall = layout.wallHeight;
  // On a tall screen, back off further, to see all of the wall across; there's
  // room above it as it is. On others, where things hang over it before they
  // fall in, back off and look from lower down still, to see those too.
  const hang = screen === "tall" ? 0 : layout.mouthHeight;
  const high = hang ? 0.45 : wall ? 0.7 : 1;
  const back = hang ? out * 1.43 : wall && screen === "tall" ? out * 1.3 : out;
  return {
    position: [dx * back, (r * 1.55 + 24) * far * high + wall * 0.5, dz * back],
    target: [dx * r * 0.16, hang ? hang * 0.46 : wall * 0.45, dz * r * 0.16],
  };
}

/**
 * How much of the screen a zone looked at closely may fill, from -1 to 1 each way:
 * clear of the bar on top, the buttons below, and the panels at the sides. And how
 * steeply it's looked down on, in degrees.
 */
const CLOSE = {
  tall: { side: 0.96, bottom: -0.6, top: 0.8, steep: 68 },
  short: { side: 0.9, bottom: -0.7, top: 0.7, steep: 68 },
  usual: { side: 0.62, bottom: -0.78, top: 0.84, steep: 55 },
} as const;

/** How much of the screen's top, right and bottom something lies over, as parts of its height and width. */
export interface Covered {
  top: number;
  right: number;
  bottom: number;
}

/** Left free between what's looked at and what covers the screen, as a part of it. */
const GAP = 0.025;

/**
 * How steeply to look down on what's kept clear of panels, in degrees: the first, unless
 * another shows it larger. In the low space a phone has left, a lower look does.
 */
const STEEP = { tall: [68, 62, 56, 50, 45], short: [68, 62, 56, 50, 45], usual: [66] } as const;

/** How much of the screen may be filled, given what's over it; sideways, of what's free. */
const clearOf = (covered: Covered, steep: number) => ({
  side: (1 - covered.right) * (1 - GAP),
  bottom: 2 * (covered.bottom + GAP) - 1,
  top: 1 - 2 * (covered.top + GAP),
  steep,
});

/**
 * What the camera starts on for a seat, if not on the whole table; a spectator sees what
 * every seat has. If it follows the turn, that's what the seat whose `turn` it is has.
 */
export function focusOf(manifest: Manifest, seat: string | null, turn: string | null = null): SeatDef["focus"] {
  if (manifest.followTurn && turn !== null) return manifest.seats.find((s) => s.id === turn)?.focus;
  return manifest.seats.find((s) => s.id === seat)?.focus ?? (sharedFocus(manifest) ? manifest.seats[0]?.focus : undefined);
}

/** Whether every seat's camera starts on the same thing, so there's nothing else to look at. */
export function sharedFocus({ seats }: Manifest): boolean {
  const [first, ...others] = seats.map((s) => JSON.stringify(s.focus));
  return first !== undefined && others.every((focus) => focus === first);
}

/** How much is seen past a zone's far edge at least, in cm: a zone's things go on to what lies there. */
const BEYOND = 11;

const distanceOf = ({ position, target }: Framing) => Math.hypot(...position.map((p, i) => p - target[i]!));

/** A focus's place on the table, and how much of what's past it to show. */
function placeOf(layout: Layout, focus: NonNullable<SeatDef["focus"]>) {
  if (typeof focus !== "string") return { ...focus, rotation: focus.rotation ?? 0, beyond: 0 };
  const zone = layout.zone(focus);
  return zone && zone.kind !== "hand" ? { at: zone.at, size: layout.zoneSize(focus), rotation: zone.rotation ?? 0, beyond: BEYOND } : null;
}

/**
 * As near to a zone as shows all of it and a little of what's beyond, or to a part
 * of the table, from the seat on `side`, with its near edge at the bottom: of the
 * whole screen, or of what's free of what's `covered`. (Across, it's in the middle of the
 * picture, which is then for the scene to slide to the middle of what's free.) Where the
 * camera follows the turn, a part of the table with room to spare is in the middle of the
 * screen instead, or as near it as is free.
 */
export function closeUp(
  layout: Layout,
  focus: NonNullable<SeatDef["focus"]>,
  side: number,
  aspect: number,
  screen: Screen,
  covered: Covered | null = null,
  steep?: number,
): Framing {
  const place = placeOf(layout, focus);
  if (!place) return framing(layout, side, aspect, screen);
  const [w, d] = place.size;
  // In the seat's own frame: x to its right, z toward it.
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => {
    const [x, z] = turn([(a! * w) / 2, (b! * d) / 2], place.rotation);
    return turn([place.at[0] + x, place.at[1] + z], -side);
  });
  const span = (i: 0 | 1): Vec2 => [Math.min(...corners.map((c) => c[i])), Math.max(...corners.map((c) => c[i]))];
  const [[left, right], [far, near]] = [span(0), span(1)];
  if (covered && steep === undefined) {
    const looks = STEEP[screen].map((degrees) => closeUp(layout, focus, side, aspect, screen, covered, degrees));
    return looks.reduce((best, look) => (distanceOf(look) < distanceOf(best) * 0.98 ? look : best));
  }
  const room = covered ? clearOf(covered, steep!) : CLOSE[screen];
  const [sin, cos] = [Math.sin((room.steep * Math.PI) / 180), Math.cos((room.steep * Math.PI) / 180)];
  const half = Math.tan((FIELD * Math.PI) / 360);
  /** How high on the screen a point at `z` is, and how wide 1 cm there is, looking at `at` from `away`. */
  const seen = (z: number, at: number, away: number) => {
    const depth = away + (at - z) * cos;
    return { up: ((at - z) * sin) / (depth * half), wide: 1 / (depth * half * aspect) };
  };
  /** What to look at from `away` for the near edge to be at the bottom, or for all of it to be in the middle. */
  const aim = (away: number) => {
    const low = near - least(-away, away, (up) => seen(near, near - up, away).up <= room.bottom);
    if (!covered || typeof focus === "string" || !layout.manifest.followTurn) return low;
    // Looking nearer moves it up the screen: until it's in the middle, or at the top of what's free.
    return least(low, Math.max(low, near), (at) => {
      const top = seen(far, at, away).up;
      return top + seen(near, at, away).up >= 0 || top >= room.top - 1e-6;
    });
  };
  const fits = (away: number) => {
    const at = aim(away);
    return seen(far - place.beyond, at, away).up <= room.top && ((right - left) / 2) * seen(near, at, away).wide <= room.side;
  };
  const away = least(10, FARTHEST, fits);
  const at = aim(away);
  const [x, z] = turn([(left + right) / 2, at], side);
  const [px, pz] = turn([(left + right) / 2, at + away * cos], side);
  return { position: [px, away * sin, pz], target: [x, 0, z] };
}

/** The least number from `low` to `high` that's enough, where all greater ones are. */
function least(low: number, high: number, enough: (n: number) => boolean): number {
  for (let i = 0; i < 30; i++) {
    const middle = (low + high) / 2;
    if (enough(middle)) high = middle;
    else low = middle;
  }
  return high;
}
