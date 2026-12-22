import assert from "node:assert/strict";
import { test } from "node:test";
import type { Location } from "./protocol.ts";
import { renames } from "./renames.ts";

const hidden = (id: string, location: Location) => ({ id, proto: null, location });
const shown = (id: string, location: Location) => ({ id, proto: `face-${id}`, location });
const theirs = (id: string) => hidden(id, { zone: "hand-p1" });
const stock = (id: string, index: number) => hidden(id, { zone: "stock", index });
const cell = (col: number): Location => ({ zone: "board", cell: { col, row: 0 } });

test("an opponent draws: their hand carries on, and the new card comes from the stock", () => {
  const before = [stock("s", 0), stock("top", 1), ...["a", "b", "c"].map(theirs)];
  const now = [stock("s", 0), ...["w", "x", "y", "z"].map(theirs)];
  assert.deepEqual([...renames(before, now)], [["w", "a"], ["x", "b"], ["y", "c"], ["z", "top"]]);
});

test("a card played face up goes back into a hidden hand", () => {
  const before = [shown("bid", { zone: "bid-p1", index: 0 }), theirs("a")];
  const now = [theirs("x"), theirs("y")];
  assert.deepEqual([...renames(before, now)], [["x", "a"], ["y", "bid"]]);
});

test("cards turned down together each stay where they are", () => {
  const before = [0, 1, 2].map((c) => shown(`up${c}`, cell(c)));
  // The server lists them by id, which says nothing about where they are.
  const now = [2, 0, 1].map((c) => hidden(`down${c}`, cell(c)));
  assert.deepEqual([...renames(before, now)], [["down2", "up2"], ["down0", "up0"], ["down1", "up1"]]);
});

test("so does a loose card", () => {
  const free: Location = { free: [3, 0, 4] };
  assert.deepEqual([...renames([shown("up", free)], [hidden("down", free)])], [["down", "up"]]);
});

test("a discard pile shuffled back into the stock flies there", () => {
  const before = [0, 1].map((i) => shown(`d${i}`, { zone: "discard", index: i }));
  const now = [0, 1].map((i) => stock(`s${i}`, i));
  assert.deepEqual([...renames(before, now)], [["s0", "d0"], ["s1", "d1"]]);
});

test("with two places it could have come from, a card comes from neither", () => {
  // Drawn from the stock while the discards were shuffled into it: no telling.
  const before = [stock("s", 0), shown("d", { zone: "discard", index: 0 })];
  assert.equal(renames(before, [theirs("x")]).size, 0);
});

test("a piece taken off isn't the one that appears elsewhere", () => {
  const before = [shown("pawn", cell(0))];
  const now = [shown("queen", { zone: "taken", index: 0 })];
  assert.equal(renames(before, now).size, 0);
});

test("an id still in use isn't taken over, wherever it comes in the list", () => {
  const before = [stock("a", 0), stock("b", 1)];
  const now = [stock("new", 1), stock("b", 0)];
  assert.deepEqual([...renames(before, now)], [["new", "a"]]);
});

test("nothing to do when every id is kept, or none were there", () => {
  const same = [stock("a", 0), theirs("b")];
  assert.equal(renames(same, same).size, 0);
  assert.equal(renames([], same).size, 0);
});
