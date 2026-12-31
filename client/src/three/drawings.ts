// How each top's square is drawn, in each of its variants. Both the page and the
// worker that draws away from it (see `drawer`) draw from here, so nothing here
// may bring in three.js, nor the player's choice: only its types.

import type { Top, Variant } from "../lib/tops.svelte";
import { crushedVelvet, evenVelvet, herringboneLinen, linen, navyLinen, velvet } from "./fabrics";
import { weave } from "./fibres";
import { leather, oxblood, stitched } from "./leathers";
import { blueNight, milkyWay, nebula, night } from "./night";
import type { Square } from "./square";
import { honedSlate, marble, marquina, portoro, slate, slateTiles } from "./stones";
import { herringbone, slab, walnut, widePlanks } from "./woods";

const DRAWINGS: { [T in Top]: Record<Variant<T>, () => Square> } = {
  felt: { plain: weave },
  walnut: { boards: walnut, "wide-planks": widePlanks, herringbone, slab },
  leather: { pebbled: leather, oxblood, stitched },
  linen: { "plain-weave": linen, "fine-weave": navyLinen, herringbone: herringboneLinen },
  marble: { "pale-veins": marble, "gold-veins": portoro, "white-veins": marquina },
  slate: { riven: slate, honed: honedSlate, tiles: slateTiles },
  night: { clear: night, "milky-way": milkyWay, nebula, blue: blueNight },
  velvet: { brushed: velvet, even: evenVelvet, crushed: crushedVelvet },
};

/** Draws the square a top and variant name for: "walnut wide-planks". */
export function draw(key: string): Square {
  const [top, variant] = key.split(" ") as [Top, string];
  return (DRAWINGS[top] as Record<string, () => Square>)[variant]!();
}
