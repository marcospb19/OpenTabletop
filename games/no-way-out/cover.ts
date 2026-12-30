// The den, and what's been dug and closed around it.

import { type Cover, playAtRandom } from "../../sdk/testing/cover.ts";
import { harness } from "../../sdk/testing/harness.ts";
import game from "./game.ts";

/** A game with many lanterns in little room. */
const SEED = 60;

export default {
  play: () => playAtRandom(harness(game, { seats: ["p1", "p2"], seed: SEED }), SEED, (h) => h.table.objects().length >= 19 && !h.state.trial),
  camera: { at: [-1, 0, -2], distance: 40, side: 12 },
} satisfies Cover;
