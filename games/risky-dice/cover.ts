// A first throw of six, with three 1s and a 5 in it.

import type { Cover } from "../../sdk/testing/cover.ts";
import { harness } from "../../sdk/testing/harness.ts";
import game from "./game.ts";

export default {
  play() {
    const h = harness(game, { seats: ["p1", "p2"] });
    h.rig(1, 5, 1, 3, 1, 6);
    if (!h.press("p1", "roll").ok) throw new Error("the dice weren't thrown");
    return h;
  },
  dice: [
    { x: -5.2, z: -3.2, turn: 15 },
    { x: -2.2, z: -6.4, turn: 50 },
    { x: -1.2, z: -2.2, turn: -25 },
    { x: 2.4, z: -4.8, turn: 70 },
    { x: 3.8, z: -1.6, turn: 5 },
    { x: 6.4, z: -5.4, turn: -40 },
  ],
  camera: { at: [0.5, 0.5, -3.8], distance: 19, side: 15 },
} satisfies Cover;
