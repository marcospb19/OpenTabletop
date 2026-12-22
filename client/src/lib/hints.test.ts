import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { countAt, hintAt, inColumn, isMove, markerTurn, snapTurn, turnOf } from "./hints.ts";
import { Layout, hiddenAppearance } from "./layout.ts";
import type { Location, Manifest, Pose } from "./protocol";

const manifest = (pack: string): Manifest =>
  JSON.parse(readFileSync(new URL(`../../../crates/engine/tests/packs/${pack}.json`, import.meta.url), "utf8"));
const none = () => 0;

test("a drop lands on the nearest marker it's on, and on none past their edges", () => {
  const chess = new Layout(manifest("chess"));
  const e3: Location = { zone: "board", cell: { col: 4, row: 2 } };
  const e4: Location = { zone: "board", cell: { col: 4, row: 3 } };
  const [x3, z3] = chess.cellCentre("board", 4, 2);
  const [x4, z4] = chess.cellCentre("board", 4, 3);
  assert.deepEqual(hintAt([e3, e4], [x4 + 0.5, z4], chess, none, null), e4);
  // Between them, but nearer e3.
  assert.deepEqual(hintAt([e3, e4], [x3, z3 + (z4 - z3) * 0.4], chess, none, null), e3);
  // Far off the board.
  assert.equal(hintAt([e3, e4], [x3 + 30, z3], chess, none, null), null);
});

test("a turned loose spot is as big as what's held: a domino's marker is long", () => {
  const dominoes = new Layout(manifest("dominoes"));
  const m = manifest("dominoes");
  const tile = m.prototypes["6-6"]!.appearance;
  const spot: Location = { free: [10, 0, 0], turn: 90 };
  // 3 along the line from the end of a 6-long tile still counts...
  assert.deepEqual(hintAt([spot], [13, 0], dominoes, none, tile), spot);
  // ...but not with nothing known about what's held, when the marker is small.
  assert.equal(hintAt([{ free: [10, 0, 0] }], [13.5, 0], dominoes, none, tile), null);
});

test("what's carried turns to a marked spot the pack turns, when over it", () => {
  const dominoes = new Layout(manifest("dominoes"));
  const tile = hiddenAppearance(manifest("dominoes"));
  const shown: Location[] = [{ free: [0, 0, 0] }, { free: [10, 0, 0], turn: 90 }];
  assert.equal(snapTurn(shown, [10.5, 0.5], dominoes, tile), 90);
  assert.equal(snapTurn(shown, [0, 0], dominoes, tile), null);
  assert.equal(snapTurn(shown, [30, 0], dominoes, tile), null);
});

test("a drop on an upright grid's column goes to the cell marked in it", () => {
  const hints: Location[] = [
    { zone: "frame", cell: { col: 2, row: 0 } },
    { zone: "frame", cell: { col: 3, row: 1 } },
  ];
  assert.deepEqual(inColumn(hints, { zone: "frame", cell: { col: 3, row: 5 } }), hints[1]);
  // No marked cell there: as dropped.
  assert.deepEqual(inColumn(hints, { zone: "frame", cell: { col: 4, row: 5 } }), { zone: "frame", cell: { col: 4, row: 5 } });
});

test("counting what's at a place: a pile counts all of it, a cell only its own", () => {
  const at: Location[] = [
    { zone: "discard", index: 0 },
    { zone: "discard", index: 1 },
    { zone: "board", cell: { col: 1, row: 1 } },
    { zone: "board", cell: { col: 1, row: 1 } },
    { zone: "board", cell: { col: 2, row: 1 } },
    { free: [0, 0, 0] },
  ];
  assert.equal(countAt({ zone: "discard" }, at), 2);
  assert.equal(countAt({ zone: "board", cell: { col: 1, row: 1 } }, at), 2);
  assert.equal(countAt({ zone: "board", cell: { col: 3, row: 3 } }, at), 0);
  assert.equal(countAt({ free: [0, 0, 0] }, at), 0);
});

test("putting something back where it was, or elsewhere in its pile, isn't a move", () => {
  const eights = new Layout(manifest("crazy-eights"));
  const chess = new Layout(manifest("chess"));
  const inStock: Location = { zone: "stock", index: 3 };
  assert.equal(isMove(inStock, inStock, eights), false);
  assert.equal(isMove({ zone: "stock", index: 0 }, inStock, eights), false);
  assert.equal(isMove({ zone: "discard" }, inStock, eights), true);
  // In a hand, a new place in it is a move.
  assert.equal(isMove({ zone: "hand-p1", index: 0 }, { zone: "hand-p1", index: 4 }, eights), true);
  // On a grid, another cell is.
  assert.equal(isMove({ zone: "board", cell: { col: 4, row: 3 } }, { zone: "board", cell: { col: 4, row: 1 } }, chess), true);
  assert.equal(isMove({ zone: "board", cell: { col: 4, row: 1 } }, { zone: "board", cell: { col: 4, row: 1 } }, chess), false);
});

test("markers turn as their spot, the hand's seat, or the zone", () => {
  const eights = new Layout(manifest("crazy-eights"));
  assert.equal(markerTurn({ free: [0, 0, 0], turn: 270 }, eights), 270);
  assert.equal(markerTurn({ free: [0, 0, 0] }, eights), 0);
  assert.equal(markerTurn({ zone: "hand-p2", index: 0 }, eights), eights.seatSide("p2"));
});

test("a pose's turn, seen from above", () => {
  const about = (degrees: number): Pose => {
    const half = (-degrees * Math.PI) / 360;
    return [0, 0, 0, 0, Math.sin(half), 0, Math.cos(half)];
  };
  for (const d of [0, 45, 90, 180, 270]) assert.ok(Math.abs(turnOf(about(d)) - d) < 1e-9, `${d}`);
});

test("a wall's markers are strips that don't overlap, and it turns to the one it's over", () => {
  const m = manifest("four-walls");
  const layout = new Layout(m);
  const wall = m.prototypes["red-wall"]!.appearance;
  // The sides of the board's bottom left square.
  const above: Location = { zone: "walls-across", cell: { col: 0, row: 0 } };
  const right: Location = { zone: "walls-along", cell: { col: 6, row: 0 } };
  assert.deepEqual(layout.markerSize(above, wall), [5.6, 2.2]);
  // A piece's marker is still its square.
  assert.deepEqual(layout.markerSize({ zone: "board", cell: { col: 0, row: 0 } }, m.prototypes["red-square"]!.appearance), [5.4, 5.4]);
  const [ax, az] = layout.cellCentre("walls-across", 0, 0);
  const [rx, rz] = layout.cellCentre("walls-along", 6, 0);
  assert.equal(snapTurn([above, right], [ax, az + 0.5], layout, wall), 0);
  assert.equal(snapTurn([above, right], [rx - 0.5, rz], layout, wall), 90);
  assert.equal(snapTurn([above, right], [40, 0], layout, wall), null);
  // Pieces don't turn to the squares they're over.
  assert.equal(snapTurn([{ zone: "board", cell: { col: 0, row: 0 } }], [-18, 18], layout, m.prototypes["red-square"]!.appearance), null);
  assert.deepEqual(hintAt([above, right], [rx - 1, rz], layout, none, wall), right);
});
