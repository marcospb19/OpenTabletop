// A night sky to cover the table with.

import { type Color, PIXELS, type Square, clamp, drawSquare, mix, noise, smooth } from "./square";

/** A dark night sky: faint blue haze, and stars strewn over it, nearly all of them tiny. */
export function night(): Square {
  const STARS = 1500;
  const [bendX, bendY] = [noise(4, 4), noise(4, 4)];
  const [broad, middling, fine] = [noise(3, 3), noise(8, 8), noise(24, 24)];
  const haze = new Float32Array(PIXELS * PIXELS);
  for (let y = 0; y < PIXELS; y++) {
    for (let x = 0; x < PIXELS; x++) {
      const [gx, gy] = [x + (bendX(x, y) - 0.5) * 200, y + (bendY(x, y) - 0.5) * 200];
      haze[y * PIXELS + x] = smooth(clamp((broad(gx, gy) * 0.55 + middling(gx, gy) * 0.3 + fine(gx, gy) * 0.15 - 0.3) / 0.5));
    }
  }
  // How much of each star's light falls on a place: red, green and blue.
  const shine = new Float32Array(PIXELS * PIXELS * 3);
  const tints: Color[] = [[255, 255, 255], [205, 220, 255], [255, 232, 200]];
  for (let i = 0; i < STARS; i++) {
    const [sx, sy] = [Math.random() * PIXELS, Math.random() * PIXELS];
    const tint = tints[Math.floor(Math.random() * tints.length)]!;
    // Few are bright, and those are larger, with a faint glow.
    const bright = Math.random() ** 9;
    const wide = (0.9 + bright * 1.5) * 0.8;
    const reach = Math.ceil(wide * 7);
    for (let y = Math.floor(sy) - reach; y <= sy + reach; y++) {
      for (let x = Math.floor(sx) - reach; x <= sx + reach; x++) {
        const far = Math.hypot(x - sx, y - sy) / wide;
        const light = Math.exp(-far * far) * (0.4 + bright * 0.8) + Math.exp(-far * 0.9) * bright * 0.25;
        // Over an edge, it goes on at the other.
        const at = ((y + PIXELS) % PIXELS) * PIXELS + ((x + PIXELS) % PIXELS);
        for (let c = 0; c < 3; c++) shine[at * 3 + c]! += light * tint[c]!;
      }
    }
  }
  const [dark, light]: [Color, Color] = [[27, 34, 68], [58, 71, 124]];
  return drawSquare(new Float32Array(PIXELS * PIXELS), (c, at) => mix(dark[c]!, light[c]!, haze[at]!) + shine[at * 3 + c]!);
}
