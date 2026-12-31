// A square of table top that repeats, drawn from heights: they give both its
// colour and which way its surface leans, so that light catches what one sees.
// And what the tops' drawings share: smooth noise, and painting a square place by place.

import * as THREE from "three";

/** The square's side in pixels: a power of two. */
export const PIXELS = 1024;

export type Color = readonly [number, number, number];

export interface Square {
  colors: Uint8Array<ArrayBuffer>;
  normals: Uint8Array<ArrayBuffer>;
}

/** Draws a square from its heights, 0 to 1. `paint` gives a place's red, green and blue, 0 to 255. */
export function drawSquare(heights: Float32Array, paint: (channel: number, at: number) => number): Square {
  const wrap = PIXELS - 1;
  const colors = new Uint8Array(heights.length * 4);
  const normals = new Uint8Array(heights.length * 4);
  for (let y = 0; y < PIXELS; y++) {
    for (let x = 0; x < PIXELS; x++) {
      const at = y * PIXELS + x;
      const dx = heights[y * PIXELS + ((x + 1) & wrap)]! - heights[y * PIXELS + ((x - 1) & wrap)]!;
      const dy = heights[((y + 1) & wrap) * PIXELS + x]! - heights[((y - 1) & wrap) * PIXELS + x]!;
      const long = Math.sqrt(dx * dx + dy * dy + 1);
      for (let c = 0; c < 3; c++) colors[at * 4 + c] = Math.min(255, Math.max(0, paint(c, at)));
      normals[at * 4] = (0.5 - dx / long / 2) * 255;
      normals[at * 4 + 1] = (0.5 - dy / long / 2) * 255;
      normals[at * 4 + 2] = (0.5 + 1 / long / 2) * 255;
      colors[at * 4 + 3] = normals[at * 4 + 3] = 255;
    }
  }
  return { colors, normals };
}

export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const clamp = (t: number) => Math.min(1, Math.max(0, t));
export const smooth = (t: number) => t * t * (3 - 2 * t);

/** Smooth noise, 0 to 1, with so many bumps across the square and down it. Its edges meet. */
export function noise(across: number, down: number): (x: number, y: number) => number {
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
export function plot(place: (x: number, y: number) => [height: number, light: number]) {
  const heights = new Float32Array(PIXELS * PIXELS);
  const lights = new Float32Array(PIXELS * PIXELS);
  for (let y = 0; y < PIXELS; y++) {
    for (let x = 0; x < PIXELS; x++) [heights[y * PIXELS + x], lights[y * PIXELS + x]] = place(x, y);
  }
  return { heights, lights };
}

/** A square whose places are coloured between two colours, by how light `place` says each is. */
export function painted(place: (x: number, y: number) => [height: number, light: number], dark: Color, light: Color): Square {
  const { heights, lights } = plot(place);
  return drawSquare(heights, (c, at) => mix(dark[c]!, light[c]!, lights[at]!));
}

/** Like `painted`, but each place also has a tint, 0 to 1, that moves its colour from one pair of colours to another. */
export function tinted(
  place: (x: number, y: number) => [height: number, light: number, tint: number],
  dark: Color,
  light: Color,
  darkB: Color,
  lightB: Color,
): Square {
  const heights = new Float32Array(PIXELS * PIXELS);
  const lights = new Float32Array(PIXELS * PIXELS);
  const tints = new Float32Array(PIXELS * PIXELS);
  for (let y = 0; y < PIXELS; y++) {
    for (let x = 0; x < PIXELS; x++) [heights[y * PIXELS + x], lights[y * PIXELS + x], tints[y * PIXELS + x]] = place(x, y);
  }
  return drawSquare(heights, (c, at) => mix(mix(dark[c]!, darkB[c]!, tints[at]!), mix(light[c]!, lightB[c]!, tints[at]!), lights[at]!));
}

function texture(data: Uint8Array<ArrayBuffer>, colorSpace: THREE.ColorSpace, times: number): THREE.DataTexture {
  const made = new THREE.DataTexture(data, PIXELS, PIXELS);
  made.wrapS = made.wrapT = THREE.RepeatWrapping;
  made.repeat.set(times, times);
  made.magFilter = THREE.LinearFilter;
  // From afar the details blur together, rather than flicker.
  made.minFilter = THREE.LinearMipmapLinearFilter;
  made.generateMipmaps = true;
  made.anisotropy = 8;
  made.colorSpace = colorSpace;
  made.needsUpdate = true;
  return made;
}

/** A material covered in a square, repeated so many times each way. Its textures go when it does. */
export function covered(square: Square, times: number, look: THREE.MeshPhysicalMaterialParameters): THREE.MeshPhysicalMaterial {
  const map = texture(square.colors, THREE.SRGBColorSpace, times);
  const normalMap = texture(square.normals, THREE.NoColorSpace, times);
  const material = new THREE.MeshPhysicalMaterial({ map, normalMap, ...look });
  material.addEventListener("dispose", () => {
    map.dispose();
    normalMap.dispose();
  });
  return material;
}
