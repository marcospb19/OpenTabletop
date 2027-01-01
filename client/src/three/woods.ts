// Wooden table tops: boards in rows, wide planks, herringbone, and one wide slab.
// Each is a square that repeats, drawn when first asked for.

import { PIXELS, type Square, clamp, noise, painted, smooth } from "./square";

/** Boards side by side, each cut from another part of the tree, in two lengths to a row. */
export function walnut(): Square {
  const ROWS = 8;
  const wide = PIXELS / ROWS;
  const board = () => ({ tone: Math.random(), x: Math.random() * PIXELS, y: Math.random() * PIXELS, rings: 5 + Math.random() * 4 });
  const rows = Array.from({ length: ROWS }, (_, row) => ({
    // Joints in neighbouring rows are kept well apart.
    joint: ((row * 0.37 + Math.random() * 0.12) % 1) * PIXELS,
    boards: [board(), board()] as const,
  }));
  const bend = noise(3, 12);
  const waver = noise(10, 48);
  const streak = noise(8, 256);
  const pore = noise(48, 512);
  return painted(
    (x, y) => {
      const row = rows[Math.floor(y / wide)]!;
      const along = (x - row.joint + PIXELS) % PIXELS;
      const half = PIXELS / 2;
      const { tone, x: dx, y: dy, rings } = row.boards[along < half ? 0 : 1];
      const [gx, gy] = [x + dx, y + dy];
      // The year rings, cut lengthwise: long bent lines, each darkening slowly and ending sharply.
      const ring = ((y % wide) / wide) * rings + bend(gx, gy) * 7 + waver(gx, gy) * 0.7;
      const year = ring - Math.floor(ring);
      const grain = year < 0.85 ? year / 0.85 : (1 - year) / 0.15;
      const pores = clamp((pore(gx, gy) - 0.68) * 4);
      const edge = Math.min(y % wide, wide - (y % wide), along % half, half - (along % half));
      const gap = clamp(1 - edge / 2);
      const light = 0.5 + (tone - 0.5) * 0.36 - grain * 0.24 + (streak(gx, gy) - 0.5) * 0.36 - pores * 0.2;
      return [0.6 - pores * 0.12 - gap * 0.5, clamp(light) * (1 - gap * 0.8)];
    },
    [56, 35, 22],
    [164, 116, 78],
  );
}

/** How dark a year ring is at `ring` (counted in rings): darkening slowly through the year, then ending sharply. */
function yearDark(ring: number): number {
  const year = ring - Math.floor(ring);
  return year < 0.8 ? smooth(year / 0.8) : smooth((1 - year) / 0.2);
}

/** Like `yearDark`, but most of the year light and even: only its end is a thin dark line. */
function yearLine(ring: number): number {
  const year = ring - Math.floor(ring);
  return year < 0.88 ? smooth(clamp((year - 0.45) / 0.43)) ** 2 : smooth((1 - year) / 0.12);
}

/** Wide planks running away from the viewer, each as long as the square, quiet: gently curved rings, fine pores. */
export function widePlanks(): Square {
  const COLS = 5;
  const wide = PIXELS / COLS;
  const cols = Array.from({ length: COLS }, (_, col) => ({
    joint: ((col * 0.38 + Math.random() * 0.1) % 1) * PIXELS,
    board: {
      tone: Math.random(),
      // Where the heart of the tree was, off to one side, and how far below the face.
      pith: (Math.random() < 0.5 ? -1 : 1) * (wide * Math.random() * 1.2),
      deep: 15 + Math.random() * 45,
      // Arches along it, when the heart's line runs inside the board: a whole number, so its ends meet.
      arches: Math.floor(Math.random() * 4),
      dx: Math.random() * PIXELS,
      dy: Math.random() * PIXELS,
      spacing: 17 + Math.random() * 7,
    },
  }));
  const bend = noise(10, 3);
  const waver = noise(8, 4);
  const uneven = noise(256, 1);
  const streak = noise(320, 24);
  const pore = noise(512, 40);
  const cloud = noise(6, 4);
  return painted(
    (x, y) => {
      const col = cols[Math.floor(x / wide)]!;
      const along = (y - col.joint + PIXELS) % PIXELS;
      const board = col.board;
      const [gx, gy] = [x + board.dx, y + board.dy];
      const ringAt = (x: number, y: number) => {
        const side = (x % wide) - wide / 2 - board.pith + (bend(x + board.dx, y + board.dy) - 0.5) * 14;
        const far = Math.sqrt(side * side + board.deep * board.deep) - board.deep;
        return far / board.spacing + uneven(far * 0.1 + board.dx, 0) * 2.2 + waver(x + board.dx, y + board.dy) * 0.5 + (along / PIXELS) * board.arches;
      };
      const ring = ringAt(x, y);
      // Where the rings spread wide, at an arch's tip, their dark ends fade, rather than make a blot.
      const fine = clamp(Math.hypot(ringAt(x + 2, y) - ring, ringAt(x, y + 2) - ring) * board.spacing * 0.7);
      const pores = clamp((pore(gx, gy) - 0.6) * 3);
      // The long sides' joints a little wider than the ends', so they still show seen along.
      const gap = Math.max(clamp(1 - Math.min(x % wide, wide - (x % wide)) / 2.4), clamp(1 - Math.min(along, PIXELS - along) / 1.4));
      const light =
        0.5 + (board.tone - 0.5) * 0.22 - yearLine(ring) * (0.08 + fine * 0.18) + (streak(gx, gy) - 0.5) * 0.08 + (cloud(gx, gy) - 0.5) * 0.14 - pores * 0.08;
      return [0.6 - pores * 0.1 - gap * 0.5, clamp(light) * (1 - gap * 0.75)];
    },
    [48, 31, 21],
    [150, 104, 70],
  );
}

/**
 * Short slats laid in herringbone, the zigzags running across: each slat cut from somewhere else,
 * a little lighter or darker, with straight fine grain along it.
 */
export function herringbone(): Square {
  const LONG = 6;
  // How many slat-widths, turned by 45 degrees, the square holds across: a multiple of LONG * 2.
  const STEPS = 12;
  const cell = PIXELS / STEPS;
  const wide = cell / Math.SQRT2;
  const slats = Array.from({ length: 2 * STEPS * 2 }, () => ({
    tone: Math.random(),
    dx: Math.random() * PIXELS,
    dy: Math.random() * PIXELS,
    spacing: 9 + Math.random() * 7,
    slant: (Math.random() - 0.5) * 0.06,
  }));
  const bend = noise(4, 24);
  const streak = noise(8, 200);
  const pore = noise(40, 512);
  const cloud = noise(5, 5);
  return painted(
    (x, y) => {
      const [u, v] = [(x + y) / cell, (x - y) / cell];
      const band = Math.floor((Math.floor(v) - Math.floor(u) + LONG - 1) / (2 * LONG));
      const [lu, lv] = [u + band * LONG, v - band * LONG];
      const lying = Math.floor(lv) - Math.floor(lu) <= 0;
      const i = Math.floor(lying ? lv : lu);
      const along = lying ? lu - i : lv - i - 1;
      const aside = lying ? lv - i : lu - i;
      const slat = slats[(lying ? 0 : 2 * STEPS) + (((i % STEPS) + STEPS) % STEPS) * 2 + (((band % 2) + 2) % 2)]!;
      // Within the slat, in pixels: along it and across it.
      const [a, s] = [along * wide, aside * wide];
      const [ga, gs] = [a + slat.dx, s + slat.dy];
      const ring = (s + a * slat.slant) / slat.spacing + bend(ga, gs) * 2.5;
      const pores = clamp((pore(ga, gs) - 0.66) * 4);
      const edge = Math.min(s, wide - s, a, LONG * wide - a);
      const gap = clamp(1 - edge / 1.4);
      const light =
        0.52 + (slat.tone - 0.5) * 0.24 - yearLine(ring) * 0.16 + (streak(ga, gs) - 0.5) * 0.12 + (cloud(x, y) - 0.5) * 0.08 - pores * 0.1;
      return [0.6 - pores * 0.1 - gap * 0.4, clamp(light) * (1 - gap * 0.7)];
    },
    [46, 30, 22],
    [148, 104, 74],
  );
}

/**
 * One wide slab running across, flat-sawn: down its middle the rings rise into nested arches, one
 * after another along it; toward its sides they run nearly straight. Its edges meet in a fine glue line.
 */
export function slab(): Square {
  // Arches along the slab, in one square: a whole number, so its ends meet.
  const ARCHES = 3;
  const joint = Math.random() * PIXELS;
  const middle = PIXELS * (0.4 + Math.random() * 0.2);
  const [warpX, warpY] = [noise(3, 2), noise(4, 3)];
  const drift = noise(3, 1);
  const round = noise(4, 1);
  const uneven = noise(256, 1);
  const waver = noise(12, 30);
  const streak = noise(12, 320);
  const pore = noise(60, 512);
  const cloud = noise(4, 4);
  return painted(
    (x, y) => {
      const across = (y - joint + PIXELS) % PIXELS;
      const wy = across + (warpY(x, y) - 0.5) * 36;
      // How far from the line over the heart of the tree, which drifts a little along the slab.
      const off = wy - middle - (drift(x, 0) - 0.5) * 80 + (warpX(x, y) - 0.5) * 30;
      // How far under the face the heart is: the arches' tips are as round as that.
      const deep = 40 + round(x, 0) * 90;
      const rise = Math.sqrt(off * off + deep * deep) - deep;
      // Rings wider and narrower, here and there.
      const ring = rise / 13 + uneven(rise * 0.12, 0) * 2.2 + (x / PIXELS) * ARCHES + waver(x, y) * 0.35;
      const pores = clamp((pore(x, y) - 0.62) * 3);
      const edge = Math.min(across, PIXELS - across);
      const glue = clamp(1 - edge / 1.2);
      // Broad bands of darker and lighter wood, following the rings: one along each square, so that its ends meet.
      const band = yearDark(ring / ARCHES + uneven(rise * 0.03 + 300, 0));
      const light = 0.53 - yearLine(ring) * 0.15 - band * 0.12 + (streak(x, y) - 0.5) * 0.1 + (cloud(x, y) - 0.5) * 0.14 - pores * 0.08;
      return [0.6 - pores * 0.08 - yearLine(ring) * 0.03 - glue * 0.2, clamp(light) * (1 - glue * 0.5)];
    },
    [44, 30, 24],
    [142, 101, 74],
  );
}
