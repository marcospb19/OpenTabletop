// The middle of a game, with White's dice thrown and nothing played yet.

import { type Cover, playAtRandom } from "../../sdk/testing/cover.ts";
import { harness } from "../../sdk/testing/harness.ts";
import game from "./game.ts";

export default {
  play: () => {
    let turns = 0;
    let last = "";
    return playAtRandom(harness(game, { seed: 5 }), 5, (h) => {
      if (h.state.turn !== last) [last, turns] = [h.state.turn, turns + 1];
      return turns >= 14 && h.state.turn === "white" && h.state.phase === "move" && h.state.dice.length === 2;
    });
  },
  camera: { at: [7, 0, 2], distance: 43, side: 22 },
} satisfies Cover;
