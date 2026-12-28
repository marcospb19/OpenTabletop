// Backgammon, with the doubling cube and match play, written against the draft SDK.
//
// The 24 points are the wedges of a 13×2 grid whose middle column is masked out
// for the bar, with up to 15 checkers on each. Hit checkers go to their owner's
// end of the bar; borne-off checkers go to their owner's rack beside the board.
// A click moves a checker with one place to go; one with more shows them. The full
// move rules apply: enter from the bar first, use both dice if any sequence allows
// it, otherwise the larger die if either can be used alone, and bear off only with
// every checker home.
//
// There are four dice. Two are thrown, on the right of whoever's turn it is; the
// others wait in the well, and come out to show a double as the four it is. A die
// goes back to the well once it's played.
//
// Moves are provisional: a player may take checkers back until they press Done
// (or the dice are rolled again). A match to N points carries the score from
// game to game, with the Crawford rule.
//
// This pack exercises stacking on wedges, racks, dice that are turned by the rules,
// two throws in the air at once and re-rolls from `settled`, move legality that
// needs a search, a modal prompt for the player whose turn it isn't (accepting a
// double), take-backs, options and matches.

import {
  button,
  defineGame,
  defineManifest,
  player,
  text,
  zoneOf,
  type Cell,
  type CtxBase,
  type DeepReadonly,
  type HandleCtx,
  type Location,
  type NamesOf,
  type ObjectId,
  type Panel,
  type SeenTable,
  type UiNode,
} from "../../sdk/src/index.ts";

/** How wide a point is. The rest of the case's measures are in art/case.py. */
const POINT = 4;

/** The case, which both players see from their own side. */
const CASE = { at: [2.8, 0], size: [60.4, 43.8] } as const;

/** The sides they sit at. A zone turned the same way faces its player. */
const [TO_WHITE, TO_BLACK] = [0, 180];

const manifest = defineManifest({
  id: "org.tabletop.backgammon",
  name: "Backgammon",
  about: "Lucky rolls, risky moves, and a cube that doubles the stakes!",
  version: "0.2.0",
  sdk: 0,
  seats: [
    { id: "white", name: "White", color: "#eee", side: TO_WHITE, focus: CASE },
    { id: "black", name: "Black", color: "#222", side: TO_BLACK, focus: CASE },
  ],
  assets: {
    cover: { kind: "image", path: "cover.webp" },
    board: { kind: "image", path: "board.svg" },
    bar: { kind: "image", path: "bar.svg" },
    case: { kind: "model", path: "case.glb" },
    "cube-2": { kind: "image", path: "cube-2.svg" },
    "cube-4": { kind: "image", path: "cube-4.svg" },
    "cube-8": { kind: "image", path: "cube-8.svg" },
    "cube-16": { kind: "image", path: "cube-16.svg" },
    "cube-32": { kind: "image", path: "cube-32.svg" },
    "cube-64": { kind: "image", path: "cube-64.svg" },
  },
  prototypes: {
    board: { appearance: { shape: "board", size: [59, 42.4], thickness: 0.5, image: "board" }, fixed: true },
    bar: { appearance: { shape: "board", size: [3.7, 41.6], thickness: 1.1, image: "bar" }, fixed: true },
    case: { appearance: { shape: "model", model: "case" }, fixed: true },
    "white-checker": { appearance: { shape: "token", diameter: 3.5, height: 0.85, color: "#ece3d0" }, physics: false, quick: true },
    "black-checker": { appearance: { shape: "token", diameter: 3.5, height: 0.85, color: "#262321" }, physics: false, quick: true },
    die: { appearance: { shape: "die", sides: 6, size: 1.8, color: "#fbf8f0" }, quick: true },
    // Nobody has doubled yet: it lies with its 64 up, as the real one does.
    cube: {
      appearance: { shape: "board", size: [2.4, 2.4], thickness: 2.2, image: "cube-64", color: "#e6dcc6" },
      states: {
        x64: { image: "cube-64" },
        x2: { image: "cube-2" },
        x4: { image: "cube-4" },
        x8: { image: "cube-8" },
        x16: { image: "cube-16" },
        x32: { image: "cube-32" },
      },
      fixed: true,
    },
  },
  zones: {
    // Row 0 is White's side: points 12..7, bar, 6..1 from left to right.
    // Row 1 is Black's side: points 13..18, bar, 19..24.
    points: {
      kind: "grid",
      shape: "wedge",
      at: [0, 0],
      cols: 13,
      rows: 2,
      cell: POINT,
      length: 17.5,
      gap: 5,
      capacity: 15,
      mask: ["xxxxxx.xxxxxx", "xxxxxx.xxxxxx"],
      unmarked: true,
    },
    "bar-white": { kind: "area", at: [0, 7.3], rotation: TO_WHITE, size: [3.6, 8.9], unmarked: true },
    "bar-black": { kind: "area", at: [0, -7.3], rotation: TO_BLACK, size: [3.6, 8.9], unmarked: true },
    "off-white": { kind: "area", at: [29.3, 11.8], rotation: TO_WHITE, size: [4.6, 16.4], rack: true, unmarked: true },
    "off-black": { kind: "area", at: [29.3, -11.8], rotation: TO_BLACK, size: [4.6, 16.4], rack: true, unmarked: true },
    /** Where dice are thrown, and where they line up once they've landed. */
    "throw-white": { kind: "area", at: [14, 0], rotation: TO_WHITE, size: [22, 6.5], unmarked: true },
    "throw-black": { kind: "area", at: [-14, 0], rotation: TO_BLACK, size: [22, 6.5], unmarked: true },
    "row-white": { kind: "grid", at: [14, 0], rotation: TO_WHITE, cols: 4, rows: 1, cell: 2.5, unmarked: true },
    "row-black": { kind: "grid", at: [-14, 0], rotation: TO_BLACK, cols: 4, rows: 1, cell: 2.5, unmarked: true },
    /** Dice that aren't in play. */
    well: { kind: "area", at: [29.3, 0], size: [4.6, 6], unmarked: true },
    /** The cube: nobody's, and sideways so that it's upside down for neither, or its owner's. */
    cube: { kind: "area", at: [0, 0], rotation: 90, size: [3, 3], unmarked: true },
    "cube-white": { kind: "area", at: [0, 17.6], rotation: TO_WHITE, size: [3, 3], unmarked: true },
    "cube-black": { kind: "area", at: [0, -17.6], rotation: TO_BLACK, size: [3, 3], unmarked: true },
  },
  objects: [
    { proto: "board", at: { free: [2.8, 0, 0] } },
    { proto: "bar", at: { free: [0, 0, 0] } },
    { proto: "case", at: { free: [0, 0, 0] } },
  ],
  options: {
    matchLength: { label: "Match to", choices: [1, 3, 5, 7, 11], default: 1 },
  },
});

type N = NamesOf<typeof manifest>;
type Seat = N["seat"];
type Table = SeenTable<N>;

type State = {
  /**
   * "opening": each has a die to throw, to see who starts. "confirm": the dice are
   * used up (or can't be), and Done ends the turn. "stuck": nothing can be moved,
   * for a moment, for everyone to see the dice.
   */
  phase: "opening" | "roll" | "rolling" | "move" | "confirm" | "stuck" | "doubled";
  turn: Seat;
  /** Dice still to use this turn. */
  dice: number[];
  cube: number;
  /** Who may double next; null while the cube is in the middle. */
  cubeOwner: Seat | null;
  /** This is the Crawford game of a match: no doubling. */
  crawford: boolean;
};

/** What a match carries from game to game. */
type Match = {
  /** Points so far, by player (not seat). */
  score: { [player: string]: number };
  crawford: "before" | "now" | "after";
};

const other = (s: Seat): Seat => (s === "white" ? "black" : "white");
const NAME: Record<Seat, string> = { white: "White", black: "Black" };

// ---------------------------------------------------------------- geometry
//
// Points are numbered 1–24 from White's side. Each player's own view of the
// board (where move generation happens) counts down towards their home: index
// 1–24 is the point as they number it, 25 their bar, 0 borne off.

function cellOfPoint(p: number): Cell {
  const idx = p <= 12 ? 12 - p : p - 13;
  return { col: idx < 6 ? idx : idx + 1, row: p <= 12 ? 0 : 1 };
}

function pointOfCell(c: Cell): number {
  const idx = c.col < 6 ? c.col : c.col - 1;
  return c.row === 0 ? 12 - idx : 13 + idx;
}

const own = (seat: Seat, p: number) => (seat === "white" ? p : 25 - p);

/** A location as `seat` counts it, or null if it isn't one of theirs. */
function indexOf(seat: Seat, loc: Location<N["zone"]>): number | null {
  if ("cell" in loc && loc.zone === "points") return own(seat, pointOfCell(loc.cell));
  if (zoneOf(loc) === `bar-${seat}`) return 25;
  if (zoneOf(loc) === `off-${seat}`) return 0;
  return null;
}

function locationOf(seat: Seat, i: number): Location<N["zone"]> {
  if (i <= 0) return { zone: `off-${seat}` };
  if (i >= 25) return { zone: `bar-${seat}` };
  return { zone: "points", cell: cellOfPoint(own(seat, i)) };
}

// ---------------------------------------------------------------- move generation

/** One player's view: their checkers per index, and the opponent's on each point. */
interface Position {
  mine: number[];
  theirs: number[];
}

function position(table: Table, seat: Seat): Position {
  const mine = Array<number>(26).fill(0);
  const theirs = Array<number>(26).fill(0);
  for (const c of table.objects({ proto: `${seat}-checker` })) mine[indexOf(seat, c.location)!]!++;
  for (const c of table.objects({ proto: `${other(seat)}-checker`, zone: "points" })) {
    theirs[own(seat, pointOfCell((c.location as { cell: Cell }).cell))]!++;
  }
  return { mine, theirs };
}

interface Step {
  from: number;
  to: number;
  die: number;
}

const sum = (xs: number[], from: number, to: number) => xs.slice(from, to + 1).reduce((a, b) => a + b, 0);

function stepsFor(pos: Position, die: number): Step[] {
  const { mine, theirs } = pos;
  const open = (to: number) => theirs[to]! < 2;
  if (mine[25]! > 0) return open(25 - die) ? [{ from: 25, to: 25 - die, die }] : [];
  const allHome = sum(mine, 7, 25) === 0;
  const out: Step[] = [];
  for (let from = 24; from >= 1; from--) {
    if (!mine[from]) continue;
    const to = from - die;
    if (to >= 1) {
      if (open(to)) out.push({ from, to, die });
    } else if (allHome && (to === 0 || sum(mine, from + 1, 6) === 0)) {
      out.push({ from, to: 0, die });
    }
  }
  return out;
}

function play(pos: Position, s: Step): Position {
  const mine = [...pos.mine];
  const theirs = [...pos.theirs];
  mine[s.from]!--;
  mine[Math.max(s.to, 0)]!++;
  if (s.to >= 1 && theirs[s.to] === 1) theirs[s.to] = 0;
  return { mine, theirs };
}

/**
 * The steps that may be played now: each one starts some sequence that uses as
 * many dice as possible, and when only one die can be used, the larger one.
 */
function legalSteps(pos: Position, dice: readonly number[]): Step[] {
  let best = 0;
  let firsts: { step: Step; length: number }[] = [];
  const search = (p: Position, left: readonly number[], depth: number, first: Step | null) => {
    let moved = false;
    for (const die of new Set(left)) {
      for (const s of stepsFor(p, die)) {
        moved = true;
        const rest = [...left];
        rest.splice(rest.indexOf(die), 1);
        search(play(p, s), rest, depth + 1, first ?? s);
      }
    }
    if (!moved && first) {
      best = Math.max(best, depth);
      firsts.push({ step: first, length: depth });
    }
  };
  search(pos, dice, 0, null);
  firsts = firsts.filter((f) => f.length === best);
  if (best === 1 && dice.length === 2) {
    const top = Math.max(...firsts.map((f) => f.step.die));
    firsts = firsts.filter((f) => f.step.die === top);
  }
  const seen = new Set<string>();
  return firsts.map((f) => f.step).filter((s) => !seen.has(`${s.from}/${s.to}/${s.die}`) && seen.add(`${s.from}/${s.to}/${s.die}`));
}

function stepFor(table: Table, state: DeepReadonly<State>, from: Location<N["zone"]>, to: Location<N["zone"]>): Step | undefined {
  const f = indexOf(state.turn, from);
  const t = indexOf(state.turn, to);
  if (f === null || t === null) return undefined;
  // Bearing off with a larger die lands "below 0", so two dice can take a checker
  // to the tray. Use the exact die if it's one of them, otherwise the smallest.
  const fits = legalSteps(position(table, state.turn), state.dice).filter((s) => s.from === f && Math.max(s.to, 0) === t);
  return fits.find((s) => s.die === f - t) ?? fits.sort((a, b) => a.die - b.die)[0];
}

const pips = (table: Table, seat: Seat) => position(table, seat).mine.reduce((a, n, i) => a + n * i, 0);

// ---------------------------------------------------------------- matches

const matchOf = (ctx: CtxBase<N>): Match =>
  (ctx.match.carry as Match | null) ?? { score: Object.fromEntries(ctx.seats.map((s) => [ctx.players[s], 0])), crawford: "before" };

/** Ends the game, `winner` scoring `points`, and the match too if that's enough. */
function finish(ctx: HandleCtx<State, N>, winner: Seat, points: number, how: string) {
  const length = ctx.options.matchLength;
  const reason = `${how}: ${points} point${points > 1 ? "s" : ""}.`;
  if (length === 1) return ctx.end({ winners: [winner], reason, points: { [winner]: points } });

  const before = matchOf(ctx);
  const score = { ...before.score, [ctx.players[winner]]: before.score[ctx.players[winner]]! + points };
  const w = score[ctx.players.white]!;
  const b = score[ctx.players.black]!;
  const tally = `White ${w}, Black ${b} (to ${length})`;
  if (score[ctx.players[winner]]! >= length) {
    return ctx.end({ winners: [winner], reason: `${reason} ${NAME[winner]} wins the match, ${tally}.`, points: { [winner]: points } });
  }
  // The game after someone first comes within a point of winning is played
  // without the cube; after that, the cube is back.
  const crawford =
    before.crawford === "now" ? "after" : before.crawford === "before" && Math.max(w, b) === length - 1 ? "now" : before.crawford;
  const next: Match = { score, crawford };
  ctx.end({ winners: [winner], reason: `${reason} ${tally}.`, points: { [winner]: points }, next: { carry: next } });
}

// ---------------------------------------------------------------- the dice and the cube

/** How long a roll that can't be played stays, in ms, before the turn passes. */
const STUCK_MS = 2600;

type Ctx = HandleCtx<State, N>;

const allDice = (table: Table) => table.objects({ proto: "die" });

/** Stands dice in a seat's row, in the middle of it; the others wait in the well. */
function layOut(ctx: Ctx, seat: Seat, dice: readonly ObjectId[]) {
  const first = dice.length > 2 ? 0 : 1;
  for (const { id, location } of allDice(ctx.table)) {
    const i = dice.indexOf(id);
    if (i >= 0) ctx.table.move(id, { zone: `row-${seat}`, cell: { col: first + i, row: 0 } });
    else if (zoneOf(location) !== "well") ctx.table.move(id, { zone: "well" });
  }
}

/** The dice that are thrown next: the two of whoever's turn it is, or at first one of each player's. */
const toThrow = (table: Table) => [...table.objects({ zone: "row-white" }), ...table.objects({ zone: "row-black" })].map((d) => d.id);

/** Throws the dice, but for those the engine is throwing already: the ones that were clicked. */
function throwDice({ table, state }: Ctx, clicked: readonly ObjectId[] = []) {
  for (const id of toThrow(table)) {
    const side = zoneOf(table.object(id)!.location) === "row-white" ? "white" : "black";
    table.move(id, { zone: `throw-${side}` });
  }
  if (state.phase !== "opening") state.phase = "rolling";
  for (const side of ["white", "black"] as const) {
    const dice = table.objects({ zone: `throw-${side}` }).map((d) => d.id).filter((id) => !clicked.includes(id));
    if (dice.length) table.roll(dice);
  }
}

/** The dice that were thrown last, White's first: in the air, or just landed. */
const thrown = (table: Table) => [...table.objects({ zone: "throw-white" }), ...table.objects({ zone: "throw-black" })];

/** A die showing `value` has been played. */
function putAway(ctx: Ctx, seat: Seat, value: number) {
  const die = ctx.table.objects({ zone: `row-${seat}` }).filter((d) => d.value === value).at(-1);
  if (die) ctx.table.move(die.id, { zone: "well" });
}

type CubeState = Extract<N["state"], `x${number}`>;

/** Hands the cube over, showing `value`. */
function giveCube({ table }: Ctx, seat: Seat, value: number) {
  const cube = table.objects({ proto: "cube" })[0];
  if (!cube) return;
  table.move(cube.id, { zone: `cube-${seat}` });
  table.setState(cube.id, `x${value}` as CubeState);
}

/** A roll in words: "5 and 3", "double 4". */
const inWords = ([a, b]: readonly number[]) => (a === b ? `double ${a}` : `${a} and ${b}`);

// ---------------------------------------------------------------- the game

export default defineGame(manifest, {
  setup(ctx): State {
    const { table } = ctx;
    const start: [number, number][] = [[24, 2], [13, 5], [8, 3], [6, 5]];
    for (const seat of ["white", "black"] as const)
      for (const [i, n] of start)
        for (let k = 0; k < n; k++) table.spawn(`${seat}-checker`, locationOf(seat, i), { owner: seat });
    for (const seat of ["white", "black"] as const) table.spawn("die", { zone: `row-${seat}`, cell: { col: 1, row: 0 } });
    for (let i = 0; i < 2; i++) table.spawn("die", { zone: "well" });
    ctx.setActive(["white", "black"]);
    const crawford = ctx.match.carry !== null && matchOf(ctx).crawford === "now";
    // Without doubling, there's no cube either.
    if (!crawford) table.spawn("cube", { zone: "cube" }, { state: "x64" });
    return { phase: "opening", turn: "white", dice: [], cube: 1, cubeOwner: null, crawford };
  },

  handle(intent, ctx) {
    const { table, state } = ctx;

    const startTurn = (seat: Seat) => {
      state.turn = seat;
      state.phase = "roll";
      state.dice = [];
      layOut(ctx, seat, allDice(table).slice(0, 2).map((d) => d.id));
      ctx.setActive([seat]);
    };
    const stuck = () => state.dice.length > 0 && legalSteps(position(table, state.turn), state.dice).length === 0;

    switch (intent.kind) {
      case "timeout":
        if (state.phase === "stuck") startTurn(other(state.turn));
        return;

      case "flip":
        return ctx.reject("Move checkers, or roll the dice.");

      case "roll": {
        const mine = state.phase === "opening" || (state.phase === "roll" && intent.seat === state.turn);
        if (!mine) return ctx.reject(intent.seat === state.turn ? "You've rolled: move your checkers." : "It isn't your turn to roll.");
        const dice = toThrow(table);
        if (!intent.dice.every((d) => dice.includes(d))) return ctx.reject("Those dice aren't in play.");
        return throwDice(ctx, intent.dice);
      }

      case "button": {
        // The ui hook decides which buttons are shown to whom; the engine
        // refuses any other press.
        const seat = intent.seat;
        if (intent.button === "roll") {
          throwDice(ctx);
        } else if (intent.button === "done") {
          startTurn(other(seat));
        } else if (intent.button === "double") {
          state.phase = "doubled";
          giveCube(ctx, other(seat), state.cube * 2);
          ctx.setActive([other(seat)]);
          ctx.log(`${NAME[seat]} doubles to ${state.cube * 2}`);
        } else if (intent.button === "take") {
          state.cube *= 2;
          state.cubeOwner = seat;
          state.phase = "roll";
          ctx.setActive([state.turn]);
          ctx.log(`${NAME[seat]} takes`);
        } else if (intent.button === "drop") {
          finish(ctx, other(seat), state.cube, `${NAME[seat]} declined the double`);
        }
        return;
      }

      case "settled": {
        const dice = thrown(table);
        // At first there are two throws, and the other may still be in the air.
        if (dice.some((d) => d.value === null)) return;
        const [a, b] = dice.map((d) => d.value!) as [number, number];
        if (state.phase === "opening") {
          if (a === b) return throwDice(ctx);
          state.turn = a > b ? "white" : "black";
          ctx.setActive([state.turn]);
          ctx.log(`${NAME[state.turn]} starts with ${a} and ${b}`);
        } else {
          ctx.log(`${NAME[state.turn]} rolls ${inWords([a, b])}`);
        }
        state.dice = a === b ? [a, a, a, a] : [a, b];
        const shown = dice.map((d) => d.id);
        if (a === b) {
          for (const { id } of table.objects({ zone: "well" })) {
            table.setValue(id, a);
            shown.push(id);
          }
        }
        layOut(ctx, state.turn, shown);
        state.phase = "move";
        if (stuck()) {
          // Nothing to take back, so no Done to press: the turn passes by itself.
          ctx.log(`${NAME[state.turn]} can't move ${inWords([a, b])}`);
          state.phase = "stuck";
          ctx.timer("pass", STUCK_MS);
        }
        return;
      }

      case "move": {
        const seat = state.turn;
        const object = table.object(intent.object);
        if (object?.proto === "die") return ctx.reject("Click the dice to roll them.");
        if (intent.seat !== seat || state.phase !== "move") return ctx.reject(intent.seat === seat && state.phase === "roll" ? "Roll the dice first." : "It isn't your move.");
        if (object?.proto !== `${seat}-checker`) return ctx.reject("That isn't your checker.");
        const step = stepFor(table, state, intent.from, intent.to);
        if (!step) {
          if (position(table, seat).mine[25]! > 0) return ctx.reject("Enter your checkers from the bar first.");
          return ctx.reject(`That isn't a legal move with ${state.dice.join(" and ")}.`);
        }

        // A single opposing checker there is hit.
        if (step.to >= 1) {
          for (const c of table.grid("points").at(cellOfPoint(own(seat, step.to))))
            if (c.owner === other(seat)) table.move(c.id, { zone: `bar-${other(seat)}` });
        }
        ctx.perform();
        ctx.provisional(); // until Done, or the next roll
        state.dice.splice(state.dice.indexOf(step.die), 1);
        putAway(ctx, seat, step.die);
        ctx.log(`${NAME[seat]} ${step.from === 25 ? "bar" : step.from}/${step.to <= 0 ? "off" : step.to}`);

        if (table.pile(`off-${seat}`).objects.length === 15) {
          const loser = other(seat);
          const lp = position(table, loser);
          const gammon = table.pile(`off-${loser}`).objects.length === 0;
          // Backgammon: the loser still has a checker on the bar or in the winner's home.
          const backgammon = gammon && (lp.mine[25]! > 0 || sum(lp.mine, 19, 24) > 0);
          return finish(ctx, seat, state.cube * (backgammon ? 3 : gammon ? 2 : 1), backgammon ? "Backgammon" : gammon ? "Gammon" : "Single game");
        }
        if (stuck()) {
          ctx.log(`${NAME[seat]} can't use the ${state.dice.join(" and ")}`);
          state.dice = [];
        }
        if (!state.dice.length) state.phase = "confirm";
        return;
      }
    }
  },

  hints(seat, object, { table, state }) {
    const checker = table.object(object);
    if (!checker || checker.owner !== seat || seat !== state.turn || state.phase !== "move") return [];
    const from = indexOf(seat, checker.location);
    const to = legalSteps(position(table, seat), state.dice).filter((s) => s.from === from).map((s) => Math.max(s.to, 0));
    return [...new Set(to)].map((i) => locationOf(seat, i));
  },

  status(seat, { table, state, result }) {
    if (result) return `${NAME[result.winners[0]!]} wins. ${result.reason}`;
    const mine = seat === state.turn;
    if (state.phase === "opening") return thrown(table).length ? "Rolling…" : "Roll to see who starts";
    if (state.phase === "rolling") return "Rolling…";
    if (state.phase === "stuck") return `${mine ? "You" : NAME[state.turn]} can't move with ${inWords(state.dice)}`;
    if (state.phase === "doubled") return seat === other(state.turn) ? `Take the double to ${state.cube * 2}, or drop?` : "Waiting for an answer to the double";
    if (!mine) return `${NAME[state.turn]} to play`;
    if (state.phase === "confirm") {
      const left = table.objects({ zone: `row-${state.turn}` }).map((d) => d.value);
      return left.length ? `You can't use the ${left.join(" and ")}. Done?` : "Done? (You can still take moves back)";
    }
    return state.phase === "roll" ? (state.crawford ? "Roll (no doubling in the Crawford game)" : "Roll, or double") : `Move ${state.dice.join(", ")}`;
  },

  ui(seat, ctx) {
    const { table, state, result } = ctx;
    const length = ctx.options.matchLength;
    const m = matchOf(ctx);
    const line = (s: Seat): (UiNode | number)[] => [player(s), pips(table, s), ...(length > 1 ? [m.score[ctx.players[s]] ?? 0] : [])];
    const panels: Panel[] = [
      {
        id: "race",
        place: "right",
        pinned: true,
        body: [
          {
            kind: "table",
            head: [text(length > 1 ? `Match to ${length}` : "The race", "muted"), "Pips to go", ...(length > 1 ? ["Points"] : [])],
            rows: [line("white"), line("black")],
          },
          ...(state.crawford ? [text("The Crawford game: no doubling", "muted")] : []),
        ],
      },
      {
        id: "how",
        title: "How to play",
        place: "left",
        body: [
          text("Move your checkers round to your home, the quarter of the board nearest you and beside the rack, by the number on each die. A double counts four times."),
          text("Two or more checkers hold a point: nobody else can land there. Land on a single one to send it to the bar, where it has to come back in first."),
          text("With all your checkers home, take them off the board. The first to take all 15 off wins."),
          text("Before you roll, you can double what the game is worth. The other player takes the cube and plays on, or drops and loses."),
        ],
      },
    ];
    if (result || seat === null) return panels;

    const mine = seat === state.turn;
    if ((state.phase === "opening" && !thrown(table).length) || (state.phase === "roll" && mine)) {
      const canDouble =
        state.phase === "roll" && !state.crawford && (state.cubeOwner === null || state.cubeOwner === seat) && state.cube < 64;
      panels.push({
        id: "turn",
        place: "bottom",
        body: [button("roll", "Roll", { primary: true }), ...(canDouble ? [button("double", `Double to ${state.cube * 2}`)] : [])],
      });
    }
    if (state.phase === "confirm" && mine) {
      panels.push({ id: "turn", place: "bottom", body: [button("done", "Done", { primary: true })] });
    }
    if (state.phase === "doubled" && !mine) {
      panels.push({
        id: "answer-double",
        title: `${NAME[state.turn]} doubles to ${state.cube * 2}`,
        place: "modal",
        body: [button("take", "Take", { primary: true }), button("drop", `Drop (lose ${state.cube})`)],
      });
    }
    return panels;
  },
});

/** For tests: where a player's own point (or 25 = bar, 0 = off) is on the table. */
export const where = locationOf;
