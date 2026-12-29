import { test } from "node:test";
import assert from "node:assert/strict";
import { buttonsIn } from "../../sdk/src/index.ts";
import { harness } from "../../sdk/testing/harness.ts";
import game, { PAUSE, internals, makeWay } from "./game.ts";
import { DESCRIBING, DOING, JOINING, THINGS } from "./words.ts";

const { FIRST, LAST, WIDE, TRAY, LINES, lineAt, rowOf, roundsFor } = internals;
const SEATS = ["p1", "p2", "p3", "p4", "p5", "p6", "p7", "p8"] as const;
type Seat = (typeof SEATS)[number];
const newGame = (players = 3, seed = 1) => harness(game, { seed, seats: SEATS.slice(0, players) });
type H = ReturnType<typeof newGame>;

const reason = (v: { ok: boolean }) => (v as { reason?: string }).reason ?? "";
const ok = (v: { ok: boolean }) => assert.ok(v.ok, reason(v));

/** A player's tiles: what's on each, its line and how far along it is. */
const tiles = (h: H, seat: Seat) =>
  h.table.objects({ zone: `tiles-${seat}` }).map((o) => {
    const { col, row } = (o.location as { cell: { col: number; row: number } }).cell;
    return { id: o.id, word: o.text!, col, line: lineAt(row), row };
  });
const inTray = (h: H, seat: Seat) => tiles(h, seat).filter((t) => t.line < TRAY);
const drop = (h: H, seat: Seat, word: string, line: number, col: number) =>
  h.move(seat, tiles(h, seat).find((t) => t.word === word)!.id, { zone: `tiles-${seat}`, cell: { col, row: rowOf(line) } });
/** Clicks a tile: it goes where the only hint says. */
const click = (h: H, seat: Seat, id: ReturnType<typeof tiles>[number]["id"]) => {
  const hints = h.hints(seat, id);
  assert.equal(hints.length, 1);
  ok(h.move(seat, id, hints[0]!));
};
/** The words on a line, from the left. */
const line = (h: H, seat: Seat, n: number) => tiles(h, seat).filter((t) => t.line === n).sort((a, b) => a.col - b.col).map((t) => t.word);

const makeClue = (h: H, seat: Seat, count = 2) => {
  for (let i = 0; i < count; i++) click(h, seat, inTray(h, seat)[0]!.id);
  ok(h.press(seat, "done"));
};
const choices = (h: H, seat: Seat) => h.table.objects({ zone: `choices-${seat}` });
const guess = (h: H, seat: Seat, n: number) => {
  const card = choices(h, seat).find((o) => o.text === h.state.words[n])!;
  return h.move(seat, card.id, card.location);
};
const target = (h: H, seat = h.state.reading[0]!) => h.state.target[seat]!;
/** Reads one clue, the players in `right` knowing what it's for, and goes on to the next. */
const readOne = (h: H, right: (seat: Seat) => boolean) => {
  const t = target(h);
  for (const s of h.active) ok(guess(h, s, right(s) ? t : (t + 1) % 4));
  h.clock(PAUSE);
};
const playRound = (h: H, seats: readonly Seat[], right: (seat: Seat) => boolean) => {
  for (const s of seats) makeClue(h, s);
  for (let i = 0; i < seats.length; i++) readOne(h, right);
};

test("the words can all be read, and none is there twice, nor a thing's plural", () => {
  const all = [...THINGS, ...DOING, ...DESCRIBING, ...JOINING];
  assert.ok(all.length >= 600);
  assert.equal(new Set(all).size, all.length);
  for (const word of all) assert.match(word, /^[A-Z]{2,9}$/);
  for (const word of THINGS) assert.ok(!all.includes(`${word}S`) && !all.includes(`${word}ES`), word);
});

test("everyone has 15 tiles and one of the four words, and no word is there twice", () => {
  for (const players of [2, 5, 8]) {
    const h = newGame(players);
    const seats = SEATS.slice(0, players);
    assert.deepEqual(h.active, seats);
    assert.equal(new Set(h.state.words).size, 4);
    const all = [...h.state.words];
    for (const s of seats) {
      assert.equal(tiles(h, s).length, 15);
      assert.ok(tiles(h, s).every((t) => t.line < TRAY));
      assert.equal(new Set(tiles(h, s).map((t) => `${t.col} ${t.row}`)).size, 15);
      assert.ok(target(h, s) in h.state.words);
      all.push(...tiles(h, s).map((t) => t.word));
    }
    assert.equal(new Set(all).size, all.length);
  }
});

test("only a player sees what's on their tiles, which word is theirs, and what they guessed", () => {
  const h = newGame(3);
  const secret = (viewer: Seat | null) => {
    const seen = h.view(viewer).filter((o) => o.proto !== null && "zone" in o.location && /^(tiles|books|choices)-/.test(o.location.zone));
    return new Set(seen.map((o) => (o.location as { zone: string }).zone.split("-")[1]));
  };
  /** All that one viewer is told besides what's on the table. */
  const told = (viewer: Seat | null) => JSON.stringify([h.status(viewer), h.ui(viewer), h.logFor(viewer)]);
  const onlyTheirOwn = () => {
    for (const s of ["p1", "p2", "p3"] as const) assert.deepEqual([...secret(s)], [s]);
    assert.equal(secret(null).size, 0);
    for (const o of h.view(null)) if (o.proto === null) assert.deepEqual([o.text, o.state], [undefined, null]);
  };
  onlyTheirOwn();
  const mine = h.state.words[target(h, "p1")]!;
  assert.ok(h.status("p1").includes(mine));
  for (const viewer of ["p2", "p3", null] as const) assert.ok(!h.ui(viewer).some((p) => JSON.stringify(p).includes(mine)));

  const [one, two] = inTray(h, "p1");
  const words = h.state.words;
  makeClue(h, "p1");
  makeClue(h, "p2");
  onlyTheirOwn();
  for (const viewer of ["p2", "p3", null] as const) assert.ok(!told(viewer).includes(`"${one!.word}`) && !told(viewer).includes(one!.word + " " + two!.word));
  const third = inTray(h, "p3").slice(0, 2).map((t) => t.word);
  makeClue(h, "p3");

  // The first clue is read: everyone sees that one, and nothing of the others'.
  assert.equal(h.state.reading[0], "p1");
  for (const viewer of ["p1", "p2", "p3", null] as const) {
    const read = h.view(viewer).filter((o) => o.proto === "read");
    assert.equal(read.length, 2 * 3);
    assert.deepEqual(new Set(read.map((o) => o.text)), new Set([one!.word, two!.word]));
    for (const word of third) assert.ok(!told(viewer).includes(word) && !h.view(viewer).some((o) => o.text === word));
  }
  onlyTheirOwn();
  const before = { status: h.status("p3"), log: h.logFor("p3") };
  const n = (target(h) + 1) % 4;
  ok(guess(h, "p2", n));
  // p3 can tell that p2 has guessed, but not what; nor can the author.
  onlyTheirOwn();
  assert.deepEqual({ status: h.status("p3"), log: h.logFor("p3") }, before);
  for (const viewer of ["p1", "p3"] as const) for (const w of words) assert.ok(!JSON.stringify(h.ui(viewer)).includes(`"${w}"`));
  assert.match(h.status("p2"), new RegExp(`^You say ${words[n]}`));
  const states = (viewer: Seat) => h.view(viewer).filter((o) => o.proto === "choice").map((o) => o.state);
  assert.deepEqual(states("p2").filter((s) => s!.startsWith("chosen")), [`chosen-${n}`]);
  assert.ok(states("p3").every((s) => s!.startsWith("plain")));
});

test("a click takes a tile to the end of the clue, and back to a gap in the tray", () => {
  const h = newGame();
  const hand = inTray(h, "p1").map((t) => t.word);
  const id = (word: string) => tiles(h, "p1").find((t) => t.word === word)!.id;
  for (const word of hand.slice(0, 6)) click(h, "p1", id(word));
  assert.deepEqual(line(h, "p1", LINES - 1), hand.slice(0, 5));
  assert.deepEqual(line(h, "p1", LINES - 2), [hand[5]]);
  click(h, "p1", id(hand[2]!));
  assert.equal(inTray(h, "p1").length, 10);
  assert.deepEqual(line(h, "p1", LINES - 1), [0, 1, 3, 4].map((i) => hand[i]));
  // It goes on where the clue ends, not in the gap.
  click(h, "p1", id(hand[2]!));
  assert.deepEqual(line(h, "p1", LINES - 2), [hand[5], hand[2]]);
  // All of them fit, wherever the first one was put.
  ok(drop(h, "p1", hand[14]!, TRAY, LAST));
  while (inTray(h, "p1").length) click(h, "p1", inTray(h, "p1")[0]!.id);
  for (const t of tiles(h, "p1")) click(h, "p1", t.id);
  assert.equal(new Set(inTray(h, "p1").map((t) => `${t.col} ${t.row}`)).size, 15);
});

test("a tile stays where it's put, and those in the way make room", () => {
  assert.deepEqual(makeWay([], 7), { at: 8, others: [] });
  assert.deepEqual(makeWay([], 0), { at: FIRST, others: [] });
  assert.deepEqual(makeWay([], 20), { at: LAST, others: [] });
  // Between two that touch: the one after it moves along.
  assert.deepEqual(makeWay([2, 6], 4), { at: 6, others: [2, 10] });
  // At the end, with no room after it.
  assert.deepEqual(makeWay([18], 14), { at: 14, others: [18] });
  assert.deepEqual(makeWay([14, 18], 16), { at: 14, others: [10, 18] });
  // Whatever's there and wherever it goes, none overlap, none falls off, and their order stays.
  for (let a = FIRST; a <= LAST - 3 * WIDE; a += 2) {
    for (let at = 0; at <= 20; at++) {
      const got = makeWay([a, a + 4, a + 8, a + 12], at);
      const all = [...got.others, got.at].sort((x, y) => x - y);
      assert.ok(all[0]! >= FIRST && all.at(-1)! <= LAST, `${a} ${at}`);
      for (let i = 1; i < all.length; i++) assert.ok(all[i]! - all[i - 1]! >= WIDE, `${a} ${at}`);
      assert.deepEqual([...got.others].sort((x, y) => x - y), got.others);
    }
  }

  const h = newGame();
  const [a, b, c, d, e, f] = inTray(h, "p1").map((t) => t.word) as [string, string, string, string, string, string];
  ok(drop(h, "p1", a, 5, 8));
  ok(drop(h, "p1", b, 5, 12));
  ok(drop(h, "p1", c, 5, 11));
  assert.deepEqual(line(h, "p1", 5), [a, c, b]);
  ok(drop(h, "p1", d, 5, 2));
  ok(drop(h, "p1", e, 5, 2));
  assert.equal(line(h, "p1", 5).length, 5);
  // On a full line, it takes the place of the one it's put on, which goes where it came from.
  const from = tiles(h, "p1").find((t) => t.word === f)!;
  const there = tiles(h, "p1").find((t) => t.word === c)!;
  ok(drop(h, "p1", f, 5, there.col));
  const now = (word: string) => tiles(h, "p1").find((t) => t.word === word)!;
  assert.deepEqual([now(f).col, now(f).row, now(c).col, now(c).row], [there.col, there.row, from.col, from.row]);
  // Between the lines, and on the frame between the tray and the sheet.
  for (let row = 0; row <= rowOf(LINES - 1) + 1; row++) {
    ok(h.move("p1", now(a).id, { zone: "tiles-p1", cell: { col: 9, row } }));
    assert.equal(now(a).row, rowOf(lineAt(row)));
  }
});

test("only one's own tiles can be moved, and only on one's own desk", () => {
  const h = newGame();
  const [mine] = inTray(h, "p1");
  const [theirs] = inTray(h, "p2");
  assert.match(reason(h.move("p1", theirs!.id, { zone: "tiles-p1", cell: { col: 8, row: 18 } })), /someone else's/);
  assert.deepEqual(h.hints("p1", theirs!.id), []);
  assert.match(reason(h.move("p1", mine!.id, { zone: "tiles-p2", cell: { col: 8, row: 18 } })), /on the sheet/);
  assert.match(reason(h.move("p1", mine!.id, { free: [0, 0, 0] })), /on the sheet/);
  assert.ok(!h.act({ kind: "flip", seat: "p1", object: mine!.id }).ok);
  assert.equal(tiles(h, "p1").length, 15);
});

test("a clue takes two tiles, and can be taken back until the last one is in", () => {
  const h = newGame(3);
  const button = () => buttonsIn(h.ui("p1"));
  assert.deepEqual(button(), [{ id: "done", disabled: true }]);
  click(h, "p1", inTray(h, "p1")[0]!.id);
  assert.ok(!h.press("p1", "done").ok);
  click(h, "p1", inTray(h, "p1")[0]!.id);
  ok(h.press("p1", "done"));
  assert.deepEqual(h.active, ["p2", "p3"]);
  assert.equal(h.status("p1"), "Waiting for Blue and Green");
  const [tile] = tiles(h, "p1");
  assert.deepEqual(h.hints("p1", tile!.id), []);
  assert.match(reason(drop(h, "p1", tile!.word, 4, 8)), /Take it back/);
  makeClue(h, "p2");
  ok(h.press("p1", "change"));
  assert.deepEqual(h.active, ["p1", "p3"]);
  makeClue(h, "p3");
  assert.equal(h.state.phase, "making");
  click(h, "p1", inTray(h, "p1")[0]!.id);
  ok(h.press("p1", "done"));
  assert.equal(h.state.phase, "guessing");
  assert.equal(h.table.objects({ zone: "clue-p3" }).length, 3);
});

test("a clue is read just as it was laid out, on every desk", () => {
  const h = newGame(3);
  const [a, b, c] = inTray(h, "p1").map((t) => t.word) as [string, string, string];
  ok(drop(h, "p1", b, 5, 12));
  ok(drop(h, "p1", a, 5, 6));
  ok(drop(h, "p1", c, 3, 10));
  const laid = tiles(h, "p1").filter((t) => t.line >= TRAY).map((t) => `${t.word} ${t.col} ${t.row}`).sort();
  ok(h.press("p1", "done"));
  makeClue(h, "p2");
  makeClue(h, "p3");
  for (const s of ["p1", "p2", "p3"] as const) {
    const read = h.table.objects({ zone: `clue-${s}` }).map((o) => {
      const { col, row } = (o.location as { cell: { col: number; row: number } }).cell;
      return `${o.text} ${col} ${row}`;
    });
    assert.deepEqual(read.sort(), laid);
    assert.equal(tiles(h, s).length, 0);
  }
  // For those with no desk to read it on.
  assert.ok(JSON.stringify(h.ui(null)).includes(`${a} ${b} / ${c}`));
});

test("a guess can be another until the last is in, and then all are shown together", () => {
  const h = newGame(4);
  for (const s of h.active) makeClue(h, s);
  const t = target(h);
  assert.deepEqual(h.active, ["p2", "p3", "p4"]);
  assert.match(reason(guess(h, "p1", t)), /your own clue/);
  assert.match(reason(h.move("p2", choices(h, "p3")[0]!.id, choices(h, "p3")[0]!.location)), /someone else's/);
  assert.deepEqual(h.hints("p1", choices(h, "p1")[0]!.id), []);
  assert.deepEqual(h.hints("p2", choices(h, "p2")[1]!.id), [choices(h, "p2")[1]!.location]);
  ok(guess(h, "p2", (t + 1) % 4));
  ok(guess(h, "p2", t));
  // Dropped somewhere else, it's a guess all the same, and goes back.
  const [card] = choices(h, "p3");
  ok(h.move("p3", card!.id, { zone: "choices-p3", cell: { col: 9, row: 2 } }));
  assert.deepEqual(h.table.object(card!.id)!.location, card!.location);
  assert.equal(h.table.objects({ proto: "guess" }).length, 0);
  ok(guess(h, "p3", (t + 1) % 4));
  ok(guess(h, "p4", t));

  assert.equal(h.state.phase, "shown");
  assert.deepEqual(h.state.score, { p1: 2, p2: 1, p3: 0, p4: 1 });
  assert.equal(h.status("p3"), `It was ${h.state.words[t]}: 2 of 3 got it`);
  assert.match(h.log.at(-1)!, new RegExp(`^Red's clue for ${h.state.words[t]}: .*Got it: Blue and Yellow\\.$`));
  for (const s of ["p1", "p2", "p3", "p4"] as const) {
    const at = h.table.objects({ zone: `guesses-${s}` });
    assert.deepEqual(at.map((o) => o.state).sort(), ["p2", "p3", "p4"]);
    assert.equal(choices(h, s).filter((o) => o.state === `right-${t}`).length, 1);
  }
  assert.ok(!guess(h, "p2", t).ok);
  h.clock(PAUSE - 1);
  assert.equal(h.state.phase, "shown");
  h.clock(1);
  assert.deepEqual([h.state.phase, h.state.reading[0], h.table.objects({ proto: "guess" }).length], ["guessing", "p2", 0]);
});

test("seven guesses fit on one word", () => {
  const h = newGame(8);
  for (const s of h.active) makeClue(h, s);
  const t = target(h);
  for (const s of h.active) ok(guess(h, s, t));
  assert.equal(h.state.score.p1, 7);
  const cells = h.table.objects({ zone: "guesses-p5" }).map((o) => JSON.stringify(o.location));
  assert.equal(new Set(cells).size, 7);
});

test("six rounds, or four from six players on, each with words that haven't been there and someone else first", () => {
  assert.deepEqual(SEATS.map((_, i) => roundsFor(SEATS.slice(0, i + 1))).slice(1), [4, 6, 6, 6, 4, 4, 4]);
  for (const [players, rounds] of [[3, 6], [6, 4]] as const) {
    const h = newGame(players);
    const seats = SEATS.slice(0, players);
    const seen: string[] = [];
    for (let round = 1; round <= rounds; round++) {
      assert.equal(h.state.round, round);
      seen.push(...h.state.words);
      for (const s of seats) assert.equal(tiles(h, s).length, 15);
      for (const s of seats) makeClue(h, s);
      assert.equal(h.state.reading[0], seats[(round - 1) % players]);
      for (let i = 0; i < players; i++) readOne(h, (s) => s === "p2");
    }
    assert.equal(new Set(seen).size, rounds * 4);
    // p2 is right each time, and is the one who's hinted at least; the others get a point each round.
    assert.deepEqual(h.result!.winners, ["p2"]);
    assert.equal(h.result!.reason, `Blue wins with ${rounds * (players - 1)} points.`);
    assert.equal(h.result!.points!.p1, rounds);
  }
});

test("players with the most points win together", () => {
  const h = newGame(3);
  for (let i = 0; i < 6; i++) playRound(h, ["p1", "p2", "p3"], () => true);
  assert.deepEqual(h.result!.winners, ["p1", "p2", "p3"]);
  assert.equal(h.result!.reason, "Red, Blue and Green win together with 24 points.");
});

test("two are on the same side, and win with six right out of eight", () => {
  for (const right of [5, 6, 8]) {
    const h = newGame(2);
    let n = 0;
    for (let i = 0; i < 4; i++) playRound(h, ["p1", "p2"], () => n++ < right);
    assert.deepEqual(h.result!.winners, right >= 6 ? ["p1", "p2"] : []);
    assert.match(h.result!.reason, new RegExp(`^You got ${right} of 8 right`));
  }
});
