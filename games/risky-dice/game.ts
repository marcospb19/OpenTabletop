// Risky Dice: a push-your-luck game with six dice, for 2–4 players.
//
// A turn starts by rolling all six. After every roll, set aside one or more scoring
// dice from it, then secure the turn's points or roll the dice that are left. A roll
// that scores nothing is a bust: the turn's points are lost. Set aside all six, and
// you may roll them all again. The first to secure the target wins.
//
// A click on a die (or dragging it) takes it out of the throw, to a line left of it
// (the "selected" area), and another takes it back. Only dice that can score go there.
// When the player rolls on, they move farther left, to "set aside", where they stay
// until the turn ends. Nothing on the board marks these places. Combinations only
// count within one roll. After a bust the dice stay where they lie until the next
// time that player rolls, for everyone to see.
//
// Everyone has a shallow wooden box of their own in front of them, with six dice, and only
// plays in that. Only the players' boxes are on the table, evenly round it: two face each
// other, a little closer than four do, and three sit 120° apart. The camera goes to the
// box of whoever's turn it is, and each player sees it from their own side of the table.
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
  type AreaZone,
  type Asset,
  type DeepReadonly,
  type HandleCtx,
  type NamesOf,
  type Panel,
  type Prototype,
  type SeenTable,
  type Vec2,
  zoneOf,
} from "../../sdk/src/index.ts";
import { most, score, scores, usable } from "./score.ts";
import { decide } from "./think.ts";

// ---------------------------------------------------------------- the boxes

/** Round the table, the first two facing each other. With fewer, they spread out evenly (see `spread`). */
const PLAYERS = [
  ["p1", "Player 1", "#2a6", 0],
  ["p2", "Player 2", "#26a", 180],
  ["p3", "Player 3", "#a62", 90],
  ["p4", "Player 4", "#a26", 270],
] as const;
type SeatId = (typeof PLAYERS)[number][0];
type Side = (typeof PLAYERS)[number][3];

/** The parts of a box's one open floor: where thrown dice land, and the two lines of dice on the left. */
type Place = "tray" | "selected" | "set-aside";

/** A box's side, its rim's width and height, and how far its middle is from the table's. */
const BOX = 21.4;
const RIM = 1.2;
const HIGH = 0.6;
const INSIDE = BOX - 2 * RIM;
const OUT = 22;
/** What's shown round a box: room past it for the rules, folded in the corner. */
const MARGIN = 2.7;

/** The rim's colour where its art doesn't show. */
const WALNUT = "#5e3a22";

/** A place in the box on `side`: `x` to its player's right and `z` toward them, from its middle. */
function on(side: Side, x: number, z: number): [number, number] {
  const out = z + OUT;
  switch (side) {
    case 0:
      return [x, out];
    case 90:
      return [-out, x];
    case 180:
      return [-x, -out];
    case 270:
      return [out, -x];
  }
}

const seat = ([id, name, color, side]: (typeof PLAYERS)[number]) => {
  const across = BOX + 2 * MARGIN;
  return { id, name, color, side, focus: { at: on(side, 0, 0), size: [across, across], rotation: side } } as const;
};

/** One of something for each seat, named `${prefix}-${seat}`. */
const perSeat = <P extends string, T>(prefix: P, make: (seat: SeatId, side: Side) => T) =>
  Object.fromEntries(PLAYERS.map(([id, , , side]) => [`${prefix}-${id}`, make(id, side)])) as Record<`${P}-${SeatId}`, T>;

/** An area in every box, not marked, `x` to the right of the box's middle. */
const inEachBox = <P extends Place>(place: P, x: number, size: Vec2) =>
  perSeat(place, (seat, side): AreaZone => ({ kind: "area", at: on(side, x, 0), rotation: side, size, unmarked: true, seat }));

/** A box: its floor, and the low rim round it. */
const box = ([id, , , side]: (typeof PLAYERS)[number]) => {
  const part = (proto: string, x: number, z: number) => {
    const [ax, az] = on(side, x, z);
    return { proto, at: { free: [ax, 0, az], turn: side }, seat: id } as const;
  };
  const edge = (BOX - RIM) / 2;
  return [
    part("floor", 0, 0),
    part("rail-far", 0, -edge),
    part(`rail-near-${id}`, 0, edge),
    part("rail-side", -edge, 0),
    part("rail-side", edge, 0),
  ];
};

const manifest = defineManifest({
  id: "org.tabletop.risky-dice",
  name: "Risky Dice",
  about: "Plays like Farkle, a traditional push-your-luck dice game.",
  version: "0.1.0",
  sdk: 0,
  seats: PLAYERS.map(seat),
  followTurn: true,
  // Only the players' boxes, evenly round the table; two a quarter of a box closer
  // each, for their boxes to be half a plank nearer each other.
  spread: true,
  nearer: { 2: BOX / 4 },
  minPlayers: 2,
  assets: {
    cover: { kind: "image", path: "cover.webp" },
    floor: { kind: "image", path: "floor.svg" },
    "rail-far": { kind: "image", path: "rail-far.svg" },
    ...perSeat("rail-near", (s): Asset => ({ kind: "image", path: `rail-near-${s}.svg` })),
    "rail-side": { kind: "image", path: "rail-side.svg" },
  },
  prototypes: {
    die: { appearance: { shape: "die", sides: 6, size: 2.4, color: "#fff8e8" }, quick: true },
    // A little under the rim, so that no gap shows.
    floor: { appearance: { shape: "board", size: [INSIDE + 0.4, INSIDE + 0.4], thickness: 0.1, image: "floor", color: WALNUT }, fixed: true },
    "rail-far": { appearance: { shape: "board", size: [BOX, RIM], thickness: HIGH, image: "rail-far", color: WALNUT }, fixed: true },
    // With a plate in its player's colour.
    ...perSeat("rail-near", (s): Prototype => ({
      appearance: { shape: "board", size: [BOX, RIM], thickness: HIGH, image: `rail-near-${s}`, color: WALNUT },
      fixed: true,
    })),
    "rail-side": { appearance: { shape: "board", size: [RIM, INSIDE], thickness: HIGH, image: "rail-side", color: WALNUT }, fixed: true },
  },
  zones: {
    // Each line is one die wide and six long; thrown dice stay a little clear of them.
    ...inEachBox("set-aside", -7.9, [3.1, 18.4]),
    ...inEachBox("selected", -4.75, [3.1, 18.4]),
    ...inEachBox("tray", 3.7, [11.6, 18.8]),
  },
  // Here, for the client to count on them from the start as something to lie on. Every
  // seat's, but only those of the seats taken are on the table.
  objects: PLAYERS.flatMap(box),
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
   * `turn` to select dice and roll on or secure the points.
   */
  phase: "roll" | "rolling" | "choose";
  /** Points secured, per seat. */
  secured: { [seat: string]: number };
  /** Points from dice set aside earlier this turn. */
  turnPoints: number;
  /** How the last turn ended, until the next roll: who secured or lost how many points. */
  last: { seat: Seat; bust: boolean; points: number } | null;
};

// ---------------------------------------------------------------- the table

const name = (seat: Seat) => manifest.seats.find((s) => s.id === seat)!.name;

/** The box of whoever's turn it is, by what's in each place of it. */
const diceIn = (table: Table, { turn }: Pick<State, "turn">, place: Place) => table.pile(`${place}-${turn}`).objects;
const valuesIn = (table: Table, s: Pick<State, "turn">, place: Place) => diceIn(table, s, place).map((d) => d.value ?? 0);
/** Dice side by side, in a panel. */
const faces = (...values: number[]) => row(...values.map(die));
/** The selection's worth; null if it can't be taken. */
const selection = (table: Table, s: Pick<State, "turn">) => score(valuesIn(table, s, "selected"));

/** Whether a die can be part of something that scores in this roll. */
const canSelect = (table: Table, s: Pick<State, "turn">, value: number | null) =>
  value !== null && usable([...valuesIn(table, s, "tray"), ...valuesIn(table, s, "selected")], value);

/** Whether the turn can go on with a roll, and the turn's points so far with the selection. */
function choices(table: Table, s: DeepReadonly<State>) {
  const sel = s.phase === "choose" ? selection(table, s) : null;
  return {
    sel,
    canRoll: s.phase === "roll" || sel !== null,
    canSecure: sel !== null,
    total: s.turnPoints + (sel ?? 0),
    /** How many dice a roll would throw. */
    throws: s.phase === "choose" && diceIn(table, s, "tray").length > 0 ? diceIn(table, s, "tray").length : 6,
  };
}

type Ctx = HandleCtx<State, N>;

function gather({ table, state }: Ctx) {
  for (const place of ["selected", "set-aside"] as const) for (const d of diceIn(table, state, place)) table.move(d.id, { zone: `tray-${state.turn}` });
}

/** Rolls on: the selection is set aside, and the rest (or all six again) thrown. */
function roll(ctx: Ctx, byHand = false) {
  const { table, state } = ctx;
  const who = name(state.turn);
  if (state.phase === "choose") {
    const values = valuesIn(table, state, "selected");
    const sel = score(values)!;
    state.turnPoints += sel;
    ctx.log(`${who} sets aside ${values.join(" ")} for ${sel}`);
    for (const d of diceIn(table, state, "selected")) table.move(d.id, { zone: `set-aside-${state.turn}` });
    if (!diceIn(table, state, "tray").length) {
      ctx.log(`${who} rolls all six again`);
      gather(ctx);
    }
  } else {
    state.last = null;
    gather(ctx);
  }
  state.phase = "rolling";
  if (byHand) ctx.perform();
  else table.roll(diceIn(table, state, "tray").map((d) => d.id));
}

function passOn(ctx: Ctx) {
  const { state } = ctx;
  state.turnPoints = 0;
  state.phase = "roll";
  state.turn = nextSeat(ctx.seats, state.turn);
  ctx.setActive([state.turn]);
}

function secure(ctx: Ctx) {
  const { table, state, options } = ctx;
  const seat = state.turn;
  const points = state.turnPoints + selection(table, state)!;
  const total = (state.secured[seat]! += points);
  ctx.log(`${name(seat)} secures ${points}, now at ${total}`);
  if (total >= options.target) {
    ctx.end({ winners: [seat], reason: `${total} points`, points: { ...state.secured } });
    return;
  }
  state.last = { seat, bust: false, points };
  gather(ctx);
  passOn(ctx);
}

// ---------------------------------------------------------------- the game

export default defineGame(manifest, {
  setup({ table, seats, setActive }): State {
    for (const s of seats) for (let i = 0; i < 6; i++) table.spawn("die", { zone: `tray-${s}` });
    setActive([seats[0]!]);
    return { turn: seats[0]!, phase: "roll", secured: Object.fromEntries(seats.map((s) => [s, 0])), turnPoints: 0, last: null };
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
        const [tray, selected, aside] = [`tray-${state.turn}`, `selected-${state.turn}`, `set-aside-${state.turn}`] as const;
        if (from !== tray && from !== selected && from !== aside) return ctx.reject("Those dice are someone else's.");
        if (from === tray && to === selected) {
          const value = table.object(intent.object)?.value ?? null;
          return canSelect(table, state, value) ? undefined : ctx.reject(`A ${value} scores nothing in this roll.`);
        }
        if (from === selected && to === tray) return;
        if (from === aside) return ctx.reject("Dice set aside earlier stay there until the turn ends.");
        return ctx.reject("Click a die to pick it, or to put it back.");
      }
      case "flip":
        return ctx.reject("Dice can't be turned by hand.");
      case "roll": {
        const tray = diceIn(table, state, "tray").map((d) => d.id);
        const mine = [...tray, ...diceIn(table, state, "selected").map((d) => d.id), ...diceIn(table, state, "set-aside").map((d) => d.id)];
        if (!intent.dice.every((d) => mine.includes(d))) return ctx.reject("Those dice are someone else's.");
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
        return intent.button === "roll" ? roll(ctx) : secure(ctx);
    }
  },

  hints(seat, object, { table, state, result }) {
    if (result || seat !== state.turn || state.phase !== "choose") return [];
    const thing = table.object(object);
    const zone = thing && zoneOf(thing.location);
    if (zone === `tray-${seat}` && canSelect(table, state, thing!.value)) return [{ zone: `selected-${seat}` }];
    if (zone === `selected-${seat}`) return [{ zone: `tray-${seat}` }];
    return [];
  },

  bot(seat, { table, state, seats, options }) {
    if (state.phase === "roll") return { kind: "button", button: "roll" };
    if (state.phase !== "choose") return null;
    // The dice of this roll, the selected ones first so that they're kept.
    const dice = [...diceIn(table, state, "selected"), ...diceIn(table, state, "tray")];
    const needs = (s: Seat) => options.target - state.secured[s]!;
    const { take, secure } = decide(options.level, {
      values: dice.map((d) => d.value ?? 0),
      turnPoints: state.turnPoints,
      need: needs(seat),
      others: seats.filter((s) => s !== seat).map(needs),
    });
    const chosen = new Set<string>();
    for (const v of take) chosen.add(dice.find((d) => d.value === v && !chosen.has(d.id))!.id);
    const out = diceIn(table, state, "selected").find((d) => !chosen.has(d.id));
    if (out) return { kind: "move", object: out.id, to: { zone: `tray-${seat}` } };
    const add = diceIn(table, state, "tray").find((d) => chosen.has(d.id));
    if (add) return { kind: "move", object: add.id, to: { zone: `selected-${seat}` } };
    return { kind: "button", button: secure ? "secure" : "roll" };
  },

  status(seat, { table, state, options, result }) {
    if (result) return `${name(result.winners[0]!)} wins with ${result.reason}`;
    const mine = seat === state.turn;
    const who = name(state.turn);
    switch (state.phase) {
      case "roll": {
        const { last } = state;
        const did = last && (last.bust ? `went bust${last.points ? ` and lost ${last.points}` : ""}` : `secured ${last.points}`);
        const before = last ? `${last.seat === seat ? "You" : name(last.seat)} ${did}. ` : "";
        return `${before}${mine ? "Your turn: roll the dice" : `${who} to roll`}`;
      }
      case "rolling":
        return "Rolling…";
      case "choose": {
        if (!mine) return `${who} is choosing dice`;
        const { sel, total, throws } = choices(table, state);
        if (sel === null) return diceIn(table, state, "selected").length ? "These don't all score: add dice, or put some back" : "Pick dice that score";
        if (state.secured[state.turn]! + total >= options.target) return `Secure ${total} to win`;
        if (throws === 6) return `All six score! Roll them again, or secure ${total}`;
        // Leaving some is fine to roll on, but a waste when securing.
        const could = state.turnPoints + most([...valuesIn(table, state, "selected"), ...valuesIn(table, state, "tray")]);
        return `Roll on, or secure ${total}${could > total ? ` (${could} if you take more)` : ""}`;
      }
    }
  },

  ui(seat, { table, state, seats, options, result }) {
    const { sel, canRoll, canSecure, total, throws } = choices(table, state);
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
            head: [text(`First to ${options.target}`, "muted", `To ${options.target}`), ...seats.map((s) => player(s, state.secured[s]!))],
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
          text(`The first to secure ${options.target} points wins.`, "strong"),
          text("On your turn, roll all dice, then pick the dice you want to score."),
          text("After scoring, you can end your turn and secure your points, or risk rolling the remaining and scoring more."),
          text("If you roll and can't score, you go BUST and lose the turn's points."),
          text("If there are no dice to be rolled, you regain all 6 dice!! But don't be too greedy, you need to secure your points at some point."),
          text(manifest.about, "muted"),
        ],
      },
    ];

    if (!result && seat === state.turn) {
      const wins = canSecure && state.secured[seat]! + total >= options.target;
      const rollLabel = sel === null ? "Roll" : throws === 6 ? "Roll all six" : `Roll ${throws} ${throws === 1 ? "die" : "dice"}`;
      panels.push({
        id: "turn",
        place: "bottom",
        body: [
          row(
            button("roll", rollLabel, { disabled: !canRoll, primary: !wins }),
            button("secure", wins ? `Secure ${total} and win` : canSecure ? `Secure ${total}` : "Secure", { disabled: !canSecure, primary: wins }),
          ),
        ],
      });
    }
    return panels;
  },
});
