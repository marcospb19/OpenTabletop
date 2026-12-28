import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { countAt, dropOn, hintAt, inColumn, isMove, markerTurn, snapTurn, turnOf } from "./hints.ts";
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

test("a drop anywhere on the square a piece came from puts it back, however near a marked one", () => {
  const chess = new Layout(manifest("chess"));
  const square = (col: number, row: number): Location => ({ zone: "board", cell: { col, row } });
  const from = square(4, 1);
  const hints = [square(4, 2), square(4, 3)];
  const [x, z] = chess.cellCentre("board", 4, 1);
  const [, next] = chess.cellCentre("board", 4, 2);
  const drop = (at: [number, number]) => dropOn(hints, at, from, chess.locate(...at, "white", 0), chess, none, null);
  for (const part of [0, 0.3, 0.45]) assert.deepEqual(drop([x, z + (next - z) * part]), from, `${part} of the way`);
  assert.deepEqual(drop([x, z + (next - z) * 0.55]), hints[0]);
  // Beside the marked square, a drop near it still counts as on it.
  const [side] = chess.cellCentre("board", 5, 2);
  assert.deepEqual(drop([x + (side - x) * 0.6, next]), hints[0]);
});

test("a drop on a backgammon point is on it from foot to tip, and not on the one beside it", () => {
  const layout = new Layout(manifest("backgammon"));
  const point = (col: number, row: number): Location => ({ zone: "points", cell: { col, row } });
  const hints = [point(0, 0), point(2, 0)];
  // The first is around x -24, from z 20 to 2.5; the other around x -16.
  for (const z of [19.5, 11, 3]) assert.deepEqual(hintAt(hints, [-24, z], layout, none, null), point(0, 0), `z ${z}`);
  assert.equal(hintAt(hints, [-20, 11], layout, none, null), null, "the point between them");
  assert.equal(hintAt(hints, [-24, -11], layout, none, null), null, "the one across");
});

test("a drop is where the pointer meets the board's top, not the table under it", () => {
  const chess = new Layout(manifest("chess"));
  const [x, z] = chess.cellCentre("board", 4, 1);
  const top = chess.floor(x, z);
  assert.ok(top > 0);
  // From the front and above, as players look.
  const from: [number, number, number] = [0, 40, 40];
  const [dx, dy, dz] = [x - from[0], top - from[1], z - from[2]];
  const at = chess.onFloor(from, [dx, dy, dz])!;
  assert.ok(Math.hypot(at[0] - x, at[1] - z) < 1e-9);
  // Beside the board, it's the table.
  const beside = chess.onFloor(from, [60, -40, -40])!;
  assert.deepEqual(beside, [60, 0]);
  assert.equal(chess.onFloor(from, [0, 1, 0]), null);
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
