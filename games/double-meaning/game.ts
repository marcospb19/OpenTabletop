// Double Meaning: plays like Codenames, a game by Vlaada Chvátil. Rules of play
// aren't anyone's to own, but a game's name, words and art are, so this pack's are
// its own.
//
// Rules: two teams, and 25 words on the table. Each team has a clue-giver, who sees
// whose word each one is; its guessers don't.
//
// - Which team starts is drawn. Nine of the words are its own, eight the other team's,
//   seven nobody's, and one is the black word.
// - On a team's turn its clue-giver gives a clue: one word, and how many words on the
//   table it's for. It can't be a word that's still on the table, nor that word's
//   plural. Whether it goes too far in other ways is for the players to say.
// - Then its guessers guess, one word at a time. They have one guess more than the
//   clue's number, for a word left over from before, and must make one at least. After
//   0 (none of our words is like this) they may guess as often as they like.
// - A word of the other team's or nobody's ends the turn. The black word loses the game.
// - The team whose words have all been found wins, whoever found the last one.
//
// A click on a word puts it before everyone, in a place of its own under the others.
// It's only guessed once a guesser says so: a slip of the finger could lose the game.

import {
  button,
  defineGame,
  defineManifest,
  field,
  text,
  type Cell,
  type DeepReadonly,
  type HandleCtx,
  type NamesOf,
  type Panel,
  type SeenObject,
  type SeenTable,
  type UiNode,
} from "../../sdk/src/index.ts";
import { WORDS } from "./words.ts";

const TEAMS = ["red", "blue"] as const;
type Team = (typeof TEAMS)[number];
/** Whose word it is: a team's, nobody's, or the one that loses the game. */
type Kind = Team | "plain" | "black";

const NAME: Record<Team, string> = { red: "Red", blue: "Blue" };
const INK = "#ffffff";

/** Between the middles of neighbouring words, in cm. */
const CELL = 8;
const SIZE = 5;

/** The faces on each sheet, in order. */
const FACES = ["new", "red", "blue", "plain", "black", "red-left", "blue-left", "black-left"] as const;
const KEY = ["red", "blue", "plain", "black"] as const;

/** Everyone sits at the same side: the words are the right way up for all. */
const seat = <const Id extends string>(id: Id, name: string, color: string, needed: boolean) =>
  ({ id, name, color, side: 0, needed, focus: { at: [0, 0.6], size: [41, 54] } }) as const;

/** What a clue-giver sees under each word, and what everyone else does the back of. */
const mount = (kind: Kind) =>
  ({ appearance: { shape: "card", size: [7.8, 7.8], sheet: "key", index: KEY.indexOf(kind) }, fixed: true }) as const;

const look = (face: (typeof FACES)[number], ink?: string) => ({ index: FACES.indexOf(face), ...(ink ? { ink } : {}) });

const manifest = defineManifest({
  id: "org.tabletop.double-meaning",
  name: "Double Meaning",
  about: "Plays like Codenames, a game by Vlaada Chvátil.",
  version: "0.1.0",
  sdk: 0,
  seats: [
    seat("red-clue", "Red clue-giver", "#c23b32", true),
    seat("blue-clue", "Blue clue-giver", "#2c62b8", true),
    seat("red-1", "Red guesser", "#c23b32", true),
    seat("blue-1", "Blue guesser", "#2c62b8", true),
    seat("red-2", "Red guesser 2", "#c23b32", false),
    seat("blue-2", "Blue guesser 2", "#2c62b8", false),
    seat("red-3", "Red guesser 3", "#c23b32", false),
    seat("blue-3", "Blue guesser 3", "#2c62b8", false),
  ],
  minPlayers: 4,
  assets: {
    cover: { kind: "image", path: "cover.webp" },
    words: { kind: "cardSheet", path: "words.svg", cols: 4, rows: 2, back: "word-back" },
    "word-back": { kind: "image", path: "word-back.svg" },
    key: { kind: "cardSheet", path: "key.svg", cols: 4, rows: 1, back: "key-back" },
    "key-back": { kind: "image", path: "key-back.svg" },
  },
  prototypes: {
    // Before the words, as what's hidden is taken for a pack's first kind of card.
    "key-red": mount("red"),
    "key-blue": mount("blue"),
    "key-plain": mount("plain"),
    "key-black": mount("black"),
    word: {
      appearance: { shape: "card", size: [7.3, 5], sheet: "words", index: 0, thickness: 0.36 },
      quick: true,
      states: {
        new: look("new"),
        red: look("red", INK),
        blue: look("blue", INK),
        plain: look("plain", "#6d6250"),
        black: look("black", INK),
        // At the end, those that nobody found.
        "red-left": look("red-left", "#a32a2e"),
        "blue-left": look("blue-left", "#24539c"),
        "black-left": look("black-left"),
      },
    },
  },
  zones: {
    words: { kind: "grid", at: [0, 0], cols: SIZE, rows: SIZE, cell: CELL, unmarked: true },
    key: { kind: "grid", at: [0, 0], cols: SIZE, rows: SIZE, cell: CELL, unmarked: true, visibility: ["red-clue", "blue-clue"] },
    guess: { kind: "grid", at: [0, 24.5], cols: 1, rows: 1, cell: CELL, unmarked: true },
  },
});

type Names = NamesOf<typeof manifest>;
type Seat = Names["seat"];

type Clue = {
  team: Team;
  /** In capitals, like the words. */
  word: string;
  /** How many words it's for. */
  number: number;
  guesses: { word: string; was: Kind }[];
};

type State = {
  turn: Team;
  /** Whether the team has its clue, and is guessing. */
  guessing: boolean;
  /** How many of each team's words are still to be found. */
  left: Record<Team, number>;
  /** All of them so far; the last one is the one being guessed at. */
  clues: Clue[];
};

const other = (team: Team): Team => (team === "red" ? "blue" : "red");
const teamOf = (seat: Seat) => seat.split("-")[0] as Team;
const givesClues = (seat: Seat) => seat.endsWith("-clue");
const SLOT = { zone: "guess", cell: { col: 0, row: 0 } } as const;

/** How many more guesses a clue leaves: one more than its number, or after 0 as many as they like. */
const guessesLeft = ({ number, guesses }: DeepReadonly<Clue>) => (number === 0 ? Infinity : number + 1 - guesses.length);

const said = (clue: DeepReadonly<Clue>) => `${clue.word} ${clue.number}`;

/** What could be a word's plural, by its spelling. MICE and the like are for the players to spot. */
const pluralsOf = (word: string) => [
  `${word}S`,
  ...(/(S|X|Z|CH|SH|O)$/.test(word) ? [`${word}ES`] : []),
  ...(/[^AEIOU]Y$/.test(word) ? [`${word.slice(0, -1)}IES`] : []),
];

/** Whether two words are the same, or one is the other's plural. */
const alike = (a: string, b: string) => a === b || pluralsOf(a).includes(b) || pluralsOf(b).includes(a);

/** A word: letters or digits, with no spaces but any punctuation, as in "24/7". */
const WORD = /^(?=.*[\p{L}\p{N}])[\p{L}\p{M}\p{N}\p{P}]+$/u;

/** What a clue can be for: this many words. */
const NUMBERS = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"];

/** The word that's being pointed at, before everyone. */
const pointed = (table: SeenTable<Names>): SeenObject<Names> | undefined => table.grid("guess").top(SLOT.cell);

/** Where it came from: the only place without a word. */
const gap = (table: SeenTable<Names>): Cell => table.grid("words").cells().find((c) => !table.grid("words").top(c))!;

const isNew = (o: SeenObject<Names>) => o.proto === "word" && o.state === "new";

type Ctx = HandleCtx<State, Names>;

const guessers = (ctx: Ctx, team: Team) => ctx.seats.filter((s) => teamOf(s) === team && !givesClues(s));

/** Puts the word that's pointed at back with the others. */
function putBack({ table }: Ctx) {
  const word = pointed(table);
  if (word) table.move(word.id, { zone: "words", cell: gap(table) });
}

function endTurn(ctx: Ctx) {
  const { state } = ctx;
  putBack(ctx);
  state.turn = other(state.turn);
  state.guessing = false;
  ctx.setActive([`${state.turn}-clue`]);
}

/** Whose word is at a place, which only the rules and the clue-givers may know. */
const kindAt = ({ table }: Ctx, cell: Cell) => table.grid("key").top(cell)!.proto.replace("key-", "") as Kind;

function win(ctx: Ctx, team: Team, reason: string) {
  // Now everyone may see what was whose.
  const words = ctx.table.grid("words");
  for (const cell of words.cells()) {
    const kind = kindAt(ctx, cell);
    if (kind !== "plain" && isNew(words.top(cell)!)) ctx.table.setState(words.top(cell)!.id, `${kind}-left`);
  }
  ctx.setActive([]);
  ctx.end({ winners: ctx.seats.filter((s) => teamOf(s) === team), reason });
}

function guess(ctx: Ctx) {
  const { state, table } = ctx;
  const { turn } = state;
  const clue = state.clues.at(-1)!;
  const { id, text: word = "" } = pointed(table)!;
  const cell = gap(table);
  const was = kindAt(ctx, cell);
  table.setState(id, was);
  table.move(id, { zone: "words", cell });
  clue.guesses.push({ word, was });
  ctx.log(`${NAME[turn]} guess ${word}: ${WAS[was]}.`);
  if (was === "black") return win(ctx, other(turn), `${NAME[turn]} guessed the black word, ${word}.`);
  if (was !== "plain" && --state.left[was] === 0) return win(ctx, was, `All ${NAME[was]} words are found.`);
  if (was !== turn || !guessesLeft(clue)) endTurn(ctx);
}

const WAS: Record<Kind, string> = { red: "it's Red's", blue: "it's Blue's", plain: "it's nobody's", black: "the black word" };

export default defineGame(manifest, {
  setup({ table, random, setActive }): State {
    const turn = random.pick(TEAMS);
    const kinds = random.shuffle<Kind>([
      ...Array<Kind>(9).fill(turn),
      ...Array<Kind>(8).fill(other(turn)),
      ...Array<Kind>(7).fill("plain"),
      "black",
    ]);
    const words = random.shuffle(WORDS);
    table.grid("words").cells().forEach((cell, i) => {
      table.spawn(`key-${kinds[i]!}`, { zone: "key", cell });
      table.spawn("word", { zone: "words", cell }, { text: words[i]! });
    });
    setActive([`${turn}-clue`]);
    return { turn, guessing: false, left: { red: 8, blue: 8, [turn]: 9 }, clues: [] };
  },

  handle(intent, ctx) {
    const { state, table } = ctx;
    const { turn } = state;
    switch (intent.kind) {
      // Only whose turn it is has the field and the buttons: see `ui`.
      case "write": {
        if (!WORD.test(intent.text)) return ctx.reject("A clue is one word. The number goes beside it.");
        const clue: Clue = { team: turn, word: intent.text.toUpperCase(), number: Number(intent.choice), guesses: [] };
        // "CHERRY!" is still CHERRY.
        const bare = clue.word.replace(/\p{P}/gu, "");
        const same = table.objects({ zone: "words" }).find((o) => isNew(o) && alike(o.text!, bare));
        if (same) return ctx.reject(`${same.text} is still on the table.`);
        state.clues.push(clue);
        state.guessing = true;
        ctx.setActive(guessers(ctx, turn));
        return ctx.log(`${NAME[turn]}'s clue: ${said(clue)}.`);
      }
      case "button":
        if (intent.button !== "end") return guess(ctx);
        ctx.log(`${NAME[turn]} end their turn.`);
        return endTurn(ctx);
      case "move": {
        const { seat, object, to } = intent;
        if (givesClues(seat)) return ctx.reject("Your team does the guessing.");
        if (!ctx.active.includes(seat)) return ctx.reject(teamOf(seat) === turn ? "Wait for your clue." : "It's the other team's turn.");
        if (!isNew(table.object(object)!)) return ctx.reject("That one is known already.");
        if (!("zone" in to) || to.zone === "key") return ctx.reject("Click a word to point at it.");
        const back = pointed(table)?.id === object && to.zone === "words";
        if (to.zone !== "guess" && !back) return ctx.reject("Click a word to point at it.");
        return putBack(ctx);
      }
      default:
        return ctx.reject("The words stay as they are.");
    }
  },

  hints(seat, object, { table, active }) {
    const o = table.object(object);
    if (!o || !isNew(o) || !active.includes(seat) || givesClues(seat)) return [];
    return [pointed(table)?.id === object ? { zone: "words", cell: gap(table) } : SLOT];
  },

  status(seat, { table, state, active, result }) {
    if (result) return result.reason;
    const mine = seat !== null && active.includes(seat);
    if (!state.guessing) return mine ? "Give your team a clue" : `${NAME[state.turn]} are waiting for a clue`;
    const clue = state.clues.at(-1)!;
    const left = guessesLeft(clue);
    const more = left === Infinity ? "any number of guesses" : left === 1 ? "1 guess left" : `${left} guesses left`;
    if (mine) return `${said(clue)}: ${pointed(table) ? "is that it?" : "click a word"} · ${more}`;
    return `${NAME[state.turn]} have the clue ${said(clue)} · ${more}`;
  },

  ui(seat, { table, state, active, result }) {
    const panels: Panel[] = [];
    if (!result && seat !== null && active.includes(seat)) {
      const body: UiNode[] = [];
      if (!state.guessing) {
        body.push(field("clue", "One word, and how many it's for", { max: 20, send: "Give clue", example: "ocean", choice: { label: "How many words", from: NUMBERS } }));
      } else {
        const word = pointed(table)?.text;
        // With the word in its name, so that a guess is never of one just put in its place.
        if (word) body.push(button(`guess:${word}`, `Guess ${word}`, { primary: true }));
        if (state.clues.at(-1)!.guesses.length) body.push(button("end", "End turn"));
      }
      if (body.length) panels.push({ id: state.guessing ? "guess" : "clue", place: "bottom", body: state.guessing ? [{ kind: "row", children: body }] : body });
    }
    panels.push({
      id: "left",
      title: "Words to find",
      place: "left",
      body: [{ kind: "table", rows: TEAMS.map((t) => [NAME[t], state.left[t]]) }],
    });
    if (state.clues.length) {
      const guesses = (clue: DeepReadonly<Clue>) => clue.guesses.map(({ word, was }) => `${word} ${was === clue.team ? "✓" : "✗"}`).join(", ");
      panels.push({
        id: "clues",
        title: "Clues",
        place: "left",
        body: [{ kind: "table", rows: state.clues.map((c) => [NAME[c.team], said(c), guesses(c)]).reverse() }],
      });
    }
    panels.push({
      id: "rules",
      title: "How to play",
      place: "right",
      body: [
        text("Find all your team's words before the other team finds theirs."),
        text("Only the clue-givers see whose each word is. A clue is one word, and how many words it's for."),
        text("Guessers get one guess more than that. Another team's word, or nobody's, ends the turn."),
        text("Guess the black word and you lose at once."),
        text("After a 0, guess as often as you like."),
        text(manifest.about, "muted"),
      ],
    });
    return panels;
  },
});

/** For tests. */
export const internals = { alike };
