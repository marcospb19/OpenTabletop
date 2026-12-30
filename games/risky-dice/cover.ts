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
    { x: -4.9, z: 21, turn: 15 },
    { x: -2.1, z: 17.8, turn: 50 },
    { x: -1.1, z: 22, turn: -25 },
    { x: 2.3, z: 19.4, turn: 70 },
    { x: 3.6, z: 22.6, turn: 5 },
    { x: 6.1, z: 18.8, turn: -40 },
  ],
  camera: { at: [0.5, 0.5, 20.4], distance: 19, side: 15 },
} satisfies Cover;
