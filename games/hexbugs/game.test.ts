import { test } from "node:test";
import assert from "node:assert/strict";
import { hexNeighbours, type Cell, type Location } from "../../sdk/src/index.ts";
import { harness } from "../../sdk/testing/harness.ts";
import game from "./game.ts";

type Seat = "white" | "black";
type Bug = "queen" | "beetle" | "spider" | "grasshopper" | "ant";

// Positions are written in axial steps from the middle cell (col 7, row 6):
// [1, 0] is the cell to its right, [0, 1] the one below and to the right, [-1, 1]
// below and to the left.
const MIDDLE = { q: 4, r: 6 };
const cell = (q: number, r: number): Cell => {
  const R = MIDDLE.r + r;
  return { col: MIDDLE.q + q + (R - (R & 1)) / 2, row: R };
};
const onBoard = (q: number, r: number) => ({ zone: "board" as const, cell: cell(q, r) });

/** A game with these bugs already in (taken from their owners' bugs), white to move. */
function position(bugs: [seat: Seat, bug: Bug, q: number, r: number][]) {
  const h = harness(game);
  for (const [seat, bug, q, r] of bugs) {
    const spare = h.table.pile(`${seat}-bugs`).objects.find((o) => o.proto === `${seat}-${bug}`);
    assert.ok(spare, `${seat} has no ${bug} left`);
    h.table.move(spare.id, onBoard(q, r));
  }
  // Late enough in the game that the queens' deadline has passed.
  h.edit((s) => (s.turns = { white: 4, black: 4 }));
  return h;
}

type H = ReturnType<typeof position>;

const top = (h: H, q: number, r: number) => {
  const t = h.table.grid("board").top(cell(q, r));
  assert.ok(t, `nothing at ${q},${r}`);
  return t.id;
};
const spare = (h: H, seat: Seat, bug: Bug) => h.table.pile(`${seat}-bugs`).objects.find((o) => o.proto === `${seat}-${bug}`)!.id;
const cells = (locations: Location[]) =>
  locations.map((l) => ("cell" in l ? `${l.cell.col},${l.cell.row}` : "?")).sort();
const expect = (...at: [number, number][]) => at.map(([q, r]) => `${cell(q, r).col},${cell(q, r).row}`).sort();
const reason = (v: { ok: boolean }) => (v as { reason?: string }).reason ?? "";

test("hex neighbours, as the SDK gives them, are one axial step away", () => {
  const steps: [number, number][] = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];
  for (const [q, r] of [[0, 0], [0, 1], [2, -3]] as const) {
    assert.deepEqual(hexNeighbours(cell(q, r)), steps.map(([dq, dr]) => cell(q + dq, r + dr)));
  }
});

test("the opening: the middle, then next to it, then only touching your own", () => {
  const h = harness(game);
  assert.equal(h.table.pile("white-bugs").objects.length, 11);
  assert.deepEqual(cells(h.hints("white", spare(h, "white", "spider"))), expect([0, 0]));
  assert.equal(h.move("white", spare(h, "white", "spider"), onBoard(1, 0)).ok, false);
  assert.ok(h.move("white", spare(h, "white", "spider"), onBoard(0, 0)).ok);
  assert.equal(h.state.turn, "black");

  assert.deepEqual(cells(h.hints("black", spare(h, "black", "ant"))), expect([1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]));
  assert.ok(h.move("black", spare(h, "black", "ant"), onBoard(1, 0)).ok);

  // White's next bug may touch white's spider only.
  assert.deepEqual(cells(h.hints("white", spare(h, "white", "queen"))), expect([-1, 0], [0, -1], [-1, 1]));
  const touching = h.move("white", spare(h, "white", "queen"), onBoard(1, -1));
  assert.match(reason(touching), /none of your opponent's/);
  assert.deepEqual(h.log, ["White brings in a spider", "Black brings in an ant"]);
});

test("the queen must be in by the fourth turn, and nothing moves before her", () => {
  const h = harness(game);
  const play = (seat: Seat, bug: Bug, q: number, r: number) => assert.ok(h.move(seat, spare(h, seat, bug), onBoard(q, r)).ok, `${seat} ${bug}`);
  play("white", "ant", 0, 0);
  play("black", "ant", 1, 0);
  assert.match(reason(h.move("white", top(h, 0, 0), onBoard(1, -1))), /queen before moving/);
  play("white", "spider", -1, 0);
  play("black", "spider", 2, 0);
  play("white", "beetle", -2, 0);
  play("black", "beetle", 3, 0);
  // White's fourth turn.
  assert.equal(h.status("white"), "Bring in your queen");
  assert.deepEqual(h.hints("white", spare(h, "white", "ant")), []);
  assert.match(reason(h.move("white", spare(h, "white", "ant"), onBoard(-3, 0))), /fourth turn/);
  play("white", "queen", -3, 0);
  assert.equal(h.status("black"), "Bring in your queen");
});

test("one hive: a bug can't leave if that splits the rest", () => {
  const h = position([["white", "queen", 0, 0], ["white", "ant", 1, 0], ["black", "queen", 2, 0]]);
  assert.deepEqual(h.hints("white", top(h, 1, 0)), []);
  assert.match(reason(h.move("white", top(h, 1, 0), onBoard(1, -1))), /split the hive/);
  // The end of the line can go anywhere around it.
  assert.equal(h.hints("white", top(h, 0, 0)).length, 2);
});

test("bugs can't squeeze into a pocket they'd have to slide through a gap to reach", () => {
  // Five round [0, 0]; the sixth side, [-1, 0], is open, but a bug coming in
  // that way has to pass between [0, -1] and [-1, 1].
  const h = position([
    ["white", "queen", 1, 0],
    ["white", "beetle", 1, -1],
    ["white", "spider", 0, -1],
    ["black", "queen", 0, 1],
    ["black", "beetle", -1, 1],
    ["white", "ant", 3, 0],
    ["white", "grasshopper", 2, 0],
  ]);
  const ant = h.hints("white", top(h, 3, 0));
  assert.ok(cells(ant).includes(expect([-1, 0])[0]!), "the ant reaches the mouth");
  assert.ok(!cells(ant).includes(expect([0, 0])[0]!), "but not the pocket");
  assert.match(reason(h.move("white", top(h, 3, 0), onBoard(0, 0))), /ant/);
  // On the ground a beetle is held by the same gaps.
  assert.ok(!cells(h.hints("white", top(h, 1, -1))).includes(expect([0, 0])[0]!));
});

test("each bug's way of moving", () => {
  const h = position([["white", "queen", 0, 0], ["black", "queen", 1, 0], ["white", "spider", -1, 0]]);
  assert.deepEqual(cells(h.hints("white", top(h, -1, 0))), expect([2, -1], [1, 1]), "spider: three, round the hive");
  assert.deepEqual(cells(h.hints("white", top(h, 0, 0))), [], "the queen can't leave: that'd split the hive");

  const g = position([["white", "queen", 0, 0], ["black", "queen", 1, 0], ["white", "grasshopper", -1, 0]]);
  assert.deepEqual(cells(g.hints("white", top(g, -1, 0))), expect([2, 0]), "grasshopper: over both queens");

  const a = position([["white", "queen", 0, 0], ["black", "queen", 1, 0], ["white", "ant", -1, 0]]);
  assert.equal(a.hints("white", top(a, -1, 0)).length, 7, "ant: anywhere round the two queens");

  const q = position([["white", "queen", 0, 0], ["black", "queen", 1, 0]]);
  assert.deepEqual(cells(q.hints("white", top(q, 0, 0))), expect([1, -1], [0, 1]), "queen: one slide either way, round the other queen");
});

test("a beetle climbs onto the hive, pins what's under it, and takes its colour", () => {
  const h = position([["white", "queen", 0, 0], ["black", "queen", 1, 0], ["white", "beetle", -1, 0], ["black", "ant", 2, 0]]);
  assert.deepEqual(cells(h.hints("white", top(h, -1, 0))), expect([0, 0], [0, -1], [-1, 1]));
  assert.ok(h.move("white", top(h, -1, 0), onBoard(0, 0)).ok);
  assert.deepEqual(h.log, ["White moves a beetle onto the hive"]);
  assert.equal(h.table.grid("board").at(cell(0, 0)).length, 2);
  assert.ok(h.move("black", top(h, 2, 0), onBoard(1, -1)).ok);
  // White's queen is under the beetle.
  const queen = h.table.grid("board").at(cell(0, 0))[0]!.id;
  assert.deepEqual(h.hints("white", queen), []);
  assert.match(reason(h.move("white", queen, onBoard(-1, 0))), /stuck under a beetle/);
  // The beetle walks on over the black queen.
  assert.ok(h.move("white", top(h, 0, 0), onBoard(1, 0)).ok);
  assert.equal(h.table.grid("board").at(cell(1, 0)).length, 2);
  // Now [1, 0] counts as white: black can't bring a bug in beside it...
  const beside = h.hints("black", spare(h, "black", "spider"));
  assert.ok(!cells(beside).includes(expect([2, 0])[0]!));
});

test("surrounding a queen wins; surrounding both at once is a draw", () => {
  // Black's queen at [0, 0], five of six around her filled; white's ant comes round.
  const h = position([
    ["black", "queen", 0, 0],
    ["white", "queen", 1, 0],
    ["white", "beetle", 1, -1],
    ["white", "spider", 0, -1],
    ["black", "ant", -1, 0],
    ["black", "spider", -1, 1],
    ["white", "ant", 2, 0],
  ]);
  assert.ok(h.move("white", top(h, 2, 0), onBoard(0, 1)).ok);
  assert.deepEqual(h.result?.winners, ["white"]);
  assert.match(h.result!.reason, /Black's queen is surrounded/);
  assert.equal(h.status("black"), "White wins");

  // Both queens side by side, every cell round them filled but [0, 1], and a
  // grasshopper ready to jump into it.
  const d = position([
    ["white", "queen", 0, 0],
    ["black", "queen", 1, 0],
    ["white", "beetle", 1, -1],
    ["white", "spider", 0, -1],
    ["black", "ant", -1, 0],
    ["black", "spider", -1, 1],
    ["black", "beetle", 2, 0],
    ["white", "ant", 2, -1],
    ["black", "ant", 1, 1],
    ["white", "ant", 0, 2],
    ["white", "grasshopper", 0, 3],
  ]);
  assert.ok(d.move("white", top(d, 0, 3), onBoard(0, 1)).ok);
  assert.deepEqual(d.result?.winners, []);
  assert.equal(d.result?.reason, "Both queens are surrounded.");
  assert.equal(d.status("white"), "Draw");
});

test("near an edge, the hive is moved back to the middle, keeping its shape", () => {
  const h = harness(game);
  const put = (seat: Seat, bug: Bug, c: Cell) => h.table.move(spare(h, seat, bug), { zone: "board", cell: c });
  put("white", "queen", { col: 1, row: 6 });
  put("black", "queen", { col: 2, row: 6 });
  h.edit((s) => (s.turns = { white: 1, black: 1 }));
  assert.ok(h.move("white", spare(h, "white", "ant"), { zone: "board", cell: { col: 0, row: 6 } }).ok);
  const where = (proto: string) => h.table.objects({ proto: proto as never, zone: "board" }).map((o) => ("cell" in o.location ? o.location.cell : null));
  assert.deepEqual(where("white-ant"), [{ col: 6, row: 6 }]);
  assert.deepEqual(where("white-queen"), [{ col: 7, row: 6 }]);
  assert.deepEqual(where("black-queen"), [{ col: 8, row: 6 }]);
});

test("the rules panel says where the game comes from", () => {
  const h = harness(game);
  const words = JSON.stringify(h.ui("white"));
  assert.match(words, /Plays like Hive, a game by John Yianni/);
  assert.equal(game.manifest.about, "Plays like Hive, a game by John Yianni.");
});
