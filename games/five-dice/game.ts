// Five Dice: the Yacht / Yahtzee-style game for 1–4 players, written against the
// draft SDK. (Yahtzee is a trademark, so the pack uses the generic name.)
//
// Each turn: up to three rolls of five dice. Between rolls, click dice to keep them:
// each stands in a column of its own, in the tray or in the slot straight above it,
// and stays there until it's thrown again. The Roll button (or a click on a die,
// before the first roll) throws the ones in the tray. Then score the dice in one
// empty box: click it to see what it takes, and again to score. Thirteen rounds.
// Upper section 63+ earns 35. Extra five-of-a-kinds earn 100 each when the 50 box
// was scored, and "joker" rules apply to them.
//
// This pack exercises dice, the settled intent, and a pinned scoresheet panel.

import {
  button,
  defineGame,
  defineManifest,
  die,
  nextSeat,
  player,
  row,
  text,
  type DeepReadonly,
  type Location,
  type NamesOf,
  type Panel,
  type SeenTable,
  type UiNode,
} from "../../sdk/src/index.ts";

/** The tray and its frame, which everyone looks at from the same side. */
const TRAY = { at: [0, 0], size: [21.6, 19.6] } as const;

const COLUMNS = 5;
/** As wide as a slot in the frame: see art/tray.py, which these zones fit. */
const SLOT = 3.2;

const manifest = defineManifest({
  id: "org.tabletop.five-dice",
  name: "Five Dice",
  about: "Plays like Yahtzee: three rolls a turn and thirteen boxes to fill.",
  version: "0.2.0",
  sdk: 0,
  seats: [
    { id: "p1", name: "Player 1", color: "#2a6", side: 0, focus: TRAY },
    { id: "p2", name: "Player 2", color: "#26a", side: 0, focus: TRAY },
    { id: "p3", name: "Player 3", color: "#a62", side: 0, focus: TRAY },
    { id: "p4", name: "Player 4", color: "#a26", side: 0, focus: TRAY },
  ],
  minPlayers: 1,
  assets: {
    cover: { kind: "image", path: "cover.webp" },
    felt: { kind: "image", path: "felt.svg" },
    tray: { kind: "model", path: "tray.glb" },
  },
  prototypes: {
    die: { appearance: { shape: "die", sides: 6, size: 2.4, color: "#fff" }, quick: true },
    felt: { appearance: { shape: "board", size: [19.4, 17.4], thickness: 0.1, image: "felt" }, fixed: true },
    frame: { appearance: { shape: "model", model: "tray" }, fixed: true },
  },
  zones: {
    /** Where dice are while they roll. */
    tray: { kind: "area", at: [0, 2], size: [18, 12], unmarked: true },
    /** Where they line up once they've landed. */
    row: { kind: "grid", at: [0, 2], cols: COLUMNS, rows: 1, cell: SLOT, unmarked: true },
    kept: { kind: "grid", at: [0, -6.4], cols: COLUMNS, rows: 1, cell: SLOT, unmarked: true },
  },
  objects: [
    { proto: "felt", at: { free: [0, 0, 0] } },
    { proto: "frame", at: { free: [0, 0, 0] } },
  ],
});

type N = NamesOf<typeof manifest>;
type Seat = N["seat"];

/** The boxes: their names, shorter ones for a phone, and what dice they take. */
const CATEGORIES = [
  ["ones", "Ones", "", "The sum of your ones"],
  ["twos", "Twos", "", "The sum of your twos"],
  ["threes", "Threes", "", "The sum of your threes"],
  ["fours", "Fours", "", "The sum of your fours"],
  ["fives", "Fives", "", "The sum of your fives"],
  ["sixes", "Sixes", "", "The sum of your sixes"],
  ["threeKind", "Three of a kind", "3 of a kind", "Three alike: the sum of all five"],
  ["fourKind", "Four of a kind", "4 of a kind", "Four alike: the sum of all five"],
  ["fullHouse", "Full house", "Full house", "Three alike and two alike"],
  ["smallStraight", "Small straight", "Sm. straight", "Four numbers in a row"],
  ["largeStraight", "Large straight", "Lg. straight", "Five numbers in a row"],
  ["fiveKind", "Five of a kind", "5 of a kind", "All five alike"],
  ["chance", "Chance", "Chance", "Any dice: the sum of all five"],
] as const;
type Category = (typeof CATEGORIES)[number][0];
const UPPER: Category[] = ["ones", "twos", "threes", "fours", "fives", "sixes"];
const ROUNDS = CATEGORIES.length;

const boxOf = (cat: Category) => {
  const [, label, , takes] = CATEGORIES.find(([c]) => c === cat)!;
  return { label, takes };
};

type Sheet = { [C in Category]?: number };

type State = {
  turn: Seat;
  round: number;
  /** Rolls used this turn, 0–3. */
  rolls: number;
  sheets: { [seat: string]: Sheet };
  /** 100-point bonuses earned, per seat. */
  bonuses: { [seat: string]: number };
  /** The box they've clicked, to score with another click. */
  picked: Category | null;
};

// ---------------------------------------------------------------- scoring

function dice(table: SeenTable<N>): number[] {
  return table.objects({ proto: "die" }).map((d) => d.value ?? 0);
}

/**
 * Dice in the air have no value yet (the engine won't let anyone touch them).
 * Before the turn's first roll they may have none either.
 */
const rolling = (table: SeenTable<N>, s: DeepReadonly<State>) =>
  s.rolls > 0 && table.objects({ proto: "die" }).some((d) => d.value === null);

function natural(cat: Category, values: number[]): number {
  const counts = [0, 0, 0, 0, 0, 0, 0];
  for (const v of values) counts[v]!++;
  const sum = values.reduce((a, b) => a + b, 0);
  const most = Math.max(...counts);
  const has = (...run: number[]) => run.every((v) => counts[v]! > 0);
  const upper = UPPER.indexOf(cat);
  if (upper >= 0) return (upper + 1) * counts[upper + 1]!;
  switch (cat) {
    case "threeKind": return most >= 3 ? sum : 0;
    case "fourKind": return most >= 4 ? sum : 0;
    case "fullHouse": return counts.includes(3) && counts.includes(2) ? 25 : 0;
    case "smallStraight": return has(1, 2, 3, 4) || has(2, 3, 4, 5) || has(3, 4, 5, 6) ? 30 : 0;
    case "largeStraight": return has(1, 2, 3, 4, 5) || has(2, 3, 4, 5, 6) ? 40 : 0;
    case "fiveKind": return most === 5 ? 50 : 0;
    default: return sum; // chance
  }
}

const isFiveKind = (values: number[]) => values.every((v) => v === values[0]);

/** The boxes `sheet` may score `values` in, and for how much. Applies joker rules. */
function options(sheet: DeepReadonly<Sheet>, values: number[]): Map<Category, number> {
  const open = CATEGORIES.map(([c]) => c).filter((c) => sheet[c] === undefined);
  const out = new Map<Category, number>();
  if (isFiveKind(values) && sheet.fiveKind !== undefined) {
    const own = UPPER[values[0]! - 1]!;
    if (open.includes(own)) return out.set(own, natural(own, values));
    const lower = open.filter((c) => !UPPER.includes(c));
    const joker: Partial<Record<Category, number>> = { fullHouse: 25, smallStraight: 30, largeStraight: 40 };
    for (const c of lower.length ? lower : open) out.set(c, joker[c] ?? natural(c, values));
    return out;
  }
  for (const c of open) out.set(c, natural(c, values));
  return out;
}

function totals(sheet: DeepReadonly<Sheet>, bonuses: number) {
  const upper = UPPER.reduce((a, c) => a + (sheet[c] ?? 0), 0);
  const upperBonus = upper >= 63 ? 35 : 0;
  const all = CATEGORIES.reduce((a, [c]) => a + (sheet[c] ?? 0), 0);
  return { upper, upperBonus, fiveKindBonus: 100 * bonuses, total: all + upperBonus + 100 * bonuses };
}

/** Whether a box is worth pointing out: dice that make what it asks for, or three alike or more for a number's. */
function made(cat: Category, points: number): boolean {
  if (cat === "chance") return false;
  const upper = UPPER.indexOf(cat);
  return upper < 0 ? points > 0 : points >= 3 * (upper + 1);
}

const canScore = (table: SeenTable<N>, s: DeepReadonly<State>) => s.rolls > 0 && !rolling(table, s);

// ---------------------------------------------------------------- where dice stand

/** Which column a die stands in, in the tray or in a slot; null in the air. */
const columnOf = (at: Location<N["zone"]>) => ("cell" in at ? at.cell.col : null);

const isAt = (at: Location<N["zone"]>, zone: N["zone"]) => "zone" in at && at.zone === zone;

const inColumn = (zone: "row" | "kept", col: number) => ({ zone, cell: { col, row: 0 } });

/** The other place for a die that has landed: its slot, or back down from it. */
function across(at: Location<N["zone"]>) {
  const col = columnOf(at);
  return col === null ? null : inColumn(isAt(at, "row") ? "kept" : "row", col);
}

// ---------------------------------------------------------------- the game

const name = (seat: Seat) => manifest.seats.find((s) => s.id === seat)!.name;

export default defineGame(manifest, {
  setup({ table, seats, setActive }): State {
    for (let i = 0; i < COLUMNS; i++) table.spawn("die", inColumn("row", i));
    setActive([seats[0]!]);
    return {
      turn: seats[0]!,
      round: 1,
      rolls: 0,
      sheets: Object.fromEntries(seats.map((s) => [s, {}])),
      bonuses: Object.fromEntries(seats.map((s) => [s, 0])),
      picked: null,
    };
  },

  handle(intent, ctx) {
    const { table, state } = ctx;
    if (intent.kind === "settled") {
      // They line up in the columns that no kept die stands in, lowest first.
      const taken = table.objects({ zone: "kept" }).map((d) => columnOf(d.location));
      const free = Array.from({ length: COLUMNS }, (_, col) => col).filter((col) => !taken.includes(col));
      const landed = [...table.objects({ zone: "tray" })].sort((a, b) => a.value! - b.value!);
      landed.forEach((d, i) => table.move(d.id, inColumn("row", free[i]!)));
      ctx.log(`${name(intent.seat)} rolled ${dice(table).join(" ")}`);
      return;
    }
    if (intent.kind === "timeout") return;
    if (intent.seat !== state.turn) return ctx.reject("It isn't your turn.");
    const loose = table.objects({ zone: "row" }).map((d) => d.id);

    switch (intent.kind) {
      case "roll":
        if (state.rolls >= 3) return ctx.reject("That was your third roll: pick a box to score.");
        if (intent.dice.length !== loose.length || !intent.dice.every((d) => loose.includes(d)))
          return ctx.reject("Roll every die in the tray, and only those.");
        // The engine throws them from there.
        return toss();
      case "move": {
        if (state.rolls === 0) return ctx.reject("Roll first.");
        if (rolling(table, state)) return ctx.reject("Wait for the dice to land.");
        const to = across(intent.from);
        if (!to || !isAt(intent.to, to.zone) || columnOf(intent.to) !== to.cell.col)
          return ctx.reject("A die goes to the slot above it, or back down.");
        return;
      }
      case "flip":
        return ctx.reject("Dice can't be flipped by hand.");
      case "button": {
        // The ui hook only shows buttons that can be pressed, and the engine
        // refuses any other, so there is nothing to check here.
        if (intent.button === "roll") {
          toss();
          table.roll(loose);
          return;
        }
        const [does, cat] = intent.button.split(":") as ["pick" | "score", Category];
        if (does === "pick") state.picked = cat;
        else score(cat);
        return;
      }
    }

    function toss() {
      for (const d of loose) table.move(d, { zone: "tray" });
      state.rolls++;
      state.picked = null;
    }

    function score(cat: Category) {
      const seat = state.turn;
      const values = dice(table);
      const sheet = state.sheets[seat]!;
      if (isFiveKind(values) && sheet.fiveKind === 50) state.bonuses[seat]!++;
      const points = options(sheet, values).get(cat)!;
      sheet[cat] = points;
      ctx.log(`${name(seat)} scored ${points} in ${boxOf(cat).label}`);

      for (const d of table.objects({ zone: "kept" })) table.move(d.id, across(d.location)!);
      state.rolls = 0;
      state.picked = null;
      if (seat === ctx.seats.at(-1)) state.round++;
      state.turn = nextSeat(ctx.seats, seat);
      ctx.setActive([state.turn]);

      if (state.round > ROUNDS) {
        const totalsBySeat = ctx.seats.map((s) => totals(state.sheets[s]!, state.bonuses[s]!).total);
        const best = Math.max(...totalsBySeat);
        const winners = ctx.seats.filter((_, j) => totalsBySeat[j] === best);
        ctx.end({ winners, reason: `${best} points`, points: Object.fromEntries(ctx.seats.map((s, j) => [s, totalsBySeat[j]!])) });
      }
    }
  },

  hints(seat, object, { table, state }) {
    if (seat !== state.turn || !canScore(table, state)) return [];
    const at = table.object(object)?.location;
    const to = at && across(at);
    return to ? [to] : [];
  },

  status(seat, { table, state, result }) {
    if (result) return result.winners.length > 1 ? `Tie, ${result.reason}` : `${name(result.winners[0]!)} wins with ${result.reason}`;
    if (seat !== state.turn) return `${name(state.turn)} is playing (round ${state.round} of ${ROUNDS})`;
    if (rolling(table, state)) return "Rolling…";
    if (state.rolls === 0) return "Roll the dice";
    if (state.picked) return boxOf(state.picked).takes;
    return state.rolls < 3 ? "Keep dice, or pick a box" : "Pick a box to score";
  },

  ui(seat, { table, state, seats, result }) {
    const mine = !result && seat === state.turn && canScore(table, state);
    const choices = mine ? options(state.sheets[seat]!, dice(table)) : new Map<Category, number>();

    const cell = (s: Seat, cat: Category): string | number | UiNode => {
      const v = state.sheets[s]![cat];
      if (v !== undefined) return cat === "fiveKind" ? v + 100 * state.bonuses[s]! : v;
      const points = s === seat ? choices.get(cat) : undefined;
      if (points === undefined) return "";
      // One click shows what a box takes, and another scores.
      const chosen = state.picked === cat;
      return button(`${chosen ? "score" : "pick"}:${cat}`, `${points}`, { quiet: true, primary: made(cat, points), chosen });
    };
    const lines = (cats: readonly (typeof CATEGORIES)[number][]) =>
      cats.map(([cat, label, short]) => {
        const upper = UPPER.indexOf(cat);
        const named = text(label, undefined, short);
        return [upper < 0 ? named : row(die(upper + 1), named), ...seats.map((s) => cell(s, cat))];
      });
    const t = seats.map((s) => totals(state.sheets[s]!, state.bonuses[s]!));
    const round = Math.min(state.round, ROUNDS);
    const head = [text(`Round ${round} of ${ROUNDS}`, "muted", `${round}/${ROUNDS}`), ...seats.map((s, i) => player(s, t[i]!.total))];

    const panels: Panel[] = [
      {
        id: "scoresheet",
        place: "right",
        pinned: true,
        body: [
          {
            kind: "table",
            head,
            rows: [
              ...lines(CATEGORIES.slice(0, UPPER.length)),
              [text("35 for 63+", "muted"), ...t.map((x) => (x.upperBonus ? "+35" : text(`${x.upper}`, "muted")))],
            ],
          },
          { kind: "table", head: ["", ...head.slice(1)], rows: lines(CATEGORIES.slice(UPPER.length)) },
        ],
      },
    ];

    if (!result && seat === state.turn) {
      const left = 3 - state.rolls;
      const points = state.picked ? choices.get(state.picked) : undefined;
      const roll = button("roll", left === 3 ? "Roll" : `Roll again (${left} left)`, {
        disabled: rolling(table, state) || !table.objects({ zone: "row" }).length,
        primary: points === undefined,
      });
      const score = points === undefined ? [] : [button(`score:${state.picked}`, `Score ${points}`, { primary: true })];
      const next = [...score, ...(left ? [roll] : [])];
      if (next.length) panels.push({ id: "roll", place: "bottom", body: [row(...next)] });
    }
    return panels;
  },
});
