import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { art } from "../scripts/art.ts";
import { assetPaths, assetsOf, bundles, packNames } from "../scripts/packs.ts";

test("every asset a pack names is in its assets folder, and in the server's copy (npm run fixtures)", () => {
  for (const name of packNames) {
    for (const path of assetPaths(name)) {
      const file = new URL(path, assetsOf(name));
      assert.ok(existsSync(file), `${name}: ${path}`);
      assert.deepEqual(readFileSync(new URL(`${name}/${path}`, bundles)), readFileSync(file), `${name}: copy of ${path}`);
    }
  }
});

test("the packs' art is up to date (npm run art)", () => {
  for (const [pack, files] of Object.entries(art())) {
    for (const [path, content] of Object.entries(files)) {
      const on = readFileSync(new URL(`../games/${pack}/assets/${path}`, import.meta.url));
      assert.ok(on.equals(Buffer.from(content)), `${pack}: ${path}`);
    }
  }
});
