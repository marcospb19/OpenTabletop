// Borrowed Words, for 2–8 players: hint at a word with only the words you were
// dealt. Plays like Haiclue, a game by Will Leaf. Rules of play aren't anyone's to
// own, but a game's name, words and art are, so this pack's are its own.
//
// Rules: each round there are four words that everyone sees, and each player is
// secretly given one of them; several may have the same. Everyone also gets 15 words
// on tiles, and all at once lays out two or more of them as a clue to their own.
//
// Then the clues are read one at a time. Everyone but its author guesses, in
// secret, which of the four words it's for, and all is shown together: a point for
// each player who's right, and one for the author for each of them. There are 6
// rounds, or 4 with six players or more. The most points win, and ties are shared.
//
// Two players are on the same side: 4 rounds, and they win with 6 right out of 8.
//
// Everyone sits at the same side, each with a desk of their own with all they need
// on it: the four words, a sheet for the clue being made or read, and a tray for
// their tiles. A clue that's read is laid out on every desk, as its author had it,
// and the four words are in the tray, large: a click on one is a guess.
//
// What a player has is theirs alone to see. Where their tiles lie is not, as at a
// real table: others can tell how long a clue will be, but not what it says.

import {
  button,
  defineGame,
  defineManifest,
  player,
  text,
  type AreaZone,
  type Cell,
  type DeepReadonly,
  type GridZone,
  type HandleCtx,
  type MoveIntent,
  type NamesOf,
  type ObjectId,
  type Panel,
  type SeenTable,
  type UiNode,
  zoneOf,
} from "../../sdk/src/index.ts";
import { DESCRIBING, DOING, JOINING, THINGS } from "./words.ts";

const PLAYERS = [
  ["p1", "Red", "#c8372d"],
  ["p2", "Blue", "#2f6fc4"],
  ["p3", "Green", "#2f9a55"],
  ["p4", "Yellow", "#e0ac1b"],
  ["p5", "Purple", "#8450b8"],
  ["p6", "Orange", "#e2711d"],
  ["p7", "Pink", "#dd6aa6"],
  ["p8", "Teal", "#1d9c9c"],
] as const;
type SeatId = (typeof PLAYERS)[number][0];

/** What each player's 15 tiles are: some of every kind, or a hand of only things would say little. */
const HAND = [
  [THINGS, 6],
  [DESCRIBING, 4],
  [DOING, 3],
  [JOINING, 2],
] as const;

/** The fewest tiles a clue has. */
const FEWEST = 2;
/** How long everyone sees what a clue was for, in ms. */
export const PAUSE = 7000;
/** What two players need, of the 8 they can get. */
const NEEDED = 6;

// ---------------------------------------------------------------- the desks

/** A desk's width and depth, in cm, and how far apart they are. */
const DESK = [44, 55.4] as const;
const APART = [48, 59] as const;

/** Where a seat's desk is: in two rows of four, the first seats' in the middle of the nearer one. */
const deskAt = (seat: SeatId): [number, number] => {
  const i = PLAYERS.findIndex(([id]) => id === seat);
  const col = [1, 2, 0, 3][i % 4]!;
  return [(col - 1.5) * APART[0], (i < 4 ? 0.5 : -0.5) * APART[1]];
};

/** A place on a seat's desk. */
const on = (seat: SeatId, x: number, z: number): [number, number] => {
  const [dx, dz] = deskAt(seat);
  return [dx + x, dz + z];
};

/**
 * Tiles lie in lines, three in the tray and four on the sheet above it, five to a
 * line, or anywhere along one in steps of half a tile. The grid under them is finer
 * than that, so that a tile let go anywhere on a line lands on it.
 */
const CELL = 2;
const COLS = 21;
/** A line's height, a tile's width and a step along a line, in cells. */
const LINE = 3;
const WIDE = 4;
const STEP = 2;
const TRAY = 3;
const SHEET = 4;
const LINES = TRAY + SHEET;
/** Between the tray and the sheet, in cells. */
const GAP = 1;
const ROWS = LINES * LINE + GAP;
/** Where the first and the last tile of a full line are. */
const FIRST = 2;
const LAST = FIRST + 4 * WIDE;
const FULL = 5;

/** What's seen past a desk's far edge: on a wide screen it's then small enough to stay clear of the panels beside it. */
const BEYOND = 7.6;
const seat = ([id, name, color]: (typeof PLAYERS)[number]) =>
  ({ id, name, color, side: 0, focus: { at: on(id, 0, -BEYOND / 2), size: [DESK[0], DESK[1] + BEYOND] } }) as const;

/** One zone for each seat, named `${prefix}-${seat}`. */
const perSeat = <P extends string, Z>(prefix: P, zone: (s: SeatId) => Z) =>
  Object.fromEntries(PLAYERS.map(([s]) => [`${prefix}-${s}`, zone(s)])) as Record<`${P}-${SeatId}`, Z>;

const lines = (s: SeatId) => ({ kind: "grid", at: on(s, 0, 4.2), cols: COLS, rows: ROWS, cell: CELL, unmarked: true }) as const;

/** The middles of the four words in the tray, while a clue is read, on a grid that also has room for seven guesses on each. */
const CHOICES = { cols: 18, rows: 5, cell: 2.25 } as const;
const choiceAt = (n: number): Cell => ({ col: n % 2 ? 13 : 4, row: n < 2 ? 4 : 0 });
/** Where the guesses on a word lie, from its middle: the first there, the rest on either side. */
const BESIDE = [0, -1, 1, -2, 2, -3, 3] as const;

/** There are four words to choose from. */
const FOUR = [0, 1, 2, 3] as const;
type Book<Look extends string> = `${Look}-${(typeof FOUR)[number]}`;
/** The four words are books, each of its own colour. `looks`: a row of their sheet each, by the ink of the words. */
const books = <Look extends string>(looks: Record<Look, string>) =>
  Object.fromEntries(
    Object.entries(looks).flatMap(([look, ink], i) => FOUR.map((n) => [`${look}-${n}`, { index: i * FOUR.length + n, ink }])),
  ) as Record<Book<Look>, { index: number; ink: string }>;
const PALE = "#fff8e6";

const manifest = defineManifest({
  id: "org.tabletop.borrowed-words",
  name: "Borrowed Words",
  about: "Plays like Haiclue, a game by Will Leaf.",
  version: "0.1.0",
  sdk: 0,
  seats: PLAYERS.map(seat),
  minPlayers: 2,
  assets: {
    cover: { kind: "image", path: "cover.webp" },
    tile: { kind: "cardSheet", path: "tile.svg", cols: 1, rows: 1, back: "tile-back" },
    "tile-back": { kind: "image", path: "tile-back.svg" },
    books: { kind: "cardSheet", path: "books.svg", cols: 4, rows: 2, back: "tile-back" },
    choices: { kind: "cardSheet", path: "choices.svg", cols: 4, rows: 2, back: "tile-back" },
    answers: { kind: "cardSheet", path: "answers.svg", cols: 4, rows: 2, back: "tile-back" },
    desk: { kind: "cardSheet", path: "desk.svg", cols: 1, rows: 1, back: "tile-back" },
  },
  prototypes: {
    // First, as what's hidden is taken for a pack's first kind of card.
    tile: { appearance: { shape: "card", size: [7.7, 5.5], sheet: "tile", index: 0, thickness: 0.4 }, quick: true },
    /** One of a clue that's being read. */
    read: { appearance: { shape: "card", size: [7.7, 5.5], sheet: "tile", index: 0, thickness: 0.4 }, fixed: true },
    /** One of the four words, while clues are made; its player's own has a ribbon. */
    book: {
      appearance: { shape: "card", size: [9.6, 7.4], sheet: "books", index: 0, thickness: 0.5 },
      fixed: true,
      states: books({ plain: PALE, mine: PALE }),
    },
    /** One of them, while a clue is read: to be clicked. */
    choice: {
      appearance: { shape: "card", size: [19.6, 8.5], sheet: "choices", index: 0, thickness: 0.3 },
      quick: true,
      states: books({ plain: PALE, chosen: PALE }),
    },
    /** The same, once all have guessed. */
    answer: {
      appearance: { shape: "card", size: [19.6, 8.5], sheet: "answers", index: 0, thickness: 0.3 },
      fixed: true,
      states: books({ right: PALE, wrong: "#857c6b" }),
    },
    desk: { appearance: { shape: "card", size: DESK, sheet: "desk", index: 0 }, fixed: true },
    guess: {
      appearance: { shape: "token", diameter: 2.1, height: 0.9 },
      fixed: true,
      states: Object.fromEntries(PLAYERS.map(([id, , color]) => [id, { color }])) as Record<SeatId, { color: string }>,
    },
  },
  zones: {
    ...perSeat("tiles", (s): GridZone => ({ ...lines(s), visibility: "owner" })),
    ...perSeat("clue", (s): GridZone => lines(s)),
    // Only for whoever's desk it is to see, for what's marked on them: their own word, and their guess.
    ...perSeat("books", (s): GridZone => ({ kind: "grid", at: on(s, 0, -22.4), cols: FOUR.length, rows: 1, cell: 10.2, unmarked: true, visibility: "owner" })),
    ...perSeat("choices", (s): GridZone => ({ kind: "grid", at: on(s, 0, 17.2), ...CHOICES, unmarked: true, visibility: "owner" })),
    ...perSeat("guesses", (s): GridZone => ({ kind: "grid", at: on(s, 0, 20.2), ...CHOICES, unmarked: true })),
    ...perSeat("desk", (s): AreaZone => ({ kind: "area", at: on(s, 0, 0), size: DESK, unmarked: true })),
  },
});

type N = NamesOf<typeof manifest>;
type Seat = N["seat"];
type Ctx = HandleCtx<State, N>;
type Table = SeenTable<N>;

/** Its words, and where each lies. */
type Clue = { word: string; col: number; row: number }[];

type State = {
  round: number;
  phase: "making" | "guessing" | "shown";
  /** The four words. */
  words: string[];
  /** Those of the rounds before, which don't come back. */
  used: string[];
  /** Which of the four each player hints at. A secret until their clue has been guessed. */
  target: Partial<Record<Seat, number>>;
  /** Who has finished their clue. */
  done: Seat[];
  /** The clues, once all are finished. Secret but for the one being read. */
  clues: Partial<Record<Seat, Clue>>;
  /** Whose clues are still to be read; the first is the one being read. */
  reading: Seat[];
  /** What each player takes that one to be for. A secret until all have guessed. */
  guesses: Partial<Record<Seat, number>>;
  score: Partial<Record<Seat, number>>;
  /** What the last clue was for, and who knew. */
  outcome: string | null;
};

// ---------------------------------------------------------------- names

const name = (s: Seat) => PLAYERS.find(([id]) => id === s)![1];
const list = (names: readonly string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);
/** Who's being waited for: by name, if that fits on a phone. */
const those = (seats: readonly Seat[]) => (seats.length > 2 ? `${seats.length} players` : list(seats.map(name)));
const points = (n: number) => `${n} point${n === 1 ? "" : "s"}`;

/** Two are on the same side. */
const together = (seats: readonly Seat[]) => seats.length === 2;
const roundsFor = (seats: readonly Seat[]) => (together(seats) || seats.length > 5 ? 4 : 6);

const total = (state: DeepReadonly<State>) => Object.values(state.score).reduce((a, b) => a + b, 0);

/** A clue as it's read aloud: its lines from the top, each from the left. */
function said(clue: DeepReadonly<Clue>): string {
  const rows = [...new Set(clue.map((t) => t.row))].sort((a, b) => b - a);
  return rows
    .map((r) => clue.filter((t) => t.row === r).sort((a, b) => a.col - b.col).map((t) => t.word).join(" "))
    .join(" / ");
}

// ---------------------------------------------------------------- lines of tiles

/** The row of a line's tiles: the tray's lines are 0 to 2, the sheet's 3 to 6, the nearest first. */
const rowOf = (line: number) => line * LINE + 1 + (line < TRAY ? 0 : GAP);
/** The line that's at a row. What lies between the tray and the sheet is the sheet's. */
const lineAt = (r: number) => (r < TRAY * LINE ? Math.floor(r / LINE) : Math.max(TRAY, Math.floor((r - GAP) / LINE)));

type Lying = { id: ObjectId; col: number; row: number };

const lying = (table: Table, s: Seat): Lying[] =>
  table.objects({ zone: `tiles-${s}` }).flatMap((o) => ("cell" in o.location ? [{ id: o.id, ...o.location.cell }] : []));
const onSheet = (tiles: readonly Lying[]) => tiles.filter((t) => lineAt(t.row) >= TRAY);
const inLine = (tiles: readonly Lying[], line: number) => tiles.filter((t) => t.row === rowOf(line)).sort((a, b) => a.col - b.col);

/**
 * Where the tiles of a line go when one is put among them, by column: it stays where
 * it's put, as near as the others leave room for, and they make way for it.
 */
export function makeWay(others: readonly number[], at: number): { at: number; others: number[] } {
  const step = Math.round((at - FIRST) / STEP) * STEP + FIRST;
  const before = others.filter((c) => c < step).length;
  const cols = [...others.slice(0, before), step, ...others.slice(before)];
  const last = cols.length - 1;
  cols[before] = Math.min(Math.max(step, FIRST + before * WIDE), LAST - (last - before) * WIDE);
  for (let i = before - 1; i >= 0; i--) cols[i] = Math.min(cols[i]!, cols[i + 1]! - WIDE);
  for (let i = before + 1; i <= last; i++) cols[i] = Math.max(cols[i]!, cols[i - 1]! + WIDE);
  return { at: cols[before]!, others: cols.filter((_, i) => i !== before) };
}

/** Where a click sends a tile: from the tray to the end of the clue, and back to the first gap. */
function clickedTo(tiles: readonly Lying[], tile: Lying): Cell | null {
  const others = tiles.filter((t) => t.id !== tile.id);
  if (lineAt(tile.row) >= TRAY) {
    for (let line = TRAY - 1; line >= 0; line--) {
      const there = inLine(others, line);
      for (let col = FIRST; col <= LAST; col += WIDE) {
        if (there.every((t) => Math.abs(t.col - col) >= WIDE)) return { col, row: rowOf(line) };
      }
    }
    return null;
  }
  // After the last one, or at the start of the next line, or else wherever there's room.
  const sheet = onSheet(others);
  const lowest = sheet.length ? Math.min(...sheet.map((t) => lineAt(t.row))) : LINES - 1;
  const down = Array.from({ length: SHEET }, (_, i) => LINES - 1 - i);
  for (const line of [...down.filter((l) => l <= lowest), ...down.filter((l) => l > lowest)]) {
    const end = inLine(others, line).at(-1);
    const col = end ? end.col + WIDE : FIRST;
    if (col <= LAST) return { col, row: rowOf(line) };
  }
  return null;
}

/** Puts down what a player let go of: on the line there, whose tiles make way; or if it's full, in place of one. */
function putDown({ table }: Ctx, s: Seat, id: ObjectId, from: Cell, to: Cell) {
  const zone = `tiles-${s}` as const;
  const line = lineAt(to.row);
  const there = inLine(lying(table, s).filter((t) => t.id !== id), line);
  const move = (tile: ObjectId, cell: Cell) => table.move(tile, { zone, cell });
  if (there.length === FULL) {
    const nearest = there.reduce((a, b) => (Math.abs(b.col - to.col) < Math.abs(a.col - to.col) ? b : a));
    move(id, { col: nearest.col, row: nearest.row });
    move(nearest.id, from);
    return;
  }
  const { at, others } = makeWay(there.map((t) => t.col), to.col);
  there.forEach((t, i) => t.col !== others[i] && move(t.id, { col: others[i]!, row: t.row }));
  move(id, { col: at, row: rowOf(line) });
}

// ---------------------------------------------------------------- a round

type Desks = Pick<Ctx, "table" | "seats">;

/** Clears every desk of all that's on it. */
function clear({ table, seats }: Desks) {
  for (const s of seats) for (const zone of ["tiles", "clue", "books", "choices", "guesses"] as const) for (const o of table.objects({ zone: `${zone}-${s}` })) table.remove(o.id);
}

/** Four new words, and new tiles for everyone. */
function deal(ctx: Pick<Ctx, "table" | "seats" | "random" | "setActive">, used: readonly string[]): Pick<State, "words" | "target"> {
  const { table, seats, random } = ctx;
  const words = random.shuffle(THINGS.filter((w) => !used.includes(w))).slice(0, FOUR.length);
  // Nothing comes twice in a round, on anyone's tiles.
  const decks = HAND.map(([from]) => random.shuffle(from.filter((w) => !words.includes(w))));
  const target = Object.fromEntries(seats.map((s) => [s, random.int(0, FOUR.length - 1)])) as State["target"];
  clear(ctx);
  seats.forEach((s, n) => {
    FOUR.forEach((i) => table.spawn("book", { zone: `books-${s}`, cell: { col: i, row: 0 } }, { owner: s, state: `${target[s] === i ? "mine" : "plain"}-${i}`, text: words[i]! }));
    // Mixed, so that where a tile lies doesn't say what kind it is.
    const hand = random.shuffle(HAND.flatMap(([, count], k) => decks[k]!.slice(n * count, (n + 1) * count)));
    hand.forEach((word, i) => {
      const cell = { col: FIRST + (i % FULL) * WIDE, row: rowOf(TRAY - 1 - Math.floor(i / FULL)) };
      table.spawn("tile", { zone: `tiles-${s}`, cell }, { owner: s, text: word });
    });
  });
  ctx.setActive(seats);
  return { words, target };
}

/** Everyone's done: takes their clues in, and lays out the first. */
function read(ctx: Ctx) {
  const { table, state, seats } = ctx;
  for (const s of seats) {
    state.clues[s] = table
      .objects({ zone: `tiles-${s}` })
      .flatMap((o) => ("cell" in o.location && lineAt(o.location.cell.row) >= TRAY ? [{ word: o.text!, ...o.location.cell }] : []));
  }
  // Each round, someone else's is first.
  const first = (state.round - 1) % seats.length;
  state.reading = [...seats.slice(first), ...seats.slice(0, first)];
  layOut(ctx);
}

/** Lays the clue that's next out on every desk, and asks what it's for. */
function layOut(ctx: Ctx) {
  const { table, state, seats } = ctx;
  const author = state.reading[0]!;
  clear(ctx);
  for (const s of seats) FOUR.forEach((i) => table.spawn("choice", { zone: `choices-${s}`, cell: choiceAt(i) }, { owner: s, state: `plain-${i}`, text: state.words[i]! }));
  for (const s of seats) for (const { word, col, row } of state.clues[author]!) table.spawn("read", { zone: `clue-${s}`, cell: { col, row } }, { text: word });
  state.phase = "guessing";
  state.guesses = {};
  state.outcome = null;
  ctx.setActive(seats.filter((s) => s !== author));
}

/** Everyone has guessed: shows what the clue was for, and who took it for what. */
function show(ctx: Ctx) {
  const { table, state, seats } = ctx;
  const author = state.reading[0]!;
  const target = state.target[author]!;
  const guessers = seats.filter((s) => s !== author);
  const right = guessers.filter((s) => state.guesses[s] === target);
  const add = (s: Seat, n: number) => (state.score[s] = (state.score[s] ?? 0) + n);
  for (const s of right) add(s, 1);
  // Two share their score, where that would count each right guess twice.
  if (!together(seats)) add(author, right.length);

  for (const desk of seats) {
    for (const o of table.objects({ zone: `choices-${desk}` })) table.remove(o.id);
    FOUR.forEach((i) => {
      table.spawn("answer", { zone: `choices-${desk}`, cell: choiceAt(i) }, { owner: desk, state: `${i === target ? "right" : "wrong"}-${i}`, text: state.words[i]! });
      guessers.filter((s) => state.guesses[s] === i).forEach((s, n) => {
        const { col, row } = choiceAt(i);
        table.spawn("guess", { zone: `guesses-${desk}`, cell: { col: col + BESIDE[n]!, row } }, { state: s });
      });
    });
  }
  const word = state.words[target]!;
  const who = right.length ? list(right.map(name)) : "nobody";
  state.outcome = `It was ${word}: ${guessers.length > 1 ? `${right.length ? `${right.length} of ${guessers.length}` : "nobody"} got it` : right.length ? "right!" : "not this time"}`;
  ctx.log(`${name(author)}'s clue for ${word}: ${said(state.clues[author]!)}. Got it: ${who}.`);
  state.phase = "shown";
  ctx.setActive([]);
  ctx.timer("next", PAUSE);
}

/** After a look at that: the next clue, the next round, or the end. */
function next(ctx: Ctx) {
  const { state, seats } = ctx;
  state.reading.shift();
  if (state.reading.length) return layOut(ctx);
  if (state.round === roundsFor(seats)) return finish(ctx);
  state.used.push(...state.words);
  Object.assign(state, { round: state.round + 1, phase: "making", done: [], clues: {}, guesses: {}, outcome: null }, deal(ctx, state.used));
}

function finish(ctx: Ctx) {
  const { state, seats } = ctx;
  if (together(seats)) {
    const right = total(state);
    const won = right >= NEEDED;
    return ctx.end({
      winners: won ? [...seats] : [],
      reason: `You got ${right} of ${2 * roundsFor(seats)} right${won ? "." : `: ${NEEDED} would have won.`}`,
    });
  }
  const most = Math.max(...seats.map((s) => state.score[s]!));
  const winners = seats.filter((s) => state.score[s] === most);
  ctx.end({
    winners,
    reason: `${list(winners.map(name))} ${winners.length > 1 ? "win together" : "wins"} with ${points(most)}.`,
    points: { ...state.score },
  });
}

// ---------------------------------------------------------------- the game

/** Which of the four words on someone's desk a thing is, or -1. */
const guessed = (table: Table, s: Seat, object: ObjectId) => FOUR.findIndex((i) => table.grid(`choices-${s}`).top(choiceAt(i))?.id === object);
const canGuess = (state: DeepReadonly<State>, s: Seat) => state.phase === "guessing" && s !== state.reading[0];

/** A click on one of the four words. It can be another one until everyone has guessed. */
function guess(ctx: Ctx, { seat, object }: MoveIntent<N>) {
  const { table, state, seats } = ctx;
  const i = guessed(table, seat, object);
  if (i < 0) return ctx.reject("Those are on someone else's desk.");
  if (!canGuess(state, seat)) return ctx.reject("It's your own clue: the others guess.");
  ctx.perform();
  // Wherever it was let go.
  table.move(object, { zone: `choices-${seat}`, cell: choiceAt(i) });
  state.guesses[seat] = i;
  for (const n of FOUR) table.setState(table.grid(`choices-${seat}`).top(choiceAt(n))!.id, `${n === i ? "chosen" : "plain"}-${n}`);
  const waiting = seats.filter((s) => canGuess(state, s) && state.guesses[s] === undefined);
  return waiting.length ? ctx.setActive(waiting) : show(ctx);
}

export default defineGame(manifest, {
  setup(ctx): State {
    const { table, seats } = ctx;
    for (const s of seats) table.spawn("desk", { zone: `desk-${s}` });
    return {
      round: 1,
      phase: "making",
      used: [],
      done: [],
      clues: {},
      reading: [],
      guesses: {},
      score: Object.fromEntries(seats.map((s) => [s, 0])),
      outcome: null,
      ...deal(ctx, []),
    };
  },

  handle(intent, ctx) {
    const { state, seats } = ctx;
    switch (intent.kind) {
      case "timeout":
        return next(ctx);
      // The buttons are only there for whoever may press them: see `ui`.
      case "button": {
        const { seat } = intent;
        state.done = intent.button === "done" ? [...state.done, seat] : state.done.filter((s) => s !== seat);
        const waiting = seats.filter((s) => !state.done.includes(s));
        return waiting.length ? ctx.setActive(waiting) : read(ctx);
      }
      case "move": {
        const { seat, object, from, to } = intent;
        if (state.phase !== "making") return guess(ctx, intent);
        const mine = `tiles-${seat}`;
        if (zoneOf(from) !== mine || !("cell" in from)) return ctx.reject("Those are someone else's words.");
        if (state.done.includes(seat)) return ctx.reject("You've finished your clue. Take it back to change it.");
        if (zoneOf(to) !== mine || !("cell" in to)) return ctx.reject("Put your words on the sheet, or back in the tray.");
        ctx.perform();
        return putDown(ctx, seat, object, from.cell, to.cell);
      }
      default:
        return ctx.reject("The words stay as they are.");
    }
  },

  hints(seat, object, { table, state }) {
    // One of the four stays where it is: a click is enough.
    if (state.phase === "guessing") return guessed(table, seat, object) >= 0 && canGuess(state, seat) ? [table.object(object)!.location] : [];
    if (state.phase !== "making" || state.done.includes(seat)) return [];
    const tiles = lying(table, seat);
    const tile = tiles.find((t) => t.id === object);
    const cell = tile && clickedTo(tiles, tile);
    return cell ? [{ zone: `tiles-${seat}`, cell }] : [];
  },

  status(seat, { state, active, result }) {
    if (result) return result.reason;
    if (state.phase === "shown") return state.outcome!;
    if (state.phase === "making") {
      if (seat !== null && active.includes(seat)) return `Make a clue for ${state.words[state.target[seat]!]}`;
      return `Waiting for ${those(active)}`;
    }
    const author = state.reading[0]!;
    if (seat !== null && active.includes(seat)) return `Which word is ${name(author)}'s clue for?`;
    const mine = seat === null ? undefined : state.guesses[seat];
    const what = seat === author ? "Your clue" : mine === undefined ? `${name(author)}'s clue` : `You say ${state.words[mine]}`;
    return `${what} · waiting for ${those(active)}`;
  },

  ui(seat, { table, state, seats, active, result }) {
    const panels: Panel[] = [];
    const author = state.phase === "making" ? null : state.reading[0]!;
    if (!result) {
      const body = seat === null ? forSpectators() : forPlayer(seat);
      if (body.length) panels.push({ id: state.phase, place: "bottom", body });
    }

    function forPlayer(seat: Seat): UiNode[] {
      if (state.phase !== "making") return [];
      if (state.done.includes(seat)) return [button("change", "Change my clue")];
      const enough = onSheet(lying(table, seat)).length >= FEWEST;
      return [button("done", enough ? "My clue is ready" : "Tap two words or more", { primary: true, disabled: !enough })];
    }

    /** They have no desk of their own to read it on. */
    function forSpectators(): UiNode[] {
      if (author === null) return [];
      return [text(said(state.clues[author]!), "strong"), text(state.outcome ?? `For ${state.words.slice(0, -1).join(", ")} or ${state.words.at(-1)}?`, "muted")];
    }

    /** What someone is up to, or what they guessed once all are shown. */
    const doing = (s: Seat) => {
      if (result) return "";
      if (state.phase === "making") return state.done.includes(s) ? "ready" : "writing";
      if (s === author) return "their clue";
      if (state.phase === "shown") return state.words[state.guesses[s]!]!;
      return state.guesses[s] === undefined ? "guessing" : "guessed";
    };
    panels.push({
      id: "score",
      title: `Round ${state.round} of ${roundsFor(seats)}`,
      place: "left",
      body: [
        ...(together(seats) ? [text(`${total(state)} right so far. ${NEEDED} of ${2 * roundsFor(seats)} win.`, "strong")] : []),
        { kind: "table", rows: seats.map((s) => [player(s), name(s), doing(s), ...(together(seats) ? [] : [state.score[s]!])]) },
      ],
    });
    panels.push({
      id: "how",
      title: "How to play",
      place: "right",
      body: [
        text("One of the four books is yours, in secret: it has a ribbon. Hint at its word with two or more of your tiles."),
        text("Tap a tile to use it or put it back. Drag it to lay your clue out as you like, in lines: everyone will see it just so."),
        text("When all are ready, the clues are read one by one, and everyone else taps the one of the four they think each is for."),
        text(
          together(seats)
            ? `You're on the same side: get ${NEEDED} of ${2 * roundsFor(seats)} right to win.`
            : "A right guess is a point for whoever made it, and one for whose clue it is.",
        ),
        text(manifest.about, "muted"),
      ],
    });
    return panels;
  },
});

/** For tests. */
export const internals = { lineAt, rowOf, roundsFor, FIRST, LAST, WIDE, TRAY, LINES };
