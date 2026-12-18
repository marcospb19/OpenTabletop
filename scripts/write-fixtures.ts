// Writes what the Rust crates' tests read from the packs:
//   npm run fixtures
// games/fixtures.test.ts fails while they are out of date.

import { writeFileSync } from "node:fs";
import { bundle, bundles, manifestJson, manifests, packNames } from "./packs.ts";
import { replayJson, replays, scenarios } from "./replays.ts";

for (const name of packNames) {
  writeFileSync(new URL(`${name}.json`, manifests), manifestJson(name));
  writeFileSync(new URL(`${name}.js`, bundles), bundle(name));
  console.log(`wrote ${name}: manifest and bundle`);
}
for (const s of scenarios) {
  writeFileSync(new URL(`${s.name}.json`, replays), replayJson(s));
  console.log(`wrote replay ${s.name}`);
}
