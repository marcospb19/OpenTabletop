import { test } from "node:test";
import assert from "node:assert/strict";
import { harness } from "../../sdk/testing/harness.ts";
import game from "./game.ts";

/** A game with only the given pieces on the board. */
function position(pieces: [seat: "black" | "red", col: number, row: number, king?: boolean][]) {
  const h = harness(game);
  for (const p of h.table.objects({ zone: "board" })) h.table.remove(p.id);
  for (const [seat, col, row, king] of pieces)
    h.table.spawn(`${seat}-piece`, { zone: "board", cell: { col, row } }, { owner: seat, state: king ? "king" : "man" });
  return h;
}

type H = ReturnType<typeof position>;

const at = (h: H, col: number, row: number) => {
  const p = h.table.grid("board").top({ col, row });
  assert.ok(p, `no piece on ${col},${row}`);
  return p.id;
};

const go = (h: H, seat: "black" | "red", from: [number, number], to: [number, number]) =>
  h.move(seat, at(h, ...from), { zone: "board", cell: { col: to[0], row: to[1] } });

test("opening moves", () => {
  const h = harness(game);
  assert.equal(h.table.objects({ zone: "board" }).length, 24);
  assert.equal(go(h, "red", [1, 5], [0, 4]).ok, false, "red cannot move first");
  assert.equal(go(h, "black", [2, 2], [2, 3]).ok, false, "no straight moves");
  assert.equal(go(h, "black", [2, 2], [3, 3]).ok, true);
  assert.equal(h.state.turn, "red");
  assert.equal(go(h, "red", [1, 5], [1, 4]).ok, false, "light squares are refused by the engine");
  assert.deepEqual(h.log, ["Black c3–d4"]);
  assert.equal(h.status("red"), "Your move");
  assert.equal(h.status("black"), "Red to move");
});

test("the board itself can't be picked up", () => {
  const h = harness(game);
  const board = h.table.objects({ proto: "board" })[0]!;
  assert.match((h.move("black", board.id, { free: [5, 0, 5] }) as { reason: string }).reason, /can't be picked up/);
});

test("captures are compulsory", () => {
  const h = position([["black", 2, 2], ["black", 6, 2], ["red", 3, 3], ["red", 7, 7]]);
  const quiet = go(h, "black", [6, 2], [7, 3]);
  assert.equal(quiet.ok, false);
  assert.match((quiet as { reason: string }).reason, /capture/);
  assert.deepEqual(h.hints("black", at(h, 2, 2)), [{ zone: "board", cell: { col: 4, row: 4 } }]);
  assert.equal(go(h, "black", [2, 2], [4, 4]).ok, true);
  assert.equal(h.table.pile("taken-by-black").objects.length, 1);
});

test("a multi-jump keeps the turn until it ends", () => {
  const h = position([["black", 0, 0], ["red", 1, 1], ["red", 3, 3], ["red", 7, 7]]);
  assert.ok(go(h, "black", [0, 0], [2, 2]).ok);
  assert.equal(h.state.turn, "black");
  assert.equal(h.status("black"), "Keep jumping");
  assert.ok(go(h, "black", [2, 2], [4, 4]).ok);
  assert.equal(h.state.turn, "red");
  assert.equal(h.state.jumping, null);
});

test("being crowned ends the turn, even with a jump available", () => {
  // As a king on d8, the piece could jump e7 next; crowning stops it.
  const h = position([["black", 1, 5], ["red", 2, 6], ["red", 4, 6], ["red", 0, 6]]);
  assert.ok(go(h, "black", [1, 5], [3, 7]).ok);
  assert.equal(h.table.grid("board").top({ col: 3, row: 7 })?.state, "king");
  assert.equal(h.state.turn, "red");
});

test("a player with no legal move loses", () => {
  // Black on a1 is boxed in by b2 and c3.
  const h = position([["black", 0, 0], ["red", 1, 1], ["red", 2, 2], ["red", 7, 7]]);
  h.edit((s) => (s.turn = "red"));
  assert.ok(go(h, "red", [7, 7], [6, 6]).ok);
  assert.deepEqual(h.result?.winners, ["red"]);
  assert.equal(h.status("black"), "Red wins");
  assert.equal(go(h, "red", [6, 6], [5, 5]).ok, false, "nothing moves after the end");
});
