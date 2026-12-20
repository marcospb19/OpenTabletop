import { test } from "node:test";
import assert from "node:assert/strict";
import type { UiNode } from "../../sdk/src/index.ts";
import { harness } from "../../sdk/testing/harness.ts";
import game from "./game.ts";

type Seat = "p1" | "p2" | "p3" | "p4";
const two = (opts: { seed?: number; options?: { target?: 50 | 100 | 150 } } = {}) => harness(game, { seats: ["p1", "p2"], ...opts });
type H = ReturnType<typeof two>;

const reason = (r: ReturnType<H["move"]>) => (r as { reason: string }).reason;
const id = (h: H, tile: string) => h.table.objects().find((o) => o.proto === tile)!.id;
const where = (h: H, tile: string) => h.table.object(id(h, tile))!.location;
const handOf = (h: H, seat: Seat) => h.table.pile(`hand-${seat}`).objects.map((t) => t.proto);

/** Deals these hands instead (the rest go back to the boneyard, face down), `seat` to move. */
function deal(h: H, seat: Seat, hands: Partial<Record<Seat, string[]>>, lead: string | null = null) {
  for (const t of h.table.objects()) {
    h.table.move(t.id, { zone: "boneyard" });
    h.table.flip(t.id, false);
  }
  for (const [s, tiles] of Object.entries(hands)) for (const t of tiles) h.table.move(id(h, t), { zone: `hand-${s as Seat}` });
  h.edit((s) => {
    s.turn = seat;
    s.lead = lead as never;
    s.ends = [];
    s.over = null;
  });
}

/** Two open ends showing these pips, far enough apart not to turn a corner. */
const ends = (left: number, right: number) => [
  { x: -6, z: 0, dx: -1, dz: 0, pip: left },
  { x: 6, z: 0, dx: 1, dz: 0, pip: right },
];

const empty = (h: H) => {
  for (const t of h.table.pile("boneyard").objects) h.table.remove(t.id);
};

const play = (h: H, seat: Seat, tile: string, x = 0, z = 0) => h.move(seat, id(h, tile), { free: [x, 0, z] });

test("two players draw seven each, the rest face down; the highest double opens", () => {
  const h = two();
  assert.equal(handOf(h, "p1").length, 7);
  assert.equal(handOf(h, "p2").length, 7);
  const boneyard = h.table.pile("boneyard").objects;
  assert.equal(boneyard.length, 14);
  assert.ok(boneyard.every((t) => !t.faceUp));
  const dealt = [...handOf(h, "p1"), ...handOf(h, "p2")];
  const doubles = dealt.filter((t) => t[0] === t[2]).sort().reverse();
  assert.equal(h.state.lead, doubles[0], "the highest double leads");
  assert.ok(handOf(h, h.state.turn).includes(h.state.lead!));
  assert.equal(h.status(h.state.turn), `Open with the ${h.state.lead!.replace("-", "|")}`);
});

test("three or four players draw five each", () => {
  const h = harness(game);
  for (const s of ["p1", "p2", "p3", "p4"] as const) assert.equal(h.table.pile(`hand-${s}`).objects.length, 5);
  assert.equal(h.table.pile("boneyard").objects.length, 8);
  assert.deepEqual(h.state.order, ["p1", "p3", "p2", "p4"], "to the left, round the table");
});

test("the opening double lies crosswise in the middle, and tiles go on the end they match", () => {
  const h = two();
  deal(h, "p1", { p1: ["6-6", "6-4", "2-1"], p2: ["6-3", "5-5", "0-0"] }, "6-6");
  assert.equal(reason(play(h, "p1", "6-4")), "Open with the 6|6.");
  assert.ok(play(h, "p1", "6-6", 10, 10).ok);
  assert.deepEqual(where(h, "6-6"), { free: [0, 0, 0], turn: 0 });
  assert.equal(h.state.turn, "p2");

  assert.equal(reason(play(h, "p2", "5-5")), "The 5|5 doesn't match either end.");
  // Dropped on the right, it goes on the right: along the line, its six against the double.
  assert.ok(play(h, "p2", "6-3", 8, 0).ok);
  assert.deepEqual(where(h, "6-3"), { free: [4.65, 0, 0], turn: 270 });
  assert.deepEqual(h.state.ends.map((e) => e.pip), [6, 3]);
  assert.equal(h.state.ends[1]!.x, 7.65);

  // Only the left end takes the 6|4, wherever it's dropped.
  assert.ok(play(h, "p1", "6-4", 20, 0).ok);
  assert.deepEqual(where(h, "6-4"), { free: [-4.65, 0, 0], turn: 90 });
  assert.deepEqual(h.state.ends.map((e) => e.pip), [4, 3]);
  assert.deepEqual(h.log.slice(-3), ["Player 1 plays 6|6", "Player 2 plays 6|3", "Player 1 plays 6|4"]);
});

test("a tile that matches both ends goes on the nearer", () => {
  const h = two();
  deal(h, "p1", { p1: ["4-2", "3-0"], p2: ["6-5"] });
  h.edit((s) => (s.ends = ends(4, 4)));
  assert.ok(play(h, "p1", "4-2", -9, 0).ok);
  assert.deepEqual(h.state.ends.map((e) => e.pip), [2, 4]);
});

test("you draw only when you can't play", () => {
  const h = two();
  deal(h, "p1", { p1: ["6-1"], p2: ["0-0"] });
  h.edit((s) => (s.ends = ends(6, 5)));
  const bone = h.table.pile("boneyard").objects[0]!;
  assert.equal(reason(h.move("p1", bone.id, { zone: "hand-p1" })), "You have a tile you can play.");
  assert.deepEqual(h.hints("p1", bone.id), []);
  assert.deepEqual(h.hints("p1", id(h, "6-1")), [{ free: [-9.15, 0, 0], turn: 90 }]);

  h.edit((s) => (s.ends = ends(4, 5)));
  assert.equal(h.status("p1"), "You can't play: draw from the boneyard");
  assert.deepEqual(h.hints("p1", bone.id), [{ zone: "hand-p1" }]);
  assert.equal(reason(h.move("p1", bone.id, { free: [0, 0, 0] })), "Draw tiles into your hand.");
  assert.ok(h.move("p1", bone.id, { zone: "hand-p1" }).ok);
  assert.equal(handOf(h, "p1").length, 2);
  assert.equal(h.log.at(-1), "Player 1 draws a tile");
  assert.match(h.logFor("p1").at(-1)!, /^You drew \d\|\d$/);
  assert.equal(h.state.turn, "p1", "still to play");
});

test("with nothing to play or draw, you pass", () => {
  const h = two();
  deal(h, "p1", { p1: ["2-0"], p2: ["6-1", "5-5"] });
  empty(h);
  h.edit((s) => (s.ends = ends(6, 4)));
  assert.equal(h.status("p1"), "You can't play or draw: pass");
  assert.ok(h.ui("p1").some((p) => p.id === "pass"));
  assert.ok(!h.ui("p2").some((p) => p.id === "pass"));
  assert.ok(h.press("p1", "pass").ok);
  assert.equal(h.state.turn, "p2");
  assert.equal(h.log.at(-1), "Player 1 can't play and passes");
});

test("near the edge, the line turns a corner", () => {
  const h = two();
  deal(h, "p1", { p1: ["6-2", "0-0"], p2: ["2-2", "5-1"] });
  h.edit((s) => (s.ends = [{ x: -6, z: 0, dx: -1, dz: 0, pip: 0 }, { x: 22, z: 0, dx: 1, dz: 0, pip: 6 }]));
  // Straight on, it would fit, but leave no room to turn after it.
  assert.ok(play(h, "p1", "6-2", 22, 0).ok);
  // Turned toward -Z, its six (its top) against the end, toward +Z.
  assert.deepEqual(where(h, "6-2"), { free: [23.65, 0, -1.5], turn: 180 });
  assert.deepEqual(h.state.ends[1], { x: 23.65, z: -4.5, dx: 0, dz: -1, pip: 2 });
});

test("a double goes crosswise if it can; at a corner, it turns like any tile", () => {
  const h = two();
  deal(h, "p1", { p1: ["0-0", "5-4"], p2: ["2-2", "6-6"] });
  h.edit((s) => (s.turn = "p2"));
  h.edit((s) => (s.ends = [{ x: -6, z: 0, dx: -1, dz: 0, pip: 6 }, { x: 18, z: 0, dx: 1, dz: 0, pip: 2 }]));
  assert.ok(play(h, "p2", "2-2", 18, 0).ok);
  assert.deepEqual(where(h, "2-2"), { free: [19.65, 0, 0], turn: 0 });
  assert.deepEqual(h.state.ends[1], { x: 21.15, z: 0, dx: 1, dz: 0, pip: 2 });
  h.edit((s) => (s.turn = "p2"));
  h.edit((s) => (s.ends[0] = { x: -26, z: 0, dx: -1, dz: 0, pip: 6 }));
  assert.ok(play(h, "p2", "6-6", -26, 0).ok);
  assert.deepEqual(where(h, "6-6"), { free: [-27.65, 0, 1.5], turn: 0 });
  assert.deepEqual(h.state.ends[0], { x: -27.65, z: 4.5, dx: 0, dz: 1, pip: 6 });
});

test("an end turns where the line is in the way", () => {
  const h = two();
  deal(h, "p1", { p1: ["6-6", "6-1"], p2: ["5-4"] }, "6-6");
  assert.ok(play(h, "p1", "6-6").ok);
  // Pretend the right end has come round and is heading back at the double.
  h.edit((s) => {
    s.turn = "p1";
    s.ends[1] = { x: 9, z: 0, dx: -1, dz: 0, pip: 6 };
  });
  // Straight on, it would just miss the double, but couldn't turn after it.
  assert.ok(play(h, "p1", "6-1", 9, 0).ok);
  assert.deepEqual(where(h, "6-1"), { free: [7.35, 0, 1.5], turn: 0 }, "round the corner, toward +Z");
});

test("playing your last tile scores everyone else's pips; hands go face up; the winner leads next", () => {
  const h = two();
  deal(h, "p1", { p1: ["6-6"], p2: ["3-2", "1-0"] }, "6-6");
  assert.ok(play(h, "p1", "6-6").ok);
  assert.equal(h.result, null, "the match goes on");
  assert.equal(h.state.over?.points, 6);
  assert.equal(h.state.over?.reason, "Player 1 plays their last tile. Player 1 scores 6.");
  // Laid out face up in front of Player 2 (the far side), reading the right way up for them.
  assert.deepEqual(where(h, "3-2"), { free: [1.7, 0, -24], turn: 180 });
  assert.deepEqual(where(h, "1-0"), { free: [-1.7, 0, -24], turn: 180 });
  assert.ok([id(h, "3-2"), id(h, "1-0")].every((t) => h.table.object(t)!.faceUp));
  assert.equal(h.table.pile("hand-p2").objects.length, 0);
  assert.ok(h.view("p1").some((o) => o.proto === "3-2"), "everyone sees them");
  assert.equal(h.status("p2"), "Player 1 wins the round");
  assert.equal(reason(play(h, "p2", "3-2")), "The round is over.");

  assert.ok(h.press("p2", "next").ok);
  assert.equal(h.match.game, 2);
  assert.deepEqual(h.match.history[0]!.result.points, { p1: 6 });
  assert.equal(h.state.turn, "p1");
  assert.equal(h.state.lead, null, "any tile");
  assert.equal(h.status("p1"), "Your lead: play any tile");
  const score = h.ui("p1").find((p) => p.id === "score")!.body[0] as Extract<UiNode, { kind: "table" }>;
  assert.deepEqual(score.rows.map((r) => r[2]), [6, 0]);
});

test("a blocked game goes to the lightest hand", () => {
  const h = two();
  deal(h, "p1", { p1: ["6-5", "2-0"], p2: ["3-3", "3-1"] });
  empty(h);
  h.edit((s) => (s.ends = ends(6, 4)));
  assert.ok(play(h, "p1", "6-5").ok);
  assert.equal(h.state.over?.winner, "p1");
  assert.equal(h.state.over?.points, 10);
  assert.equal(h.state.over?.reason, "The game is blocked; Player 1 has the lightest hand. Player 1 scores 10.");
});

test("reaching the target ends the match", () => {
  const h = two({ options: { target: 50 } });
  deal(h, "p1", { p1: ["6-6"], p2: ["6-5", "6-4", "5-4", "6-3", "5-5", "4-4"] }, "6-6");
  assert.ok(play(h, "p1", "6-6").ok);
  assert.deepEqual(h.result?.winners, ["p1"]);
  assert.equal(h.result?.next, undefined);
  assert.match(h.result!.reason, /Player 1 reaches 50: Player 1 57, Player 2 0\.$/);
  assert.equal(h.status("p2"), "Player 1 wins");
});

test("the line keeps to its part of the table, and no tile overlaps another, even with hands laid out", () => {
  for (const seats of [["p1", "p2"], ["p1", "p2", "p3", "p4"]] as Seat[][]) {
    for (let seed = 1; seed <= 25; seed++) {
      const h = harness(game, { seats, seed });
      const played = new Set<string>();
      for (let moves = 0; !h.state.over && !h.result; moves++) {
        assert.ok(moves < 200, "the round ends");
        const seat = h.state.turn;
        const tiles = h.table.pile(`hand-${seat}`).objects;
        const playable = tiles.map((t) => ({ t, at: h.hints(seat, t.id)[0] })).find((x) => x.at);
        if (playable) {
          assert.ok(h.move(seat, playable.t.id, playable.at!).ok);
          played.add(playable.t.id);
        }
        else if (h.table.pile("boneyard").objects.length) assert.ok(h.move(seat, h.table.pile("boneyard").objects[0]!.id, { zone: `hand-${seat}` }).ok);
        else assert.ok(h.press(seat, "pass").ok);
      }
      const boxes = h.table.objects().flatMap((o) => {
        const l = o.location;
        if (!("free" in l)) return [];
        const across = l.turn! % 180 === 0;
        const [w, d] = across ? [3, 6] : [6, 3];
        return [{ line: played.has(o.id), x0: l.free[0] - w / 2, x1: l.free[0] + w / 2, z0: l.free[2] - d / 2, z1: l.free[2] + d / 2 }];
      });
      for (const b of boxes) {
        const inside = b.x0 >= -30 && b.x1 <= 30 && b.z0 >= -20 && b.z1 <= 20;
        assert.equal(inside, b.line, `seed ${seed}: the line inside the play area, hands laid out beyond it`);
      }
      boxes.forEach((a, i) =>
        boxes.slice(i + 1).forEach((b) => {
          const overlap = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 0.01 && Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0) > 0.01;
          assert.ok(!overlap, `seed ${seed}, ${seats.length} players: tiles overlap`);
        }),
      );
    }
  }
});

test("tiles aren't turned over, and the line stays put", () => {
  const h = two();
  deal(h, "p1", { p1: ["6-6", "6-1"], p2: ["3-2"] }, "6-6");
  assert.equal((h.act({ kind: "flip", seat: "p1", object: id(h, "6-1") }) as { reason: string }).reason, "Tiles aren't turned over.");
  assert.ok(play(h, "p1", "6-6").ok);
  h.edit((s) => (s.turn = "p1"));
  assert.equal(reason(h.move("p1", id(h, "6-6"), { free: [5, 0, 5] })), "The line stays as it is.");
});
