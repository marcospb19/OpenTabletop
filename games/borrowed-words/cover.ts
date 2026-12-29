// A clue for BEAR, nearly done: BIG OLD / ANGRY MOUSE.

import type { Cover } from "../../sdk/testing/cover.ts";
import { harness } from "../../sdk/testing/harness.ts";
import game, { internals } from "./game.ts";

const { FIRST, WIDE, LINES, rowOf } = internals;

/** What's on the sheet: each line from the top, and how far in it starts, in tiles. */
const CLUE = [
  [1, "BIG", "OLD"],
  [1.5, "ANGRY", "MOUSE"],
] as const;

export default {
  play() {
    const h = harness(game, { seed: 46, seats: ["p1", "p2", "p3", "p4"] });
    CLUE.forEach(([start, ...words], i) => {
      words.forEach((word, n) => {
        const tile = h.table.objects({ zone: "tiles-p1" }).find((o) => o.text === word);
        if (!tile) throw new Error(`no ${word} to lay out: the words changed, so pick another seed and clue`);
        h.move("p1", tile.id, { zone: "tiles-p1", cell: { col: FIRST + (start + n) * WIDE, row: rowOf(LINES - 2 - i) } });
      });
    });
    return h;
  },
  viewer: "p1",
  camera: { at: [-24, 0, 25], distance: 62, side: 8 },
} satisfies Cover;
