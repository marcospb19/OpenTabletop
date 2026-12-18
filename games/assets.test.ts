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

test("chess's pieces are zizi3d models in metres, standing on their base, each fitting a square (npm run pieces)", () => {
  for (const color of ["white", "black"]) {
    for (const kind of ["pawn", "rook", "knight", "bishop", "queen", "king"]) {
      const file = readFileSync(new URL(`chess/assets/${color}-${kind}.glb`, import.meta.url));
      assert.equal(file.readUInt32LE(0), 0x46546c67, `${color} ${kind}: a GLB`);
      const json = JSON.parse(file.subarray(20, 20 + file.readUInt32LE(12)).toString());
      // zizi3d writes its sidecar into the scene's extras: units, axes and bounds.
      const { header, bounds } = json.scenes[json.scene].extras;
      assert.equal(header.units, "metre", `${color} ${kind}: units`);
      assert.equal(header.up_axis, "+Y", `${color} ${kind}: up`);
      assert.equal(bounds.min[1], 0, `${color} ${kind}: on its base`);
      for (const axis of [0, 2]) assert.ok(bounds.max[axis] - bounds.min[axis] < 0.04, `${color} ${kind}: fits a 5 cm square`);
      assert.ok(bounds.max[1] > 0.03 && bounds.max[1] < 0.08, `${color} ${kind}: 3 to 8 cm tall`);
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
