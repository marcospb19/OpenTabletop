// Builds chess's twelve pieces from their zizi3d scripts (games/chess/art/)
// and copies the models into games/chess/assets/:
//   npm run pieces            (then npm run fixtures)
// It needs uv and a checkout of zizi3d with its previewer built; ZIZI3D says
// where, ~/zizi3d by default. The contact sheets, to look at before keeping a
// change, are left in games/chess/art/build/.

import { spawnSync } from "node:child_process";
import { copyFileSync } from "node:fs";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";

/** How far, in mm, a curve may stray: fine enough to look round up close, about 1 MB for the twelve. */
const TOLERANCE = "0.1";
const COLORS = ["white", "black"] as const;
const KINDS = ["pawn", "rook", "knight", "bishop", "queen", "king"] as const;

const zizi3d = process.env.ZIZI3D ?? `${homedir()}/zizi3d`;
const art = new URL("../games/chess/art/", import.meta.url);
const out = new URL("build/", art);
const assets = new URL("../games/chess/assets/", import.meta.url);

const scripts = COLORS.flatMap((c) => KINDS.map((k) => fileURLToPath(new URL(`${c}_${k}.py`, art))));
const run = spawnSync(
  "uv",
  ["run", "--project", zizi3d, "zizi3d", "render", ...scripts, "--tolerance", TOLERANCE, "--out", fileURLToPath(out)],
  { stdio: "inherit" },
);
if (run.error) throw run.error;
// zizi3d exits 1 for warnings and 2 for errors; either needs a look first.
if (run.status !== 0) {
  console.error(`zizi3d render exited with ${run.status}: nothing copied`);
  process.exit(1);
}
for (const c of COLORS) {
  for (const k of KINDS) copyFileSync(new URL(`${c}_${k}/${c}_${k}.glb`, out), new URL(`${c}-${k}.glb`, assets));
}
console.log(`wrote chess: ${COLORS.length * KINDS.length} pieces; sheets in ${fileURLToPath(out)}`);
