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
    { x: -3.1, z: 17.65, turn: 15 },
    { x: -0.3, z: 14.45, turn: 50 },
    { x: 0.7, z: 18.65, turn: -25 },
    { x: 4.1, z: 16.05, turn: 70 },
    { x: 5.4, z: 19.25, turn: 5 },
    { x: 7.9, z: 15.45, turn: -40 },
  ],
  camera: { at: [1.8, 0.5, 17.05], distance: 19, side: 15 },
} satisfies Cover;
