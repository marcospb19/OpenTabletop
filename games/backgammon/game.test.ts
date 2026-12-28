import { test } from "node:test";
import assert from "node:assert/strict";
import { zoneOf } from "../../sdk/src/index.ts";
import { harness } from "../../sdk/testing/harness.ts";
import game, { where } from "./game.ts";

type Seat = "white" | "black";
type H = ReturnType<typeof newGame>;
/** Checkers per point, as that player numbers them; 25 is the bar, 0 borne off. */
type Layout = Partial<Record<number, number>>;

const newGame = () => harness(game);

function arrange(h: H, layout: Record<Seat, Layout>, state: { turn: Seat; dice?: number[] }) {
  for (const seat of ["white", "black"] as const) {
    const checkers = h.table.objects({ proto: `${seat}-checker` });
    let k = 0;
    for (const [i, n] of Object.entries(layout[seat])) for (let j = 0; j < n!; j++) h.table.move(checkers[k++]!.id, where(seat, +i));
    assert.equal(k, 15, `${seat} has 15 checkers`);
  }
  h.edit((s) => {
    s.turn = state.turn;
    s.dice = state.dice ?? [];
    s.phase = state.dice ? "move" : "roll";
  });
}

/** Moves `seat`'s top checker from point `from` to point `to`, as that player numbers them. */
function mv(h: H, seat: Seat, from: number, to: number) {
  const at = where(seat, from);
  const checker = "cell" in at
    ? h.table.grid("points").top(at.cell)
    : h.table.pile(zoneOf(at)!).objects.filter((c) => c.owner === seat).at(-1);
  assert.ok(checker, `no ${seat} checker on ${from}`);
  return h.move(seat, checker.id, where(seat, to));
}

const count = (h: H, seat: Seat, i: number) => {
  const at = where(seat, i);
  const objs = "cell" in at ? h.table.grid("points").at(at.cell) : h.table.pile(zoneOf(at)!).objects;
  return objs.filter((c) => c.owner === seat).length;
};

/** The table at the side: each player's line. */
function race(h: H) {
  const node = h.ui("white").find((p) => p.id === "race")!.body[0]!;
  assert.ok(node.kind === "table");
  return node.rows.map(([who, ...rest]) => [typeof who === "object" && who.kind === "player" ? who.seat : who, ...rest]);
}

/** The values of the dice in a player's row, or in the well. */
const dice = (h: H, zone: "row-white" | "row-black" | "well") => h.table.objects({ zone }).map((d) => d.value);

const reason = (v: { ok: boolean }) => (v as { reason?: string }).reason ?? "";

test("the starting position", () => {
  const h = newGame();
  assert.equal(h.table.objects({ proto: "white-checker", zone: "points" }).length, 15);
  assert.equal(count(h, "white", 13), 5, "checkers stack on one grid cell");
  assert.equal(count(h, "black", 6), 5);
  assert.deepEqual(race(h), [["white", 167], ["black", 167]]);
});

test("the opening roll re-rolls doubles, and the higher die starts", () => {
  const h = newGame();
  h.rig(2, 2, 1, 6);
  assert.ok(h.press("black", "roll").ok, "either player can roll to start");
  assert.equal(h.state.turn, "black");
  assert.deepEqual(h.state.dice, [1, 6]);
  assert.deepEqual(h.log, ["Black starts with 1 and 6"]);

  // 13/7 and 8/7 make Black's bar point: two checkers stacked on a new cell.
  assert.ok(mv(h, "black", 13, 7).ok);
  assert.ok(mv(h, "black", 8, 7).ok);
  assert.equal(count(h, "black", 7), 2);
  assert.equal(h.state.phase, "confirm", "the dice are used: Done ends the turn");
  assert.ok(h.press("black", "done").ok);
  assert.equal(h.state.turn, "white");
  assert.equal(h.state.phase, "roll");
  assert.deepEqual(h.active, ["white"]);
});

test("points with two or more opposing checkers are blocked", () => {
  const h = newGame();
  h.edit((s) => Object.assign(s, { phase: "move", turn: "white", dice: [5, 2] }));
  assert.match(reason(mv(h, "white", 24, 19)), /legal move with 5 and 2/);
  assert.deepEqual(
    h.hints("white", h.table.grid("points").top((where("white", 24) as { cell: { col: number; row: number } }).cell)!.id),
    [where("white", 22)],
    "only the 2 works from the 24-point",
  );
});

test("hitting a blot sends it to the bar, and the bar must be entered first", () => {
  const h = newGame();
  arrange(h, { white: { 8: 2, 6: 13 }, black: { 20: 1, 6: 14 } }, { turn: "white", dice: [3, 1] });
  assert.ok(mv(h, "white", 8, 5).ok, "8/5 hits the black blot on White's 5");
  assert.equal(count(h, "black", 25), 1);
  assert.ok(mv(h, "white", 6, 5).ok);

  h.edit((s) => Object.assign(s, { phase: "move", turn: "black", dice: [4, 6] }));
  assert.match(reason(mv(h, "black", 6, 2)), /from the bar first/);
  assert.equal(mv(h, "black", 25, 19).ok, false, "White's 6-point is blocked for the 6");
  assert.ok(mv(h, "black", 25, 21).ok, "enters with the 4");
  assert.equal(count(h, "black", 25), 0);
});

test("doubles give four moves", () => {
  const h = newGame();
  arrange(h, { white: { 13: 15 }, black: { 6: 15 } }, { turn: "white", dice: [3, 3, 3, 3] });
  for (const [a, b] of [[13, 10], [13, 10], [10, 7], [10, 7]] as const) assert.ok(mv(h, "white", a, b).ok);
  assert.ok(h.press("white", "done").ok);
  assert.equal(h.state.turn, "black");
});

test("if both dice can't be used, the larger one must be", () => {
  // From 13, the 6 or the 5 can be played, but never both: Black holds White's 2.
  const h = newGame();
  arrange(h, { white: { 13: 1, 0: 14 }, black: { 23: 2, 0: 13 } }, { turn: "white", dice: [6, 5] });
  assert.equal(mv(h, "white", 13, 8).ok, false, "the 5 alone is refused");
  assert.ok(mv(h, "white", 13, 7).ok);
  assert.deepEqual(h.state.dice, [], "the 5 is then forfeited");
  assert.deepEqual(h.log, ["White 13/7", "White can't use the 5"]);
});

test("bearing off", () => {
  const h = newGame();
  arrange(h, { white: { 8: 1, 4: 1, 2: 1, 0: 12 }, black: { 24: 15 } }, { turn: "white", dice: [6, 4] });
  assert.equal(mv(h, "white", 4, 0).ok, false, "not with a checker still on the 8");
  assert.ok(mv(h, "white", 8, 4).ok);
  assert.ok(mv(h, "white", 4, 0).ok, "bears off with the 6: nothing is higher than the 4");
  assert.equal(count(h, "white", 0), 13);
});

test("a player who can't move loses the turn, once everyone has seen the dice", () => {
  const h = newGame();
  arrange(h, { white: { 25: 1, 0: 14 }, black: { 6: 2, 5: 2, 4: 2, 3: 2, 2: 2, 1: 2, 0: 3 } }, { turn: "white" });
  h.rig(3, 5);
  assert.ok(h.press("white", "roll").ok);
  assert.equal(h.log.at(-1), "White can't move 3 and 5");
  assert.equal(h.state.turn, "white");
  assert.deepEqual(dice(h, "row-white"), [3, 5]);
  assert.equal(h.status("white"), "You can't move with 3 and 5");
  assert.equal(h.status("black"), "White can't move with 3 and 5");
  h.clock(3000);
  assert.equal(h.state.turn, "black");
  assert.equal(h.state.phase, "roll");
});

test("doubling: take, and then only the taker may double", () => {
  const h = newGame();
  h.edit((s) => Object.assign(s, { phase: "roll", turn: "white" }));
  assert.ok(h.press("white", "double").ok);
  assert.equal(h.ui("black").find((p) => p.place === "modal")?.title, "White doubles to 2");
  assert.equal(h.press("white", "take").ok, false, "the doubler can't answer");
  assert.ok(h.press("black", "take").ok);
  assert.equal(h.state.cube, 2);
  assert.equal(h.state.cubeOwner, "black");
  assert.equal(h.state.turn, "white", "white goes on to roll");
  assert.equal(h.press("white", "double").ok, false, "Black owns the cube now");
});

test("doubling: a drop loses the current stake", () => {
  const h = newGame();
  h.edit((s) => Object.assign(s, { phase: "roll", turn: "black", cube: 2, cubeOwner: "black" }));
  h.press("black", "double");
  assert.ok(h.press("white", "drop").ok);
  assert.deepEqual(h.result, { winners: ["black"], reason: "White declined the double: 2 points.", points: { black: 2 } });
});

test("winning a gammon, with the cube", () => {
  const h = newGame();
  arrange(h, { white: { 1: 1, 0: 14 }, black: { 12: 15 } }, { turn: "white", dice: [2, 1] });
  h.edit((s) => (s.cube = 2));
  assert.ok(mv(h, "white", 1, 0).ok);
  assert.deepEqual(h.result, { winners: ["white"], reason: "Gammon: 4 points.", points: { white: 4 } });
});

test("winning a backgammon", () => {
  const h = newGame();
  arrange(h, { white: { 1: 1, 0: 14 }, black: { 12: 14, 25: 1 } }, { turn: "white", dice: [2, 1] });
  assert.ok(mv(h, "white", 1, 0).ok);
  assert.equal(h.result?.reason, "Backgammon: 3 points.");
});

test("moves can be taken back until Done", () => {
  const h = newGame();
  arrange(h, { white: { 8: 2, 6: 13 }, black: { 20: 1, 6: 14 } }, { turn: "white", dice: [3, 1] });
  assert.ok(mv(h, "white", 8, 5).ok, "hits");
  assert.ok(mv(h, "white", 6, 5).ok);
  assert.equal(h.undo("black").ok, false, "only the mover can take back");
  assert.ok(h.undo("white").ok);
  assert.ok(h.undo("white").ok);
  assert.equal(count(h, "black", 25), 0, "the hit checker is back on its point");
  assert.equal(count(h, "white", 8), 2);
  assert.deepEqual(h.state.dice, [3, 1]);
  assert.deepEqual(h.log, [], "and so is the log");
  assert.equal(h.undo("white").ok, false, "but not past the roll");

  assert.ok(mv(h, "white", 6, 3).ok);
  assert.ok(mv(h, "white", 6, 5).ok);
  assert.ok(h.press("white", "done").ok);
  assert.equal(h.undo("white").ok, false, "Done is final");
});

test("the roll itself can't be taken back", () => {
  const h = newGame();
  h.rig(6, 5);
  assert.ok(h.press("white", "roll").ok);
  assert.equal(h.canUndo("white"), false, "dice settling is a reveal");
  assert.ok(mv(h, "white", 24, 18).ok);
  assert.equal(h.canUndo("white"), true);
  assert.ok(mv(h, "white", 18, 13).ok);
  assert.ok(h.undo("white").ok);
  assert.ok(h.undo("white").ok);
  assert.equal(h.undo("white").ok, false);
  assert.deepEqual(h.state.dice, [6, 5], "the same roll, not a new one");
});

test("bearing off with two dice that both reach uses the exact one", () => {
  const h = newGame();
  arrange(h, { white: { 4: 1, 1: 1, 0: 13 }, black: { 12: 15 } }, { turn: "white", dice: [6, 4] });
  assert.ok(mv(h, "white", 4, 0).ok);
  assert.deepEqual(h.state.dice, [6], "the 4 was used, leaving the 6 to bear off the last checker");
  assert.ok(mv(h, "white", 1, 0).ok);
  assert.equal(h.result?.winners[0], "white");
});

test("bearing off with two larger dice uses the smaller", () => {
  const h = newGame();
  arrange(h, { white: { 3: 1, 2: 1, 0: 13 }, black: { 12: 15 } }, { turn: "white", dice: [6, 5] });
  assert.ok(mv(h, "white", 3, 0).ok);
  assert.deepEqual(h.state.dice, [6]);
});

test("a match carries the score, with the Crawford rule", () => {
  const h = harness(game, { options: { matchLength: 3 }, players: ["ana", "ben"] });
  const winGame = (seat: Seat, cube = 1) => {
    const layout: Record<Seat, Layout> = { white: { 1: 1, 0: 14 }, black: { 1: 1, 0: 14 } };
    arrange(h, layout, { turn: seat, dice: [2, 1] });
    h.edit((s) => (s.cube = cube));
    assert.ok(mv(h, seat, 1, 0).ok);
  };

  winGame("white", 2);
  assert.equal(h.match.game, 2, "a fresh game is set up");
  assert.equal(h.result === null, true);
  assert.equal(h.table.objects({ proto: "white-checker", zone: "points" }).length, 15);
  assert.deepEqual(h.match.carry, { score: { ana: 2, ben: 0 }, crawford: "now" });
  assert.deepEqual(h.match.history[0]!.result.points, { white: 2 });
  assert.equal(h.state.crawford, true, "White is a point away: no doubling this game");
  assert.deepEqual(race(h), [["white", 167, 2], ["black", 167, 0]]);
  assert.equal(h.table.objects({ proto: "cube" }).length, 0, "nor a cube to double with");
  h.edit((s) => (s.phase = "roll"));
  assert.equal(h.press("white", "double").ok, false);

  winGame("black");
  assert.deepEqual(h.match.carry, { score: { ana: 2, ben: 1 }, crawford: "after" });
  assert.equal(h.state.crawford, false);
  h.edit((s) => (s.phase = "roll"));
  assert.ok(h.press("white", "double").ok, "the cube is back after the Crawford game");
  assert.ok(h.press("black", "take").ok);

  winGame("white");
  assert.equal(h.match.game, 3, "the match is over: no new game");
  assert.equal(h.result?.reason, "Single game: 1 point. White wins the match, White 3, Black 1 (to 3).");
  assert.equal(h.result?.next, undefined);
});

test("at first each player has a die, thrown together; then both go to whoever starts", () => {
  const h = harness(game, { dice: "manual" });
  assert.equal(dice(h, "row-white").length, 1);
  assert.equal(dice(h, "row-black").length, 1);
  h.rig(3, 5);
  assert.ok(h.press("white", "roll").ok);
  for (const seat of ["white", "black"] as const) {
    assert.equal(h.status(seat), "Rolling…");
    assert.equal(h.press(seat, "roll").ok, false, "there's nothing to press while they're in the air");
  }
  h.settle();
  assert.equal(h.state.phase, "move");
  assert.deepEqual(dice(h, "row-black"), [3, 5]);
  assert.deepEqual(dice(h, "row-white"), []);
});

test("a click on the dice rolls them, but not twice, nor the ones in the well", () => {
  const h = harness(game, { dice: "manual" });
  h.edit((s) => Object.assign(s, { phase: "roll" }));
  const roll = (seat: Seat, zone: "row-white" | "well") => h.act({ kind: "roll", seat, dice: h.table.objects({ zone }).map((d) => d.id) });
  assert.match(reason(roll("black", "row-white")), /your turn to roll/);
  assert.match(reason(roll("white", "well")), /aren't in play/);
  assert.ok(roll("white", "row-white").ok);
  assert.equal(h.state.phase, "rolling");
  assert.equal(h.press("white", "roll").ok, false);
  h.rig(6, 1);
  h.settle();
  assert.equal(h.state.phase, "move");
});

test("a double is shown as four dice, and each goes to the well as it's played", () => {
  const h = newGame();
  arrange(h, { white: { 13: 15 }, black: { 6: 15 } }, { turn: "white" });
  h.rig(3, 3);
  assert.ok(h.press("white", "roll").ok);
  assert.deepEqual(dice(h, "row-white"), [3, 3, 3, 3]);
  assert.ok(mv(h, "white", 13, 10).ok);
  assert.deepEqual(dice(h, "row-white"), [3, 3, 3]);
  assert.equal(dice(h, "well").length, 1);
  assert.ok(h.undo("white").ok);
  assert.deepEqual(dice(h, "row-white"), [3, 3, 3, 3], "taking the move back brings its die back");
  for (const [a, b] of [[13, 10], [13, 10], [10, 7], [10, 7]] as const) assert.ok(mv(h, "white", a, b).ok);
  assert.deepEqual(dice(h, "row-white"), []);
  assert.ok(h.press("white", "done").ok);
  assert.equal(dice(h, "row-black").length, 2, "two for the next player");
  assert.equal(dice(h, "well").length, 2);
});

test("a die that can't be played stays out, to show why the turn is over", () => {
  const h = newGame();
  arrange(h, { white: { 13: 1, 0: 14 }, black: { 23: 2, 0: 13 } }, { turn: "white" });
  h.rig(6, 5);
  assert.ok(h.press("white", "roll").ok);
  assert.ok(mv(h, "white", 13, 7).ok);
  assert.deepEqual(dice(h, "row-white"), [5]);
  assert.equal(h.status("white"), "You can't use the 5. Done?");
});

test("the cube goes to whoever is offered it, showing what the game would be worth", () => {
  const h = newGame();
  const cube = () => h.table.objects({ proto: "cube" })[0]!;
  assert.deepEqual([zoneOf(cube().location), cube().state], ["cube", "x64"]);
  h.edit((s) => Object.assign(s, { phase: "roll", turn: "white" }));
  assert.ok(h.press("white", "double").ok);
  assert.deepEqual([zoneOf(cube().location), cube().state], ["cube-black", "x2"]);
  assert.ok(h.press("black", "take").ok);
  h.edit((s) => Object.assign(s, { phase: "roll", turn: "black" }));
  assert.ok(h.press("black", "double").ok);
  assert.deepEqual([zoneOf(cube().location), cube().state], ["cube-white", "x4"]);
});
