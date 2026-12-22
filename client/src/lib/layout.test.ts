import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { Layout, toward } from "./layout.ts";
import type { ClientObject, Location, Manifest } from "./protocol";

const manifest = (pack: string): Manifest =>
  JSON.parse(readFileSync(new URL(`../../../crates/engine/tests/packs/${pack}.json`, import.meta.url), "utf8"));

const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} isn't ${b}`);

test("seats sit clockwise from the +Z edge", () => {
  const [x0, z0] = toward(0);
  near(x0, 0);
  near(z0, 1);
  const [x90, z90] = toward(90);
  near(x90, -1);
  near(z90, 0);
  const [x270] = toward(270);
  near(x270, 1);
});

test("a chess board: white's pieces are on the +Z side, the a-file on white's left", () => {
  const layout = new Layout(manifest("chess"));
  const [x, z] = layout.cellCentre("board", 0, 0);
  near(x, -17.5);
  near(z, 17.5);
  // The board is 1.5 thick, so pieces stand on it.
  near(layout.floor(x, z), 1.5);
  near(layout.floor(40, 40), 0);
});

test("pieces stand on the board, in their cells, and the board on the table", () => {
  const m = manifest("chess");
  const layout = new Layout(m);
  const piece = (id: string, proto: string, location: Location): ClientObject => ({
    id,
    proto,
    owner: null,
    state: null,
    faceUp: true,
    value: null,
    location,
  });
  const spots = layout.place(
    [
      piece("b", "board", { free: [0, 0, 0] }),
      piece("k", "white-king", { zone: "board", cell: { col: 4, row: 0 } }),
      piece("q", "black-queen", { zone: "board", cell: { col: 3, row: 7 } }),
    ],
    "white",
  );
  near(spots.get("b")!.y, 0);
  const king = spots.get("k")!;
  near(king.x, 2.5);
  near(king.z, 17.5);
  near(king.y, 1.5 + 2.5);
  const queen = spots.get("q")!;
  near(queen.x, -2.5);
  near(queen.z, -17.5);
});

test("a drop anywhere along a backgammon point is that point", () => {
  const layout = new Layout(manifest("backgammon"));
  for (const [z, row] of [[1, 0], [8, 0], [14, 0], [-1, 1], [-8, 1], [-14, 1]] as const) {
    assert.deepEqual(layout.locate(-24, z, "white", 0), { zone: "points", cell: { col: 0, row } }, `z ${z}`);
  }
  assert.ok(!("cell" in layout.locate(-24, 16, "white", 0)));
});

test("every grid cell, pile and area is found again where it is drawn", () => {
  for (const pack of ["chess", "checkers", "backgammon", "crazy-eights", "five-dice", "goofspiel"]) {
    const m = manifest(pack);
    const layout = new Layout(m);
    for (const [id, zone] of Object.entries(m.zones)) {
      if (zone.kind === "grid") {
        for (let col = 0; col < zone.cols; col++) {
          for (let row = 0; row < zone.rows; row++) {
            if (zone.mask?.[row]?.[col] === ".") continue;
            const [x, z] = layout.cellCentre(id, col, row);
            assert.deepEqual(layout.locate(x, z, null, 0), { zone: id, cell: { col, row } }, `${pack} ${id}`);
          }
        }
      } else if (zone.kind !== "hand") {
        const at = layout.anchor({ zone: id })!;
        const found = layout.locate(at[0], at[2], null, 0);
        // Where a zone lies on a grid (backgammon's dice, on the points), the grid wins.
        if ("cell" in found) continue;
        assert.deepEqual(found, { zone: id }, `${pack} ${id}`);
      }
    }
  }
});

test("goofspiel's piles are in front of their seats, and don't overlap", () => {
  const m = manifest("goofspiel");
  const layout = new Layout(m);
  const [x, , z] = layout.anchor({ zone: "bid-p3" })!;
  near(x, -20);
  near(z, 0);
  // Far apart enough for a card, whichever way it lies.
  const piles = Object.entries(m.zones).filter(([, zone]) => zone.kind === "pile");
  for (const [a] of piles) {
    for (const [b] of piles) {
      if (a >= b) continue;
      const pa = layout.anchor({ zone: a })!;
      const pb = layout.anchor({ zone: b })!;
      assert.ok(Math.hypot(pa[0] - pb[0], pa[2] - pb[2]) >= 6.3, `${a} and ${b}`);
    }
  }
});

test("a hand lies along its owner's edge; its owner can drop into it by position", () => {
  const m = manifest("crazy-eights");
  const layout = new Layout(m);
  const card = (id: string, location: Location): ClientObject => ({
    id,
    proto: "AS",
    owner: "p1",
    state: null,
    faceUp: true,
    value: null,
    location,
  });
  const hand = [0, 1, 2, 3, 4].map((i) => card(`v${i}`, { zone: "hand-p1", index: i }));
  const spots = layout.place(hand, "p1");
  const xs = hand.map((o) => spots.get(o.id)!.x);
  assert.deepEqual([...xs].sort((a, b) => a - b), xs, "left to right, in order");
  for (const o of hand) assert.ok(spots.get(o.id)!.z > layout.reach, "beyond the table's contents");
  const third = spots.get("v2")!;
  assert.deepEqual(layout.locate(third.x, third.z, "p1", 5), { zone: "hand-p1", index: 2 });
  // Not someone else's hand.
  assert.notEqual(layout.locate(third.x, third.z, "p2", 5).hasOwnProperty("index"), true);
  // p2 sits at the -Z edge.
  const theirs = layout.place([card("w", { zone: "hand-p2" })], "p1");
  assert.ok(theirs.get("w")!.z < -layout.reach);
});

test("objects in an area stay inside it", () => {
  const m = manifest("five-dice");
  const layout = new Layout(m);
  const die = m.prototypes.die!.appearance;
  for (let i = 0; i < 5; i++) {
    const [x, , z] = layout.areaSpot("kept", i, die, 5);
    assert.ok(Math.abs(x) <= 15 && Math.abs(z - 22) <= 3, `${i}: ${x}, ${z}`);
  }
  // Two dice sit either side of the middle.
  const [a] = layout.areaSpot("kept", 0, die, 2);
  const [b] = layout.areaSpot("kept", 1, die, 2);
  near(a + b, 0);
  assert.ok(b > a);
});

test("a backgammon point lines its checkers up away from the middle", () => {
  const m = manifest("backgammon");
  const layout = new Layout(m);
  const checker = m.prototypes["white-checker"]!.appearance;
  const near0 = layout.stackSpot("points", 0, 0, 0, checker);
  const far0 = layout.stackSpot("points", 0, 0, 3, checker);
  assert.ok(far0[2] > near0[2], "row 0 runs toward +Z");
  const near1 = layout.stackSpot("points", 0, 1, 0, checker);
  const far1 = layout.stackSpot("points", 0, 1, 3, checker);
  assert.ok(far1[2] < near1[2], "row 1 runs toward -Z");
  assert.ok(Math.abs(far0[2]) + 1.7 < 15, "on the board");
});

test("a drop near an area snaps into it, and one away from everything lies loose", () => {
  const layout = new Layout(manifest("five-dice"));
  // The kept area runs from x -15 to 15 and z 19 to 25.
  assert.deepEqual(layout.locate(16.5, 22, null, 0), { zone: "kept" });
  assert.deepEqual(layout.locate(0, 26.5, null, 0), { zone: "kept" });
  assert.deepEqual(layout.locate(40, 40, null, 0), { free: [40, 0, 40] });
  // Between two areas (the tray ends at z 15), the nearer wins.
  assert.deepEqual(layout.locate(0, 18, null, 0), { zone: "kept" });
  assert.deepEqual(layout.locate(0, 16, null, 0), { zone: "tray" });
  assert.deepEqual(layout.locate(0, 14, null, 0), { zone: "tray" });
});

test("a hex grid: rows interleave, every centre finds its own cell, and stacks rise straight up", () => {
  const layout = new Layout(manifest("hexbugs"));
  const [x0, z0] = layout.cellCentre("board", 7, 6);
  // A quarter of a cell left of the middle: odd rows sit half a cell right.
  near(x0, -1.05);
  near(z0, 0);
  // The next row is half a cell over and √3/2 of a cell away.
  const [x1, z1] = layout.cellCentre("board", 7, 7);
  near(x1 - x0, 2.1);
  near(z0 - z1, 4.2 * (Math.sqrt(3) / 2));
  for (const [col, row] of [[0, 0], [7, 6], [7, 7], [14, 12], [3, 9]] as const) {
    const [x, z] = layout.cellCentre("board", col, row);
    for (const [dx, dz] of [[0, 0], [1.6, 0], [-1, 1.4], [0, -2.2]] as const) {
      assert.deepEqual(layout.locate(x + dx, z + dz, "white", 0), { zone: "board", cell: { col, row } }, `${col},${row} +${dx},${dz}`);
    }
  }
  // Between the board's edge and the next cell out is nowhere.
  const [xe, ze] = layout.cellCentre("board", 0, 6);
  assert.ok(!("cell" in layout.locate(xe - 3, ze, "white", 0)));
  const tile = layout.manifest.prototypes["white-beetle"]!.appearance;
  const [, y0] = layout.stackSpot("board", 7, 6, 0, tile);
  const [sx, y1, sz] = layout.stackSpot("board", 7, 6, 1, tile);
  near(y1 - y0, 1.1);
  near(sx, x0);
  near(sz, z0);
});

test("an upright grid: discs stand in the wall, and a ray from in front finds their column", () => {
  const m = manifest("four-in-a-row");
  const layout = new Layout(m);
  const disc = (id: string, location: Location): ClientObject => ({
    id,
    proto: "red-disc",
    owner: "red",
    state: "disc",
    faceUp: true,
    value: null,
    location,
  });
  // The frame is 7 × 6 cells of 5 cm, standing at z = -4, its holes from 2 cm up.
  const spot = layout.place([disc("a", { zone: "frame", cell: { col: 3, row: 0 } }), disc("b", { zone: "frame", cell: { col: 0, row: 5 } })], "red");
  const a = spot.get("a")!;
  near(a.x, 0);
  near(a.z, -4);
  near(a.y, 2 + 2.5);
  near(a.tilt, Math.PI / 2);
  const b = spot.get("b")!;
  near(b.x, -15);
  near(b.y, 2 + 5.5 * 5);
  assert.deepEqual(layout.anchor({ zone: "frame", cell: { col: 3, row: 0 } }), [0, 4.5, -4]);
  assert.equal(layout.wallHeight, 32);
  // Discs fall in from just above their column, clear of the frame's 34 cm.
  assert.deepEqual(layout.mouth("frame", 3), [0, 37, -4]);
  assert.equal(layout.mouth("red-discs", 0), null);
  assert.equal(layout.mouthHeight, 37);

  // Level rays, from the players' side, straight at the frame.
  const ray = (x: number, y: number, dz = -1) => layout.onWall([x, y, 30], [0, 0, dz]);
  assert.deepEqual(ray(0, 4.5)?.location, { zone: "frame", cell: { col: 3, row: 0 } });
  assert.deepEqual(ray(-16, 20)?.location, { zone: "frame", cell: { col: 0, row: 3 } });
  const held = ray(7, 10)!;
  assert.deepEqual(held.location, { zone: "frame", cell: { col: 4, row: 1 } });
  near(held.point[2], -2);
  // Above the frame is the top of a column; too far above, beside it or from behind, nothing.
  assert.deepEqual(ray(0, 38)?.location, { zone: "frame", cell: { col: 3, row: 5 } });
  assert.equal(ray(0, 50), null);
  assert.equal(ray(20, 10), null);
  assert.equal(layout.onWall([0, 10, -30], [0, 0, 1]), null);
  // On the table, the frame's cells are never found: drops on it come from in front.
  assert.ok(!("cell" in layout.locate(0, -4, "red", 0)));
});

test("a wall stands on the board between two squares, turned as its grid is", () => {
  const m = manifest("four-walls");
  const layout = new Layout(m);
  const wall = (id: string, location: Location): ClientObject => ({ id, proto: "red-wall", owner: "red", state: null, faceUp: true, value: null, location });
  const spots = layout.place(
    [
      // Between A1 and B1 on the board's own rows: columns 0 and 1 of row 6.
      wall("along", { zone: "walls-along", cell: { col: 0, row: 0 } }),
      wall("across", { zone: "walls-across", cell: { col: 0, row: 0 } }),
      wall("spare", { zone: "red-tray" }),
      { ...wall("piece", { zone: "board", cell: { col: 0, row: 0 } }), proto: "red-square" },
    ],
    "red",
  );
  const mid = (a: [number, number], b: [number, number]) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] as const;
  const [ax, az] = mid(layout.cellCentre("board", 0, 6), layout.cellCentre("board", 1, 6));
  near(spots.get("along")!.x, ax);
  near(spots.get("along")!.z, az);
  near(Math.abs(spots.get("along")!.yaw), Math.PI / 2);
  const [cx, cz] = mid(layout.cellCentre("board", 0, 0), layout.cellCentre("board", 0, 1));
  near(spots.get("across")!.x, cx);
  near(spots.get("across")!.z, cz);
  near(spots.get("across")!.yaw, 0);
  // Boards are drawn from their underside: on the board, and on the table.
  near(spots.get("across")!.y, 1);
  near(spots.get("piece")!.y, 1);
  near(spots.get("spare")!.y, 0);
});
