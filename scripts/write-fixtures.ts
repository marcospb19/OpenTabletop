// Writes what the Rust crates' tests read from the packs, and what a server on this
// computer serves:
//   npm run fixtures
// games/fixtures.test.ts fails while they are out of date.

import { copyFileSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { assetPaths, assetsOf, bundle, bundles, manifestJson, manifests, onlyInRust, packNames } from "./packs.ts";
import { replayJson, replays, scenarios } from "./replays.ts";
import { compiled } from "./rust.ts";

for (const name of packNames) {
  writeFileSync(new URL(`${name}.json`, manifests), manifestJson(name));
  // Git leaves out the compiled ones, which differ from one computer to another.
  if (onlyInRust(name)) writeFileSync(new URL(`${name}.wasm`, bundles), compiled(name));
  else writeFileSync(new URL(`${name}.js`, bundles), bundle(name));
  // The pack's root, as the server finds it: a folder named like the bundle.
  const root = new URL(`${name}/`, bundles);
  rmSync(root, { recursive: true, force: true });
  const paths = assetPaths(name);
  for (const path of paths) {
    mkdirSync(new URL(".", new URL(path, root)), { recursive: true });
    copyFileSync(new URL(path, assetsOf(name)), new URL(path, root));
  }
  console.log(`wrote ${name}: manifest, pack and ${paths.length} assets`);
}
for (const s of scenarios) {
  writeFileSync(new URL(`${s.name}.json`, replays), replayJson(s));
  console.log(`wrote replay ${s.name}`);
}
