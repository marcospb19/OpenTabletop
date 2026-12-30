import assert from "node:assert/strict";
import { test } from "node:test";
import { nameSeats, naming, renamePanel } from "./names.ts";
import type { Panel, SeatDef } from "./protocol";

const seat = (id: string, name: string): SeatDef => ({ id, name, color: "#000", side: 0 });
const seats = [seat("p1", "Player 1"), seat("p2", "Player 2"), seat("p3", "Player 3")];

test("players' names stand in for their seats'", () => {
  const named = naming(seats, { p1: "Ana", p2: "Ben" });
  assert.equal(named("Player 1's turn, then Player 2, then Player 1"), "Ana's turn, then Ben, then Ana");
  assert.equal(named("Player 3 and Player 12"), "Player 3 and Player 12", "nobody's");
});

test("a name is written as it is, whatever it is", () => {
  assert.equal(naming(seats, { p1: "Player 2", p2: "Player 1" })("Player 1 beats Player 2"), "Player 2 beats Player 1");
  assert.equal(naming(seats, { p1: "$& $1" })("Player 1 wins"), "$& $1 wins");
});

test("seats with names of their own keep them", () => {
  const chess = [seat("white", "White"), seat("black", "Black")];
  const players = { white: "Ana", black: "Ben" };
  assert.equal(naming(chess, players)("White to move"), "White to move");
  assert.deepEqual(nameSeats(chess, players), chess);
});

test("a panel is renamed however deep the text is, but not its ids", () => {
  const panel: Panel = {
    id: "Player 1",
    title: "Player 1's cards",
    place: "right",
    body: [
      { kind: "row", children: [{ kind: "button", id: "Player 1", label: "Catch Player 1", confirm: "Catch Player 1?" }] },
      { kind: "table", head: ["Player 1", 2], rows: [["Player 1", 3, { kind: "text", text: "Player 1", short: "Player 1" }]] },
    ],
  };
  assert.deepEqual(renamePanel(panel, naming(seats, { p1: "Ana" })), {
    id: "Player 1",
    title: "Ana's cards",
    place: "right",
    body: [
      { kind: "row", children: [{ kind: "button", id: "Player 1", label: "Catch Ana", confirm: "Catch Ana?" }] },
      { kind: "table", head: ["Ana", 2], rows: [["Ana", 3, { kind: "text", text: "Ana", short: "Ana" }]] },
    ],
  });
});
