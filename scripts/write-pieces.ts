// Builds the packs' models from their zizi3d scripts (in chess's, Ludo's, Five
// Dice's and Backgammon's art/ folders) and copies them into each pack's assets folder:
//   npm run pieces            (then npm run fixtures; `-- ludo` for one pack's)
// It needs uv and a checkout of zizi3d with its previewer built; ZIZI3D says
// where, ~/zizi3d by default. The contact sheets, to look at before keeping a
// change, are left in each pack's art/build/.

import { spawnSync } from "node:child_process";
import { copyFileSync } from "node:fs";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";

/** How far, in mm, a curve may stray: fine enough to look round up close, about 1 MB for chess's twelve. */
const TOLERANCE = "0.1";

const each = (first: readonly string[], second: readonly string[]) => first.flatMap((a) => second.map((b) => `${a}-${b}`));

/** Each pack's models, by asset name; `white-pawn` is built by `white_pawn.py`. */
const MODELS: Record<string, string[]> = {
  chess: each(["white", "black"], ["pawn", "rook", "knight", "bishop", "queen", "king"]),
  ludo: each(["red", "green", "yellow", "blue"], ["pawn", "pawn-lit"]),
  "five-dice": ["tray"],
  backgammon: ["case"],
};

const zizi3d = process.env.ZIZI3D ?? `${homedir()}/zizi3d`;
const wanted = process.argv.slice(2);
const unknown = wanted.filter((pack) => !(pack in MODELS));
if (unknown.length) {
  console.error(`no models for ${unknown.join(", ")}: only ${Object.keys(MODELS).join(", ")}`);
  process.exit(1);
}

for (const [pack, models] of Object.entries(MODELS)) {
  if (wanted.length && !wanted.includes(pack)) continue;
  const art = new URL(`../games/${pack}/art/`, import.meta.url);
  const out = new URL("build/", art);
  const assets = new URL(`../games/${pack}/assets/`, import.meta.url);
  const script = (model: string) => model.replaceAll("-", "_");
  const run = spawnSync(
    "uv",
    [
      ...["run", "--project", zizi3d, "zizi3d", "render"],
      ...models.map((m) => fileURLToPath(new URL(`${script(m)}.py`, art))),
      ...["--tolerance", TOLERANCE, "--out", fileURLToPath(out)],
    ],
    { stdio: "inherit" },
  );
  if (run.error) throw run.error;
  // zizi3d exits 1 for warnings and 2 for errors; either needs a look first.
  if (run.status !== 0) {
    console.error(`zizi3d render exited with ${run.status}: nothing copied for ${pack}`);
    process.exit(1);
  }
  for (const m of models) copyFileSync(new URL(`${script(m)}/${script(m)}.glb`, out), new URL(`${m}.glb`, assets));
  console.log(`wrote ${pack}: ${models.length} pieces; sheets in ${fileURLToPath(out)}`);
}
