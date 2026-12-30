// Risky Dice: a push-your-luck game with six dice, for 2–4 players.
//
// A turn starts by rolling all six. After every roll, set aside one or more scoring
// dice from it, then bank the turn's points or roll the dice that are left. A roll
// that scores nothing is a bust: the turn's points are lost. Set aside all six, and
// you may roll them all again. The first to bank the target wins.
//
// A click on a die (or dragging it) takes it from the tray to the "selected" area, and
// another takes it back. Only dice that can score go there. When the player rolls on,
// they move to "set aside", where they stay until the turn ends. Combinations only
// count within one roll. After a bust the dice stay where they lie until the next
// player rolls, for everyone to see.
//
// The computer can play any seat, at three levels: see think.ts.
//
// This pack exercises dice, areas, options and a computer player.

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
  type HandleCtx,
  type NamesOf,
  type Panel,
  type SeenTable,
  zoneOf,
} from "../../sdk/src/index.ts";
import { most, score, scores, usable } from "./score.ts";
import { decide } from "./think.ts";

/** The framed tray, which everyone looks at from the same side, with room past it for the rules, folded in the corner. */
const PLAY = { at: [0, -2.4], size: [24.4, 30] } as const;

/** The frame's colour where its art doesn't show, and how high its outer and inner rails are. */
const WALNUT = "#5e3a22";
const OUTER = 1.2;
const INNER = 0.8;

const manifest = defineManifest({
  id: "org.tabletop.risky-dice",
  name: "Risky Dice",
  about: "Plays like Farkle, a traditional push-your-luck dice game.",
  version: "0.1.0",
  sdk: 0,
  seats: [
    { id: "p1", name: "Player 1", color: "#2a6", side: 0, focus: PLAY },
    { id: "p2", name: "Player 2", color: "#26a", side: 0, focus: PLAY },
    { id: "p3", name: "Player 3", color: "#a62", side: 0, focus: PLAY },
    { id: "p4", name: "Player 4", color: "#a26", side: 0, focus: PLAY },
  ],
  minPlayers: 2,
  assets: {
    cover: { kind: "image", path: "cover.webp" },
    felt: { kind: "image", path: "felt.svg" },
    "rail-far": { kind: "image", path: "rail-far.svg" },
    "rail-near": { kind: "image", path: "rail-near.svg" },
    "rail-side": { kind: "image", path: "rail-side.svg" },
    "rail-middle": { kind: "image", path: "rail-middle.svg" },
    "rail-between": { kind: "image", path: "rail-between.svg" },
  },
  prototypes: {
    die: { appearance: { shape: "die", sides: 6, size: 2.4, color: "#fff8e8" }, quick: true },
    felt: { appearance: { shape: "board", size: [22.4, 23.9], thickness: 0.1, image: "felt" }, fixed: true },
    "rail-far": { appearance: { shape: "board", size: [24, 1], thickness: OUTER, image: "rail-far", color: WALNUT }, fixed: true },
    // Wide enough for the names of the areas behind it, which are written on it.
    "rail-near": { appearance: { shape: "board", size: [24, 2.4], thickness: OUTER, image: "rail-near", color: WALNUT }, fixed: true },
    "rail-side": { appearance: { shape: "board", size: [1, 23.5], thickness: OUTER, image: "rail-side", color: WALNUT }, fixed: true },
    "rail-middle": { appearance: { shape: "board", size: [22, 1], thickness: INNER, image: "rail-middle", color: WALNUT }, fixed: true },
    "rail-between": { appearance: { shape: "board", size: [1, 6.5], thickness: INNER, image: "rail-between", color: WALNUT }, fixed: true },
  },
  zones: {
    tray: { kind: "area", at: [0, -5.5], size: [22, 16], unmarked: true },
    selected: { kind: "area", at: [-5.75, 6.75], size: [10.3, 6.3] },
    "set-aside": { kind: "area", at: [5.75, 6.75], size: [10.3, 6.3] },
  },
  // The rails stand round the areas: just outside the tray, where thrown dice bounce.
  objects: [
    { proto: "felt", at: { free: [0, 0, -1.75] } },
    { proto: "rail-far", at: { free: [0, 0, -14] } },
    { proto: "rail-near", at: { free: [0, 0, 11.2] } },
    { proto: "rail-side", at: { free: [-11.5, 0, -1.75] } },
    { proto: "rail-side", at: { free: [11.5, 0, -1.75] } },
    { proto: "rail-middle", at: { free: [0, 0, 3] } },
    { proto: "rail-between", at: { free: [0, 0, 6.75] } },
  ],
  options: {
    target: { label: "Points to win", choices: [2000, 4000, 8000], default: 2000 },
    level: { label: "How well the computer plays", choices: ["easy", "medium", "hard"], default: "medium" },
  },
});

type N = NamesOf<typeof manifest>;
type Seat = N["seat"];
type Table = SeenTable<N>;

export type State = {
  turn: Seat;
  /**
   * What the game waits for: `turn` to roll a fresh turn, the dice to stop, or
   * `turn` to select dice and roll on or bank.
   */
  phase: "roll" | "rolling" | "choose";
  /** Points banked, per seat. */
  banked: { [seat: string]: number };
  /** Points from dice set aside earlier this turn. */
  turnPoints: number;
  /** How the last turn ended, until the next roll: who banked or lost how many points. */
  last: { seat: Seat; bust: boolean; points: number } | null;
};

// ---------------------------------------------------------------- the table

const name = (seat: Seat) => manifest.seats.find((s) => s.id === seat)!.name;

const diceIn = (table: Table, zone: N["zone"]) => table.pile(zone).objects;
const valuesIn = (table: Table, zone: N["zone"]) => diceIn(table, zone).map((d) => d.value ?? 0);
/** Dice side by side, in a panel. */
const faces = (...values: number[]) => row(...values.map(die));
/** The selection's worth; null if it can't be taken. */
const selection = (table: Table) => score(valuesIn(table, "selected"));

/** Whether a die can be part of something that scores in this roll. */
const canSelect = (table: Table, value: number | null) =>
  value !== null && usable([...valuesIn(table, "tray"), ...valuesIn(table, "selected")], value);

/** Whether the turn can go on with a roll, and the turn's points so far with the selection. */
function choices(table: Table, s: DeepReadonly<State>) {
  const sel = s.phase === "choose" ? selection(table) : null;
  return {
    sel,
    canRoll: s.phase === "roll" || sel !== null,
    canBank: sel !== null,
    total: s.turnPoints + (sel ?? 0),
    /** How many dice a roll would throw. */
    throws: s.phase === "choose" && diceIn(table, "tray").length > 0 ? diceIn(table, "tray").length : 6,
  };
}

type Ctx = HandleCtx<State, N>;

function gather({ table }: Ctx) {
  for (const zone of ["selected", "set-aside"] as const) for (const d of table.pile(zone).objects) table.move(d.id, { zone: "tray" });
}

/** Rolls on: the selection is set aside, and the rest (or all six again) thrown. */
function roll(ctx: Ctx, byHand = false) {
  const { table, state } = ctx;
  const who = name(state.turn);
  if (state.phase === "choose") {
    const values = valuesIn(table, "selected");
    const sel = score(values)!;
    state.turnPoints += sel;
    ctx.log(`${who} sets aside ${values.join(" ")} for ${sel}`);
    for (const d of diceIn(table, "selected")) table.move(d.id, { zone: "set-aside" });
    if (!diceIn(table, "tray").length) {
      ctx.log(`${who} rolls all six again`);
      gather(ctx);
    }
  } else {
    state.last = null;
    gather(ctx);
  }
  state.phase = "rolling";
  if (byHand) ctx.perform();
  else table.roll(diceIn(table, "tray").map((d) => d.id));
}

function passOn(ctx: Ctx) {
  const { state } = ctx;
  state.turnPoints = 0;
  state.phase = "roll";
  state.turn = nextSeat(ctx.seats, state.turn);
  ctx.setActive([state.turn]);
}

function bank(ctx: Ctx) {
  const { table, state, options } = ctx;
  const seat = state.turn;
  const points = state.turnPoints + selection(table)!;
  const total = (state.banked[seat]! += points);
  ctx.log(`${name(seat)} banks ${points}, now at ${total}`);
  if (total >= options.target) {
    ctx.end({ winners: [seat], reason: `${total} points`, points: { ...state.banked } });
    return;
  }
  state.last = { seat, bust: false, points };
  gather(ctx);
  passOn(ctx);
}

// ---------------------------------------------------------------- the game

export default defineGame(manifest, {
  setup({ table, seats, setActive }): State {
    for (let i = 0; i < 6; i++) table.spawn("die", { zone: "tray" });
    setActive([seats[0]!]);
    return { turn: seats[0]!, phase: "roll", banked: Object.fromEntries(seats.map((s) => [s, 0])), turnPoints: 0, last: null };
  },

  handle(intent, ctx) {
    const { table, state } = ctx;
    if (intent.kind === "timeout") return;
    if (intent.kind === "settled") {
      const values = intent.dice.map((d) => d.value);
      const who = name(state.turn);
      ctx.log(`${who} rolled ${values.join(" ")}`);
      if (scores(values)) {
        state.phase = "choose";
        return;
      }
      const lost = state.turnPoints;
      ctx.log(lost ? `${who} goes bust and loses ${lost}` : `${who} goes bust`);
      state.last = { seat: state.turn, bust: true, points: lost };
      return passOn(ctx);
    }
    if (intent.seat !== state.turn) return ctx.reject("It isn't your turn.");

    switch (intent.kind) {
      case "move": {
        if (state.phase !== "choose") return ctx.reject(state.phase === "rolling" ? "Wait for the dice." : "Roll first.");
        const from = zoneOf(intent.from);
        const to = zoneOf(intent.to);
        if (from === "tray" && to === "selected") {
          const value = table.object(intent.object)?.value ?? null;
          return canSelect(table, value) ? undefined : ctx.reject(`A ${value} scores nothing in this roll.`);
        }
        if (from === "selected" && to === "tray") return;
        if (from === "set-aside") return ctx.reject("Dice set aside earlier stay there until the turn ends.");
        return ctx.reject("Move dice between the tray and the selected area.");
      }
      case "flip":
        return ctx.reject("Dice can't be turned by hand.");
      case "roll": {
        const tray = diceIn(table, "tray").map((d) => d.id);
        // While choosing, a click on a die that can't be selected comes here: it mustn't
        // roll on by accident. The button does that.
        if (state.phase === "choose")
          return ctx.reject(
            intent.dice.some((d) => tray.includes(d)) ? "That die scores nothing in this roll." : "Dice set aside earlier stay there until the turn ends.",
          );
        if (tray.length !== 6) return ctx.reject("Press Roll.");
        if (intent.dice.length !== tray.length || !intent.dice.every((d) => tray.includes(d)))
          return ctx.reject("Roll every die in the tray, and only those.");
        return roll(ctx, true);
      }
      case "button":
        // The ui hook only shows these buttons enabled when they can be pressed.
        return intent.button === "roll" ? roll(ctx) : bank(ctx);
    }
  },

  hints(seat, object, { table, state, result }) {
    if (result || seat !== state.turn || state.phase !== "choose") return [];
    const thing = table.object(object);
    const zone = thing && zoneOf(thing.location);
    if (zone === "tray" && canSelect(table, thing!.value)) return [{ zone: "selected" }];
    if (zone === "selected") return [{ zone: "tray" }];
    return [];
  },

  bot(seat, { table, state, seats, options }) {
    if (state.phase === "roll") return { kind: "button", button: "roll" };
    if (state.phase !== "choose") return null;
    // The dice of this roll, the selected ones first so that they're kept.
    const dice = [...diceIn(table, "selected"), ...diceIn(table, "tray")];
    const needs = (s: Seat) => options.target - state.banked[s]!;
    const { take, bank } = decide(options.level, {
      values: dice.map((d) => d.value ?? 0),
      turnPoints: state.turnPoints,
      need: needs(seat),
      others: seats.filter((s) => s !== seat).map(needs),
    });
    const chosen = new Set<string>();
    for (const v of take) chosen.add(dice.find((d) => d.value === v && !chosen.has(d.id))!.id);
    const out = diceIn(table, "selected").find((d) => !chosen.has(d.id));
    if (out) return { kind: "move", object: out.id, to: { zone: "tray" } };
    const add = diceIn(table, "tray").find((d) => chosen.has(d.id));
    if (add) return { kind: "move", object: add.id, to: { zone: "selected" } };
    return { kind: "button", button: bank ? "bank" : "roll" };
  },

  status(seat, { table, state, options, result }) {
    if (result) return `${name(result.winners[0]!)} wins with ${result.reason}`;
    const mine = seat === state.turn;
    const who = name(state.turn);
    switch (state.phase) {
      case "roll": {
        const { last } = state;
        const did = last && (last.bust ? `went bust${last.points ? ` and lost ${last.points}` : ""}` : `banked ${last.points}`);
        const before = last ? `${last.seat === seat ? "You" : name(last.seat)} ${did}. ` : "";
        return `${before}${mine ? "Your turn: roll the dice" : `${who} to roll`}`;
      }
      case "rolling":
        return "Rolling…";
      case "choose": {
        if (!mine) return `${who} is choosing dice`;
        const { sel, total, throws } = choices(table, state);
        if (sel === null) return diceIn(table, "selected").length ? "These don't all score: add dice, or put some back" : "Pick dice that score";
        if (state.banked[state.turn]! + total >= options.target) return `Bank ${total} to win`;
        if (throws === 6) return `All six score! Roll them again, or bank ${total}`;
        // Leaving some is fine to roll on, but a waste when banking.
        const could = state.turnPoints + most([...valuesIn(table, "selected"), ...valuesIn(table, "tray")]);
        return `Roll on, or bank ${total}${could > total ? ` (${could} if you take more)` : ""}`;
      }
    }
  },

  ui(seat, { table, state, seats, options, result }) {
    const { sel, canRoll, canBank, total, throws } = choices(table, state);
    /** What a seat has at stake this turn, or how its turn just ended. */
    const atStake = (s: Seat) => {
      if (result) return "";
      if (state.last?.seat === s) return state.last.bust ? text("Bust", "bad") : text(`+${state.last.points}`, "good");
      return s === state.turn && state.phase !== "roll" ? total : "";
    };
    const panels: Panel[] = [
      {
        id: "scores",
        place: "right",
        pinned: true,
        body: [
          {
            kind: "table",
            head: [text(`First to ${options.target}`, "muted", `To ${options.target}`), ...seats.map((s) => player(s, state.banked[s]!))],
            rows: [["This turn", ...seats.map(atStake)]],
          },
        ],
      },
      {
        id: "scoring",
        title: "Scoring",
        place: "right",
        body: [
          {
            kind: "table",
            rows: [
              [die(1), 100],
              [die(5), 50],
              [faces(1, 1, 1), 1000],
              [faces(4, 4, 4), 400],
              [faces(4, 4, 4, 4), 800],
              [faces(1, 2, 3, 4, 5), 500],
              [faces(2, 3, 4, 5, 6), 750],
              [faces(1, 2, 3, 4, 5, 6), 1500],
            ],
          },
          text("Three of a kind score 100 × their number, but three 1s score 1000. Each extra matching die doubles the score: four 4s are 800, five are 1600.", "muted"),
        ],
      },
      {
        id: "rules",
        title: "How to play",
        // Folded there, but in sight: the right side is full.
        place: "left",
        body: [
          text(`The first to bank ${options.target} points wins.`, "strong"),
          text("On your turn, roll all six dice and click the ones you want to score. Click one again to put it back."),
          text("Then bank your points and end your turn, or roll the dice that are left to add more."),
          text("If nothing in a roll scores, you go bust: you lose this turn's points, but not what you've banked."),
          text("You must take at least one die that scores, but needn't take them all. The fewer you roll, the likelier a bust: about 1 in 6 with four dice, 2 in 3 with one."),
          text("Once you've taken all six, you can roll them all again and keep adding."),
          text("Three alike, or a run like 1 2 3 4 5, must come from one roll. Dice set aside earlier don't count."),
          text(manifest.about, "muted"),
        ],
      },
    ];

    if (!result && seat === state.turn) {
      const wins = canBank && state.banked[seat]! + total >= options.target;
      const rollLabel = sel === null ? "Roll" : throws === 6 ? "Roll all six" : `Roll ${throws} ${throws === 1 ? "die" : "dice"}`;
      panels.push({
        id: "turn",
        place: "bottom",
        body: [
          row(
            button("roll", rollLabel, { disabled: !canRoll, primary: !wins }),
            button("bank", wins ? `Bank ${total} and win` : canBank ? `Bank ${total}` : "Bank", { disabled: !canBank, primary: wins }),
          ),
        ],
      });
    }
    return panels;
  },
});
