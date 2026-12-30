// The table's felt: short fibres lying every which way, pressed together. They're
// drawn once, as heights, which give both the cloth's colour (deeper is darker)
// and which way its surface leans, so that light catches the same fibres one sees.

import * as THREE from "three";
import { PIXELS, type Square, covered, drawSquare } from "./square";

/** The side of the square of cloth that repeats, in centimetres. */
const ACROSS = 36;

/** How many fibres are laid on it: most of the time it takes to draw. */
const FIBRES = 40_000;

/**
 * The fibres are too fine to see from a seat, so among them lie strands this
 * many times as thick, which do show from there. These cover it a few times over.
 */
const THICKER = 2;
const STRANDS = 17_000;

/** How much of the cloth's unevenness is strands; the rest is fibres. */
const COARSE = 0.4;

/** How far around a place counts as its surroundings, when evening the cloth out: in pixels. */
const REACH = 20;

/** The colours of the deepest and the highest places. */
const DEEP = [31, 73, 55] as const;
const HIGH = [90, 133, 115] as const;

/** Fibres' heights, 0 to 1, on a square whose edges meet: one that leaves on a side comes in on the other. */
function fibres(count: number, pixels: number): Float32Array {
  const wrap = pixels - 1;
  const heights = new Float32Array(pixels * pixels).fill(0.5);
  for (let i = 0; i < count; i++) {
    let x = Math.random() * pixels;
    let y = Math.random() * pixels;
    let angle = Math.random() * Math.PI * 2;
    const bend = (Math.random() - 0.5) * 0.2;
    const height = Math.random();
    const length = 8 + Math.random() * 22;
    for (let step = 0; step < length; step++) {
      const [cx, cy] = [Math.round(x), Math.round(y)];
      // About two pixels thick, soft at its edges, over whatever lies there.
      for (let py = cy - 1; py <= cy + 1; py++) {
        for (let px = cx - 1; px <= cx + 1; px++) {
          // (Not Math.hypot, which is many times slower: this runs millions of times.)
          const cover = 1.2 - Math.sqrt((px - x) * (px - x) + (py - y) * (py - y));
          if (cover <= 0) continue;
          const at = (py & wrap) * pixels + (px & wrap);
          heights[at]! += (height - heights[at]!) * Math.min(1, cover) * 0.6;
        }
      }
      x += Math.cos(angle);
      y += Math.sin(angle);
      angle += bend;
    }
  }
  return heights;
}

/** Strands' heights: fibres drawn on fewer pixels, and enlarged to as many as the cloth has. */
function strands(): Float32Array {
  const pixels = PIXELS / THICKER;
  const small = fibres(STRANDS, pixels);
  const heights = new Float32Array(PIXELS * PIXELS);
  for (let y = 0; y < PIXELS; y++) {
    const top = Math.floor(y / THICKER);
    const down = y / THICKER - top;
    const [above, below] = [top * pixels, ((top + 1) & (pixels - 1)) * pixels];
    for (let x = 0; x < PIXELS; x++) {
      const left = Math.floor(x / THICKER);
      const along = x / THICKER - left;
      const right = (left + 1) & (pixels - 1);
      const upper = small[above + left]! * (1 - along) + small[above + right]! * along;
      const lower = small[below + left]! * (1 - along) + small[below + right]! * along;
      heights[y * PIXELS + x] = upper * (1 - down) + lower * down;
    }
  }
  return heights;
}

/** Each place's surroundings, averaged: along the rows first, then along the columns. */
function blurred(heights: Float32Array): Float32Array {
  const wrap = PIXELS - 1;
  const pass = (from: Float32Array, next: number, line: number) => {
    const to = new Float32Array(from.length);
    for (let l = 0; l < PIXELS; l++) {
      const at = (i: number) => l * line + (i & wrap) * next;
      let sum = 0;
      for (let i = -REACH; i <= REACH; i++) sum += from[at(i)]!;
      for (let i = 0; i < PIXELS; i++) {
        to[at(i)] = sum / (REACH * 2 + 1);
        sum += from[at(i + REACH + 1)]! - from[at(i - REACH)]!;
      }
    }
    return to;
  };
  return pass(pass(heights, 1, PIXELS), PIXELS, 1);
}

/**
 * The cloth's heights, 0 to 1. Each place is measured against its surroundings,
 * so that no patch of cloth is lighter than another: it would be so in every
 * square, and from a seat the squares would show as a grid.
 */
function surface(): Float32Array {
  const heights = fibres(FIBRES, PIXELS);
  const thick = strands();
  for (let i = 0; i < heights.length; i++) heights[i] = heights[i]! * (1 - COARSE) + thick[i]! * COARSE;
  const around = blurred(heights);
  for (let i = 0; i < heights.length; i++) heights[i] = Math.min(1, Math.max(0, 0.5 + heights[i]! - around[i]!));
  return heights;
}

/** The cloth's colour and its bumps, drawn when first asked for. */
let woven: Square | null = null;

function weave(): Square {
  if (woven) return woven;
  const heights = surface();
  return (woven = drawSquare(heights, (c, at) => DEEP[c]! + (HIGH[c]! - DEEP[c]!) * heights[at]!));
}

/**
 * Felt for a surface `size` cm across, tinted. Its sheen is what makes it look
 * fuzzy: the pale glow of fibre ends against the light, at a low angle.
 */
export function felt(size: number, tint = "#ffffff"): THREE.MeshPhysicalMaterial {
  return covered(weave(), size / ACROSS, {
    color: tint,
    normalScale: new THREE.Vector2(0.7, 0.7),
    roughness: 1,
    // Wool doesn't mirror anything, not even faintly: that would grey the green.
    specularIntensity: 0,
    sheen: 1,
    sheenColor: "#426b55",
    sheenRoughness: 0.45,
  });
}
