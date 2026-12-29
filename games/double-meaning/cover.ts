// What a clue-giver sees, some turns in: whose each word is, under it.

import type { Cover } from "../../sdk/testing/cover.ts";
import { harness } from "../../sdk/testing/harness.ts";
import game from "./game.ts";

/** What each turn's guesses turn out to be; the last of each is where it ends. */
const TURNS = [
  ["own", "own", "plain"],
  ["own", "other"],
  ["own", "plain"],
  ["own", "own"],
] as const;

export default {
  play() {
    const h = harness(game, { seed: 5 });
    for (const guesses of TURNS) {
      const { turn } = h.state;
      h.write(`${turn}-clue`, "clue", "clue", String(guesses.length));
      for (const want of guesses) {
        const kind = want === "own" ? turn : want === "plain" ? want : turn === "red" ? "blue" : "red";
        const key = h.table.grid("key");
        const words = h.table.grid("words");
        const word = key.cells().filter((c) => key.top(c)!.proto === `key-${kind}`).map((c) => words.top(c)!).find((w) => w.state === "new")!;
        h.move(`${turn}-1`, word.id, { zone: "guess", cell: { col: 0, row: 0 } });
        h.press(`${turn}-1`, `guess:${word.text}`);
      }
      h.press(`${turn}-1`, "end");
    }
    return h;
  },
  viewer: "red-clue",
  camera: { at: [0, 0, 1], distance: 46, side: 14 },
} satisfies Cover;
