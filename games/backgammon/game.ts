// Backgammon, with the doubling cube and match play, written against the draft SDK.
//
// The 24 points are a 13×2 grid whose middle column is masked out for the bar,
// with up to 15 checkers stacked per cell. Hit checkers go to their owner's bar
// area; borne-off checkers go to their owner's tray. Players drag one checker per
// die. The full move rules apply: enter from the bar first, use both dice if any
// sequence allows it, otherwise the larger die if either can be used alone, and
// bear off only with every checker home.
//
// Moves are provisional: a player may take checkers back until they press Done
// (or the dice are rolled again). A match to N points carries the score from
// game to game, with the Crawford rule.
//
// This pack exercises stacking on a grid, two dice and re-rolls from `settled`,
// move legality that needs a search, a modal prompt for the player whose turn
// it isn't (accepting a double), take-backs, options and matches.

import {
  button,
  defineGame,
  defineManifest,
  text,
  zoneOf,
  type Cell,
  type CtxBase,
  type DeepReadonly,
  type HandleCtx,
  type Location,
  type NamesOf,
  type Panel,
  type SeenTable,
} from "../../sdk/src/index.ts";

const POINT = 4;

const manifest = defineManifest({
  id: "org.tabletop.backgammon",
  name: "Backgammon",
  version: "0.1.0",
  sdk: 0,
  seats: [
    { id: "white", name: "White", color: "#eee", side: 0 },
    { id: "black", name: "Black", color: "#222", side: 180 },
  ],
  assets: { board: { kind: "image", path: "board.png" } },
  prototypes: {
    board: { appearance: { shape: "board", size: [13 * POINT + 4, 30], thickness: 1.5, image: "board" }, fixed: true },
    "white-checker": { appearance: { shape: "token", diameter: 3.4, height: 0.6, color: "#eee" }, physics: false },
    "black-checker": { appearance: { shape: "token", diameter: 3.4, height: 0.6, color: "#222" }, physics: false },
    die: { appearance: { shape: "die", sides: 6, size: 1.5 } },
  },
  zones: {
    // Row 0 is White's side: points 12..7, bar, 6..1 from left to right.
    // Row 1 is Black's side: points 13..18, bar, 19..24.
    points: { kind: "grid", at: [0, 0], cols: 13, rows: 2, cell: POINT, capacity: 15, mask: ["xxxxxx.xxxxxx", "xxxxxx.xxxxxx"] },
    "bar-white": { kind: "area", at: [0, 4], size: [3, 6] },
    "bar-black": { kind: "area", at: [0, -4], size: [3, 6] },
    "off-white": { kind: "area", at: [30, 8], size: [4, 14] },
    "off-black": { kind: "area", at: [30, -8], size: [4, 14] },
    dice: { kind: "area", at: [13, 0], size: [16, 6] },
  },
  objects: [{ proto: "board", at: { free: [0, 0, 0] } }],
  options: {
    matchLength: { label: "Match to", choices: [1, 3, 5, 7, 11], default: 1 },
  },
});

type N = NamesOf<typeof manifest>;
type Seat = N["seat"];
type Table = SeenTable<N>;

type State = {
  /** "confirm": the dice are used up (or can't be), and Done ends the turn. */
  phase: "opening" | "roll" | "move" | "confirm" | "doubled";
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

// ---------------------------------------------------------------- the game

const diceValues = (table: Table) => table.objects({ proto: "die" }).map((d) => d.value ?? 0);

export default defineGame(manifest, {
  setup(ctx): State {
    const { table } = ctx;
    const start: [number, number][] = [[24, 2], [13, 5], [8, 3], [6, 5]];
    for (const seat of ["white", "black"] as const)
      for (const [i, n] of start)
        for (let k = 0; k < n; k++) table.spawn(`${seat}-checker`, locationOf(seat, i), { owner: seat });
    table.spawn("die", { zone: "dice" });
    table.spawn("die", { zone: "dice" });
    ctx.setActive(["white", "black"]);
    const crawford = ctx.match.carry !== null && matchOf(ctx).crawford === "now";
    return { phase: "opening", turn: "white", dice: [], cube: 1, cubeOwner: null, crawford };
  },

  handle(intent, ctx) {
    const { table, state } = ctx;

    const startTurn = (seat: Seat) => {
      state.turn = seat;
      state.phase = "roll";
      state.dice = [];
      ctx.setActive([seat]);
    };
    const stuck = () => state.dice.length > 0 && legalSteps(position(table, state.turn), state.dice).length === 0;

    switch (intent.kind) {
      case "timeout":
      case "flip":
      case "roll":
        return ctx.reject("Move checkers, or use the buttons.");

      case "button": {
        // The ui hook decides which buttons are shown to whom; the engine
        // refuses any other press.
        const seat = intent.seat;
        if (intent.button === "roll") {
          table.roll(table.objects({ proto: "die" }).map((d) => d.id));
        } else if (intent.button === "done") {
          startTurn(other(seat));
        } else if (intent.button === "double") {
          state.phase = "doubled";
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
        const [a, b] = diceValues(table) as [number, number];
        if (state.phase === "opening") {
          if (a === b) {
            table.roll(table.objects({ proto: "die" }).map((d) => d.id));
            return;
          }
          state.turn = a > b ? "white" : "black";
          ctx.setActive([state.turn]);
          ctx.log(`${NAME[state.turn]} starts with ${a} and ${b}`);
        } else {
          ctx.log(`${NAME[state.turn]} rolls ${a} and ${b}`);
        }
        state.dice = a === b ? [a, a, a, a] : [a, b];
        state.phase = "move";
        if (stuck()) {
          // Nothing to take back, so no Done to press: the turn passes at once.
          ctx.log(`${NAME[state.turn]} can't move ${a} and ${b}`);
          startTurn(other(state.turn));
        }
        return;
      }

      case "move": {
        const seat = state.turn;
        if (intent.seat !== seat || state.phase !== "move") return ctx.reject("It isn't your move.");
        if (table.object(intent.object)?.proto !== `${seat}-checker`) return ctx.reject("That isn't your checker.");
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
    if (!checker || seat !== state.turn || state.phase !== "move") return [];
    const from = indexOf(seat, checker.location);
    return legalSteps(position(table, seat), state.dice)
      .filter((s) => s.from === from)
      .map((s) => locationOf(seat, s.to));
  },

  status(seat, { state, result }) {
    if (result) return `${NAME[result.winners[0]!]} wins. ${result.reason}`;
    if (state.phase === "opening") return "Roll to see who starts";
    if (state.phase === "doubled") return seat === other(state.turn) ? `Take the double to ${state.cube * 2}, or drop?` : "Waiting for an answer to your double";
    if (seat !== state.turn) return `${NAME[state.turn]} to play`;
    if (state.phase === "confirm") return "Done? (You can still take moves back)";
    return state.phase === "roll" ? (state.crawford ? "Roll (no doubling in the Crawford game)" : "Roll, or double") : `Move ${state.dice.join(", ")}`;
  },

  ui(seat, ctx) {
    const { table, state, result } = ctx;
    const info = [
      text(`Pips: White ${pips(table, "white")}, Black ${pips(table, "black")}`),
      text(`Cube: ${state.cube}${state.cubeOwner ? ` (${NAME[state.cubeOwner]})` : ""}`, "muted"),
    ];
    if (ctx.options.matchLength > 1) {
      const m = matchOf(ctx);
      info.unshift(
        text(`Match to ${ctx.options.matchLength}: White ${m.score[ctx.players.white]}, Black ${m.score[ctx.players.black]}`, "strong"),
      );
      if (state.crawford) info.push(text("Crawford game", "muted"));
    }
    const panels: Panel[] = [{ id: "info", place: "left", body: info }];
    if (result || seat === null) return panels;

    const mine = seat === state.turn;
    if (state.phase === "opening" || (state.phase === "roll" && mine)) {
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
