// Writes what the Rust crates' tests read from the packs:
//   npm run fixtures
// games/fixtures.test.ts fails while they are out of date.

import { copyFileSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { assetPaths, assetsOf, bundle, bundles, manifestJson, manifests, packNames } from "./packs.ts";
import { replayJson, replays, scenarios } from "./replays.ts";

for (const name of packNames) {
  writeFileSync(new URL(`${name}.json`, manifests), manifestJson(name));
  writeFileSync(new URL(`${name}.js`, bundles), bundle(name));
  // The pack's root, as the server finds it: a folder named like the bundle.
  const root = new URL(`${name}/`, bundles);
  rmSync(root, { recursive: true, force: true });
  const paths = assetPaths(name);
  for (const path of paths) {
    mkdirSync(new URL(".", new URL(path, root)), { recursive: true });
    copyFileSync(new URL(path, assetsOf(name)), new URL(path, root));
  }
  console.log(`wrote ${name}: manifest, bundle and ${paths.length} assets`);
}
for (const s of scenarios) {
  writeFileSync(new URL(`${s.name}.json`, replays), replayJson(s));
  console.log(`wrote replay ${s.name}`);
}
