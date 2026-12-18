// Five Dice: the Yacht / Yahtzee-style game for 1–4 players, written against the
// draft SDK. (Yahtzee is a trademark, so the pack uses the generic name.)
//
// Each turn: up to three rolls of five dice. Between rolls, drag dice into the
// "kept" area to hold them; the Roll button (or throwing the dice by hand) rolls
// everything left in the tray. Then score the dice in one empty box. Thirteen rounds.
// Upper section 63+ earns 35. Extra five-of-a-kinds earn 100 each when the 50 box
// was scored, and "joker" rules apply to them.
//
// This pack exercises dice, the settled intent, areas, and a scoresheet panel.

import {
  button,
  defineGame,
  defineManifest,
  nextSeat,
  text,
  type DeepReadonly,
  type NamesOf,
  type Panel,
  type SeenTable,
  type UiNode,
  zoneOf,
} from "../../sdk/src/index.ts";

const manifest = defineManifest({
  id: "org.tabletop.five-dice",
  name: "Five Dice",
  version: "0.1.0",
  sdk: 0,
  seats: [
    { id: "p1", name: "Player 1", color: "#2a6", side: 0 },
    { id: "p2", name: "Player 2", color: "#26a", side: 90 },
    { id: "p3", name: "Player 3", color: "#a62", side: 180 },
    { id: "p4", name: "Player 4", color: "#a26", side: 270 },
  ],
  minPlayers: 1,
  assets: {},
  prototypes: {
    die: { appearance: { shape: "die", sides: 6, size: 2, color: "#fff" } },
  },
  zones: {
    tray: { kind: "area", at: [0, 0], size: [40, 30] },
    kept: { kind: "area", at: [0, 22], size: [30, 6] },
  },
});

type N = NamesOf<typeof manifest>;
type Seat = N["seat"];

const CATEGORIES = [
  ["ones", "Ones"],
  ["twos", "Twos"],
  ["threes", "Threes"],
  ["fours", "Fours"],
  ["fives", "Fives"],
  ["sixes", "Sixes"],
  ["threeKind", "Three of a kind"],
  ["fourKind", "Four of a kind"],
  ["fullHouse", "Full house"],
  ["smallStraight", "Small straight"],
  ["largeStraight", "Large straight"],
  ["fiveKind", "Five of a kind"],
  ["chance", "Chance"],
] as const;
type Category = (typeof CATEGORIES)[number][0];
const UPPER: Category[] = ["ones", "twos", "threes", "fours", "fives", "sixes"];
const ROUNDS = CATEGORIES.length;

type Sheet = { [C in Category]?: number };

type State = {
  turn: Seat;
  round: number;
  /** Rolls used this turn, 0–3. */
  rolls: number;
  sheets: { [seat: string]: Sheet };
  /** 100-point bonuses earned, per seat. */
  bonuses: { [seat: string]: number };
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

const canScore = (table: SeenTable<N>, s: DeepReadonly<State>) => s.rolls > 0 && !rolling(table, s);

// ---------------------------------------------------------------- the game

const name = (seat: Seat) => manifest.seats.find((s) => s.id === seat)!.name;

export default defineGame(manifest, {
  setup({ table, seats, setActive }): State {
    for (let i = 0; i < 5; i++) table.spawn("die", { zone: "tray" });
    setActive([seats[0]!]);
    return {
      turn: seats[0]!,
      round: 1,
      rolls: 0,
      sheets: Object.fromEntries(seats.map((s) => [s, {}])),
      bonuses: Object.fromEntries(seats.map((s) => [s, 0])),
    };
  },

  handle(intent, ctx) {
    const { table, state } = ctx;
    if (intent.kind === "settled") {
      ctx.log(`${name(intent.seat)} rolled ${dice(table).join(" ")}`);
      return;
    }
    if (intent.kind === "timeout") return;
    if (intent.seat !== state.turn) return ctx.reject("It isn't your turn.");
    const tray = table.pile("tray").objects.map((d) => d.id);

    switch (intent.kind) {
      case "roll":
        if (state.rolls >= 3) return ctx.reject("That was your third roll: pick a box to score.");
        if (intent.dice.length !== tray.length || !intent.dice.every((d) => tray.includes(d)))
          return ctx.reject("Roll every die in the tray, and only those.");
        state.rolls++;
        return;
      case "move": {
        if (state.rolls === 0) return ctx.reject("Roll first.");
        const from = zoneOf(intent.from);
        const to = zoneOf(intent.to);
        if ((from === "tray" && to === "kept") || (from === "kept" && to === "tray")) return;
        return ctx.reject("Move dice between the tray and the kept area.");
      }
      case "flip":
        return ctx.reject("Dice can't be flipped by hand.");
      case "button":
        // The ui hook only shows buttons that can be pressed, and the engine
        // refuses any other, so there is nothing to check here.
        if (intent.button === "roll") {
          table.roll(tray);
          state.rolls++;
        } else {
          score(intent.button.slice(6) as Category);
        }
        return;
    }

    function score(cat: Category) {
      const seat = state.turn;
      const values = dice(table);
      const sheet = state.sheets[seat]!;
      if (isFiveKind(values) && sheet.fiveKind === 50) state.bonuses[seat]!++;
      const points = options(sheet, values).get(cat)!;
      sheet[cat] = points;
      ctx.log(`${name(seat)} scored ${points} in ${CATEGORIES.find(([c]) => c === cat)![1]}`);

      for (const d of table.pile("kept").objects) table.move(d.id, { zone: "tray" });
      state.rolls = 0;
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
    if (seat !== state.turn || state.rolls === 0) return [];
    const where = table.object(object)?.location;
    if (!where || !zoneOf(where)) return [];
    return [{ zone: zoneOf(where) === "tray" ? "kept" : "tray" }];
  },

  status(seat, { table, state, result }) {
    if (result) return result.winners.length > 1 ? `Tie, ${result.reason}` : `${name(result.winners[0]!)} wins with ${result.reason}`;
    if (seat !== state.turn) return `${name(state.turn)} is playing (round ${state.round} of ${ROUNDS})`;
    if (rolling(table, state)) return "Rolling…";
    if (state.rolls === 0) return "Roll the dice";
    if (state.rolls < 3) return "Keep dice and roll again, or score";
    return "Choose a box to score";
  },

  ui(seat, { table, state, seats, result }) {
    const mine = !result && seat === state.turn && canScore(table, state);
    const choices = mine ? options(state.sheets[seat]!, dice(table)) : new Map<Category, number>();

    const cell = (s: Seat, cat: Category): string | number | UiNode => {
      const v = state.sheets[s]![cat];
      if (v !== undefined) return v;
      const pts = s === seat ? choices.get(cat) : undefined;
      return pts === undefined ? "" : button(`score:${cat}`, `+${pts}`, { primary: pts > 0 });
    };
    const t = seats.map((s) => totals(state.sheets[s]!, state.bonuses[s]!));

    const panels: Panel[] = [
      {
        id: "scoresheet",
        title: `Round ${Math.min(state.round, ROUNDS)} of ${ROUNDS}`,
        place: "right",
        body: [
          {
            kind: "table",
            head: ["", ...seats.map(name)],
            rows: [
              ...CATEGORIES.slice(0, 6).map(([c, label]) => [label, ...seats.map((s) => cell(s, c))]),
              ["Bonus (63+)", ...t.map((x) => (x.upperBonus ? 35 : `${x.upper}/63`))],
              ...CATEGORIES.slice(6).map(([c, label]) => [label, ...seats.map((s) => cell(s, c))]),
              ["Five of a kind bonus", ...t.map((x) => x.fiveKindBonus)],
              ["Total", ...t.map((x) => x.total)],
            ],
          },
        ],
      },
    ];

    if (!result && seat === state.turn) {
      const left = 3 - state.rolls;
      panels.push({
        id: "roll",
        place: "bottom",
        body: [
          button("roll", left === 3 ? "Roll" : `Roll again (${left} left)`, {
            disabled: left === 0 || rolling(table, state) || table.pile("tray").objects.length === 0,
            primary: true,
          }),
          text(state.rolls ? "Drag dice to the kept area to hold them." : "", "muted"),
        ],
      });
    }
    return panels;
  },
});
