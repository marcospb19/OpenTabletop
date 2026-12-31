// What a table can be covered with, besides felt (see `cloth`): walnut boards,
// leather, linen, marble, slate, a night sky and velvet, most in a few variants.
// Each is a square that repeats, drawn when first asked for. None is pale: names
// and outlines on the table are white.

import * as THREE from "three";
import { type Cover, TOPS, type Top, type Variant } from "../lib/tops.svelte";
import { felt } from "./cloth";
import { crushedVelvet, evenVelvet, herringboneLinen, linen, navyLinen, velvet } from "./fabrics";
import { leather, oxblood, stitched } from "./leathers";
import { blueNight, milkyWay, nebula, night } from "./night";
import { type Square, covered } from "./square";
import { honedSlate, marble, marquina, portoro, slate, slateTiles } from "./stones";
import { herringbone, slab, walnut, widePlanks } from "./woods";

/** A square of ours: how it's drawn, how many centimetres across one is, and how light falls on it. */
interface Drawing {
  draw: () => Square;
  across: number;
  look: THREE.MeshPhysicalMaterialParameters;
}

/** Those that are squares of ours, in each of their variants. */
const SQUARES: { [T in Exclude<Top, "felt">]: Record<Variant<T>, Drawing> } = {
  walnut: {
    boards: { draw: walnut, across: 80, look: { roughness: 0.62, specularIntensity: 0.5 } },
    "wide-planks": { draw: widePlanks, across: 125, look: { roughness: 0.6, specularIntensity: 0.5 } },
    herringbone: { draw: herringbone, across: 130, look: { roughness: 0.55, specularIntensity: 0.5 } },
    slab: { draw: slab, across: 120, look: { roughness: 0.5, specularIntensity: 0.55 } },
  },
  leather: {
    pebbled: { draw: leather, across: 36, look: { roughness: 0.6, specularIntensity: 0.5 } },
    oxblood: { draw: oxblood, across: 34, look: { roughness: 0.42, specularIntensity: 0.6, clearcoat: 0.25, clearcoatRoughness: 0.45 } },
    stitched: { draw: stitched, across: 90, look: { roughness: 0.58, specularIntensity: 0.5 } },
  },
  linen: {
    "plain-weave": { draw: linen, across: 36, look: { roughness: 1, specularIntensity: 0 } },
    "fine-weave": { draw: navyLinen, across: 30, look: { roughness: 1, specularIntensity: 0 } },
    herringbone: { draw: herringboneLinen, across: 48, look: { roughness: 1, specularIntensity: 0 } },
  },
  marble: {
    "pale-veins": { draw: marble, across: 90, look: { roughness: 0.35, specularIntensity: 0.5 } },
    "gold-veins": { draw: portoro, across: 100, look: { roughness: 0.32, specularIntensity: 0.5 } },
    "white-veins": { draw: marquina, across: 110, look: { roughness: 0.3, specularIntensity: 0.5 } },
  },
  slate: {
    riven: { draw: slate, across: 70, look: { roughness: 0.85, specularIntensity: 0.3 } },
    honed: { draw: honedSlate, across: 90, look: { roughness: 0.55, specularIntensity: 0.35 } },
    tiles: { draw: slateTiles, across: 120, look: { roughness: 0.8, specularIntensity: 0.3 } },
  },
  night: {
    clear: { draw: night, across: 90, look: { roughness: 1, specularIntensity: 0 } },
    "milky-way": { draw: milkyWay, across: 130, look: { roughness: 1, specularIntensity: 0 } },
    nebula: { draw: nebula, across: 90, look: { roughness: 1, specularIntensity: 0 } },
    blue: { draw: blueNight, across: 90, look: { roughness: 1, specularIntensity: 0 } },
  },
  velvet: {
    brushed: { draw: velvet, across: 60, look: { roughness: 1, specularIntensity: 0, sheen: 1, sheenColor: "#4a2c60", sheenRoughness: 0.4 } },
    even: { draw: evenVelvet, across: 60, look: { roughness: 1, specularIntensity: 0, sheen: 0.7, sheenColor: "#43285a", sheenRoughness: 0.5 } },
    crushed: { draw: crushedVelvet, across: 60, look: { roughness: 1, specularIntensity: 0, sheen: 1, sheenColor: "#523268", sheenRoughness: 0.35 } },
  },
};

/** Squares drawn so far, by top and variant: "walnut herringbone". */
const drawn = new Map<string, Square>();

/** What covers a table `size` cm across. A variant it doesn't have is its first. */
export function tableTop({ top, variant }: Cover, size: number): THREE.MeshPhysicalMaterial {
  if (top === "felt") {
    const cloth = felt(size);
    // Lit from the side, its fuzz glows more than it does lit from behind the viewer.
    cloth.sheenColor.set("#2c4a3a");
    return cloth;
  }
  const variants: readonly string[] = TOPS[top].variants;
  const name = variants[variant] ?? variants[0]!;
  const { draw, across, look } = (SQUARES[top] as Record<string, Drawing>)[name]!;
  const key = `${top} ${name}`;
  const square = drawn.get(key) ?? draw();
  drawn.set(key, square);
  return covered(square, size / across, look);
}
