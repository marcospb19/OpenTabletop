// Where the camera starts: behind the viewer's seat, far enough back to see
// the whole table on whatever screen it's on. Plain numbers, so it's tested
// without a browser; the scene puts the camera there.

import { type Layout, toward } from "./layout.ts";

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
  const r = hands ? layout.handDistance : layout.reach * 0.85;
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
