import { test } from "node:test";
import assert from "node:assert/strict";
import { buttonsIn } from "../../sdk/src/index.ts";
import { harness, seededRandom } from "../../sdk/testing/harness.ts";
import game, { type State } from "./game.ts";
import { most, score, scores, usable } from "./score.ts";
import { type Level, chance, decide } from "./think.ts";

type H = ReturnType<typeof harness<typeof game.manifest, State>>;
type Seat = "p1" | "p2" | "p3" | "p4";

type Place = "tray" | "selected" | "set-aside";
const dice = (h: H, place: Place, seat: Seat = "p1") => h.table.pile(`${place}-${seat}`).objects;
const values = (h: H, place: Place, seat?: Seat) => dice(h, place, seat).map((d) => d.value).sort();

/** Throws whatever Roll throws, landing on `faces`. */
function roll(h: H, seat: Seat, ...faces: number[]) {
  h.rig(...faces);
  assert.ok(h.press(seat, "roll").ok);
}

/** Drags a tray die showing each of `faces` to the selected area. */
function select(h: H, seat: Seat, ...faces: number[]) {
  for (const f of faces) {
    const die = dice(h, "tray", seat).find((d) => d.value === f)!;
    assert.ok(h.move(seat, die.id, { zone: `selected-${seat}` }).ok, `select ${f}`);
  }
}

const buttons = (h: H, seat: Seat) =>
  Object.fromEntries(
    h.ui(seat).flatMap((p) => p.body).flatMap((n) => (n.kind === "row" ? n.children : [n]))
      .flatMap((n) => (n.kind === "button" ? [[n.id, n.disabled ? null : n.label]] : [])),
  );

test("every scoring combination", () => {
  assert.equal(score([1]), 100);
  assert.equal(score([5]), 50);
  assert.equal(score([1, 2, 3, 4, 5]), 500);
  assert.equal(score([2, 3, 4, 5, 6]), 750);
  assert.equal(score([1, 2, 3, 4, 5, 6]), 1500);
  assert.equal(score([1, 1, 1]), 1000);
  for (const f of [2, 3, 4, 5, 6]) assert.equal(score([f, f, f]), 100 * f, `three ${f}s`);
  assert.equal(score([4, 4, 4, 4]), 800);
  assert.equal(score([4, 4, 4, 4, 4]), 1600);
  assert.equal(score([4, 4, 4, 4, 4, 4]), 3200);
  assert.equal(score([1, 1, 1, 1]), 2000);
  assert.equal(score([1, 1, 1, 1, 1, 1]), 8000);
  assert.equal(score([1, 1]), 200, "a pair of 1s is two single 1s");
  assert.equal(score([5, 5]), 100);
  assert.equal(score([2, 2]), null, "other pairs are worth nothing");
  assert.equal(score([2, 2, 3, 3, 4, 4]), null, "nor are three pairs");
});

test("a selection scores its best split", () => {
  assert.equal(score([1, 2, 3, 4, 5, 5]), 550);
  assert.equal(score([1, 1, 1, 5]), 1050);
  assert.equal(score([5, 1, 1, 1, 1]), 2050);
  assert.equal(score([2, 3, 4, 5, 6, 1]), 1500, "the long straight, not 750 + 100");
  assert.equal(score([2, 3, 4, 5, 6, 5]), 800, "2 to 6 and a 5");
  assert.equal(score([5, 5, 5, 2, 3, 4]), null, "three 5s leave 2 3 4, which score nothing");
  assert.equal(score([1, 1, 1, 1, 5, 5]), 2100);
});

test("a selection with a die that scores nothing can't be taken", () => {
  assert.equal(score([]), null);
  assert.equal(score([1, 2]), null);
  assert.equal(score([2, 3, 4, 5]), null);
  assert.equal(score([1, 1, 1, 6]), null);

  const h = harness(game, { seats: ["p1", "p2"] });
  roll(h, "p1", 1, 2, 2, 2, 4, 6);
  select(h, "p1", 1, 2);
  assert.deepEqual(buttons(h, "p1"), { roll: null, secure: null });
  assert.equal(h.status("p1"), "These don't all score: add dice, or put some back");
  assert.equal(h.press("p1", "secure").ok, false);
  assert.equal(h.press("p1", "roll").ok, false);
  const two = dice(h, "selected").find((d) => d.value === 2)!;
  assert.ok(h.move("p1", two.id, { zone: "tray-p1" }).ok);
  assert.deepEqual(buttons(h, "p1"), { roll: "Roll 5 dice", secure: "Secure 100" });
});

test("only dice that can score in the roll can be selected", () => {
  assert.equal(usable([1, 2, 3, 3, 4, 6], 1), true);
  assert.equal(usable([1, 2, 3, 3, 4, 6], 3), false);
  assert.equal(usable([3, 3, 3, 4], 3), true);
  assert.equal(usable([1, 2, 3, 4, 5, 5], 2), true, "in a straight");
  assert.equal(usable([1, 2, 3, 4, 5, 5], 6), false);
  // Just the dice that are in some selection that scores.
  const rnd = seededRandom(2);
  for (let i = 0; i < 300; i++) {
    const values = Array.from({ length: rnd.int(1, 6) }, () => rnd.int(1, 6));
    const inSome = new Set<number>();
    for (let mask = 1; mask < 1 << values.length; mask++) {
      const some = values.filter((_, k) => mask & (1 << k));
      if (score(some) !== null) some.forEach((v) => inSome.add(v));
    }
    for (const v of values) assert.equal(usable(values, v), inSome.has(v), `${v} of ${values.join(" ")}`);
  }

  const h = harness(game, { seats: ["p1", "p2"] });
  roll(h, "p1", 1, 2, 3, 3, 4, 6);
  const three = dice(h, "tray").find((d) => d.value === 3)!;
  assert.deepEqual(h.hints("p1", three.id), []);
  assert.match((h.move("p1", three.id, { zone: "selected-p1" }) as { reason: string }).reason, /A 3 scores nothing/);
});

test("securing enough to win says so, and is the button that stands out", () => {
  const h = harness(game, { seats: ["p1", "p2"] });
  h.edit((s) => (s.secured["p1"] = 1900));
  roll(h, "p1", 1, 2, 2, 3, 4, 6);
  select(h, "p1", 1);
  assert.equal(h.status("p1"), "Secure 100 to win");
  assert.equal(buttons(h, "p1").secure, "Secure 100 and win");
});

test("the most a roll can score", () => {
  assert.equal(most([2, 3, 4, 6]), 0);
  assert.equal(most([1, 5, 2, 3, 3, 6]), 150);
  assert.equal(most([5, 5, 5, 2, 3, 4]), 500);

  const h = harness(game, { seats: ["p1", "p2"] });
  roll(h, "p1", 5, 1, 2, 3, 3, 6);
  select(h, "p1", 5);
  assert.equal(h.status("p1"), "Roll on, or secure 50 (150 if you take more)");
  select(h, "p1", 1);
  assert.equal(h.status("p1"), "Roll on, or secure 150", "nothing left behind");
});

test("a roll is a bust only with nothing to score", () => {
  assert.equal(scores([2, 3, 4, 6, 6, 2]), false);
  assert.equal(scores([2, 2, 3, 3, 4, 4]), false);
  assert.equal(scores([2, 3, 4, 6]), false);
  assert.equal(scores([2, 3, 4, 5, 6, 6]), true);
  assert.equal(scores([3, 3, 3, 2]), true);
  assert.equal(scores([6, 5]), true);
});

test("a turn: roll, set aside, roll on, secure", () => {
  const h = harness(game, { seats: ["p1", "p2"] });
  assert.equal(h.status("p1"), "Your turn: roll the dice");
  assert.deepEqual(buttons(h, "p1"), { roll: "Roll", secure: null });
  const die = dice(h, "tray")[0]!;
  assert.equal(h.move("p1", die.id, { zone: "selected-p1" }).ok, false, "nothing to select before the first roll");

  roll(h, "p1", 1, 5, 5, 2, 3, 6);
  assert.equal(h.status("p1"), "Pick dice that score");
  assert.deepEqual(h.hints("p1", die.id), [{ zone: "selected-p1" }]);
  select(h, "p1", 1, 5);
  assert.deepEqual(buttons(h, "p1"), { roll: "Roll 4 dice", secure: "Secure 150" });
  assert.equal(h.status("p1"), "Roll on, or secure 150 (200 if you take more)");
  assert.equal(h.status("p2"), "Player 1 is choosing dice");

  roll(h, "p1", 5, 3, 4, 6);
  assert.equal(h.state.turnPoints, 150);
  assert.deepEqual(values(h, "set-aside"), [1, 5]);
  assert.deepEqual(values(h, "tray"), [3, 4, 5, 6], "only the tray's dice were thrown");
  select(h, "p1", 5);
  assert.deepEqual(buttons(h, "p1"), { roll: "Roll 3 dice", secure: "Secure 200" });
  assert.ok(h.press("p1", "secure").ok);

  assert.equal(h.state.secured["p1"], 200);
  assert.equal(h.state.turn, "p2");
  assert.deepEqual(h.active, ["p2"]);
  assert.equal(h.status("p1"), "You secured 200. Player 2 to roll");
  assert.equal(h.status("p2"), "Player 1 secured 200. Your turn: roll the dice");
  assert.equal(dice(h, "tray").length, 6, "the dice go back to the tray");
  assert.deepEqual(h.log, ["Player 1 rolled 1 5 5 2 3 6", "Player 1 sets aside 1 5 for 150", "Player 1 rolled 5 3 4 6", "Player 1 secures 200, now at 200"]);
});

test("dice set aside earlier don't combine with new ones, and stay put", () => {
  const h = harness(game, { seats: ["p1", "p2"] });
  roll(h, "p1", 1, 2, 2, 3, 4, 6);
  select(h, "p1", 1);
  roll(h, "p1", 1, 1, 3, 4, 6);
  select(h, "p1", 1, 1);
  assert.equal(buttons(h, "p1").secure, "Secure 300", "two 1s and an earlier one: 300, not 1000");

  const aside = dice(h, "set-aside")[0]!;
  assert.deepEqual(h.hints("p1", aside.id), []);
  assert.match((h.move("p1", aside.id, { zone: "selected-p1" }) as { reason: string }).reason, /stay there/);
  assert.equal(h.move("p1", aside.id, { zone: "tray-p1" }).ok, false);
  const kept = dice(h, "selected")[0]!;
  assert.equal(h.move("p1", kept.id, { zone: "set-aside-p1" }).ok, false, "only the rules set dice aside");
});

test("a bust loses the turn's points only, and leaves the dice to be seen", () => {
  const h = harness(game, { seats: ["p1", "p2"] });
  h.edit((s) => (s.secured["p1"] = 500));
  roll(h, "p1", 1, 1, 1, 2, 3, 4);
  select(h, "p1", 1, 1, 1);
  roll(h, "p1", 2, 3, 4);
  assert.equal(h.state.secured["p1"], 500, "the secured points stay");
  assert.equal(h.state.turnPoints, 0);
  assert.equal(h.state.turn, "p2");
  assert.deepEqual(h.log.slice(-2), ["Player 1 rolled 2 3 4", "Player 1 goes bust and loses 1000"]);
  assert.equal(h.status("p2"), "Player 1 went bust and lost 1000. Your turn: roll the dice");
  assert.equal(h.status("p1"), "You went bust and lost 1000. Player 2 to roll");
  assert.deepEqual(values(h, "tray"), [2, 3, 4], "the busted dice lie where they fell");
  assert.deepEqual(values(h, "set-aside"), [1, 1, 1]);

  roll(h, "p2", 2, 2, 3, 3, 4, 6);
  assert.equal(h.state.turn, "p1", "a bust on the first roll");
  assert.equal(h.log.at(-1), "Player 2 goes bust");
  assert.equal(h.status("p1"), "Player 2 went bust. Your turn: roll the dice");

  const tray = dice(h, "tray").map((d) => d.id);
  assert.match((h.act({ kind: "roll", seat: "p1", dice: tray }) as { reason: string }).reason, /Press Roll/);
  roll(h, "p1", 1, 2, 2, 3, 4, 6);
  assert.equal(dice(h, "tray").length, 6, "a new turn throws all six");
});

test("with all six set aside, all six roll again, and the turn's points carry on", () => {
  const h = harness(game, { seats: ["p1", "p2"] });
  roll(h, "p1", 1, 1, 2, 2, 3, 6);
  select(h, "p1", 1, 1);
  roll(h, "p1", 3, 4, 5, 6);
  select(h, "p1", 5);
  roll(h, "p1", 4, 4, 4);
  select(h, "p1", 4, 4, 4);
  assert.deepEqual(buttons(h, "p1"), { roll: "Roll all six", secure: "Secure 650" });
  assert.equal(h.status("p1"), "All six score! Roll them again, or secure 650");
  roll(h, "p1", 2, 2, 3, 3, 4, 1);
  assert.equal(h.state.turnPoints, 650);
  assert.equal(dice(h, "tray").length, 6);
  assert.equal(dice(h, "set-aside").length, 0);
  assert.ok(h.log.includes("Player 1 rolls all six again"));
  select(h, "p1", 1);
  assert.ok(h.press("p1", "secure").ok);
  assert.equal(h.state.secured["p1"], 750);
});

test("securing the target, or past it, wins at once", () => {
  const exactly = harness(game, { seats: ["p1", "p2"] });
  exactly.edit((s) => (s.secured = { p1: 1900, p2: 0 }));
  roll(exactly, "p1", 1, 2, 2, 3, 4, 6);
  select(exactly, "p1", 1);
  assert.ok(exactly.press("p1", "secure").ok);
  assert.deepEqual(exactly.result, { winners: ["p1"], reason: "2000 points", points: { p1: 2000, p2: 0 } });
  assert.equal(exactly.status("p2"), "Player 1 wins with 2000 points");
  assert.equal(exactly.press("p2", "roll").ok, false, "the game is over");

  const past = harness(game, { seats: ["p1", "p2", "p3"] });
  past.edit((s) => (s.secured = { p1: 1800, p2: 1950, p3: 0 }));
  roll(past, "p1", 1, 2, 2, 3, 4, 6);
  select(past, "p1", 1);
  assert.ok(past.press("p1", "secure").ok);
  assert.equal(past.result, null, "1900 isn't enough");
  roll(past, "p2", 1, 2, 3, 4, 5, 6);
  select(past, "p2", 1, 2, 3, 4, 5, 6);
  assert.ok(past.press("p2", "secure").ok);
  assert.deepEqual(past.result, { winners: ["p2"], reason: "3450 points", points: { p1: 1900, p2: 3450, p3: 0 } });
});

test("the target is an option", () => {
  const h = harness(game, { seats: ["p1", "p2"], options: { target: 4000 } });
  assert.match(JSON.stringify(h.ui("p1").find((p) => p.id === "scores")), /First to 4000/);
  h.edit((s) => (s.secured["p1"] = 1900));
  roll(h, "p1", 1, 2, 2, 3, 4, 6);
  select(h, "p1", 1);
  assert.ok(h.press("p1", "secure").ok);
  assert.equal(h.result, null);
});

test("only the player whose turn it is can act", () => {
  const h = harness(game, { seats: ["p1", "p2"] });
  assert.equal(h.press("p2", "roll").ok, false);
  assert.deepEqual(buttons(h, "p2"), {}, "p2 has no buttons");
  roll(h, "p1", 1, 5, 2, 3, 3, 6);
  const one = dice(h, "tray").find((d) => d.value === 1)!;
  assert.match((h.move("p2", one.id, { zone: "selected-p1" }) as { reason: string }).reason, /isn't your turn/);
  assert.deepEqual(h.hints("p2", one.id), []);
  select(h, "p1", 1);
  assert.equal(h.press("p2", "secure").ok, false);
  const tray = dice(h, "tray").map((d) => d.id);
  assert.equal(h.act({ kind: "roll", seat: "p2", dice: tray }).ok, false);
  assert.equal(h.act({ kind: "flip", seat: "p1", object: one.id }).ok, false);
  assert.equal(h.state.turn, "p1");
});

test("everyone has a box of their own, and plays only in that", () => {
  const h = harness(game, { seats: ["p1", "p3"] });
  for (const seat of ["p1", "p3"] as const) assert.equal(dice(h, "tray", seat).length, 6);
  for (const seat of ["p2", "p4"] as const) assert.equal(h.manifest.zones[`tray-${seat}`], undefined, "nobody sits there");
  const theirs = dice(h, "tray", "p3").map((d) => d.id);
  assert.equal(h.act({ kind: "roll", seat: "p1", dice: theirs }).ok, false, "not with someone else's dice");

  roll(h, "p1", 1, 2, 2, 3, 4, 6);
  assert.match((h.move("p1", theirs[0]!, { zone: "selected-p1" }) as { reason: string }).reason, /someone else's/);
  assert.match((h.act({ kind: "roll", seat: "p1", dice: theirs }) as { reason: string }).reason, /someone else's/);
  assert.deepEqual(h.hints("p1", theirs[0]!), []);
  const one = dice(h, "tray").find((d) => d.value === 1)!;
  assert.equal(h.move("p1", one.id, { zone: "selected-p3" }).ok, false, "nor into someone else's box");

  // A bust stays there while the others play.
  select(h, "p1", 1);
  roll(h, "p1", 2, 2, 3, 4, 6);
  roll(h, "p3", 1, 2, 2, 3, 4, 6);
  select(h, "p3", 1);
  assert.deepEqual(values(h, "tray"), [2, 2, 3, 4, 6]);
  assert.deepEqual(values(h, "set-aside"), [1]);
  assert.ok(h.press("p3", "secure").ok);
  roll(h, "p1", 1, 2, 2, 3, 4, 6);
  assert.equal(dice(h, "tray").length, 6, "until that player's next turn");
});

/** A point turned back by `degrees`, clockwise seen from above: from the table's frame to a seat's. */
function turnBack([x, z]: readonly [number, number], degrees: number): [number, number] {
  const a = (degrees * Math.PI) / 180;
  return [x * Math.cos(a) + z * Math.sin(a), -x * Math.sin(a) + z * Math.cos(a)];
}

/** Who might sit down: two, three or four, and the table laid for them. */
const SITTINGS = [["p1", "p2"], ["p1", "p3"], ["p3", "p4"], ["p2", "p4"], ["p1", "p2", "p3"], ["p2", "p3", "p4"], ["p1", "p2", "p3", "p4"]] as const;
const laid = (seats: readonly Seat[]) => harness(game, { seats: [...seats] }).manifest;
const near = (a: number, b: number) => Math.abs(a - b) < 1e-4;

test("only the players' boxes are on the table, evenly round it, two of them closer", () => {
  const box = game.manifest.prototypes.floor.appearance.size[0] + 0.4 - 2 * 0.2;
  for (const seats of SITTINGS) {
    const h = harness(game, { seats: [...seats] });
    const { manifest } = h;
    const floors = h.table.objects().filter((o) => o.proto === "floor");
    assert.equal(floors.length, seats.length, `${seats}: a box each`);
    assert.equal(h.table.objects().filter((o) => o.proto.startsWith("rail")).length, 4 * seats.length);
    assert.deepEqual(manifest.seats.map((s) => s.id), game.manifest.seats.map((s) => s.id).filter((s) => (seats as readonly string[]).includes(s)));
    // Evenly round: as many degrees apart as a whole turn shared out.
    const sides = manifest.seats.map((s) => s.side).sort((a, b) => a - b);
    sides.forEach((side, i) => assert.ok(near((sides[(i + 1) % sides.length]! - side + 360) % 360, 360 / seats.length), `${seats}: ${sides}`));
    assert.equal(manifest.seats[0]!.side, game.manifest.seats.find((s) => s.id === seats[0])!.side, "the first stays where it was");
    // Two a quarter of a box nearer each: half a box nearer each other.
    const out = seats.length === 2 ? 22 - 21.4 / 4 : 22;
    for (const { id, side, focus } of manifest.seats) {
      const [x, z] = turnBack(focus.at, side);
      assert.ok(near(x, 0) && near(z, out), `${id}: its focus is its box, before it`);
      assert.equal(focus.rotation ?? 0, side, `${id}: turned as it is`);
      const floor = manifest.objects.find((o) => o.seat === id && o.proto === "floor")!;
      assert.ok("free" in floor.at && near(floor.at.free[0], focus.at[0]) && near(floor.at.free[2], focus.at[1]), `${id}: its floor's under it`);
      assert.equal(floor.at.turn, side);
    }
    // Wherever they are, no two overlap: their middles are further apart than their corners reach.
    const middles = manifest.seats.map((s) => s.focus.at);
    for (const [i, a] of middles.entries())
      for (const b of middles.slice(i + 1)) assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) > box * Math.SQRT2, `${seats}: boxes apart`);
  }
  // Two have a box's width less between them than they did.
  const [a, b] = laid(["p1", "p2"]).seats.map((s) => s.focus.at);
  assert.ok(near(Math.hypot(a![0] - b![0], a![1] - b![1]) - 21.4, 2 * 22 - 21.4 - 21.4 / 2));
  // Three are 120° apart, whichever seats they took.
  assert.deepEqual(laid(["p1", "p2", "p3"]).seats.map((s) => [s.id, s.side]), [["p1", 0], ["p2", 240], ["p3", 120]]);
  assert.deepEqual(laid(["p2", "p3", "p4"]).seats.map((s) => [s.id, s.side]), [["p2", 180], ["p3", 60], ["p4", 300]]);
  // And two face each other.
  assert.deepEqual(laid(["p1", "p3"]).seats.map((s) => [s.id, s.side]), [["p1", 0], ["p3", 180]]);
});

test("in every box, set aside, selected and the tray lie side by side from the left, inside the rim", () => {
  const { prototypes } = game.manifest;
  const size = prototypes.die.appearance.size;
  const rim = prototypes["rail-far"].appearance.size[1];
  for (const sitting of SITTINGS) {
    const { seats, zones, objects } = laid(sitting);
    for (const { id, side, focus } of seats) {
      const [mx, mz] = focus.at;
      // The far rail is the one in this box; inside it, the floor is square.
      const far = objects.find((o) => o.proto === "rail-far" && o.seat === id)!;
      assert.ok("free" in far.at);
      const inside = Math.hypot(far.at.free[0] - mx, far.at.free[2] - mz) - rim / 2;
      /** A place's left, right, far and near edges, from the box's middle as its player sees it. */
      const edges = (place: Place) => {
        const zone = zones[`${place}-${id as Seat}`];
        // Turned back by the seat's side, so that `x` is to the player's right and `z` toward them.
        const [lx, lz] = turnBack([zone.at[0] - mx, zone.at[1] - mz], side);
        const [w, d] = zone.size;
        assert.equal(zone.rotation, side, `${place}-${id}`);
        return { left: lx - w / 2, right: lx + w / 2, far: lz - d / 2, near: lz + d / 2, w, d };
      };
      const [aside, selected, tray] = [edges("set-aside"), edges("selected"), edges("tray")];
      for (const p of [aside, selected, tray]) {
        assert.ok(p.left >= -inside - 1e-6 && p.right <= inside + 1e-6 && p.far >= -inside - 1e-6 && p.near <= inside + 1e-6, `${id}: inside the rim`);
      }
      assert.ok(aside.right <= selected.left + 1e-6 && selected.right <= tray.left + 1e-6, `${id}: side by side, not overlapping`);
      // The table lays dice a quarter of a die apart: six in one line.
      for (const line of [aside, selected]) assert.ok(line.w < 2 * 1.25 * size && line.d >= 6 * 1.25 * size, `${id}: a line of six`);
    }
  }
});

test("throwing the dice by hand starts a turn, but only with all six, and never rolls on", () => {
  const h = harness(game, { seats: ["p1", "p2"] });
  const tray = dice(h, "tray").map((d) => d.id);
  assert.equal(h.act({ kind: "roll", seat: "p1", dice: tray.slice(0, 2) }).ok, false);
  h.rig(1, 2, 2, 3, 4, 6);
  assert.ok(h.act({ kind: "roll", seat: "p1", dice: tray }).ok);
  assert.equal(h.state.phase, "choose");
  // A click on a die that can't be selected throws the tray: not once there's something to lose.
  const throwRest = () => h.act({ kind: "roll", seat: "p1", dice: dice(h, "tray").map((d) => d.id) }) as { reason: string };
  assert.match(throwRest().reason, /scores nothing/);
  select(h, "p1", 1);
  assert.match(throwRest().reason, /scores nothing/);
  assert.equal(h.state.phase, "choose");
});

test("while the dice are in the air, nothing can touch them", () => {
  const h = harness(game, { seats: ["p1", "p2"], dice: "manual" });
  roll(h, "p1");
  assert.equal(h.status("p1"), "Rolling…");
  assert.deepEqual(buttons(h, "p1"), { roll: null, secure: null });
  h.rig(1, 2, 2, 3, 4, 6);
  h.settle();
  assert.deepEqual(buttons(h, "p1"), { roll: null, secure: null }, "nothing selected yet");
});

/** Computers in every seat play a game to its end. */
function computers(seed: number, seats: Seat[], target: 2000 | 4000 | 8000 = 2000, level: Level = "medium") {
  const h = harness(game, { seed, seats, options: { target, level } });
  for (let step = 0; step < 5000 && !h.result; step++) {
    const seat = h.active[0]!;
    const move = h.bot(seat);
    assert.ok(move, `step ${step}: the computer has a move`);
    const verdict = h.act({ ...move, seat, ...(move.kind === "move" ? { from: { free: [0, 0, 0] } } : {}) } as never);
    assert.ok(verdict.ok, `step ${step}: ${JSON.stringify(move)} ${JSON.stringify(verdict)}`);
  }
  assert.ok(h.result, "the game ended");
  return h;
}

test("the computer plays to the end, in every seat and at every level", () => {
  for (const level of ["easy", "medium", "hard"] as const) {
    for (let seed = 1; seed <= 3; seed++) {
      computers(seed, ["p1", "p2"], 2000, level);
      computers(seed, ["p1", "p2", "p3", "p4"], 4000, level);
    }
  }
});

const thinks = (level: Level, values: number[], turnPoints = 0, need = 2000, others = [2000]) => decide(level, { values, turnPoints, need, others });

test("the computer leaves no points behind when it secures them", () => {
  const rnd = seededRandom(1);
  for (const level of ["easy", "medium", "hard"] as const) {
    for (let i = 0; i < 300; i++) {
      const values = Array.from({ length: rnd.int(1, 6) }, () => rnd.int(1, 6));
      if (!scores(values)) continue;
      const { take, secure } = thinks(level, values, 50 * rnd.int(0, 20));
      const taken = score(take);
      assert.ok(taken !== null);
      if (!secure) continue;
      const rest = [...values];
      for (const v of take) rest.splice(rest.indexOf(v), 1);
      for (const v of rest) assert.ok((score([...take, v]) ?? 0) <= taken, `${level} leaves ${v} of ${values.join(" ")}`);
    }
  }
  assert.deepEqual(thinks("medium", [2, 2, 2, 2, 4, 5]), { take: [2, 2, 2, 2, 5], secure: true });
});

test("the computer decides the same however the dice lie", () => {
  for (const level of ["easy", "medium", "hard"] as const) assert.deepEqual(thinks(level, [5, 3, 1, 2, 5, 3]), thinks(level, [3, 5, 5, 2, 3, 1]));
});

test("hard minds the score", () => {
  // 500 with three dice left: enough when it's even, but not when the other is about to win.
  assert.equal(thinks("hard", [5, 5, 5, 2, 3, 4], 0, 4000, [4000]).secure, true);
  assert.equal(thinks("hard", [5, 5, 5, 2, 3, 4], 0, 4000, [50]).secure, false);
  // Any of them.
  assert.equal(thinks("hard", [5, 5, 5, 2, 3, 4], 0, 4000, [4000, 50, 4000]).secure, false);
});

test("the odds hard goes by: more to go is worse, and less for the other is too", () => {
  for (let need = 1; need < 160; need++) {
    for (const other of [1, 9, 40, 160]) {
      assert.ok(chance(need, other) > chance(need + 1, other) - 1e-9, `${need} against ${other}`);
      assert.ok(chance(other, need) < chance(other, need + 1) + 1e-9, `${other} against ${need}`);
    }
  }
  assert.ok(chance(40, 40) > 0.5, "the first to roll has the better of it");
});

/** How many of `games` to 2000 the first level wins against the second; they take turns to begin. */
function wins(levels: readonly [Level, Level], games: number) {
  const rnd = seededRandom(1);
  let won = 0;
  for (let g = 0; g < games; g++) {
    const needs = [2000, 2000];
    let who = g % 2;
    for (;;) {
      let turnPoints = 0;
      for (let dice = 6; ; ) {
        const values = Array.from({ length: dice }, () => rnd.int(1, 6));
        if (!scores(values)) break;
        const { take, secure } = thinks(levels[who]!, values, turnPoints, needs[who]!, [needs[1 - who]!]);
        turnPoints += score(take)!;
        dice = dice - take.length || 6;
        if (!secure) continue;
        needs[who]! -= turnPoints;
        break;
      }
      if (needs[who]! <= 0) break;
      who = 1 - who;
    }
    if (who === 0) won++;
  }
  return won;
}

test("each level mostly beats the one below it", () => {
  // It's a game of luck, so it takes many to tell.
  for (const levels of [["medium", "easy"], ["hard", "medium"]] as const) {
    const won = wins(levels, 1500);
    assert.ok(won > 790, `${levels[0]} won ${won} of 1500 against ${levels[1]}`);
  }
});

test("the computer takes the dice worth taking", () => {
  const h = harness(game, { seats: ["p1", "p2"] });
  roll(h, "p1", 1, 5, 2, 3, 3, 6);
  const move = h.bot("p1");
  assert.ok(move?.kind === "move");
  assert.equal(h.table.object(move.object)?.value, 1, "the 1 alone, to roll five dice");
  assert.equal(h.bot("p2"), null, "not its turn");
});

test("the computer takes all it needs to win, and secures it", () => {
  const h = harness(game, { seats: ["p1", "p2"] });
  h.edit((s) => (s.secured["p1"] = 1850));
  roll(h, "p1", 1, 5, 2, 3, 3, 6);
  for (let i = 0; i < 2; i++) {
    const move = h.bot("p1");
    assert.ok(move?.kind === "move");
    assert.ok(h.move("p1", move.object, { zone: "selected-p1" }).ok);
  }
  assert.deepEqual(values(h, "selected"), [1, 5]);
  assert.deepEqual(h.bot("p1"), { kind: "button", button: "secure" });
  assert.ok(h.press("p1", "secure").ok);
  assert.deepEqual(h.result?.winners, ["p1"]);
});

test("the engine refuses buttons that aren't shown", () => {
  const h = harness(game, { seats: ["p1", "p2"] });
  assert.equal(h.press("p1", "secure").ok, false);
  assert.match((h.press("p1", "nonsense") as { reason: string }).reason, /no "nonsense" button/);
  assert.equal(buttonsIn(h.ui(null)).length, 0, "a spectator has none");
});
