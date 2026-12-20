import { test } from "node:test";
import assert from "node:assert/strict";
import { harness } from "../../sdk/testing/harness.ts";
import game from "./game.ts";

const fresh = () => harness(game);
type H = ReturnType<typeof fresh>;
type Seat = "red" | "yellow";

const spare = (h: H, seat: Seat) => {
  const d = h.table.objects({ zone: `${seat}-discs` })[0];
  assert.ok(d, `${seat} has no discs left`);
  return d.id;
};

/** Drops one of `seat`'s discs onto a hole of column `col` (row 5, the top, unless told). */
const drop = (h: H, seat: Seat, col: number, row = 5) => h.move(seat, spare(h, seat), { zone: "frame", cell: { col, row } });

const reason = (r: ReturnType<H["move"]>) => (r as { reason: string }).reason;
const who = (h: H, col: number, row: number) => h.table.grid("frame").top({ col, row })?.owner ?? null;

/** Plays columns in turn, red first, checking each drop is accepted. */
function play(h: H, cols: number[]) {
  for (const col of cols) assert.ok(drop(h, h.state.turn, col).ok, `column ${col}`);
}

test("each player has 21 discs, and red goes first", () => {
  const h = harness(game);
  assert.equal(h.table.objects({ zone: "red-discs" }).length, 21);
  assert.equal(h.table.objects({ zone: "yellow-discs" }).length, 21);
  assert.equal(reason(drop(h, "yellow", 3)), "It isn't your turn.");
  assert.equal(h.status("red"), "Your move");
  assert.equal(h.status("yellow"), "Red to move");
});

test("a disc falls to the bottom of its column", () => {
  const h = harness(game);
  assert.ok(drop(h, "red", 3).ok);
  assert.equal(who(h, 3, 0), "red");
  assert.equal(who(h, 3, 5), null);
  assert.ok(drop(h, "yellow", 3, 2).ok);
  assert.equal(who(h, 3, 1), "yellow");
  assert.deepEqual(h.log, ["Red drops a disc in column 4", "Yellow drops a disc in column 4"]);
});

test("hints show where a disc would land in each column", () => {
  const h = harness(game);
  play(h, [0, 0, 0, 0, 0, 0, 2]);
  const cells = h.hints("yellow", spare(h, "yellow")).map((l) => ("cell" in l ? [l.cell.col, l.cell.row] : null));
  assert.deepEqual(cells, [[1, 0], [2, 1], [3, 0], [4, 0], [5, 0], [6, 0]]);
  assert.deepEqual(h.hints("red", spare(h, "red")), [], "not red's turn");
});

test("a full column, a disc on the frame, and a disc off the frame are refused", () => {
  const h = harness(game);
  play(h, [0, 0, 0, 0, 0, 0]);
  assert.equal(reason(drop(h, "red", 0)), "That column is full.");
  const theirs = h.table.grid("frame").top({ col: 0, row: 1 })!;
  assert.equal(reason(h.move("red", theirs.id, { zone: "frame", cell: { col: 4, row: 0 } })), "That isn't one of your discs.");
  const mine = h.table.grid("frame").top({ col: 0, row: 0 })!;
  assert.equal(reason(h.move("red", mine.id, { zone: "frame", cell: { col: 4, row: 0 } })), "A disc stays where it fell.");
  assert.equal(reason(h.move("red", spare(h, "red"), { free: [0, 0, 25] })), "Drop it into one of the frame's columns.");
  assert.equal(h.state.turn, "red");
});

test("four across wins, and the line lights up", () => {
  const h = harness(game);
  play(h, [0, 0, 1, 1, 2, 2]);
  assert.equal(h.result?.winners, undefined, "not over yet");
  play(h, [3]);
  assert.deepEqual(h.result?.winners, ["red"]);
  assert.equal(h.result?.reason, "Red connects four.");
  assert.equal(h.status("yellow"), "Red wins");
  const lit = h.table.objects({ zone: "frame" }).filter((d) => d.state === "won");
  assert.equal(lit.length, 4);
  assert.ok(lit.every((d) => d.owner === "red" && h.table.grid("frame").cellOf(d.location)!.row === 0));
  assert.equal(drop(h, "yellow", 4).ok, false, "nothing moves after the end");
});

test("four up and four diagonally win", () => {
  const up = harness(game);
  play(up, [4, 5, 4, 5, 4, 5, 4]);
  assert.deepEqual(up.result?.winners, ["red"]);

  // Red builds the rising diagonal 0,0 1,1 2,2 3,3; yellow gets three of 1,0 2,1 3,2.
  const rising = [0, 1, 1, 2, 3, 2, 2, 3, 6, 3];
  const diag = harness(game);
  play(diag, rising);
  assert.equal(diag.result?.winners, undefined, "not over yet");
  play(diag, [3]);
  assert.deepEqual(diag.result?.winners, ["red"]);

  // The same, mirrored: the falling diagonal 6,0 5,1 4,2 3,3.
  const falling = harness(game);
  play(falling, [...rising, 3].map((c) => 6 - c));
  assert.deepEqual(falling.result?.winners, ["red"]);
});

test("a full frame with no line is a draw", () => {
  const h = harness(game);
  // Columns filled in pairs, shifted so no four ever line up.
  const order = [0, 1, 0, 1, 0, 1, 1, 0, 1, 0, 1, 0, 2, 3, 2, 3, 2, 3, 3, 2, 3, 2, 3, 2, 4, 5, 4, 5, 4, 5, 5, 4, 5, 4, 5, 4, 6, 6, 6, 6, 6, 6];
  play(h, order);
  assert.deepEqual(h.result?.winners, []);
  assert.equal(h.result?.reason, "The frame is full.");
  assert.equal(h.status("red"), "Draw");
});

test("the rules panel gives the credit", () => {
  const h = harness(game);
  assert.equal(game.manifest.about, "Plays like Connect Four, a game by Howard Wexler and Ned Strongin.");
  assert.match(JSON.stringify(h.ui("red")), /Howard Wexler/);
});
