// Writes the packs' art into each pack's assets folder:
//   npm run art
// games/assets.test.ts fails while it is out of date.

import { mkdirSync, writeFileSync } from "node:fs";
import { art } from "./art.ts";

for (const [pack, files] of Object.entries(art())) {
  const folder = new URL(`../games/${pack}/assets/`, import.meta.url);
  mkdirSync(folder, { recursive: true });
  for (const [path, content] of Object.entries(files)) writeFileSync(new URL(path, folder), content);
  console.log(`wrote ${pack}: ${Object.keys(files).length} files`);
}
