import { test } from "node:test";
import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";
import { readFileSync } from "node:fs";
import { type PackName, onlyInRust, packs } from "../scripts/packs.ts";
import { replayJson, replays, scenarios } from "../scripts/replays.ts";
import { rustGame, rustNames } from "../scripts/rust.ts";

/** Rust leaves out that a button isn't disabled. */
const parsed = (json: string) => JSON.parse(json, (key, value) => (key === "disabled" && value === false ? undefined : value));

// Once a game is only in Rust, fixtures.test.ts has it like any other.
for (const name of rustNames.filter((name) => !onlyInRust(name as PackName))) {
  test(`${name} in Rust has the same manifest and plays the same replays`, () => {
    const game = rustGame(name);
    // Without what's undefined, which JSON has no word for.
    assert.deepEqual(game.manifest, JSON.parse(JSON.stringify(packs[name as PackName].manifest)));
    for (const s of scenarios.filter((s) => s.pack === name)) {
      const [now, was] = [replayJson(s, game), readFileSync(new URL(`${s.name}.json`, replays), "utf8")].map(parsed);
      assert.ok(isDeepStrictEqual(now, was), `${s.name} replay`);
    }
  });
}
