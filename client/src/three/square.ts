// A square of table top that repeats, drawn from heights: they give both its
// colour and which way its surface leans, so that light catches what one sees.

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
