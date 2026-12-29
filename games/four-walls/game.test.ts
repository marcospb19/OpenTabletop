import { test } from "node:test";
import assert from "node:assert/strict";
import type { Cell } from "../../sdk/src/index.ts";
import { harness, seededRandom } from "../../sdk/testing/harness.ts";
import game, { internals } from "./game.ts";
import { LEVELS, WIDE, choose, type Done, type Level, type Turn } from "./think.ts";

type Seat = "red" | "blue" | "yellow";
type Kind = "square" | "round";
type Options = { turnTime?: 60 | 90 | 120 | "none"; level?: Level };

const newGame = (seats: Seat[] = ["red", "blue"], options: Options = {}, seed = 1) => harness(game, { seats, seed, options });
type H = ReturnType<typeof newGame>;

/** "C4" as a cell: columns from A, rows from 1 at the top. */
const at = (name: string): Cell => ({ col: name.charCodeAt(0) - 65, row: 7 - Number(name[1]) });
const nameOf = (c: Cell) => `${String.fromCharCode(65 + c.col)}${7 - c.row}`;
const on = (name: string) => ({ zone: "board" as const, cell: at(name) });
const between = (a: string, b: string) => internals.wallBetween(at(a), at(b));
const reason = (v: { ok: boolean }) => (v as { reason?: string }).reason ?? "";

const pieceAt = (h: H, name: string) => h.table.grid("board").top(at(name))!;
const goes = (h: H, name: string) => {
  const o = pieceAt(h, name);
  return h.hints(o.owner!, o.id).map((l) => ("cell" in l ? nameOf(l.cell) : "?")).sort();
};
const move = (h: H, from: string, to: string) => h.move(h.state.turn, pieceAt(h, from).id, on(to));
const wallInHand = (h: H, seat: Seat = h.state.turn) => h.table.pile(`${seat}-tray`).objects[0]!;
const build = (h: H, a: string, b: string) => h.move(h.state.turn, wallInHand(h).id, between(a, b));
const hasWall = (h: H, a: string, b: string) => {
  const w = between(a, b);
  return h.table.grid(w.zone).top(w.cell) !== undefined;
};
const walls = (h: H) => [...h.table.objects({ zone: "walls-across" }), ...h.table.objects({ zone: "walls-along" })].length;
const ok = (v: { ok: boolean }) => assert.ok(v.ok, reason(v));

/** Places whatever is left to place on the first empty squares. */
function placeAll(h: H) {
  while (h.state.phase === "place") {
    const o = h.table.pile(`${h.state.turn}-tray`).objects[0]!;
    ok(h.move(h.state.turn, o.id, h.hints(h.state.turn, o.id)[0]!));
  }
}

/**
 * A game with these pieces and walls on the board, the first of its seats to
 * move, as if a move had just been completed (so a player who can't move is
 * passed over): `turn` is whoever comes first in `seats` that can.
 */
function position(
  pieces: [seat: Seat, kind: Kind, square: string][],
  built: [string, string][] = [],
  { seats = ["red", "blue"] as Seat[], options = {} as Options } = {},
) {
  const h = newGame(seats, options);
  placeAll(h);
  for (const o of h.table.objects()) if (o.proto !== "board") h.table.remove(o.id);
  for (const [seat, kind, square] of pieces) h.table.spawn(`${seat}-${kind}`, on(square), { owner: seat });
  for (const [a, b] of built) h.table.spawn("red-wall", between(a, b), { owner: "red" });
  h.edit((s) => {
    s.order = [...seats];
    s.turn = seats[0]!;
  });
  return h;
}

/** Walls off a square, but for the sides toward `open`. */
const around = (name: string, ...open: string[]): [string, string][] => {
  const { col, row } = at(name);
  return [[1, 0], [-1, 0], [0, 1], [0, -1]]
    .map(([dc, dr]) => ({ col: col + dc!, row: row + dr! }))
    .filter((c) => c.col >= 0 && c.row >= 0 && c.col < 7 && c.row < 7 && !open.includes(nameOf(c)))
    .map((c) => [name, nameOf(c)]);
};

// ---------------------------------------------------------------- walls

test("every side of every square has one place for a wall, and it's back between the same two squares", () => {
  const seen = new Set<string>();
  for (let col = 0; col < 7; col++) {
    for (let row = 0; row < 7; row++) {
      for (const b of [{ col: col + 1, row }, { col, row: row + 1 }]) {
        if (b.col > 6 || b.row > 6) continue;
        const w = internals.wallBetween({ col, row }, b);
        assert.deepEqual(internals.wallBetween(b, { col, row }), w);
        assert.deepEqual(internals.sidesOf(w), [{ col, row }, b]);
        assert.ok(w.cell.col >= 0 && w.cell.col < 7 && w.cell.row >= 0 && w.cell.row < 6);
        seen.add(JSON.stringify(w));
      }
    }
  }
  assert.equal(seen.size, 84);
});

// ---------------------------------------------------------------- setting up

test("two players: two of each, the ○ in place, and the □ go down in the order 1-2-2-1", () => {
  const h = newGame();
  const [first, second] = h.state.order as [Seat, Seat];
  const rounds = (seat: Seat) => h.table.objects({ proto: `${seat}-round` }).map((o) => nameOf((o.location as { cell: Cell }).cell));
  assert.deepEqual(rounds(first), ["B2", "F6"]);
  assert.deepEqual(rounds(second), ["F2", "B6"]);
  const turns: Seat[] = [];
  while (h.state.phase === "place") {
    turns.push(h.state.turn);
    assert.deepEqual(h.active, [h.state.turn]);
    const o = wallInHand(h);
    assert.equal(o.proto, `${h.state.turn}-square`);
    assert.equal(h.hints(h.state.turn, o.id).length, 49 - 4 - (turns.length - 1));
    ok(h.move(h.state.turn, o.id, h.hints(h.state.turn, o.id)[0]!));
  }
  assert.deepEqual(turns, [first, second, second, first]);
  assert.equal(h.state.turn, first);
  assert.equal(h.state.phase, "move");
  assert.equal(h.table.objects({ zone: "board" }).length, 8);
});

test("three players: a □ and a ○ each, in the order 1-2-3-3-2-1", () => {
  const h = newGame(["red", "blue", "yellow"]);
  const [a, b, c] = h.state.order;
  assert.deepEqual([h.state.turn, ...h.state.toPlace], [a, b, c, c, b, a]);
  assert.deepEqual(h.table.pile(`${a!}-tray`).objects.map((o) => o.proto), [`${a}-square`, `${a}-round`]);
  // Either of them first.
  ok(h.move(a!, h.table.pile(`${a!}-tray`).objects[1]!.id, on("D4")));
  assert.equal(h.state.turn, b);
  const land = h.ui(null).find((p) => p.id === "land")!.body[0]!;
  assert.deepEqual(land.kind === "table" && land.rows.map((r) => r[1]), [0, 0, 0], "a lone piece doesn't have the whole board yet");
  placeAll(h);
  assert.equal(h.state.turn, a);
  assert.equal(h.table.objects({ zone: "board" }).length, 6);
});

test("any two seats can play, and who goes first is drawn", () => {
  const firsts = new Set<Seat>();
  for (let seed = 1; seed <= 10; seed++) {
    const h = newGame(["blue", "yellow"], {}, seed);
    firsts.add(h.state.order[0]!);
    placeAll(h);
    assert.equal(h.table.objects({ owner: "red" }).length, 0);
  }
  assert.deepEqual([...firsts].sort(), ["blue", "yellow"]);
});

test("placing: on an empty square, your own, in turn, and nothing moves yet", () => {
  const h = newGame();
  const [first, second] = h.state.order as [Seat, Seat];
  assert.match(reason(h.move(first, wallInHand(h).id, between("A1", "A2"))), /empty square/);
  assert.match(reason(h.move(first, wallInHand(h, second).id, on("D4"))), /isn't yours/);
  assert.match(reason(h.move(second, wallInHand(h, second).id, on("D4"))), /isn't your turn/);
  assert.match(reason(h.move(first, wallInHand(h).id, on("B2"))), /empty square/);
  ok(h.move(first, wallInHand(h).id, on("A1")));
  ok(h.move(second, wallInHand(h, second).id, on("D4")));
  assert.match(reason(h.move(second, pieceAt(h, "D4").id, on("D5"))), /First everyone places/);
});

// ---------------------------------------------------------------- moving

test("□ goes one or two in a straight line; ○ goes one, or round a corner", () => {
  const h = position([["red", "square", "D4"], ["red", "round", "A1"], ["blue", "square", "G7"]]);
  assert.deepEqual(goes(h, "D4"), ["B4", "C4", "D2", "D3", "D5", "D6", "E4", "F4"]);
  assert.deepEqual(goes(h, "A1"), ["A2", "B1", "B2"]);
  assert.deepEqual(goes(h, "G7"), [], "not their turn");
  assert.match(reason(move(h, "D4", "E5")), /straight line/);
  assert.match(reason(move(h, "D4", "G4")), /straight line/);
  assert.match(reason(move(h, "A1", "A3")), /right angle/);
  assert.match(reason(move(h, "D4", "D4")), /straight line/, "no staying put");
});

test("pieces and walls are in the way, of a second step too", () => {
  const h = position(
    [["red", "square", "D4"], ["red", "round", "B2"], ["blue", "square", "E4"], ["blue", "round", "A2"]],
    [["D4", "D3"], ["C4", "B4"], ["B2", "B1"], ["B3", "C3"]],
  );
  assert.deepEqual(goes(h, "D4"), ["C4", "D5", "D6"]);
  // C1 by way of C2; A1 and A3: only A3, by way of B3.
  assert.deepEqual(goes(h, "B2"), ["A3", "B3", "C1", "C2", "C3"]);
});

test("having moved, you build one wall beside that piece, and then it's the next player's turn", () => {
  const h = position([["red", "square", "D4"], ["red", "round", "A1"], ["blue", "square", "G7"]], [["D6", "E6"]]);
  ok(move(h, "D4", "D6"));
  assert.equal(h.state.phase, "build");
  assert.deepEqual(h.active, ["red"]);
  assert.match(h.status("red"), /^Build a wall/);
  assert.match(h.status("blue"), /^Red to build a wall/);
  assert.match(reason(move(h, "D6", "D5")), /now build a wall/);
  assert.match(reason(build(h, "A1", "A2")), /free side of the piece you moved/);
  assert.match(reason(build(h, "D6", "E6")), /free side/, "there's one there");
  assert.match(reason(h.move("red", wallInHand(h).id, on("D5"))), /free side/);
  const sides = h.hints("red", wallInHand(h).id);
  assert.deepEqual(new Set(sides.map((w) => JSON.stringify(w))), new Set([["D6", "C6"], ["D6", "D7"], ["D6", "D5"]].map(([a, b]) => JSON.stringify(between(a!, b!)))));
  ok(build(h, "D6", "D7"));
  assert.ok(hasWall(h, "D7", "D6"));
  assert.equal(h.table.pile("red-tray").objects.length, 0);
  assert.equal(h.state.turn, "blue");
  assert.equal(h.state.phase, "move");
});

test("the board's edge isn't a side to build on, and walls stay where they are", () => {
  const h = position([["red", "square", "A2"], ["blue", "square", "G7"]]);
  ok(move(h, "A2", "A1"));
  assert.equal(h.hints("red", wallInHand(h).id).length, 2);
  ok(build(h, "A1", "B1"));
  ok(move(h, "G7", "G5"));
  ok(build(h, "G5", "G4"));
  const w = between("A1", "B1");
  const wall = h.table.grid(w.zone).top(w.cell)!;
  assert.deepEqual(h.hints("red", wall.id), []);
  assert.match(reason(h.move("red", wall.id, between("A1", "A2"))), /stays where it was built/);
});

// ---------------------------------------------------------------- breaking walls

const three = { seats: ["red", "blue", "yellow"] as Seat[] };
const buttons = (h: H, seat: Seat) =>
  h.ui(seat).filter((p) => p.place === "bottom").flatMap((p) => p.body).filter((n) => n.kind === "button");

test("two players have no wallbreak", () => {
  const h = position([["red", "square", "D4"], ["blue", "square", "G7"]], [["D4", "D3"]]);
  assert.deepEqual(buttons(h, "red"), []);
  assert.ok(!h.press("red", "break").ok);
});

test("with three, a move breaks a wall once a game, whoever built it, and a wall is still built", () => {
  const h = position([["red", "square", "D4"], ["blue", "square", "G7"], ["yellow", "square", "A7"]], [["D4", "D3"], ["C4", "B4"]], three);
  h.table.spawn("blue-wall", between("D4", "E4"), { owner: "blue" });
  assert.deepEqual(goes(h, "D4"), ["C4", "D5", "D6"]);
  assert.match(reason(move(h, "D4", "E4")), /nothing in its way/, "not without saying so");
  assert.equal(buttons(h, "blue").length, 0);
  ok(h.press("red", "break"));
  assert.deepEqual(goes(h, "D4"), ["B4", "D2", "D3", "E4", "F4"], "only through a wall");
  assert.match(reason(move(h, "D4", "D5")), /through exactly one wall/);
  // Changing their mind, and back.
  ok(h.press("red", "break"));
  assert.deepEqual(goes(h, "D4"), ["C4", "D5", "D6"]);
  ok(h.press("red", "break"));
  ok(move(h, "D4", "F4"));
  assert.ok(!hasWall(h, "D4", "E4"));
  assert.equal(walls(h), 2);
  assert.equal(h.state.phase, "build");
  assert.deepEqual(h.state.breaks, { red: 0, blue: 1, yellow: 1 });
  assert.ok(h.log.includes("Red breaks the wall between D4 and E4"), h.log.join("\n"));
  ok(build(h, "F4", "G4"));
  for (const [from, to, side] of [["G7", "G6", "F6"], ["A7", "A6", "B6"]] as const) {
    ok(move(h, from, to));
    ok(build(h, to, side));
  }
  assert.equal(h.state.turn, "red");
  assert.deepEqual(buttons(h, "red"), [], "it's used");
});

test("a move goes through one wall, not two", () => {
  const h = position([["red", "square", "D4"], ["blue", "square", "G7"], ["yellow", "square", "A7"]], [["D4", "D3"], ["D3", "D2"]], three);
  ok(h.press("red", "break"));
  assert.deepEqual(goes(h, "D4"), ["D3"]);
});

test("with a wall round either corner, a ○'s player chooses which to break", () => {
  const start = () => {
    const h = position([["red", "round", "D4"], ["blue", "square", "G7"], ["yellow", "square", "A7"]], [["D4", "E4"], ["D3", "E3"]], three);
    ok(h.press("red", "break"));
    ok(move(h, "D4", "E3"));
    assert.equal(h.state.phase, "choose");
    assert.equal(walls(h), 2, "neither yet");
    return h;
  };
  const h = start();
  assert.deepEqual(buttons(h, "red").map((b) => b.label).sort(), ["Between D3 and E3", "Between D4 and E4"]);
  assert.match(reason(move(h, "E3", "E2")), /choose which wall/);
  ok(h.press("red", buttons(h, "red").find((b) => b.label === "Between D3 and E3")!.id));
  assert.ok(!hasWall(h, "D3", "E3") && hasWall(h, "D4", "E4"));
  assert.equal(h.state.phase, "build");
  assert.equal(h.state.breaks.red, 0);

  const late = start();
  late.clock(90_000);
  assert.equal(late.state.turn, "blue", "time's up: one of them, and a wall");
  assert.equal(walls(late), 2);
  assert.equal(late.state.breaks.red, 0);
});

// ---------------------------------------------------------------- the end

test("a player who can't move is passed over", () => {
  const h = position([["red", "square", "D4"], ["blue", "square", "A1"], ["yellow", "round", "G7"], ["blue", "round", "F1"]], around("A1"), three);
  h.edit((s) => (s.breaks = { red: 0, blue: 0, yellow: 0 }));
  // Blue's other piece is shut in with nowhere to go.
  for (const [a, b] of around("F1")) h.table.spawn("red-wall", between(a, b), { owner: "red" });
  ok(move(h, "D4", "D5"));
  ok(build(h, "D5", "D6"));
  assert.equal(h.state.turn, "yellow");
  assert.ok(h.log.includes("Blue can't move, and is passed over"));
});

test("walled in with a wall left to break, you must break it", () => {
  const h = position([["red", "square", "D4"], ["blue", "square", "A1"], ["yellow", "round", "G7"]], around("A1"), three);
  ok(move(h, "D4", "D5"));
  ok(build(h, "D5", "D6"));
  assert.equal(h.state.turn, "blue");
  assert.equal(h.state.breaking, true);
  assert.deepEqual(buttons(h, "blue"), [], "nothing to decide");
  assert.deepEqual(goes(h, "A1"), ["A2", "A3", "B1", "C1"]);
});

test("the game ends when no area has two players' pieces in it, and the most squares win", () => {
  // A wall across the board between rows 3 and 4, but for the last square.
  const line = ["A", "B", "C", "D", "E", "F"].map((c): [string, string] => [`${c}3`, `${c}4`]);
  const h = position([["red", "square", "G2"], ["blue", "square", "D6"], ["blue", "round", "A7"]], line);
  ok(move(h, "G2", "G3"));
  ok(build(h, "G3", "G4"));
  assert.deepEqual(h.result, { winners: ["blue"], reason: "Everyone is walled off. Blue 28, Red 21.", points: { blue: 1 } });
  assert.equal(h.status("red"), "Blue wins");
  assert.match(reason(move(h, "D6", "D5")), /game is over/);
});

test("the last move of all ends the game, and shared areas count for nobody", () => {
  // Red's last move shuts it in at A1; blue is shut in at G7; both share C1 to D1.
  const h = position(
    [["red", "square", "A2"], ["blue", "square", "G7"], ["red", "round", "C1"], ["blue", "round", "D1"]],
    [["A1", "B1"], ...around("G7"), ["C1", "B1"], ["C1", "C2"], ["D1", "E1"], ["D1", "D2"]],
  );
  ok(move(h, "A2", "A1"));
  ok(build(h, "A1", "A2"));
  assert.deepEqual(h.result, { winners: ["red", "blue"], reason: "Everyone is walled off or stuck. Red 1, Blue 1.", points: { red: 1, blue: 1 } });
  assert.equal(h.status(null), "Red and Blue win");
});

test("two pieces shut in together don't hold up the end, though others can still move", () => {
  // From a real game: only E6 and E7 are shared, and neither piece can move.
  const built = (
    "B1B2 C1C2 F1F2 A2A3 C2C3 F2F3 G2G3 A3A4 B3B4 C3C4 E3E4 A4A5 E4E5 F4F5 C5C6 D5D6 E5E6 A6A7 B6B7 " +
    "C1D1 B2C2 B3C3 B4C4 A3B3 E3F3 F3G3 D4E4 D5E5 F5G5 D6E6 F6G6 E6F6 D7E7 E7F7 A7B7 B7C7"
  ).split(" ").map((w): [string, string] => [w.slice(0, 2), w.slice(2)]);
  const h = position(
    [
      ["red", "round", "C2"], ["red", "round", "G2"], ["red", "square", "A6"], ["red", "square", "E6"],
      ["blue", "round", "C1"], ["blue", "square", "G3"], ["blue", "square", "A7"], ["blue", "round", "E7"],
    ],
    built,
  );
  assert.deepEqual(goes(h, "E6"), []);
  ok(move(h, "A6", "B6"));
  ok(build(h, "B6", "A6"));
  assert.deepEqual(h.result, { winners: ["red"], reason: "Everyone is walled off or stuck. Red 26, Blue 19.", points: { red: 1 } });
});

test("a shared area where someone can still move goes on, and so does one a wallbreak could open", () => {
  // Rows 6 and 7 of column E, walled off: with E5 too, red's piece has room.
  const room = (top: string): [string, string][] => [
    ["E7", "D7"], ["E7", "F7"], ["E6", "D6"], ["E6", "F6"], ["E5", "D5"], ["E5", "F5"], [top, `E${Number(top[1]) - 1}`],
  ];
  const pieces = (more: [Seat, Kind, string][] = []): [Seat, Kind, string][] => [
    ["red", "square", "E6"], ["blue", "round", "E7"], ["red", "round", "A1"], ...more,
  ];
  const open = position(pieces(), room("E5"));
  ok(move(open, "A1", "A2"));
  ok(build(open, "A2", "A3"));
  assert.equal(open.result, null);

  const stuck = () => position(pieces([["yellow", "round", "E5"]]), room("E5"), three);
  const h = stuck();
  ok(move(h, "A1", "A2"));
  ok(build(h, "A2", "A3"));
  assert.equal(h.result, null, "there are walls to break yet");
  const spent = stuck();
  spent.edit((s) => (s.breaks = { red: 0, blue: 0, yellow: 0 }));
  ok(move(spent, "A1", "A2"));
  ok(build(spent, "A2", "A3"));
  assert.match(spent.result!.reason, /^Everyone is walled off or stuck/);
});

test("the same number of squares: the largest single area wins, and unclaimed land is nobody's", () => {
  // Red: A1–A2 and G1. Blue: A7, B7, C7 in one. The rest is empty.
  const h = position(
    [["red", "square", "A2"], ["red", "round", "G1"], ["blue", "square", "A7"], ["blue", "round", "C7"]],
    [["A2", "B2"], ["A2", "A3"], ...around("G1"), ["A7", "A6"], ["B7", "B6"], ["C7", "C6"], ["C7", "D7"]],
  );
  ok(move(h, "A2", "A1"));
  ok(build(h, "A1", "B1"));
  assert.deepEqual(h.result, {
    winners: ["blue"],
    reason: "Everyone is walled off. Blue 3, Red 3. The largest single area, of 3, decides it.",
    points: { blue: 1 },
  });
});

// ---------------------------------------------------------------- time

test("the first piece isn't timed; then there are 90 seconds to place a piece", () => {
  const h = newGame();
  h.clock(300_000);
  assert.equal(h.state.toPlace.length, 3);
  const first = h.state.turn;
  ok(h.move(first, wallInHand(h).id, on("D4")));
  const second = h.state.turn;
  assert.equal(h.status(second), "Place a piece · 90 s");
  h.clock(1500);
  assert.equal(h.status(second), "Place a piece · 89 s");
  assert.match(h.status(first), /to place a piece · 89 s$/);
  h.clock(88_499);
  assert.equal(h.state.toPlace.length, 2);
  h.clock(1);
  assert.equal(h.state.toPlace.length, 1, "placed for them");
  assert.ok(h.log.some((l) => /ran out of time/.test(l)));
  placeAll(h);
  assert.equal(h.status(first), "Move a piece · 90 s");
});

test("moving and building share the 90 seconds; when they're up, a random wall beside the piece", () => {
  const h = position([["red", "square", "D4"], ["blue", "square", "G7"]]);
  h.clock(30_000);
  ok(move(h, "D4", "D5"));
  assert.equal(h.status("red"), "Build a wall beside it · 60 s", "the same clock runs on");
  h.clock(59_999);
  assert.equal(h.state.phase, "build");
  h.clock(1);
  assert.equal(h.state.turn, "blue");
  assert.equal(walls(h), 1);
  assert.equal(["C5", "E5", "D4", "D6"].filter((s) => hasWall(h, "D5", s)).length, 1);
  assert.equal(h.status("blue"), "Move a piece · 90 s", "their clock starts afresh");
});

test("time's up to move: a random move and a wall, without breaking one if there's another way", () => {
  for (let i = 0; i < 5; i++) {
    const h = position([["red", "square", "D4"], ["blue", "square", "G7"], ["yellow", "square", "A7"]], around("D4", "D5"), three);
    h.clock(i * 1000);
    ok(h.press("red", "break"));
    h.clock(90_000 - i * 1000);
    assert.equal(h.state.turn, "blue");
    assert.equal(h.state.breaks.red, 1);
    assert.equal(h.state.breaking, false);
    assert.equal(walls(h), 4);
  }
});

test("with no limit, nothing happens however long it takes", () => {
  const h = position([["red", "square", "D4"], ["blue", "square", "G7"]], [], { options: { turnTime: "none" } });
  h.clock(3_600_000);
  assert.equal(h.status("red"), "Move a piece");
  ok(move(h, "D4", "D5"));
  h.clock(3_600_000);
  assert.equal(h.status("red"), "Build a wall beside it");
  assert.equal(h.log.filter((l) => /ran out/.test(l)).length, 0);
});

test("whenever time runs out, the random wall is beside the piece that moved, where there was none", () => {
  for (let seed = 1; seed <= 20; seed++) {
    const h = newGame(seed % 2 ? ["red", "blue"] : ["red", "blue", "yellow"], {}, seed);
    ok(h.move(h.state.turn, wallInHand(h).id, on("D4")));
    for (let turn = 0; turn < 90 && !h.result; turn++) {
      const before = new Set([...h.table.objects({ zone: "walls-across" }), ...h.table.objects({ zone: "walls-along" })].map((o) => o.id));
      const were = new Map(h.table.objects({ zone: "board" }).map((o) => [o.id, JSON.stringify(o.location)]));
      const placing = h.state.phase === "place";
      // Half the time the player moves, and only the wall is left to chance.
      const mine = h.table.objects({ owner: h.state.turn, zone: "board" });
      const mover = turn % 2 && !placing ? mine.find((o) => h.hints(h.state.turn, o.id).length) : undefined;
      if (mover) ok(h.move(h.state.turn, mover.id, h.hints(h.state.turn, mover.id)[0]!));
      h.clock(90_000);
      if (placing) continue;
      const moved = h.table.objects({ zone: "board" }).filter((o) => were.get(o.id) !== JSON.stringify(o.location));
      const built = [...h.table.objects({ zone: "walls-across" }), ...h.table.objects({ zone: "walls-along" })].filter((o) => !before.has(o.id));
      assert.equal(moved.length, 1, `seed ${seed}, turn ${turn}`);
      assert.equal(built.length, 1);
      if (mover) assert.equal(moved[0]!.id, mover.id);
      const piece = nameOf((moved[0]!.location as { cell: Cell }).cell);
      const beside = internals.sidesOf(built[0]!.location as Parameters<typeof internals.sidesOf>[0]).map(nameOf);
      assert.ok(beside.includes(piece), `seed ${seed}: ${piece} moved, the wall is between ${beside.join(" and ")}`);
      assert.ok(h.log.includes(`${built[0]!.owner === "red" ? "Red" : built[0]!.owner === "blue" ? "Blue" : "Yellow"} builds a wall between ${beside.join(" and ")}`));
    }
    assert.ok(h.result, "it ends");
  }
});

// ---------------------------------------------------------------- resigning

const resign = (h: H, seat: Seat) => ok(h.press(seat, "resign"));

test("two players: either may resign in anyone's turn, and the other wins", () => {
  for (const seat of ["red", "blue"] as const) {
    const h = newGame();
    placeAll(h);
    resign(h, seat);
    const winner = seat === "red" ? "blue" : "red";
    const name = seat === "red" ? "Red" : "Blue";
    assert.deepEqual(h.result, { winners: [winner], reason: `${name} resigned.`, points: { [winner]: 1 } });
    h.clock(200_000);
  }
});

test("three players: whoever resigns is out, in any part of a turn, and the others play on", () => {
  const three: Seat[] = ["red", "blue", "yellow"];
  const pieces: [Seat, Kind, string][] = [["red", "round", "A1"], ["blue", "round", "D4"], ["yellow", "round", "G7"]];
  const left = (h: H, seat: Seat) => h.table.objects().filter((o) => o.owner === seat && !o.proto!.endsWith("-wall")).length;

  // In their own turn, with a wall in hand: it goes, and the next player moves.
  const own = position(pieces, [], { seats: three });
  ok(move(own, "A1", "A2"));
  resign(own, "red");
  assert.equal(own.result, null);
  assert.equal(left(own, "red"), 0);
  assert.equal(own.table.pile("red-tray").objects.length, 0);
  assert.deepEqual([own.state.turn, own.state.phase], ["blue", "move"]);
  ok(move(own, "D4", "D5"));
  ok(build(own, "D5", "D6"));
  assert.equal(own.state.turn, "yellow");
  assert.equal(own.press("red", "resign").ok, false, "only once");

  // In someone else's, between moving and building: they finish it.
  const others = position(pieces, [], { seats: three });
  ok(move(others, "A1", "A2"));
  resign(others, "blue");
  assert.deepEqual([others.state.turn, others.state.phase], ["red", "build"]);
  ok(build(others, "A2", "A3"));
  assert.equal(others.state.turn, "yellow");
  assert.ok(hasWall(others, "A2", "A3"));
  resign(others, "yellow");
  assert.deepEqual(others.result?.winners, ["red"]);

  // It can be what leaves the others walled off from each other.
  const apart = position(pieces, around("G7"), { seats: three });
  resign(apart, "blue");
  assert.equal(apart.result?.reason, "Everyone is walled off. Red 48, Yellow 1.");
});

test("resigning while pieces are being placed: the others place theirs", () => {
  for (const who of [0, 1, 2]) {
    const h = newGame(["red", "blue", "yellow"]);
    const seat = h.state.order[who]!;
    resign(h, seat);
    placeAll(h);
    assert.equal(h.state.phase, "move");
    assert.equal(h.table.objects({ zone: "board" }).length, 4);
    assert.ok(h.state.order.length === 2 && !h.state.order.includes(seat));
  }
});

// ---------------------------------------------------------------- the computer

const LEVEL_NAMES = ["easy", "medium", "hard"] as const;

// Squares and walls as think.ts numbers them.
const square = (name: string) => at(name).col + at(name).row * WIDE;
const wallNumber = (a: string, b: string) => 2 * Math.min(square(a), square(b)) + (at(a).row === at(b).row ? 0 : 1);

/**
 * The turn a level takes in a position, as player 0 of two, or of three if a
 * third has pieces: never a slip. With `moved`, the move is made, and this is the wall.
 */
function turnOf(level: Level, pieces: [player: number, kind: Kind, square: string][], built: [string, string][], moved: string | null = null, seed = 1): Turn {
  const players = Math.max(...pieces.map(([p]) => p)) + 1;
  const seen = {
    pieces: pieces.map(([owner, kind, name]) => ({ owner, round: kind === "round", at: square(name) })),
    walls: built.map(([a, b]) => wallNumber(a, b)),
    breaks: new Array<number>(players).fill(players > 2 ? 1 : 0),
  };
  const done: Done = { moved: moved === null ? null : square(moved), breaking: false, choices: [] };
  return choose(seen, 0, done, { ...LEVELS[level][players - 2]!, slips: 0 }, seededRandom(seed))!;
}

/** A wall across the board between rows 3 and 4, but for the last square: 21 squares on one side, 28 on the other. */
const across = ["A", "B", "C", "D", "E", "F"].map((c): [string, string] => [`${c}3`, `${c}4`]);

test("the computer ends the game when that wins it, and not when that loses it", () => {
  for (const level of LEVEL_NAMES) {
    for (let seed = 1; seed <= 4; seed++) {
      // On the larger side: to G4, and the last wall.
      const wins = turnOf(level, [[0, "square", "F4"], [0, "round", "B6"], [1, "square", "D2"], [1, "round", "B1"]], across, null, seed);
      assert.deepEqual([wins.from, wins.to, wins.wall], [square("F4"), square("G4"), wallNumber("G4", "G3")], level);
      // On the smaller side, the same wall would lose.
      const loses = turnOf(level, [[0, "square", "F3"], [0, "round", "B1"], [1, "square", "D5"], [1, "round", "B6"]], across, null, seed);
      assert.notEqual(loses.wall, wallNumber("G4", "G3"), level);
    }
  }
});

test("the computer's wall goes with its move: it doesn't wall itself in", () => {
  // Its □ has gone to A2, and can build toward B2 or toward A1. The first shuts it in with A1.
  const pieces: [number, Kind, string][] = [[0, "square", "A2"], [0, "round", "E5"], [1, "square", "D4"], [1, "round", "F2"]];
  for (const level of LEVEL_NAMES) {
    for (let seed = 1; seed <= 4; seed++) {
      assert.equal(turnOf(level, pieces, [["A2", "A3"], ["A1", "B1"]], "A2", seed).wall, wallNumber("A2", "A1"), level);
    }
  }
});

/** The computer does whatever is left of a turn. What it did, a step at a time. */
function finishTurn(h: H) {
  const seat = h.state.turn;
  const did: string[] = [];
  for (let building = false; !building && !h.result; ) {
    building = h.state.phase === "build";
    const step = h.bot(seat);
    assert.ok(step && (step.kind === "move" || step.kind === "button"), `${seat} has nothing to do`);
    ok(step.kind === "move" ? h.move(seat, step.object, step.to) : h.press(seat, step.button));
    did.push(step.kind === "move" ? (building ? "build" : "move") : step.button.replace(/:.*/, ""));
  }
  return did;
}

/** A turn by hand, so that the next one is the computer's to take. */
const after = (h: H, from: string, to: string, beside: string) => {
  ok(move(h, from, to));
  ok(build(h, to, beside));
  return h;
};

test("with three, the computer breaks a wall when it pays: first the button, then the move", () => {
  for (const level of ["medium", "hard"] as const) {
    // Red's □ is in a room of two squares, and its ○ shut in; the others have the rest of the board.
    const h = position(
      [["red", "square", "A1"], ["red", "round", "G7"], ["blue", "square", "F4"], ["blue", "round", "F2"], ["yellow", "square", "E6"], ["yellow", "round", "G4"]],
      [["A1", "B1"], ["A2", "B2"], ["A2", "A3"], ...around("G7")],
      { seats: ["yellow", "red", "blue"], options: { level } },
    );
    after(h, "E6", "E7", "D7");
    assert.deepEqual(finishTurn(h), ["break", "move", "build"], level);
    assert.equal(h.state.breaks.red, 0);
    assert.equal(walls(h), 6, "one broken, one built");
    assert.equal(h.state.turn, "blue");
    assert.deepEqual(finishTurn(h), ["move", "build"], "nothing worth breaking for blue");
  }
});

test("walled in, the computer breaks a wall without being asked; with one round either corner, it says which", () => {
  const h = position([["red", "square", "D4"], ["blue", "square", "A1"], ["yellow", "round", "G7"]], around("A1"), three);
  ok(move(h, "D4", "D5"));
  ok(build(h, "D5", "D6"));
  assert.equal(h.state.breaking, true);
  assert.deepEqual(finishTurn(h), ["move", "build"]);
  assert.equal(h.state.breaks.blue, 0);
  assert.equal(h.state.turn, "yellow");

  const corner = position([["red", "round", "D4"], ["blue", "square", "G7"], ["yellow", "square", "A7"]], [["D4", "E4"], ["D3", "E3"]], { seats: ["yellow", "red", "blue"] });
  after(corner, "A7", "A6", "A5");
  ok(corner.press("red", "break"));
  ok(move(corner, "D4", "E3"));
  assert.deepEqual(finishTurn(corner), ["break", "build"]);
  assert.equal(walls(corner), 3);
  assert.equal(corner.state.turn, "blue");
});

type Player = Level | "anyhow";

/**
 * Plays a whole game: in each seat a computer, or someone who does anything that's
 * allowed ("anyhow"). Each level has a table of its own to think at, as the level is
 * the table's; they're dealt alike and kept the same. `midway` is called once, after
 * a few turns.
 */
function match(seed: number, players: Partial<Record<Seat, Player>>, options: Options = {}, midway?: (tables: H[]) => void): H {
  const seats = Object.keys(players) as Seat[];
  const rnd = seededRandom(seed);
  const tables = new Map<Player, H>();
  for (const who of Object.values(players)) {
    if (!tables.has(who)) tables.set(who, newGame(seats, { ...options, level: who === "anyhow" ? "easy" : who }, seed));
  }
  const all = [...tables.values()];
  const first = all[0]!;
  for (let steps = 0; !first.result; steps++) {
    assert.ok(steps < 1000, "it never ends");
    if (steps === 20) midway?.(all);
    const seat = first.state.turn;
    const h = tables.get(players[seat]!)!;
    let step = h.bot(seat);
    if (players[seat] === "anyhow") {
      const moves = h.table.objects({ owner: seat }).flatMap((o) => h.hints(seat, o.id).map((to) => ({ kind: "move" as const, object: o.id, to })));
      step = moves.length ? rnd.pick(moves) : { kind: "button", button: rnd.pick(buttons(h, seat)).id };
    }
    assert.ok(step && (step.kind === "move" || step.kind === "button"), `seed ${seed}: ${seat} has nothing to do`);
    for (const t of all) {
      const v: { ok: boolean } = step.kind === "move" ? t.move(seat, step.object, step.to) : t.press(seat, step.button);
      assert.ok(v.ok, `seed ${seed}: ${seat}'s ${JSON.stringify(step)}: ${reason(v)}`);
    }
  }
  return first;
}

const TWO: Seat[] = ["red", "blue"];
const THREE: Seat[] = ["red", "blue", "yellow"];
const seated = (seats: Seat[], one: Seat, who: Player, rest: Player) => Object.fromEntries(seats.map((s) => [s, s === one ? who : rest]));
const won = (h: H, seat: Seat) => h.result!.winners.length === 1 && h.result!.winners[0] === seat;

test("computers play each other to the end at every level, two and three of them, with a clock or without", () => {
  for (const level of LEVEL_NAMES) {
    for (const seats of [TWO, THREE]) {
      for (let seed = 1; seed <= 2; seed++) {
        const h = match(seed, seated(seats, "red", level, level), { turnTime: seed === 1 ? "none" : 90 });
        assert.match(h.result!.reason, /^Everyone is walled off|^Nobody can move/);
        for (const seat of seats) assert.equal(h.bot(seat), null, "nothing to do once it's over");
      }
    }
  }
});

test("when one of three resigns, the computers play on to the end", () => {
  for (const [seed, quitter] of [[1, "red"], [2, "blue"], [3, "yellow"]] as const) {
    const h = match(seed, seated(THREE, "red", "medium", "medium"), {}, (tables) => tables.forEach((t) => resign(t, quitter)));
    assert.deepEqual(h.state.resigned, [quitter]);
    assert.ok(!h.result!.winners.includes(quitter));
  }
});

test("every level beats someone who does anything that's allowed, in any seat", () => {
  for (const level of LEVEL_NAMES) {
    for (const seats of [TWO, THREE]) {
      for (const seat of seats) assert.ok(won(match(7, seated(seats, seat, level, "anyhow")), seat), `${level} as ${seat} of ${seats.length}`);
    }
  }
});

test("of two, each level mostly beats the one below it, in either seat", () => {
  for (const [better, worse] of [["medium", "easy"], ["hard", "medium"]] as const) {
    let wins = 0;
    // Who goes first is drawn, so the seeds see to that.
    for (let seed = 1; seed <= 5; seed++) for (const seat of TWO) if (won(match(seed, seated(TWO, seat, better, worse)), seat)) wins++;
    assert.ok(wins >= 8, `${better} won ${wins} of 10 against ${worse}`);
  }
});

test("of three, a level against two of the one below wins half the time, where a third would be its share", () => {
  for (const [better, worse] of [["medium", "easy"], ["hard", "medium"]] as const) {
    let wins = 0;
    for (let seed = 1; seed <= 8; seed++) for (const seat of THREE) if (won(match(seed, seated(THREE, seat, better, worse)), seat)) wins++;
    assert.ok(wins >= 12, `${better} won ${wins} of 24 against two at ${worse}`);
  }
});
