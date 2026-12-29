// The engine's side of the contract, checked with a probe pack whose rules do
// whatever a test asks of them. The Rust engine must pass the same cases.

import { test } from "node:test";
import assert from "node:assert/strict";
import { button, defineGame, defineManifest, field, type Json, type ObjectId } from "../src/index.ts";
import { EngineError, STREAM, harness, seededRandom } from "./harness.ts";

const manifest = defineManifest({
  id: "org.tabletop.probe",
  name: "Probe",
  version: "0.0.0",
  sdk: 0,
  seats: [
    { id: "a", name: "A", color: "#f00", side: 0 },
    { id: "b", name: "B", color: "#00f", side: 180 },
  ],
  assets: { cards: { kind: "cardSheet", path: "cards.png", cols: 2, rows: 1, back: "back.png" } },
  prototypes: {
    board: { appearance: { shape: "board", size: [10, 10], thickness: 1, image: "cards" }, fixed: true },
    x: { appearance: { shape: "card", size: [6, 9], sheet: "cards", index: 0 } },
    y: { appearance: { shape: "card", size: [6, 9], sheet: "cards", index: 1 } },
    token: { appearance: { shape: "token", diameter: 2, height: 0.5 } },
    die: { appearance: { shape: "die", sides: 6, size: 1.5 } },
  },
  zones: {
    grid: { kind: "grid", at: [0, 0], cols: 3, rows: 1, cell: 4, mask: ["xx."] },
    deck: { kind: "pile", at: [10, 0], faces: "down" },
    discard: { kind: "pile", at: [20, 0], faces: "up", capacity: 2 },
    "hand-a": { kind: "hand", owner: "a" },
    "hand-b": { kind: "hand", owner: "b", takeBy: "rules" },
    table: { kind: "area", at: [0, 20], size: [20, 10] },
  },
  objects: [{ proto: "board", at: { free: [0, 0, 0] } }],
  options: {
    speed: { label: "Speed", choices: ["slow", "fast"], default: "slow" },
    rounds: { label: "Rounds", choices: [1, 3], default: 1 },
  },
});

/** What the probe's rules do with the next intent. */
type Mode = "allow" | "provisional" | "reject-after-perform" | "throw" | "random" | "end" | "next" | "no-perform";

type State = {
  mode: Mode;
  /** Every intent the rules saw, in short. */
  seen: string[];
  /** What the move intent said `from` was. */
  lastFrom: Json;
  settled: "fine" | "throw" | "reject";
  /** What a view hook saw: count of `x` cards it could find by proto. */
  fired: string[];
};

const game = defineGame(manifest, {
  setup({ table, setActive, options }): State {
    table.spawn("token", { zone: "grid", cell: { col: 0, row: 0 } });
    table.spawn("x", { zone: "deck" });
    table.spawn("y", { zone: "deck" });
    table.spawn("x", { zone: "hand-a" });
    table.spawn("y", { zone: "hand-a" });
    table.spawn("x", { zone: "hand-b" });
    table.spawn("die", { zone: "table" });
    table.spawn("die", { zone: "table" });
    setActive(["a"]);
    return { mode: options.speed === "fast" ? "provisional" : "allow", seen: [], lastFrom: null, settled: "fine", fired: [] };
  },

  handle(intent, ctx) {
    const { state, table } = ctx;
    state.seen.push(intent.kind === "timeout" ? `timeout:${intent.timer}` : `${intent.kind}:${intent.seat}`);
    if (intent.kind === "move") state.lastFrom = intent.from as Json;

    if (intent.kind === "settled") {
      ctx.log(`rolled ${intent.dice.map((d) => d.value).join(" ")}`);
      if (state.settled === "throw") {
        table.move(table.objects({ proto: "token" })[0]!.id, { zone: "table" });
        throw new Error("bug in settled");
      }
      if (state.settled === "reject") return ctx.reject("no");
      return;
    }
    if (intent.kind === "timeout") {
      state.fired.push(intent.timer);
      ctx.log(`timer ${intent.timer} at ${ctx.now}`);
      return;
    }
    if (intent.kind === "write") return ctx.log([`${intent.field}: ${intent.text}`, intent.choice].filter(Boolean).join(" "));
    if (intent.kind === "button") {
      if (intent.button === "arm") ctx.timer("t", 1000);
      if (intent.button === "disarm") ctx.timer("t", null);
      if (intent.button === "secret") ctx.log("only for you", { to: [intent.seat] });
      return;
    }

    switch (state.mode) {
      case "allow":
        return;
      case "no-perform":
        // Not calling perform: the engine performs the action after the hook.
        state.lastFrom = table.object((intent as { object: ObjectId }).object)?.location as Json;
        return;
      case "provisional":
        ctx.perform();
        return ctx.provisional();
      case "reject-after-perform":
        ctx.perform();
        ctx.log("this line is rolled back");
        table.move(table.objects({ proto: "token" })[0]!.id, { zone: "table" });
        return ctx.reject("changed my mind");
      case "throw":
        ctx.perform();
        throw new Error("bug in handle");
      case "random":
        ctx.provisional();
        ctx.random.int(1, 6);
        return;
      case "end":
        ctx.provisional();
        return ctx.end({ winners: [intent.seat], reason: "done" });
      case "next":
        return ctx.end({ winners: [intent.seat], reason: "next", next: { carry: null, rotateSeats: true } });
    }
  },

  ui(seat) {
    if (seat !== "a") return [];
    const buttons = [button("arm", "Arm"), button("disarm", "Disarm"), button("secret", "Secret"), button("off", "Off", { disabled: true })];
    const fields = [
      field("name", "Name", { max: 8, send: "Save" }),
      field("shut", "Name", { max: 8, send: "Save", disabled: true }),
      field("bid", "Bid", { max: 8, send: "Bid", choice: { label: "How many", from: ["1", "2"] } }),
    ];
    return [{ id: "p", place: "bottom", body: [...buttons, ...fields] }];
  },

  status(seat, { table }) {
    // What a view hook can find by proto: only faces the seat can see.
    return `${seat} sees ${table.objects({ proto: "x" }).length} x, ${table.objects({ zone: "deck" }).filter((o) => o.proto === null).length} hidden in the deck`;
  },
});

type H = ReturnType<typeof harness<typeof manifest, State>>;
const reason = (v: { ok: boolean }) => (v as { reason?: string }).reason ?? "";
const token = (h: H) => h.table.objects({ proto: "token" })[0]!.id;
const dice = (h: H) => h.table.objects({ proto: "die" }).map((d) => d.id);
const handOf = (h: H, zone: "hand-a" | "hand-b") => h.table.pile(zone).objects.map((o) => o.id);

// ---------------------------------------------------------------- engine checks

test("the engine's own refusals come before the rules", () => {
  const h = harness(game);
  const board = h.table.objects({ proto: "board" })[0]!.id;
  const [bottom] = h.table.pile("deck").objects;
  assert.match(reason(h.move("a", board, { zone: "table" })), /can't be picked up/);
  assert.match(reason(h.move("a", bottom!.id, { zone: "table" })), /top of a pile/);
  assert.match(reason(h.move("b", handOf(h, "hand-a")[0]!, { zone: "table" })), /someone else's hand/);
  assert.match(reason(h.move("a", token(h), { zone: "grid", cell: { col: 2, row: 0 } })), /isn't a square/, "masked cell");
  assert.match(reason(h.move("a", token(h), { zone: "grid" })), /isn't a square/, "no cell");
  assert.match(reason(h.move("a", token(h), { zone: "deck", cell: { col: 0, row: 0 } })), /isn't a square/, "a cell in a pile");
  assert.match(reason(h.move("a", token(h), { zone: "nowhere" } as never)), /no such place/);
  assert.match(reason(h.move("a", "o999" as ObjectId, { zone: "table" })), /No such object/);
  assert.match(reason(h.press("b", "arm")), /no "arm" button/, "not shown to b");
  assert.match(reason(h.press("a", "off")), /no "off" button/, "shown but disabled");
  assert.match(reason(h.act({ kind: "roll", seat: "a", dice: [token(h)] })), /Only dice/);
  assert.match(reason(h.act({ kind: "roll", seat: "a", dice: [] })), /Only dice/);
  assert.match(reason(h.act({ kind: "roll", seat: "a", dice: [dice(h)[0]!, dice(h)[0]!] })), /only be thrown once/);
  assert.match(reason(h.move("c" as never, token(h), { zone: "table" })), /aren't seated/);
  assert.deepEqual(h.state.seen, [], "the rules never heard of any of it");
});

test("flipping follows the same rules as taking", () => {
  const h = harness(game);
  const bottom = h.table.pile("deck").objects[0]!.id;
  const mine = handOf(h, "hand-a")[0]!;
  assert.match(reason(h.act({ kind: "flip", seat: "a", object: bottom })), /top of a pile/);
  assert.match(reason(h.act({ kind: "flip", seat: "b", object: mine })), /someone else's hand/);
  assert.ok(h.act({ kind: "flip", seat: "a", object: mine }).ok);
});

test("the engine fills in `from`; whatever the client says is ignored", () => {
  const h = harness(game);
  const t = token(h);
  assert.ok(h.act({ kind: "move", seat: "a", object: t, from: { zone: "hand-b", index: 0 }, to: { zone: "grid", cell: { col: 1, row: 0 } } }).ok);
  assert.deepEqual(h.state.lastFrom, { zone: "grid", cell: { col: 0, row: 0 } });
});

test("without perform, the engine performs the action after the hook", () => {
  const h = harness(game);
  h.edit((s) => (s.mode = "no-perform"));
  assert.ok(h.move("a", token(h), { zone: "table" }).ok);
  assert.deepEqual(h.state.lastFrom, { zone: "grid", cell: { col: 0, row: 0 } }, "the hook saw the table before the move");
  assert.deepEqual(h.table.object(token(h))!.location, { zone: "table" });
});

test("a hand with takeBy rules lets the rules decide who takes from it", () => {
  const h = harness(game);
  const card = handOf(h, "hand-b")[0]!;
  assert.ok(h.move("a", card, { zone: "discard" }).ok);
  assert.deepEqual(h.state.seen, ["move:a"]);
});

test("capacity is checked on the result, after the rules", () => {
  const h = harness(game);
  const [one, two] = handOf(h, "hand-a");
  assert.ok(h.move("a", one!, { zone: "discard" }).ok);
  assert.ok(h.move("a", two!, { zone: "discard" }).ok);
  assert.match(reason(h.move("b", handOf(h, "hand-b")[0]!, { zone: "discard" })), /pile is full/);
  assert.equal(h.table.pile("hand-b").objects.length, 1, "rolled back");
  assert.match(reason(h.move("a", h.table.pile("deck").top()!.id, { zone: "grid", cell: { col: 0, row: 0 } })), /square is full/);
});

test("zones turn faces as objects arrive", () => {
  const h = harness(game);
  const top = h.table.pile("deck").top()!;
  assert.equal(top.faceUp, false);
  h.move("a", top.id, { zone: "hand-a" });
  assert.equal(h.table.object(top.id)!.faceUp, true, "hands turn them up");
  h.move("a", top.id, { zone: "deck" });
  assert.equal(h.table.object(top.id)!.faceUp, false, "a faces-down pile turns them down");
});

// ---------------------------------------------------------------- transactions

test("only its owner sees how a hand is ordered", () => {
  const h = harness(game);
  const [one] = handOf(h, "hand-a");
  const inHand = (v: "a" | "b" | null) =>
    h
      .view(v)
      .filter((o) => "zone" in o.location && o.location.zone === "hand-a")
      .map((o) => o.location);
  assert.deepEqual(inHand("b"), [{ zone: "hand-a" }, { zone: "hand-a" }]);
  assert.deepEqual(inHand(null), inHand("b"), "spectators neither");
  assert.deepEqual(
    inHand("a").map((l) => ("index" in l ? l.index : -1)).sort(),
    [0, 1],
  );
  // Sorting the hand changes nothing anyone else sees.
  const before = JSON.stringify([h.view("b"), h.view(null)]);
  assert.ok(h.move("a", one!, { zone: "hand-a", index: 1 }).ok);
  assert.equal(JSON.stringify([h.view("b"), h.view(null)]), before);
});

test("to anyone but its owner, a hand is a bag: what enters it can't be followed", () => {
  const h = harness(game);
  const [one, two] = handOf(h, "hand-a");
  // A card leaves the hand face down, unseen by b throughout, and comes back.
  assert.ok(h.move("a", one!, { zone: "deck" }).ok);
  const outside = h.aliasOf("b", one!);
  assert.ok(h.move("a", one!, { zone: "hand-a" }).ok);
  const theirs = [h.aliasOf("b", one!), h.aliasOf("b", two!)];
  assert.ok(!theirs.includes(outside), "b can't tell which one came back");
  // Sorting it doesn't change anyone's aliases.
  assert.ok(h.move("a", one!, { zone: "hand-a", index: 0 }).ok);
  assert.deepEqual([h.aliasOf("b", one!), h.aliasOf("b", two!)], theirs);
});

test("a rejection after perform rolls everything back", () => {
  const h = harness(game);
  h.edit((s) => (s.mode = "reject-after-perform"));
  const card = handOf(h, "hand-a")[0]!;
  assert.match(reason(h.move("a", card, { zone: "discard" })), /changed my mind/);
  assert.deepEqual(h.table.object(card)!.location, { zone: "hand-a", index: 0 });
  assert.deepEqual(h.table.object(token(h))!.location, { zone: "grid", cell: { col: 0, row: 0 } });
  assert.deepEqual(h.state.seen, [], "state too");
  assert.deepEqual(h.log, [], "and the log");
});

test("an exception in handle rolls everything back and surfaces", () => {
  const h = harness(game);
  h.edit((s) => (s.mode = "throw"));
  assert.throws(() => h.move("a", token(h), { zone: "table" }), /bug in handle/);
  assert.deepEqual(h.table.object(token(h))!.location, { zone: "grid", cell: { col: 0, row: 0 } });
  assert.deepEqual(h.state.seen, []);
});

test("an exception in settled rolls the whole transaction back, dice still in the air", () => {
  const h = harness(game, { dice: "manual" });
  h.edit((s) => (s.settled = "throw"));
  assert.ok(h.act({ kind: "roll", seat: "a", dice: dice(h) }).ok);
  h.rig(3, 4);
  assert.throws(() => h.settle(), /bug in settled/);
  assert.deepEqual(h.table.object(token(h))!.location, { zone: "grid", cell: { col: 0, row: 0 } });
  assert.deepEqual(h.log, []);
  assert.deepEqual(h.state.seen, ["roll:a"]);
  assert.match(reason(h.move("a", dice(h)[0]!, { zone: "grid", cell: { col: 1, row: 0 } })), /still rolling/);
  assert.deepEqual(h.table.objects({ proto: "die" }).map((d) => d.value), [null, null]);
});

test("settled can't be rejected: that is a bug in the pack", () => {
  const h = harness(game, { dice: "manual" });
  h.edit((s) => (s.settled = "reject"));
  h.act({ kind: "roll", seat: "a", dice: dice(h) });
  assert.throws(() => h.settle(), EngineError);
});

// ---------------------------------------------------------------- dice

test("dice in the air are locked until they settle, in a transaction of their own", () => {
  const h = harness(game, { dice: "manual" });
  const [d1, d2] = dice(h);
  assert.ok(h.act({ kind: "roll", seat: "a", dice: [d1!] }).ok);
  assert.match(reason(h.move("a", d1!, { zone: "grid", cell: { col: 1, row: 0 } })), /still rolling/);
  assert.match(reason(h.act({ kind: "roll", seat: "b", dice: [d1!, d2!] })), /still rolling/);
  assert.ok(h.act({ kind: "roll", seat: "b", dice: [d2!] }).ok, "other dice are free");
  h.rig(5, 2);
  h.settle();
  assert.deepEqual(h.state.seen, ["roll:a", "roll:b", "settled:a", "settled:b"], "each throw settles for whoever threw it");
  assert.deepEqual(h.log, ["rolled 5", "rolled 2"]);
  assert.ok(h.move("a", d1!, { zone: "grid", cell: { col: 1, row: 0 } }).ok);
});

test("a die can be turned to a face it has, unless it's in the air", () => {
  const h = harness(game, { dice: "manual" });
  const [d1, d2] = dice(h);
  assert.equal(h.table.setValue(d1!, 4).value, 4);
  assert.equal(h.table.object(d1!)!.value, 4);
  for (const value of [0, 7, 1.5]) assert.throws(() => h.table.setValue(d1!, value), /no face/);
  assert.throws(() => h.table.setValue(token(h), 1), /not a die/);
  assert.ok(h.act({ kind: "roll", seat: "a", dice: [d2!] }).ok);
  assert.throws(() => h.table.setValue(d2!, 4), /still rolling/);
});

// ---------------------------------------------------------------- take-backs

test("only provisional actions can be taken back, by the seat that made them", () => {
  const h = harness(game);
  assert.ok(h.move("a", token(h), { zone: "grid", cell: { col: 1, row: 0 } }).ok);
  assert.equal(h.canUndo("a"), false, "not provisional");

  h.edit((s) => (s.mode = "provisional"));
  assert.ok(h.move("a", token(h), { zone: "table" }).ok);
  assert.ok(h.move("a", token(h), { zone: "grid", cell: { col: 0, row: 0 } }).ok);
  assert.equal(h.undo("b").ok, false);
  assert.ok(h.undo("a").ok);
  assert.ok(h.undo("a").ok);
  assert.deepEqual(h.table.object(token(h))!.location, { zone: "grid", cell: { col: 1, row: 0 } });
  assert.equal(h.undo("a").ok, false, "not past the last final action");
});

test("another seat acting makes take-backs final", () => {
  const h = harness(game);
  h.edit((s) => (s.mode = "provisional"));
  h.move("a", token(h), { zone: "table" });
  h.move("b", token(h), { zone: "grid", cell: { col: 1, row: 0 } });
  assert.equal(h.canUndo("a"), false);
  assert.ok(h.undo("b").ok);
  assert.equal(h.canUndo("a"), false, "still final once b's move is taken back");
});

test("a reveal makes take-backs final: a face newly seen, a shuffle, randomness, the game ending", () => {
  const h = harness(game);
  h.edit((s) => (s.mode = "provisional"));
  h.move("a", h.table.pile("deck").top()!.id, { zone: "hand-a" });
  assert.equal(h.canUndo("a"), false, "a drawn card was seen");

  const r = harness(game);
  r.edit((s) => (s.mode = "random"));
  r.move("a", token(r), { zone: "table" });
  assert.equal(r.canUndo("a"), false, "random numbers were drawn");

  const e = harness(game);
  e.edit((s) => (s.mode = "end"));
  e.move("a", token(e), { zone: "table" });
  assert.equal(e.canUndo("a"), false, "the game ended");
  assert.match(reason(e.move("a", token(e), { zone: "grid", cell: { col: 1, row: 0 } })), /game is over/);
});

test("a take-back restores the random generator too", () => {
  const h = harness(game, { enforce: false });
  h.move("a", token(h), { zone: "table" });
  h.undo("a");
  h.act({ kind: "roll", seat: "a", dice: dice(h) });
  const first = h.table.objects({ proto: "die" }).map((d) => d.value);
  const again = harness(game, { enforce: false });
  again.act({ kind: "roll", seat: "a", dice: dice(again) });
  assert.deepEqual(again.table.objects({ proto: "die" }).map((d) => d.value), first);
});

test("in a sandbox, without rules, anything can be taken back", () => {
  const h = harness(game, { enforce: false });
  assert.ok(h.move("b", token(h), { zone: "table" }).ok, "any seat, any move");
  assert.ok(h.move("b", dice(h)[0]!, { zone: "grid", cell: { col: 1, row: 0 } }).ok);
  assert.ok(h.undo("b").ok);
  assert.ok(h.undo("b").ok);
  assert.deepEqual(h.table.object(token(h))!.location, { zone: "grid", cell: { col: 0, row: 0 } });
  assert.ok(h.move("b", handOf(h, "hand-b")[0]!, { zone: "table" }).ok);
  assert.equal(h.canUndo("b"), false, "showing a hidden face is still final");
  assert.equal(h.table.objects({ proto: "token" }).length, 1, "setup still laid out the table");
  assert.deepEqual(h.state.seen, [], "but the rules never ran");
  assert.equal(h.status("a"), "", "nor the view hooks");
  assert.match(reason(h.move("a", h.table.objects({ proto: "board" })[0]!.id, { zone: "table" })), /can't be picked up/, "the engine's checks still apply");
});

// ---------------------------------------------------------------- cosmetic moves

test("sorting your own hand, or moving within an area, skips the rules", () => {
  const h = harness(game);
  h.edit((s) => (s.mode = "reject-after-perform")); // the rules would refuse anything
  const [first, second] = handOf(h, "hand-a");
  assert.ok(h.move("a", first!, { zone: "hand-a", index: 1 }).ok);
  assert.deepEqual(handOf(h, "hand-a"), [second, first]);
  assert.ok(h.move("b", dice(h)[0]!, { zone: "table" }).ok);
  assert.deepEqual(h.state.seen, []);
  assert.match(reason(h.move("a", handOf(h, "hand-b")[0]!, { zone: "hand-b", index: 0 })), /changed my mind/, "someone else's hand goes to the rules");
});

// ---------------------------------------------------------------- views and logs

test("view hooks see a seat's view: hidden faces have no proto and don't match filters", () => {
  const h = harness(game);
  assert.equal(h.status("a"), "a sees 1 x, 2 hidden in the deck", "a's own x; not b's, not the deck's");
  assert.equal(h.status("b"), "b sees 1 x, 2 hidden in the deck");
  assert.equal(h.status(null), "null sees 0 x, 2 hidden in the deck");
  const theirs = h.view("a").find((o) => "zone" in o.location && o.location.zone === "hand-b")!;
  assert.equal(theirs.proto, null);
});

test("when a match rotates its seats, what a player was told in private goes with them", () => {
  const h = harness(game, { players: ["ana", "ben"] });
  h.press("a", "secret");
  h.edit((s) => (s.mode = "next"));
  h.move("a", token(h), { zone: "table" });
  assert.equal(h.match.game, 2);
  assert.deepEqual(h.players, { a: "ben", b: "ana" });
  assert.deepEqual([h.logFor("a"), h.logFor("b")], [[], ["only for you"]]);
});

test("private log lines reach only their seats", () => {
  const h = harness(game);
  h.press("a", "secret");
  assert.deepEqual(h.logFor("a"), ["only for you"]);
  assert.deepEqual(h.logFor("b"), []);
  assert.deepEqual(h.log, []);
});

test("an object gets a new id for a seat once it is hidden from them, or shuffled", () => {
  const h = harness(game);
  const card = h.table.pile("deck").top()!.id;
  const before = h.aliasOf("b", card);
  h.move("a", card, { zone: "discard" });
  assert.equal(h.aliasOf("b", card), before, "seen face up: same id");
  const shown = h.aliasOf("b", card);
  h.move("a", card, { zone: "deck" });
  assert.notEqual(h.aliasOf("b", card), shown, "face down again: a new id");
});

// ---------------------------------------------------------------- options, timers, players

test("options take their defaults, and must be one of their choices", () => {
  assert.equal(harness(game).state.mode, "allow");
  assert.equal(harness(game, { options: { speed: "fast" } }).state.mode, "provisional");
  assert.throws(() => harness(game, { options: { rounds: 2 as never } }), /rounds: 2 is not one of 1, 3/);
});

test("timers fire as timeout intents when the clock reaches them, and can be cancelled", () => {
  const h = harness(game);
  h.press("a", "arm");
  h.clock(999);
  assert.deepEqual(h.state.fired, []);
  h.clock(1);
  assert.deepEqual(h.state.fired, ["t"]);
  assert.deepEqual(h.log, ["timer t at 1000"]);
  h.clock(5000);
  assert.deepEqual(h.state.fired, ["t"], "once");

  h.press("a", "arm");
  h.clock(500);
  h.press("a", "arm"); // re-arming restarts it
  h.clock(900);
  assert.deepEqual(h.state.fired, ["t"]);
  h.press("a", "disarm");
  h.clock(10_000);
  assert.deepEqual(h.state.fired, ["t"]);
});

test("players sit in seats; the rules see both", () => {
  const h = harness(game, { players: ["ana", "ben"] });
  assert.deepEqual(h.players, { a: "ana", b: "ben" });
  assert.deepEqual(h.active, ["a"]);
});

test("aliases and the order of a view say nothing about engine ids", () => {
  // Face-down cards spawned in a known order, then shuffled: neither their new
  // aliases nor the order of the view may follow the spawn order, which packs know.
  const shuffler = defineGame(manifest, {
    setup({ table }) {
      for (let i = 0; i < 12; i++) table.spawn("x", { zone: "deck" });
      return {};
    },
    handle(_, ctx) {
      ctx.table.shuffle("deck");
    },
    ui: () => [{ id: "p", place: "bottom", body: [button("go", "Go")] }],
  });
  const h = harness(shuffler);
  assert.ok(h.press("a", "go").ok);
  const byId = h.table
    .pile("deck")
    .objects.map((o) => o.id)
    .sort((x, y) => Number(x.slice(1)) - Number(y.slice(1)));
  const aliases = byId.map((id) => h.aliasOf("a", id));
  assert.notDeepEqual(aliases, [...aliases].sort(), "aliases don't increase with engine ids");
  const view = h.view("a").map((o) => o.id);
  assert.deepEqual(view, [...view].sort(), "a view is listed in alias order");
});

test("a broken setup is reported", () => {
  const stranger = defineGame(manifest, {
    setup({ setActive }) {
      setActive(["z" as "a"]);
      return {};
    },
  });
  const array = defineGame(manifest, { setup: () => [] as never });
  const masked = defineGame(manifest, {
    setup({ table }) {
      table.spawn("token", { zone: "grid", cell: { col: 2, row: 0 } });
      return {};
    },
  });
  assert.throws(() => harness(stranger), /isn't seated/);
  assert.throws(() => harness(array), /JSON object/);
  assert.throws(() => harness(masked), /not a usable cell/);
});

test("random numbers are ChaCha20's, the same as the engine's", () => {
  const raw = (seed: number, stream?: number) => {
    const r = seededRandom(seed, stream);
    return [r.int(0, 0xffffffff), r.int(0, 0xffffffff)];
  };
  // The published keystream for an all-zero key: 76 b8 e0 ad a0 f1 3d 90...
  assert.deepEqual(raw(0), [0xade0b876, 0x903df1a0]);
  // The same numbers as in crates/engine/src/rng.rs.
  const r = seededRandom(1);
  assert.deepEqual(Array.from({ length: 8 }, () => r.int(1, 6)), [3, 4, 2, 4, 5, 3, 4, 5]);
  assert.deepEqual(seededRandom(42).shuffle([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]), [9, 7, 0, 5, 8, 6, 4, 2, 3, 1]);
  assert.deepEqual(raw(1, STREAM.aliases), [34_611_174, 849_373_392]);
});

test("a saved position gives the same random numbers again", () => {
  const r = seededRandom(7);
  r.int(0, 100);
  const at = r.save();
  const forty = () => Array.from({ length: 40 }, () => r.int(0, 100));
  const first = forty();
  r.load(at);
  assert.deepEqual(forty(), first);
});

test("what's written is checked, and comes as one line", () => {
  const h = harness(game);
  assert.ok(h.write("a", "name", "\uFEFF  Mr\t\n X\u0000 ").ok);
  assert.deepEqual(h.logFor("b"), ["name: Mr X"]);
  assert.match(reason(h.write("a", "name", "Mr Xavier")), /8 characters at most/);
  assert.ok(h.write("a", "name", "ééé éééé").ok);
  assert.match(reason(h.write("a", "name", " \n ")), /Write something/);
  assert.match(reason(h.write("a", "shut", "X")), /no "shut" field/);
  assert.match(reason(h.write("a", "arm", "X")), /no "arm" field/);
  assert.match(reason(h.write("b", "name", "X")), /no "name" field/);
  assert.match(reason(h.press("a", "name")), /no "name" button/);
});

test("a field's choice is one of its own, and has to be made", () => {
  const h = harness(game);
  assert.ok(h.write("a", "bid", "pears", "2").ok);
  assert.deepEqual(h.logFor("b"), ["bid: pears 2"]);
  assert.match(reason(h.write("a", "bid", "pears")), /first: How many/);
  assert.match(reason(h.write("a", "bid", "pears", "3")), /first: How many/);
  assert.match(reason(h.write("a", "name", "X", "1")), /nothing to choose in "name"/);
});

test("a zone can show its faces to some seats only", () => {
  const { x } = manifest.prototypes;
  const key = defineManifest({
    ...manifest,
    prototypes: { x },
    zones: {
      key: { kind: "grid", at: [0, 0], cols: 2, rows: 1, cell: 9, visibility: ["a"] },
      open: { kind: "grid", at: [0, 20], cols: 2, rows: 1, cell: 9 },
    },
    objects: [
      { proto: "x", at: { zone: "key", cell: { col: 0, row: 0 } }, text: "ox" },
      { proto: "x", at: { zone: "open", cell: { col: 0, row: 0 } }, text: "elk" },
    ],
  });
  const h = harness(defineGame(key));
  const seen = (viewer: "a" | "b" | null) =>
    h
      .view(viewer)
      .map((o) => [(o.location as { zone: string }).zone, o.proto, o.text])
      .sort();
  assert.deepEqual(seen("a"), [["key", "x", "ox"], ["open", "x", "elk"]]);
  for (const viewer of ["b", null] as const) assert.deepEqual(seen(viewer), [["key", null, undefined], ["open", "x", "elk"]]);
});

test("an outward hand hides faces from its owner and shows faces and order to everyone else", () => {
  const outwardManifest = defineManifest({
    ...manifest,
    zones: {
      ...manifest.zones,
      "hand-a": { kind: "hand", owner: "a", visibility: "others" },
    },
  });
  const outwardGame = defineGame(outwardManifest, {
    setup({ table, setActive }): State {
      table.spawn("x", { zone: "deck" });
      table.spawn("x", { zone: "hand-a" });
      table.spawn("y", { zone: "hand-a" });
      setActive(["a"]);
      return { mode: "provisional", seen: [], lastFrom: null, settled: "fine", fired: [] };
    },
    handle(_, ctx) {
      ctx.perform();
      ctx.provisional();
    },
  });
  const h = harness(outwardGame);
  const [one, two] = h.table.pile("hand-a").objects.map((o) => o.id);
  const mine = h.view("a").filter((o) => "zone" in o.location && o.location.zone === "hand-a");
  assert.ok(mine.every((o) => o.proto === null), "owner cannot see faces");
  assert.deepEqual(
    mine.map((o) => ("index" in o.location ? o.location.index : -1)).sort(),
    [0, 1],
    "owner sees order",
  );
  const theirs = h.view("b").filter((o) => "zone" in o.location && o.location.zone === "hand-a");
  assert.deepEqual(
    theirs.map((o) => o.proto).sort(),
    ["x", "y"],
    "teammates see faces",
  );
  assert.deepEqual(
    theirs.map((o) => ("index" in o.location ? o.location.index : -1)).sort(),
    [0, 1],
    "teammates see order",
  );
  const spec = h.view(null).filter((o) => "zone" in o.location && o.location.zone === "hand-a");
  assert.deepEqual(
    spec.map((o) => o.proto).sort(),
    ["x", "y"],
    "spectators see faces",
  );

  // Drawing into an outward hand reveals to teammates (seals undo) without
  // scrambling existing cards' aliases for them.
  const before = [h.aliasOf("b", one!), h.aliasOf("b", two!)];
  assert.ok(h.move("a", h.table.pile("deck").top()!.id, { zone: "hand-a" }).ok);
  assert.equal(h.canUndo("a"), false, "drawing into an outward hand reveals");
  assert.deepEqual([h.aliasOf("b", one!), h.aliasOf("b", two!)], before, "existing aliases stay stable");
});

// ---------------------------------------------------------------- a grid to arrange

test("things on a grid of one's own move together or not at all", () => {
  const mat = <const S extends string>(seat: S, z: number) =>
    ({ kind: "grid", at: [0, z], cols: 4, rows: 3, cell: 2, arrangedBy: seat, mask: ["xxxx", "xxxx", "xxx."] }) as const;
  const at = (zone: string, col: number) => ({ proto: "tile", at: { zone, cell: { col, row: 0 } } });
  const mats = defineManifest({
    id: "org.tabletop.mats",
    name: "Mats",
    version: "0.0.0",
    sdk: 0,
    seats: [
      { id: "a", name: "A", color: "#f00", side: 0 },
      { id: "b", name: "B", color: "#00f", side: 180 },
    ],
    assets: {},
    prototypes: { tile: { appearance: { shape: "token", diameter: 2, height: 0.5 } } },
    zones: { "mat-a": mat("a", 10), "mat-b": mat("b", -10), bag: { kind: "area", at: [0, 0], size: [5, 5] } },
    objects: [at("mat-a", 0), at("mat-a", 1), at("mat-a", 3), at("mat-b", 0), { proto: "tile", at: { zone: "bag" } }],
  });
  const h = harness(defineGame(mats));
  const [left, right, apart, theirs, bagged] = h.table.objects().map((o) => o.id) as [ObjectId, ObjectId, ObjectId, ObjectId, ObjectId];
  const shift = (seat: "a" | "b", objects: ObjectId[], col: number, row: number) => reason(h.act({ kind: "shift", seat, objects, by: { col, row } }));
  const cells = () =>
    [left, right, apart].map((id) => {
      const { location } = h.table.object(id)!;
      return "cell" in location ? `${location.cell.col},${location.cell.row}` : "off";
    });

  assert.equal(shift("a", [left, right], 1, 0), "", "each may take the place another of them leaves");
  assert.deepEqual(cells(), ["1,0", "2,0", "3,0"]);
  assert.match(shift("a", [left, right], 1, 0), /square is full/, "not onto one that stays");
  assert.deepEqual(cells(), ["1,0", "2,0", "3,0"]);
  assert.equal(shift("a", [left, right], -1, 0), "");

  assert.match(shift("a", [left, right], -1, 0), /no room for them/);
  assert.match(shift("a", [apart], 0, 2), /no room for them/, "a masked cell");
  assert.match(shift("b", [left], 0, 1), /aren't yours/);
  assert.match(shift("a", [left, theirs], 0, 1), /one grid/);
  assert.match(shift("a", [left, left], 0, 1), /one grid/);
  assert.match(shift("a", [left, bagged], 0, 1), /on a grid/);
  assert.match(shift("a", [], 0, 1), /on a grid/);
  assert.deepEqual(cells(), ["0,0", "1,0", "3,0"]);
});
