// The computer against itself, with the frame half full.

import type { Cover } from "../../sdk/testing/cover.ts";
import { harness } from "../../sdk/testing/harness.ts";
import { rustGame } from "../../scripts/rust.ts";

const game = rustGame("four-in-a-row");

export default {
  play() {
    const h = harness(game, { seed: 1 });
    for (let disc = 0; disc < 20; disc++) {
      const seat = h.active[0]!;
      const move = h.bot(seat);
      if (move?.kind !== "move" || !h.move(seat, move.object, move.to).ok) throw new Error(`disc ${disc}: it has no move`);
    }
    return h;
  },
  camera: { at: [0, 13, -4], distance: 60, side: 30 },
} satisfies Cover;
