// What a table can be covered with, besides felt (see `cloth`): walnut boards,
// leather, linen, marble, slate, a night sky and velvet. Each is a square that repeats, drawn when first asked for.
// None is pale: names and outlines on the table are white.

import * as THREE from "three";
import type { Top } from "../lib/tops.svelte";
import { felt } from "./cloth";
import { type Color, PIXELS, type Square, covered, drawSquare } from "./square";

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (t: number) => Math.min(1, Math.max(0, t));
const smooth = (t: number) => t * t * (3 - 2 * t);

/** Smooth noise, 0 to 1, with so many bumps across the square and down it. Its edges meet. */
function noise(across: number, down: number): (x: number, y: number) => number {
  const values = Float32Array.from({ length: across * down }, () => Math.random());
  return (x, y) => {
    const u = (x / PIXELS) * across;
    const v = (y / PIXELS) * down;
    const [left, top] = [Math.floor(u), Math.floor(v)];
    const [along, below] = [smooth(u - left), smooth(v - top)];
    const at = (col: number, row: number) => values[(((row % down) + down) % down) * across + (((col % across) + across) % across)]!;
    return mix(mix(at(left, top), at(left + 1, top), along), mix(at(left, top + 1), at(left + 1, top + 1), along), below);
  };
}

/** Heights and how light each place is, both 0 to 1, from a function of the place. */
function plot(place: (x: number, y: number) => [height: number, light: number]) {
  const heights = new Float32Array(PIXELS * PIXELS);
  const lights = new Float32Array(PIXELS * PIXELS);
  for (let y = 0; y < PIXELS; y++) {
    for (let x = 0; x < PIXELS; x++) [heights[y * PIXELS + x], lights[y * PIXELS + x]] = place(x, y);
  }
  return { heights, lights };
}

function painted(place: (x: number, y: number) => [height: number, light: number], dark: Color, light: Color): Square {
  const { heights, lights } = plot(place);
  return drawSquare(heights, (c, at) => mix(dark[c]!, light[c]!, lights[at]!));
}

/** Boards side by side, each cut from another part of the tree, in two lengths to a row. */
function walnut(): Square {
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
function leather(): Square {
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

/** Threads over and under one another, no two quite as thick or as light. */
function linen(): Square {
  const THREADS = 128;
  const thick = PIXELS / THREADS;
  const threads = () => Float32Array.from({ length: THREADS }, () => Math.random());
  const [across, down] = [threads(), threads()];
  // Thicker and thinner stretches along each thread.
  const [slubAcross, slubDown] = [noise(14, THREADS), noise(THREADS, 14)];
  const fibre = noise(512, 512);
  return painted(
    (x, y) => {
      const [col, row] = [Math.floor(x / thick), Math.floor(y / thick)];
      const [u, v] = [(x + 0.5) / thick - col - 0.5, (y + 0.5) / thick - row - 0.5];
      const over = (col + row) % 2 === 0;
      // How far from the middle of the thread on top, and from where it's highest.
      const [aside, along] = over ? [v, u] : [u, v];
      const slub = over ? slubAcross(x, row * thick) : slubDown(col * thick, y);
      const height = clamp(Math.cos(aside * (3.1 - slub * 0.9)) * Math.cos(along * 1.9));
      const tone = (over ? across[row]! : down[col]!) - 0.5;
      return [height * 0.7, clamp(0.36 + height * 0.26 + tone * 0.2 + (slub - 0.5) * 0.24 + (fibre(x, y) - 0.5) * 0.2)];
    },
    [24, 37, 60],
    [98, 126, 160],
  );
}

/** Polished black stone, with thin pale veins that wander, cross and fade. */
function marble(): Square {
  const [bendX, bendY] = [noise(5, 5), noise(5, 5)];
  const [shakeX, shakeY] = [noise(36, 36), noise(36, 36)];
  const cloud = noise(6, 6);
  const speck = noise(256, 256);
  // Each set of veins runs where its noise is halfway: how many pixels wide they are, and how light.
  const veins = [
    { path: noise(3, 5), strong: noise(6, 6), wide: 5, light: 0.7 },
    { path: noise(5, 8), strong: noise(8, 8), wide: 3, light: 0.4 },
    { path: noise(9, 14), strong: noise(9, 9), wide: 2.5, light: 0.22 },
  ].map(({ path, ...vein }) => {
    const bent = (x: number, y: number) =>
      path(x + (bendX(x, y) - 0.5) * 220 + (shakeX(x, y) - 0.5) * 30, y + (bendY(x, y) - 0.5) * 220 + (shakeY(x, y) - 0.5) * 30);
    return { bent, ...vein };
  });
  return painted(
    (x, y) => {
      let light = 0.05 + cloud(x, y) * 0.1 + (speck(x, y) - 0.5) * 0.03;
      for (const { bent, strong, wide, light: most } of veins) {
        const here = bent(x, y);
        // Too far from halfway for a vein to be near.
        if (Math.abs(here - 0.5) > 0.2) continue;
        // By how steep the noise is here, how many pixels away the vein is: else it'd swell where it's flat.
        const [dx, dy] = [bent(x + 1, y) - here, bent(x, y + 1) - here];
        const away = Math.abs(here - 0.5) / Math.max(0.0015, Math.sqrt(dx * dx + dy * dy));
        const strength = smooth(clamp((strong(x, y) - 0.3) * 2));
        light += (clamp(1 - away / (wide * strength + 0.5)) * 0.9 + clamp(1 - away / (wide * 5)) * 0.1) * strength * most;
      }
      return [0.5, clamp(light)];
    },
    [17, 18, 22],
    [186, 178, 164],
  );
}

/** Stone split along its layers: low steps with ragged edges. */
function slate(): Square {
  const LAYERS = 7;
  const [broad, middling, ragged] = [noise(3, 6), noise(9, 20), noise(40, 80)];
  const tones = Float32Array.from({ length: LAYERS + 2 }, () => Math.random());
  const grain = noise(512, 512);
  const cloud = noise(5, 24);
  return painted(
    (x, y) => {
      const deep = (broad(x, y) * 0.68 + middling(x, y) * 0.24 + ragged(x, y) * 0.08) * LAYERS;
      const layer = Math.floor(deep);
      // Flat for most of a layer, then up to the next.
      const step = smooth(clamp((deep - layer - 0.86) / 0.14));
      const rough = grain(x, y) - 0.5;
      const height = ((layer + step) / LAYERS) * 0.8 + ragged(x, y) * 0.12 + rough * 0.1;
      const tone = mix(tones[layer]!, tones[layer + 1]!, step) - 0.5;
      const edge = step * (1 - step) * 4;
      return [height, clamp(0.45 + tone * 0.16 + (cloud(x, y) - 0.5) * 0.2 + rough * 0.24 - edge * 0.07)];
    },
    [36, 42, 49],
    [112, 122, 132],
  );
}

/** A dark night sky: faint blue haze, and stars strewn over it, nearly all of them tiny. */
function night(): Square {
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

/** Short pile, brushed this way here and that way there: lighter where it leans one way. */
function velvet(): Square {
  const [bendX, bendY] = [noise(6, 6), noise(6, 6)];
  const [broad, narrow] = [noise(7, 5), noise(18, 14)];
  const pile = noise(512, 512);
  return painted(
    (x, y) => {
      const gx = x + (bendX(x, y) - 0.5) * 200;
      const gy = y + (bendY(x, y) - 0.5) * 200;
      const lean = smooth(clamp((broad(gx, gy) * 0.7 + narrow(gx, gy) * 0.3 - 0.2) / 0.6));
      const tip = pile(x, y);
      return [tip * 0.35, clamp(0.22 + lean * 0.42 + (tip - 0.5) * 0.24)];
    },
    [34, 14, 52],
    [122, 74, 158],
  );
}

/** Those that are squares of ours: how they're drawn, how many centimetres across one is, and how light falls on it. */
const SQUARES: Record<Exclude<Top, "felt">, { draw: () => Square; across: number; look: THREE.MeshPhysicalMaterialParameters }> = {
  walnut: { draw: walnut, across: 80, look: { roughness: 0.62, specularIntensity: 0.5 } },
  leather: { draw: leather, across: 36, look: { roughness: 0.6, specularIntensity: 0.5 } },
  linen: { draw: linen, across: 36, look: { roughness: 1, specularIntensity: 0 } },
  marble: { draw: marble, across: 90, look: { roughness: 0.35, specularIntensity: 0.5 } },
  slate: { draw: slate, across: 70, look: { roughness: 0.85, specularIntensity: 0.3 } },
  night: { draw: night, across: 90, look: { roughness: 1, specularIntensity: 0 } },
  velvet: { draw: velvet, across: 60, look: { roughness: 1, specularIntensity: 0, sheen: 1, sheenColor: "#4a2c60", sheenRoughness: 0.4 } },
};

const drawn = new Map<Top, Square>();

/** What covers a table `size` cm across. */
export function tableTop(top: Top, size: number): THREE.MeshPhysicalMaterial {
  if (top === "felt") {
    const cloth = felt(size);
    // Lit from the side, its fuzz glows more than it does lit from behind the viewer.
    cloth.sheenColor.set("#2c4a3a");
    return cloth;
  }
  const { draw, across, look } = SQUARES[top];
  const square = drawn.get(top) ?? draw();
  drawn.set(top, square);
  return covered(square, size / across, look);
}
