// Night skies to cover the table with: a colour to every place, and stars strewn over it.

import { type Color, PIXELS, type Square, clamp, drawSquare, mix, noise, smooth } from "./square";

const WHITE: Color = [255, 255, 255];
const COOL: Color = [205, 220, 255];
const WARM: Color = [255, 232, 200];

interface Sky {
  stars: number;
  /** The higher, the fewer bright ones. */
  rare: number;
  size: number;
  /** How strongly the bright ones glow. */
  glow: number;
  tints: readonly Color[];
  /** The sky's colour at a place, and how likely a star is there, 0 to 1. */
  at: (x: number, y: number) => [color: Color, likely: number];
}

const blend = (a: Color, b: Color, t: number): Color => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];

function sky({ stars, rare, size, glow, tints, at: place }: Sky): Square {
  // Red, green and blue: the sky's own colour, and the light of each star that falls there.
  const shine = new Float32Array(PIXELS * PIXELS * 3);
  for (let y = 0; y < PIXELS; y++) {
    for (let x = 0; x < PIXELS; x++) shine.set(place(x, y)[0], (y * PIXELS + x) * 3);
  }
  const wrap = PIXELS - 1;
  for (let i = 0; i < stars; ) {
    const [sx, sy] = [Math.random() * PIXELS, Math.random() * PIXELS];
    if (Math.random() > place(sx, sy)[1]) continue;
    i++;
    const tint = tints[Math.floor(Math.random() * tints.length)]!;
    // Few are bright, and those are larger, with a faint glow.
    const bright = Math.random() ** rare;
    const wide = (0.9 + bright * 1.5) * size;
    const reach = Math.ceil(wide * 7);
    for (let y = Math.floor(sy) - reach; y <= sy + reach; y++) {
      for (let x = Math.floor(sx) - reach; x <= sx + reach; x++) {
        const far = Math.hypot(x - sx, y - sy) / wide;
        const light = Math.exp(-far * far) * (0.4 + bright * 0.8) + Math.exp(-far * 0.9) * bright * glow;
        // Over an edge, it goes on at the other.
        const at = (y & wrap) * PIXELS + (x & wrap);
        for (let c = 0; c < 3; c++) shine[at * 3 + c]! += light * tint[c]!;
      }
    }
  }
  return drawSquare(new Float32Array(PIXELS * PIXELS), (c, at) => shine[at * 3 + c]!);
}

/** Uneven haze, 0 to 1. */
function hazy(): (x: number, y: number) => number {
  const [bendX, bendY] = [noise(4, 4), noise(4, 4)];
  const [broad, middling, fine] = [noise(3, 3), noise(8, 8), noise(24, 24)];
  return (x, y) => {
    const [gx, gy] = [x + (bendX(x, y) - 0.5) * 200, y + (bendY(x, y) - 0.5) * 200];
    return smooth(clamp((broad(gx, gy) * 0.55 + middling(gx, gy) * 0.3 + fine(gx, gy) * 0.15 - 0.3) / 0.5));
  };
}

/** A dark night sky: faint blue haze, and nearly all of its stars tiny. */
export function night(): Square {
  const haze = hazy();
  return sky({
    stars: 1500,
    rare: 9,
    size: 0.8,
    glow: 0.25,
    tints: [WHITE, COOL, WARM],
    at: (x, y) => [blend([27, 34, 68], [58, 71, 124], haze(x, y)), 1],
  });
}

/** One pale band of countless small stars, slantwise, with dark dust along it. */
export function milkyWay(): Square {
  const bend = noise(4, 4);
  const [middling, fine, dust] = [noise(8, 8), noise(24, 24), noise(12, 12)];
  return sky({
    stars: 3600,
    rare: 9,
    size: 0.85,
    glow: 0.2,
    tints: [WHITE, COOL, WARM],
    at: (x, y) => {
      const across = (x + y + (bend(x, y) - 0.5) * 260 + (middling(x, y) - 0.5) * 90 + PIXELS) % PIXELS;
      const off = Math.abs(across - PIXELS / 2) / PIXELS;
      const band = Math.exp(-((off / 0.13) ** 2));
      const lane = Math.exp(-((off / 0.035) ** 2)) * smooth(clamp((dust(x, y) - 0.3) * 2));
      const pale = clamp(band * (0.6 + fine(x, y) * 0.4) - lane * 0.5);
      return [blend([25, 31, 60], [92, 96, 136], pale), 0.12 + band * 0.88];
    },
  });
}

/** Clouds of violet and teal, with more stars in them than between. */
export function nebula(): Square {
  const haze = hazy();
  const [bend, other] = [noise(4, 4), noise(3, 3)];
  return sky({
    stars: 900,
    rare: 5,
    size: 1,
    glow: 0.3,
    tints: [WHITE, COOL, [255, 214, 232]],
    at: (x, y) => {
      const cloud = haze(x, y);
      const hue = smooth(clamp((other(x + (bend(x, y) - 0.5) * 200, y) - 0.3) / 0.4));
      return [blend([27, 26, 56], blend([98, 54, 122], [34, 98, 118], hue), cloud), 0.4 + cloud * 0.6];
    },
  });
}

/** A little lighter than the clear one and bluer, with fewer stars, more of them bright. */
export function blueNight(): Square {
  const haze = hazy();
  return sky({
    stars: 900,
    rare: 5,
    size: 1,
    glow: 0.25,
    tints: [WHITE, COOL, WARM],
    at: (x, y) => [blend([27, 43, 78], [54, 86, 138], haze(x, y)), 1],
  });
}
