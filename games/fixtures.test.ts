import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { bundle, bundles, manifestJson, manifests, packNames } from "../scripts/packs.ts";
import { replayJson, replays, scenarios } from "../scripts/replays.ts";

const read = (url: URL) => readFileSync(url, "utf8");

test("the Rust crates' copies of the packs are up to date (npm run fixtures)", () => {
  for (const name of packNames) {
    assert.equal(read(new URL(`${name}.json`, manifests)), manifestJson(name), `${name} manifest`);
    assert.equal(read(new URL(`${name}.js`, bundles)), bundle(name), `${name} bundle`);
  }
});

test("the replays are up to date (npm run fixtures)", () => {
  // Compared whole: a replay that changed means a pack or the harness did.
  for (const s of scenarios) assert.ok(read(new URL(`${s.name}.json`, replays)) === replayJson(s), `${s.name} replay`);
});
