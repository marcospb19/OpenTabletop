import { test } from "node:test";
import assert from "node:assert/strict";
import { buttonsIn } from "../../sdk/src/index.ts";
import { harness } from "../../sdk/testing/harness.ts";
import game from "./game.ts";

const values = (h: ReturnType<typeof harness<typeof game.manifest, any>>) =>
  h.table.objects({ proto: "die" }).map((d) => d.value).sort();

const buttons = (h: ReturnType<typeof harness<typeof game.manifest, any>>, seat: "p1" | "p2") =>
  Object.fromEntries(
    h.ui(seat).flatMap((p) => p.body).flatMap((n) => (n.kind === "table" ? n.rows.flat() : [n]))
      .flatMap((n) => (typeof n === "object" && n.kind === "button" ? [[n.id, n.label]] : [])),
  );

test("a turn: roll, keep, roll again, score", () => {
  const h = harness(game, { seats: ["p1", "p2"] });
  const [d0, d1, d2] = h.table.pile("tray").objects;
  assert.equal(h.status("p1"), "Roll the dice");
  assert.equal(h.move("p1", d0!.id, { zone: "kept" }).ok, false, "no keeping before the first roll");
  assert.equal(h.press("p2", "roll").ok, false, "not p2's turn");

  h.rig(1, 1, 1, 2, 3);
  assert.ok(h.press("p1", "roll").ok);
  assert.deepEqual(values(h), [1, 1, 1, 2, 3]);
  assert.equal(h.state.rolls, 1);
  assert.equal(h.status("p1"), "Keep dice and roll again, or score");

  for (const d of [d0!, d1!, d2!]) assert.ok(h.move("p1", d.id, { zone: "kept" }).ok);
  assert.deepEqual(h.hints("p1", d0!.id), [{ zone: "tray" }]);
  h.rig(1, 1);
  assert.ok(h.press("p1", "roll").ok);
  assert.deepEqual(values(h), [1, 1, 1, 1, 1], "only the tray dice were re-rolled");

  assert.equal(buttons(h, "p1")["score:fiveKind"], "+50");
  assert.equal(buttons(h, "p2")["score:fiveKind"], undefined, "p2 sees no score buttons");
  assert.ok(h.press("p1", "score:fiveKind").ok);
  assert.equal(h.state.sheets["p1"]!.fiveKind, 50);
  assert.equal(h.state.turn, "p2");
  assert.equal(h.table.pile("tray").objects.length, 5, "kept dice go back to the tray");
  assert.deepEqual(h.log.at(-1), "Player 1 scored 50 in Five of a kind");
});

test("three rolls at most, and the engine refuses buttons that aren't shown", () => {
  const h = harness(game, { seats: ["p1"] });
  for (let i = 0; i < 3; i++) assert.ok(h.press("p1", "roll").ok);
  const roll = buttonsIn(h.ui("p1")).find((b) => b.id === "roll");
  assert.equal(roll?.disabled, true);
  assert.match((h.press("p1", "roll") as { reason: string }).reason, /no "roll" button/);
  assert.equal(h.press("p1", "score:nonsense").ok, false);
});

test("while the dice are in the air, nothing can touch them", () => {
  const h = harness(game, { seats: ["p1"], dice: "manual" });
  const die = h.table.pile("tray").objects[0]!.id;
  assert.ok(h.press("p1", "roll").ok);
  assert.equal(h.status("p1"), "Rolling…");
  assert.match((h.move("p1", die, { zone: "kept" }) as { reason: string }).reason, /still rolling/);
  assert.equal(buttons(h, "p1")["score:chance"], undefined, "nothing to score yet");
  h.rig(1, 2, 3, 4, 5);
  h.settle();
  assert.equal(buttons(h, "p1")["score:largeStraight"], "+40");
  assert.deepEqual(h.log, ["Player 1 rolled 1 2 3 4 5"]);
});

test("the active seat follows the turn", () => {
  const h = harness(game, { seats: ["p1", "p2"] });
  assert.deepEqual(h.active, ["p1"]);
  h.press("p1", "roll");
  h.press("p1", "score:chance");
  assert.deepEqual(h.active, ["p2"]);
});

test("scoring options show their points", () => {
  const h = harness(game, { seats: ["p1"] });
  h.rig(2, 2, 3, 3, 3);
  h.press("p1", "roll");
  const b = buttons(h, "p1");
  assert.equal(b["score:fullHouse"], "+25");
  assert.equal(b["score:threeKind"], "+13");
  assert.equal(b["score:threes"], "+9");
  assert.equal(b["score:smallStraight"], "+0");
});

test("throwing the dice by hand counts as a roll, but only with the tray's dice", () => {
  const h = harness(game, { seats: ["p1"] });
  const tray = h.table.pile("tray").objects.map((d) => d.id);
  assert.equal(h.act({ kind: "roll", seat: "p1", dice: tray.slice(0, 2) }).ok, false);
  h.rig(6, 6, 6, 6, 5);
  assert.ok(h.act({ kind: "roll", seat: "p1", dice: tray }).ok);
  assert.equal(h.state.rolls, 1);
  assert.equal(h.status("p1"), "Keep dice and roll again, or score", "settled after the throw");
  assert.deepEqual(values(h), [5, 6, 6, 6, 6]);
});

test("extra five-of-a-kinds: bonus and joker rules", () => {
  const h = harness(game, { seats: ["p1"] });
  h.edit((s) => (s.sheets["p1"] = { fiveKind: 50, fours: 12 }));
  h.rig(4, 4, 4, 4, 4);
  h.press("p1", "roll");
  const b = buttons(h, "p1");
  assert.equal(b["score:fullHouse"], "+25", "joker full house");
  assert.equal(b["score:largeStraight"], "+40", "joker straight");
  assert.equal(b["score:sixes"], undefined, "upper boxes closed while lower ones are open");
  assert.ok(h.press("p1", "score:largeStraight").ok);
  assert.equal(h.state.bonuses["p1"], 1);
});

test("five of a kind must go in its own upper box when that's open", () => {
  const h = harness(game, { seats: ["p1"] });
  h.edit((s) => (s.sheets["p1"] = { fiveKind: 0 }));
  h.rig(3, 3, 3, 3, 3);
  h.press("p1", "roll");
  assert.deepEqual(Object.keys(buttons(h, "p1")).filter((k) => k.startsWith("score:")), ["score:threes"]);
  assert.ok(h.press("p1", "score:threes").ok);
  assert.equal(h.state.bonuses["p1"], 0, "no bonus without a 50 in the box");
});

test("the game ends after the last round", () => {
  const h = harness(game, { seats: ["p1", "p2"] });
  const full = { ones: 3, twos: 6, threes: 9, fours: 12, fives: 15, sixes: 18, threeKind: 20, fourKind: 0, fullHouse: 25, smallStraight: 30, largeStraight: 0, fiveKind: 0 };
  h.edit((s) => {
    s.round = 13;
    s.sheets = { p1: { ...full }, p2: { ...full } };
  });
  h.rig(6, 6, 6, 6, 5);
  h.press("p1", "roll");
  h.press("p1", "score:chance");
  assert.equal(h.result, null);
  h.rig(1, 1, 1, 1, 2);
  h.press("p2", "roll");
  h.press("p2", "score:chance");
  // 63 upper earns the bonus: 63 + 35 + 75 + 29 = 202 for p1
  assert.deepEqual(h.result, { winners: ["p1"], reason: "202 points", points: { p1: 202, p2: 179 } });
  assert.equal(h.status("p2"), "Player 1 wins with 202 points");
  assert.equal(h.press("p1", "roll").ok, false);
});
