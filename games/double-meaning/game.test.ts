import { test } from "node:test";
import assert from "node:assert/strict";
import { buttonsIn, fieldsIn, type Cell, type ObjectId } from "../../sdk/src/index.ts";
import { harness } from "../../sdk/testing/harness.ts";
import game, { internals } from "./game.ts";
import { WORDS } from "./words.ts";

type Team = "red" | "blue";
type Kind = Team | "plain" | "black";
const newGame = (seed = 1) => harness(game, { seed });
type H = ReturnType<typeof newGame>;

const ok = (v: { ok: boolean }) => assert.ok(v.ok, reason(v));
const reason = (v: { ok: boolean }) => (v as { reason?: string }).reason ?? "";
const SLOT = { zone: "guess", cell: { col: 0, row: 0 } } as const;
const other = (team: Team): Team => (team === "red" ? "blue" : "red");

/** Words nobody has guessed yet, of one kind. */
const wordsOf = (h: H, kind: Kind) => {
  const [key, words] = [h.table.grid("key"), h.table.grid("words")];
  const of = (c: Cell) => key.top(c)!.proto === `key-${kind}` && words.top(c)?.state === "new";
  return key.cells().filter(of).map((c) => words.top(c)!);
};
const clue = (h: H, word = "zzz", number = 2) => h.write(`${h.state.turn}-clue`, "clue", word, String(number));
const point = (h: H, id: ObjectId) => h.move(`${h.state.turn}-1`, id, SLOT);
/** Points at a word of this kind and guesses it. */
const guess = (h: H, kind: Kind) => {
  const seat = `${h.state.turn}-1` as const;
  const word = wordsOf(h, kind)[0]!;
  ok(point(h, word.id));
  ok(h.press(seat, `guess:${word.text}`));
  return h.table.object(word.id)!;
};

test("the words can all be read, and no two are alike", () => {
  assert.ok(WORDS.length >= 400);
  assert.equal(new Set(WORDS).size, WORDS.length);
  for (const word of WORDS) assert.match(word, /^[A-Z]{2,9}$/);
  for (const word of WORDS) assert.ok(!WORDS.some((w) => w !== word && internals.alike(w, word)), word);
});

test("25 words: nine for the team that starts, eight for the other, seven nobody's and a black one", () => {
  const starts = new Set<Team>();
  for (let seed = 1; seed <= 8; seed++) {
    const h = newGame(seed);
    const { turn } = h.state;
    starts.add(turn);
    assert.deepEqual([turn, other(turn), "plain", "black"].map((k) => wordsOf(h, k as Kind).length), [9, 8, 7, 1]);
    assert.deepEqual([h.state.left[turn], h.state.left[other(turn)]], [9, 8]);
    assert.deepEqual(h.active, [`${turn}-clue`]);
    assert.equal(new Set(h.table.objects({ proto: "word" }).map((o) => o.text)).size, 25);
  }
  assert.equal(starts.size, 2);
});

test("only the clue-givers see whose the words are, until the game is over", () => {
  const h = newGame();
  const key = (viewer: Parameters<H["view"]>[0]) => h.view(viewer).filter((o) => "zone" in o.location && o.location.zone === "key").map((o) => o.proto);
  for (const seat of ["red-clue", "blue-clue"] as const) assert.ok(key(seat).every((proto) => proto?.startsWith("key-")));
  for (const viewer of ["red-1", "blue-1", "red-2", "blue-3", null] as const) assert.ok(key(viewer).every((proto) => proto === null));
  // Nor do the words give anything away.
  assert.ok(h.view(null).filter((o) => o.proto === "word").every((o) => o.state === "new"));

  const starts = h.state.turn;
  clue(h);
  guess(h, "black");
  assert.deepEqual(new Set(h.result!.winners), new Set(["clue", "1", "2", "3"].map((s) => `${other(starts)}-${s}`)));
  const states = h.table.objects({ proto: "word" }).map((o) => o.state);
  const count = (state: string) => states.filter((s) => s === state).length;
  assert.deepEqual([count("black"), count(`${starts}-left`), count(`${other(starts)}-left`), count("new")], [1, 9, 8, 7]);
});

test("a clue is a word and a number", () => {
  const h = newGame();
  const { turn } = h.state;
  const seat = `${turn}-clue` as const;
  assert.match(reason(h.write(seat, "clue", "ocean")), /How many words/);
  for (const number of [10, -1, 1.5]) assert.match(reason(clue(h, "ocean", number)), /How many words/);
  for (const word of ["big ocean", "ocean 2", "???", "oce\u200Ban"]) assert.match(reason(clue(h, word)), /one word/, word);
  assert.match(reason(h.write(`${other(turn)}-clue`, "clue", "ocean", "2")), /no "clue" field/);
  assert.match(reason(h.write(`${turn}-1`, "clue", "ocean", "2")), /no "clue" field/);
  assert.deepEqual(fieldsIn(h.ui(seat)).map((f) => f.id), ["clue"]);
  ok(clue(h, " vovó  ", 3));
  assert.deepEqual(h.state.clues.at(-1), { team: turn, word: "VOVÓ", number: 3, guesses: [] });
  assert.deepEqual(h.active, [1, 2, 3].map((n) => `${turn}-${n}`));
  assert.deepEqual(fieldsIn(h.ui(seat)), []);
});

test("a clue may have digits and punctuation in it, and accents that are characters of their own", () => {
  for (const word of ["X-RAY", "MP3", "24/7", "1,000", "1984", "O'CLOCK", "CAFE\u0301", "नदी", "น้ำ"]) {
    const h = newGame();
    ok(clue(h, word));
    assert.equal(h.state.clues.at(-1)!.word, word);
  }
});

test("a clue can't be a word on the table, or its plural, until it's guessed", () => {
  const h = newGame();
  const { turn } = h.state;
  const [word] = wordsOf(h, turn);
  assert.match(reason(clue(h, word!.text!.toLowerCase())), new RegExp(`${word!.text} is still on the table`));
  for (const same of [`${word!.text}s`, `${word!.text}!`, `"${word!.text}"`]) assert.match(reason(clue(h, same)), /still on the table/, same);
  ok(clue(h));
  guess(h, turn);
  guess(h, "plain");
  ok(clue(h));
  guess(h, "plain");
  ok(clue(h, word!.text));
  for (const [one, many] of [["BOX", "BOXES"], ["CHERRY", "CHERRIES"], ["BAY", "BAYS"], ["HERO", "HEROES"], ["PIANO", "PIANOS"], ["WITCH", "WITCHES"]] as const) {
    assert.ok(internals.alike(one, many) && internals.alike(many, one), many);
  }
  for (const [word, another] of [["BOX", "BOXER"], ["RAT", "RATES"], ["PIN", "PINES"]] as const) assert.ok(!internals.alike(word, another), another);
});

test("a word is pointed at before it's guessed, and another takes its place", () => {
  const h = newGame();
  const { turn } = h.state;
  const [one, two] = wordsOf(h, turn);
  const [me, friend] = [`${turn}-1`, `${turn}-2`] as const;
  assert.match(reason(point(h, one!.id)), /Wait for your clue/);
  assert.deepEqual(h.hints(me, one!.id), []);
  ok(clue(h));
  assert.match(reason(h.move(`${turn}-clue`, one!.id, SLOT)), /does the guessing/);
  assert.match(reason(h.move(`${other(turn)}-1`, one!.id, SLOT)), /other team/);
  assert.deepEqual(h.hints(me, one!.id), [SLOT]);
  assert.deepEqual(buttonsIn(h.ui(me)).map((b) => b.id), []);
  ok(point(h, one!.id));
  assert.deepEqual(buttonsIn(h.ui(friend)).map((b) => b.id), [`guess:${one!.text}`]);
  ok(h.move(friend, two!.id, SLOT));
  assert.deepEqual(h.table.object(one!.id)!.location, one!.location);
  // The first one is no longer what would be guessed.
  assert.match(reason(h.press(me, `guess:${one!.text}`)), /no "guess/);
  // A second click puts it back.
  assert.deepEqual(h.hints(me, two!.id), [two!.location]);
  ok(h.move(me, two!.id, h.hints(me, two!.id)[0]!));
  assert.deepEqual(h.table.object(two!.id)!.location, two!.location);
  assert.match(reason(h.move(me, two!.id, { zone: "words", cell: { col: 0, row: 0 } })), /Click a word/);
  assert.match(reason(h.move(me, two!.id, { free: [30, 0, 0] })), /Click a word/);
  assert.ok(!h.act({ kind: "flip", seat: me, object: two!.id }).ok);
});

test("a team has a guess more than its clue's number, and must make one", () => {
  const h = newGame();
  const { turn } = h.state;
  const me = `${turn}-1` as const;
  ok(clue(h, "zzz", 1));
  assert.match(reason(h.press(me, "end")), /no "end" button/);
  assert.equal(guess(h, turn).state, turn);
  assert.equal(h.state.turn, turn);
  assert.ok(buttonsIn(h.ui(me)).some((b) => b.id === "end"));
  guess(h, turn);
  assert.equal(h.state.turn, other(turn));
  assert.deepEqual(h.active, [`${other(turn)}-clue`]);
  assert.equal(h.state.left[turn], 7);
  assert.match(reason(point(h, wordsOf(h, turn)[0]!.id)), /Wait for your clue/);
});

test("ending the turn puts back the word that was pointed at", () => {
  const h = newGame();
  const { turn } = h.state;
  ok(clue(h));
  guess(h, turn);
  const [word] = wordsOf(h, turn);
  ok(point(h, word!.id));
  ok(h.press(`${turn}-2`, "end"));
  assert.deepEqual(h.table.object(word!.id)!.location, word!.location);
  assert.equal(h.state.turn, other(turn));
});

test("after a 0 a team guesses as often as it likes", () => {
  const h = newGame();
  const { turn } = h.state;
  ok(clue(h, "zzz", 0));
  for (let i = 0; i < 8; i++) guess(h, turn);
  assert.equal(h.state.turn, turn);
  assert.match(h.status(`${turn}-1`), /any number/);
  guess(h, turn);
  assert.equal(h.result!.reason, `All ${turn === "red" ? "Red" : "Blue"} words are found.`);
});

test("another team's word, or nobody's, ends the turn; the last one wins for whose it is", () => {
  const h = newGame();
  const starts = h.state.turn;
  ok(clue(h));
  assert.equal(guess(h, "plain").state, "plain");
  assert.equal(h.state.turn, other(starts));
  ok(clue(h, "zzz", 0));
  while (h.state.left[other(starts)] > 1) guess(h, other(starts));
  ok(h.press(`${other(starts)}-1`, "end"));
  ok(clue(h));
  guess(h, other(starts));
  assert.ok(h.result!.winners.every((s) => s.startsWith(other(starts))));
  assert.equal(h.result!.winners.length, 4);
});

test("four can play", () => {
  const h = harness(game, { seed: 3, seats: ["red-clue", "blue-clue", "red-1", "blue-1"] });
  const { turn } = h.state;
  ok(h.write(`${turn}-clue`, "clue", "zzz", "2"));
  assert.deepEqual(h.active, [`${turn}-1`]);
});
