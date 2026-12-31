// What a table can be covered with, besides felt (see `cloth`): walnut boards,
// leather, linen, marble, slate, a night sky and velvet, most in a few variants.
// Each is a square that repeats, drawn when first asked for (see `squares`). None
// is pale: names and outlines on the table are white.

import * as THREE from "three";
import { type Cover, TOPS, type Top, type Variant } from "../lib/tops.svelte";
import { felt } from "./cloth";
import { covered } from "./covering";
import { squares } from "./squares";

/** A square of ours (drawn as `drawings` says): how many centimetres across one is, and how light falls on it. */
interface Look {
  across: number;
  look: THREE.MeshPhysicalMaterialParameters;
}

/** Those that are squares of ours, in each of their variants. */
const LOOKS: { [T in Exclude<Top, "felt">]: Record<Variant<T>, Look> } = {
  walnut: {
    boards: { across: 80, look: { roughness: 0.62, specularIntensity: 0.5 } },
    "wide-planks": { across: 125, look: { roughness: 0.6, specularIntensity: 0.5 } },
    herringbone: { across: 130, look: { roughness: 0.55, specularIntensity: 0.5 } },
    slab: { across: 120, look: { roughness: 0.5, specularIntensity: 0.55 } },
  },
  leather: {
    pebbled: { across: 36, look: { roughness: 0.6, specularIntensity: 0.5 } },
    oxblood: { across: 34, look: { roughness: 0.42, specularIntensity: 0.6, clearcoat: 0.25, clearcoatRoughness: 0.45 } },
    stitched: { across: 90, look: { roughness: 0.58, specularIntensity: 0.5 } },
  },
  linen: {
    "plain-weave": { across: 36, look: { roughness: 1, specularIntensity: 0 } },
    "fine-weave": { across: 30, look: { roughness: 1, specularIntensity: 0 } },
    herringbone: { across: 48, look: { roughness: 1, specularIntensity: 0 } },
  },
  marble: {
    "pale-veins": { across: 90, look: { roughness: 0.35, specularIntensity: 0.5 } },
    "gold-veins": { across: 100, look: { roughness: 0.32, specularIntensity: 0.5 } },
    "white-veins": { across: 110, look: { roughness: 0.3, specularIntensity: 0.5 } },
  },
  slate: {
    riven: { across: 70, look: { roughness: 0.85, specularIntensity: 0.3 } },
    honed: { across: 90, look: { roughness: 0.55, specularIntensity: 0.35 } },
    tiles: { across: 120, look: { roughness: 0.8, specularIntensity: 0.3 } },
  },
  night: {
    clear: { across: 90, look: { roughness: 1, specularIntensity: 0 } },
    "milky-way": { across: 130, look: { roughness: 1, specularIntensity: 0 } },
    nebula: { across: 90, look: { roughness: 1, specularIntensity: 0 } },
    blue: { across: 90, look: { roughness: 1, specularIntensity: 0 } },
  },
  velvet: {
    brushed: { across: 60, look: { roughness: 1, specularIntensity: 0, sheen: 1, sheenColor: "#4a2c60", sheenRoughness: 0.4 } },
    even: { across: 60, look: { roughness: 1, specularIntensity: 0, sheen: 0.7, sheenColor: "#43285a", sheenRoughness: 0.5 } },
    crushed: { across: 60, look: { roughness: 1, specularIntensity: 0, sheen: 1, sheenColor: "#523268", sheenRoughness: 0.35 } },
  },
};

/** The square a cover is drawn in, by top and variant: "walnut herringbone". A variant it doesn't have is its first. */
export function squareOf({ top, variant }: Cover): string {
  const variants: readonly string[] = TOPS[top].variants;
  return `${top} ${variants[variant] ?? variants[0]!}`;
}

/** What covers a table `size` cm across: drawn now, if it isn't yet. */
export function tableTop(cover: Cover, size: number): THREE.MeshPhysicalMaterial {
  if (cover.top === "felt") {
    const cloth = felt(size);
    // Lit from the side, its fuzz glows more than it does lit from behind the viewer.
    cloth.sheenColor.set("#2c4a3a");
    return cloth;
  }
  const key = squareOf(cover);
  const { across, look } = (LOOKS[cover.top] as Record<string, Look>)[key.split(" ")[1]!]!;
  return covered(squares.now(key), size / across, look);
}

/**
 * The player chose this cover, instead of whatever they chose before. Null if it can be
 * shown now; else true once it can, or false if they chose another before it was begun.
 */
export function drawCover(cover: Cover): Promise<boolean> | null {
  return squares.want(squareOf(cover))?.then((square) => square !== null) ?? null;
}

/** Draws a cover the player may choose next, while nothing they chose is drawn; null, none. */
export const drawAhead = (cover: Cover | null) => squares.ahead(cover && squareOf(cover));

/** Has `heard` told which square the player waits for, if any, whenever that may change. Returns how to stop. */
export const waitedFor = (heard: (square: string | null) => void) => squares.listen(heard);
