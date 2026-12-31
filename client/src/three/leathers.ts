// Leather table tops: pebbled, deep oxblood, and smooth panels stitched together.

import { PIXELS, type Square, clamp, noise, painted, smooth } from "./square";

/**
 * Lumps lying close together, so many across the square and down it. For a place, counted in
 * lumps: which one it's on, and how much farther the next one's middle is, 0 at their border.
 */
function lumps(count: number): (u: number, v: number) => [mine: number, inside: number] {
  const spots = Float32Array.from({ length: count * count * 2 }, () => 0.1 + Math.random() * 0.8);
  return (u, v) => {
    const [col, row] = [Math.floor(u), Math.floor(v)];
    let [near, next, mine] = [9, 9, 0];
    for (let r = row - 1; r <= row + 1; r++) {
      for (let c = col - 1; c <= col + 1; c++) {
        const at = ((r + count) % count) * count + ((c + count) % count);
        const [dx, dy] = [c + spots[at * 2]! - u, r + spots[at * 2 + 1]! - v];
        const far = Math.sqrt(dx * dx + dy * dy);
        if (far < near) [near, next, mine] = [far, near, at];
        else if (far < next) next = far;
      }
    }
    return [mine, next - near];
  };
}

/** Pebbles pressed close together, with creases between them. */
export function leather(): Square {
  const CELLS = 96;
  const cell = PIXELS / CELLS;
  const lump = lumps(CELLS);
  const pebbles = Float32Array.from({ length: CELLS * CELLS }, () => Math.random());
  const [bendX, bendY] = [noise(40, 40), noise(40, 40)];
  const fine = noise(512, 512);
  const worn = noise(9, 9);
  return painted(
    (x, y) => {
      const [mine, inside] = lump(x / cell + bendX(x, y) * 0.8, y / cell + bendY(x, y) * 0.8);
      const up = smooth(clamp((inside + 0.12) / 0.75));
      const height = up * (0.75 + pebbles[mine]! * 0.25) + (fine(x, y) - 0.5) * 0.08;
      return [height * 0.8, clamp(0.36 + up * 0.3 + (pebbles[mine]! - 0.5) * 0.08 + (worn(x, y) - 0.5) * 0.12)];
    },
    [48, 12, 15],
    [140, 48, 46],
  );
}

/** Deep oxblood, its grain fine and close, stretched a little this way and that. */
export function oxblood(): Square {
  const CELLS = 150;
  const cell = PIXELS / CELLS;
  const lump = lumps(CELLS);
  const pebbles = Float32Array.from({ length: CELLS * CELLS }, () => Math.random());
  const [bendX, bendY] = [noise(48, 48), noise(48, 48)];
  const [driftX, driftY] = [noise(6, 6), noise(6, 6)];
  const fine = noise(512, 512);
  const cloud = noise(4, 4);
  return painted(
    (x, y) => {
      // Where the hide was pulled, the grain runs out into longer cells.
      const [sx, sy] = [0.8 + driftX(x, y) * 0.4, 0.8 + driftY(x, y) * 0.4];
      const [mine, inside] = lump((x / cell) * sx + bendX(x, y) * 0.9, (y / cell) * sy + bendY(x, y) * 0.9);
      const up = smooth(clamp((inside + 0.04) / 0.4));
      const height = up * (0.8 + pebbles[mine]! * 0.2) * 0.55 + (fine(x, y) - 0.5) * 0.05;
      const light = 0.4 + up * 0.22 + (cloud(x, y) - 0.5) * 0.14 + (pebbles[mine]! - 0.5) * 0.06 + (fine(x, y) - 0.5) * 0.05;
      return [height, clamp(light)];
    },
    [38, 7, 16],
    [128, 26, 42],
  );
}

/** Large panels of smooth leather, two by two, joined by grooved seams stitched on both sides. */
export function stitched(): Square {
  const PANELS = 2;
  const side = PIXELS / PANELS;
  const tones = Float32Array.from({ length: PANELS * PANELS }, () => Math.random());
  const shifts = Array.from({ length: PANELS * PANELS }, () => [Math.random() * PIXELS, Math.random() * PIXELS]);
  const lump = lumps(160);
  const cell = PIXELS / 160;
  const [bendX, bendY] = [noise(48, 48), noise(48, 48)];
  const fine = noise(512, 512);
  const [patina, blotch] = [noise(4, 4), noise(12, 12)];
  const STITCH = 16;
  return painted(
    (x, y) => {
      const [col, row] = [Math.floor(x / side), Math.floor(y / side)];
      const panel = row * PANELS + col;
      const [ox, oy] = shifts[panel]!;
      const [gx, gy] = [(x + ox!) % PIXELS, (y + oy!) % PIXELS];
      const [, inside] = lump(gx / cell + bendX(gx, gy) * 0.6, gy / cell + bendY(gx, gy) * 0.6);
      const grain = smooth(clamp(inside / 0.45));
      // Pixels to the nearest seam, across and down, and how far along it.
      const [ax, ay] = [x % side, y % side];
      const [nearX, nearY] = [Math.min(ax, side - ax), Math.min(ay, side - ay)];
      const seam = Math.min(nearX, nearY);
      const along = nearX < nearY ? y : x;
      // The leather rolls down into the seam.
      const groove = 1 - smooth(clamp(seam / 5));
      // A row of stitches on each side, 11 pixels from the seam.
      const dash = (along % STITCH) / STITCH;
      const onDash = dash > 0.12 && dash < 0.78 ? Math.sin(((dash - 0.12) / 0.66) * Math.PI) : 0;
      const thread = clamp(1 - Math.abs(seam - 11) / 1.6) * onDash;
      // Pressed down a little around each stitch.
      const pressed = clamp(1 - Math.abs(seam - 11) / 4) * 0.5;
      const worn = patina(x, y) * 0.6 + blotch(x, y) * 0.4;
      const tone = (tones[panel]! - 0.5) * 0.1 + (worn - 0.5) * 0.36;
      const height = 0.6 + grain * 0.05 + (fine(gx, gy) - 0.5) * 0.04 - groove * 0.35 - pressed * 0.08 + thread * 0.2;
      const light = 0.4 + tone + grain * 0.05 - groove * 0.14 - pressed * 0.04 + thread * 0.38;
      return [height, clamp(light)];
    },
    [46, 12, 13],
    [156, 56, 44],
  );
}
