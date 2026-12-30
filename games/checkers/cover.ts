// Late in the game: a few pieces taken, and the first king.

import { type Cover, playAtRandom } from "../../sdk/testing/cover.ts";
import { harness } from "../../sdk/testing/harness.ts";
import { rustGame } from "../../scripts/rust.ts";

const game = rustGame("checkers");

export default {
  play: () => playAtRandom(harness(game), 1, (h) => h.table.objects({ zone: "board" }).some((p) => p.state === "king")),
  camera: { at: [0, 1, 0], distance: 38, side: 25 },
} satisfies Cover;
