// What a table can be covered with, besides felt (see `cloth`): walnut boards,
// leather and linen. Each is a square that repeats, drawn when first asked for.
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

/** Pebbles pressed close together, with creases between them. */
function leather(): Square {
  const CELLS = 96;
  const cell = PIXELS / CELLS;
  const spots = Float32Array.from({ length: CELLS * CELLS * 2 }, () => 0.1 + Math.random() * 0.8);
  const pebbles = Float32Array.from({ length: CELLS * CELLS }, () => Math.random());
  const [bendX, bendY] = [noise(40, 40), noise(40, 40)];
  const fine = noise(512, 512);
  const worn = noise(9, 9);
  return painted(
    (x, y) => {
      const u = x / cell + bendX(x, y) * 0.8;
      const v = y / cell + bendY(x, y) * 0.8;
      const [col, row] = [Math.floor(u), Math.floor(v)];
      // How far it is to the nearest pebble's middle, and to the next: alike in a crease.
      let [near, next, mine] = [9, 9, 0];
      for (let r = row - 1; r <= row + 1; r++) {
        for (let c = col - 1; c <= col + 1; c++) {
          const at = ((r + CELLS) % CELLS) * CELLS + ((c + CELLS) % CELLS);
          const [dx, dy] = [c + spots[at * 2]! - u, r + spots[at * 2 + 1]! - v];
          const far = Math.sqrt(dx * dx + dy * dy);
          if (far < near) [near, next, mine] = [far, near, at];
          else if (far < next) next = far;
        }
      }
      const up = smooth(clamp((next - near + 0.12) / 0.75));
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

/** Those that are squares of ours: how they're drawn, how many centimetres across one is, and how light falls on it. */
const SQUARES: Record<Exclude<Top, "felt">, { draw: () => Square; across: number; look: THREE.MeshPhysicalMaterialParameters }> = {
  walnut: { draw: walnut, across: 80, look: { roughness: 0.62, specularIntensity: 0.5 } },
  leather: { draw: leather, across: 36, look: { roughness: 0.6, specularIntensity: 0.5 } },
  linen: { draw: linen, across: 36, look: { roughness: 1, specularIntensity: 0 } },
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
