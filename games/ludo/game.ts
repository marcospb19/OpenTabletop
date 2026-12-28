// Ludo, for 2–4 players: the race game that came out of India's Pachisi.
//
// Rules: everyone has four pieces in their yard, and races them once round the board
// and up the middle to home. On your turn, roll the die and move one piece by it.
//
// - A piece leaves the yard for its start square on a 6.
// - Landing on another player's piece sends it back to its yard, unless it's on a safe
//   square: a start or a star. Any number of pieces can share a square.
// - Home needs an exact roll.
// - A 6 rolls again; so does a capture, and getting a piece home. A third 6 in a row
//   isn't played: the turn is over.
// - The first to get every piece home wins.
//
// House rules are options: fewer pieces, coming out on a 1 too, no extra roll for a
// capture, two pieces together blocking the way, playing on for the other places.
//
// The die is thrown in the yard of whoever's turn it is, and handed on after it. The
// pieces that can move are shown lit; a click on one is enough, as it can only go to
// one place. When there's nothing to choose, the rules play it, after a moment to see
// the die.
//
// This pack exercises squares that pieces share, routes that they're seen to walk, and
// timers that keep a game moving.

import {
  button,
  defineGame,
  defineManifest,
  sameCell,
  text,
  type AreaZone,
  type Cell,
  type DeepReadonly,
  type GridZone,
  type HandleCtx,
  type Location,
  type NamesOf,
  type ObjectId,
  type Panel,
  type Prototype,
  type SeenTable,
} from "../../sdk/src/index.ts";

/** Clockwise, as the game goes round. */
const CLOCKWISE = ["red", "green", "yellow", "blue"] as const;
type Seat = (typeof CLOCKWISE)[number];

const SIZE = 15;
/** Between the centres of neighbouring squares, in cm. */
const CELL = 4;
/** From the middle of the board to the middle of a yard, each way. */
const YARD = 4.5 * CELL;

const NAME: Record<Seat, string> = { red: "Red", green: "Green", yellow: "Yellow", blue: "Blue" };
const COLOR: Record<Seat, string> = { red: "#d0342c", green: "#2e9150", yellow: "#e9b320", blue: "#2a66c4" };
/** Where each seat sits, in degrees (see SeatDef.side). */
const SIDE: Record<Seat, number> = { red: 0, green: 90, yellow: 180, blue: 270 };

// ---------------------------------------------------------------- the way round

/** A `Cell`, as plain data. */
type Square = { col: number; row: number };

/** A quarter turn clockwise: what's in front of one seat, in front of the next. */
const quarter = ({ col, row }: Square): Square => ({ col: row, row: SIZE - 1 - col });

/** Red's way, from its start square: up, round the board clockwise, and up the middle. */
function redWay(): Square[] {
  const way: Square[] = [{ col: 6, row: 1 }];
  const go = (dc: number, dr: number, n: number) => {
    for (let i = 0; i < n; i++) {
      const { col, row } = way.at(-1)!;
      way.push({ col: col + dc, row: row + dr });
    }
  };
  go(0, 1, 4);
  go(-1, 1, 1);
  go(-1, 0, 5);
  go(0, 1, 2);
  go(1, 0, 5);
  go(1, 1, 1);
  go(0, 1, 5);
  go(1, 0, 2);
  go(0, -1, 5);
  go(1, -1, 1);
  go(1, 0, 5);
  go(0, -1, 2);
  go(-1, 0, 5);
  go(-1, -1, 1);
  go(0, -1, 5);
  go(-1, 0, 1);
  go(0, 1, 6);
  return way;
}

/** One entry per seat, by its name. */
const bySeat = <T>(make: (seat: Seat, quarters: number) => T) => Object.fromEntries(CLOCKWISE.map((s, i) => [s, make(s, i)])) as Record<Seat, T>;

/** Every seat's way, from its start square (step 0) to its home (step 56). */
const WAY = bySeat((_, quarters) => {
  let way = redWay();
  for (let i = 0; i < quarters; i++) way = way.map(quarter);
  return way;
});
/** A piece in its yard, as a step. */
const IN_YARD = -1;
/** The last square that others pass too; from there a piece turns up its own column. */
const LAST_SHARED = 50;
const HOME = 56;
/** On the way of each seat, the squares nobody is sent home from: starts and stars. */
const SAFE_STEPS = [0, 8, 13, 21, 26, 34, 39, 47];

const key = (c: Cell) => `${c.col},${c.row}`;
const SAFE = new Set(SAFE_STEPS.map((i) => key(WAY.red[i]!)));

/** The board's usable squares: every one on somebody's way. */
const MASK = Array.from({ length: SIZE }, (_, row) =>
  Array.from({ length: SIZE }, (_, col) => (CLOCKWISE.some((s) => WAY[s].some((c) => sameCell(c, { col, row }))) ? "x" : ".")).join(""),
);

// ---------------------------------------------------------------- the table

const image = (path: string) => ({ kind: "image", path }) as const;
const model = (path: string) => ({ kind: "model", path }) as const;

/** One entry per seat, named `${seat}-${suffix}`. */
const perSeat = <S extends string, T>(suffix: S, make: (seat: Seat) => T) =>
  Object.fromEntries(CLOCKWISE.map((s) => [`${s}-${suffix}`, make(s)])) as Record<`${Seat}-${S}`, T>;

/** The middle of a seat's yard: to its left, as it sits. */
const yardAt = bySeat((_, quarters): readonly [number, number] => (([[-YARD, YARD], [-YARD, -YARD], [YARD, -YARD], [YARD, YARD]] as const)[quarters]!));

const manifest = defineManifest({
  id: "org.tabletop.ludo",
  name: "Ludo",
  about: "Roll a six to get out, then race home before you're caught.",
  version: "0.1.0",
  sdk: 0,
  // In this order, so that two players taking the first free seats sit across from each other.
  seats: (["red", "yellow", "green", "blue"] as const).map((s) => ({ id: s, name: NAME[s], color: COLOR[s], side: SIDE[s] })),
  minPlayers: 2,
  // Room round the board, for the camera to show all of it on a phone and between the panels.
  table: { size: [82, 82] },
  assets: {
    cover: image("cover.webp"),
    board: image("board.svg"),
    ...perSeat("pawn", (s) => model(`${s}-pawn.glb`)),
    ...perSeat("pawn-lit", (s) => model(`${s}-pawn-lit.glb`)),
  },
  prototypes: {
    // The squares, and a 2 cm border.
    board: { appearance: { shape: "board", size: [SIZE * CELL + 4, SIZE * CELL + 4], thickness: 1.2, image: "board", color: "#5b3a21" }, fixed: true },
    ...perSeat("piece", (s): Prototype & { states: { still: object; lit: object } } => ({
      appearance: { shape: "model", model: `${s}-pawn`, scale: 0.68 },
      // Lit: it can move.
      states: { still: {}, lit: { model: `${s}-pawn-lit` } },
      quick: true,
      physics: false,
    })),
    die: { appearance: { shape: "die", sides: 6, size: 1.9 }, quick: true },
  },
  zones: {
    board: { kind: "grid", at: [0, 0], cols: SIZE, rows: SIZE, cell: CELL, mask: MASK, capacity: 16, share: true, routes: CLOCKWISE.map((s) => WAY[s]) },
    // Its four corners are where the pieces wait, round the tray for the die.
    ...perSeat("yard", (s): GridZone => ({ kind: "grid", at: yardAt[s], cols: 2, rows: 2, cell: 3 * CELL, rotation: SIDE[s] })),
    ...perSeat("tray", (s): AreaZone => ({ kind: "area", at: yardAt[s], size: [8, 8], rotation: SIDE[s], unmarked: true })),
  },
  objects: [{ proto: "board", at: { free: [0, 0, 0] } }],
  options: {
    pieces: { label: "Pieces each", choices: [4, 3, 2], default: 4 },
    enter: { label: "A piece comes out on", choices: ["6", "1 or 6"], default: "6" },
    bonus: { label: "Roll again for a capture or a piece home", choices: ["on", "off"], default: "on" },
    blocks: { label: "Two pieces together block the way", choices: ["off", "on"], default: "off" },
    until: { label: "Play until", choices: ["the first is home", "only one is left"], default: "the first is home" },
    turnTime: { label: "Seconds to act", choices: [30, 60, 120, "none"], default: 60 },
  },
});

type N = NamesOf<typeof manifest>;
type Table = SeenTable<N>;
type Ctx = HandleCtx<State, N>;

export type State = {
  /** The seats playing, clockwise. */
  order: Seat[];
  /** Those with every piece home, in the order they got there. */
  home: Seat[];
  turn: Seat;
  /**
   * What the game waits for: `turn` to roll, the die to stop, `turn` to move; or,
   * with no move to make, a moment for everyone to see the die ("pass").
   */
  phase: "roll" | "rolling" | "move" | "pass";
  /** The last roll, while it's being played. */
  rolled: number;
  /** How many sixes in a row `turn` has rolled. */
  sixes: number;
  /** When the time to act runs out, by `ctx.now`; null if it doesn't. */
  deadline: number | null;
};

/** How long everyone gets to see a roll that the rules play themselves, in ms. */
const FORCED_MS = 700;
/** The same, for one that can't be played. */
const PASS_MS = 1500;

// ---------------------------------------------------------------- pieces and moves

const yardOf = (seat: Seat) => `${seat}-yard` as const;
const trayOf = (seat: Seat) => `${seat}-tray` as const;
const pieceOf = (seat: Seat) => `${seat}-piece` as const;

/** How far along its way a piece of `seat` is. */
function stepOf(seat: Seat, at: Location<N["zone"]>): number {
  if (!("cell" in at) || at.zone !== "board") return IN_YARD;
  return WAY[seat].findIndex((c) => sameCell(c, at.cell));
}

const stepsOf = (table: Table, seat: Seat): number[] => table.objects({ proto: pieceOf(seat) }).map((o) => stepOf(seat, o.location));
const homeCount = (table: Table, seat: Seat) => stepsOf(table, seat).filter((s) => s === HOME).length;
/** How far a seat's pieces have to go between them. */
const toGo = (table: Table, seat: Seat) => stepsOf(table, seat).reduce((sum, s) => sum + HOME - s, 0);

const boardAt = (cell: Cell) => ({ zone: "board", cell }) as const;

interface Move {
  readonly piece: ObjectId;
  readonly from: number;
  readonly to: number;
}

/** Whether two pieces of one other player stand together on a square that isn't safe. */
function blocked(table: Table, seat: Seat, step: number): boolean {
  const cell = WAY[seat][step]!;
  if (step > LAST_SHARED || SAFE.has(key(cell))) return false;
  const owners = table.grid("board").at(cell).map((o) => o.owner).filter((o) => o !== seat);
  return owners.some((o, i) => owners.indexOf(o) !== i);
}

/** The moves `seat` has with this roll. */
function movesFor(table: Table, seat: Seat, roll: number, options: N["options"]): Move[] {
  const out: Move[] = [];
  for (const o of table.objects({ proto: pieceOf(seat) })) {
    const from = stepOf(seat, o.location);
    if (from === IN_YARD) {
      if (roll === 6 || (roll === 1 && options.enter === "1 or 6")) out.push({ piece: o.id, from, to: 0 });
      continue;
    }
    const to = from + roll;
    if (to > HOME) continue;
    if (options.blocks === "on" && Array.from({ length: roll }, (_, i) => from + 1 + i).some((s) => blocked(table, seat, s))) continue;
    out.push({ piece: o.id, from, to });
  }
  return out;
}

/** Whoever a piece of `seat` would send home by landing on `step`. */
function victims(table: Table, seat: Seat, step: number) {
  const cell = WAY[seat][step]!;
  if (step > LAST_SHARED || SAFE.has(key(cell))) return [];
  return table.grid("board").at(cell).filter((o) => o.owner !== seat);
}

/** For a player who has run out of time: a capture, else a piece home, out or to safety, else the one furthest on. */
function bestOf(table: Table, seat: Seat, moves: readonly Move[]): Move {
  const worth = (m: Move) =>
    (victims(table, seat, m.to).length ? 1000 : 0) +
    (m.to === HOME ? 500 : 0) +
    (m.from === IN_YARD ? 400 : 0) +
    (m.to > LAST_SHARED || SAFE.has(key(WAY[seat][m.to]!)) ? 200 : 0) +
    m.from;
  return moves.reduce((best, m) => (worth(m) > worth(best) ? m : best));
}

// ---------------------------------------------------------------- turns

/** Starts the time `turn` has to act. */
function startClock({ state, options, now, timer }: Ctx) {
  const seconds = options.turnTime;
  state.deadline = seconds === "none" ? null : now + seconds * 1000;
  // A second at a time, so that everyone sees it run down.
  timer("tick", state.deadline === null ? null : 1000);
}

function stopClock({ state, timer }: Ctx) {
  state.deadline = null;
  timer("tick", null);
}

/** `turn` is to roll. */
function toRoll(ctx: Ctx) {
  ctx.state.phase = "roll";
  startClock(ctx);
}

const theDie = (table: Table) => table.objects({ proto: "die" })[0]!;

/** Throws the die; `byHand` if that's what the player did, rather than press the button. */
function roll(ctx: Ctx, byHand = false) {
  stopClock(ctx);
  ctx.state.phase = "rolling";
  if (byHand) ctx.perform();
  else ctx.table.roll([theDie(ctx.table).id]);
}

/** The next player still in the race gets the die. */
function passOn(ctx: Ctx) {
  const { state, table } = ctx;
  const { order } = state;
  let next = state.turn;
  do next = order[(order.indexOf(next) + 1) % order.length]!;
  while (state.home.includes(next));
  state.turn = next;
  state.sixes = 0;
  table.move(theDie(table).id, { zone: trayOf(next) });
  ctx.setActive([next]);
  toRoll(ctx);
}

/** The pieces that can move are lit; none are, if there are no moves. */
function light({ table, state }: Ctx, moves: readonly Move[]) {
  for (const o of table.objects({ proto: pieceOf(state.turn) })) {
    const look = moves.some((m) => m.piece === o.id) ? "lit" : "still";
    if (o.state !== look) table.setState(o.id, look);
  }
}

/** The die has stopped. */
function rolled(ctx: Ctx, value: number) {
  const { state, table, options } = ctx;
  const seat = state.turn;
  state.rolled = value;
  state.sixes = value === 6 ? state.sixes + 1 : 0;
  const pass = (why: string) => {
    ctx.log(`${NAME[seat]} rolls ${value}${why}`);
    state.phase = "pass";
    ctx.timer("pass", PASS_MS);
  };
  if (state.sixes === 3) return pass(", the third in a row, and loses the turn");
  const moves = movesFor(table, seat, value, options);
  if (!moves.length) return pass(" and can't move");
  ctx.log(`${NAME[seat]} rolls ${value}`);
  state.phase = "move";
  light(ctx, moves);
  startClock(ctx);
  // Pieces in the same place are the same choice.
  if (new Set(moves.map((m) => m.from)).size === 1) ctx.timer("forced", FORCED_MS);
}

/** Plays a move: the piece goes, and whoever it lands on is sent back. */
function play(ctx: Ctx, move: Move) {
  const { state, table, options } = ctx;
  const seat = state.turn;
  ctx.timer("forced", null);
  stopClock(ctx);
  light(ctx, []);
  const caught = victims(table, seat, move.to);
  for (const o of caught) {
    const owner = o.owner!;
    const yard = table.grid(yardOf(owner));
    table.move(o.id, { zone: yardOf(owner), cell: yard.cells().find((c) => !yard.top(c))! });
  }
  table.move(move.piece, boardAt(WAY[seat][move.to]!));
  if (move.from === IN_YARD) ctx.log(`${NAME[seat]} brings a piece out`);
  for (const owner of new Set(caught.map((o) => o.owner!))) {
    const n = caught.filter((o) => o.owner === owner).length;
    ctx.log(`${NAME[seat]} sends ${n > 1 ? `${n} of ${NAME[owner]}'s pieces` : `a piece of ${NAME[owner]}'s`} back to the yard`);
  }

  if (move.to === HOME) {
    const n = homeCount(table, seat);
    ctx.log(`${NAME[seat]} gets a piece home (${n} of ${options.pieces})`);
    if (n === options.pieces) {
      state.home.push(seat);
      const left = state.order.filter((s) => !state.home.includes(s));
      if (options.until === "the first is home" || left.length === 1) return finish(ctx, left);
      ctx.log(`${NAME[seat]} is number ${state.home.length}`);
      return passOn(ctx);
    }
  }
  if (state.rolled === 6 || (options.bonus === "on" && (caught.length || move.to === HOME))) return toRoll(ctx);
  passOn(ctx);
}

function finish(ctx: Ctx, left: readonly Seat[]) {
  const { state, options } = ctx;
  const winner = state.home[0]!;
  const places = [...state.home, ...left].map((s, i) => `${i + 1}. ${NAME[s]}`).join(", ");
  const all = { 2: "both", 3: "all three", 4: "all four" }[options.pieces];
  ctx.end({
    winners: [winner],
    reason: options.until === "only one is left" && state.order.length > 2 ? `${places}.` : `${NAME[winner]} has ${all} pieces home.`,
    points: { [winner]: 1 },
  });
}

// ---------------------------------------------------------------- the game

const secondsLeft = (state: DeepReadonly<State>, now: number) => {
  if (state.deadline === null) return "";
  const left = Math.max(0, Math.ceil((state.deadline - now) / 1000));
  // Only once it matters: a clock that always runs is a nag.
  return left <= 15 ? ` · ${left} s` : "";
};

export default defineGame(manifest, {
  setup({ table, seats, options, random, setActive }): State {
    const order = CLOCKWISE.filter((s) => seats.includes(s));
    for (const seat of order) {
      const spots = table.grid(yardOf(seat)).cells();
      // Two wait in opposite corners.
      const used = options.pieces === 2 ? [spots[0]!, spots[3]!] : spots.slice(0, options.pieces);
      for (const cell of used) table.spawn(pieceOf(seat), { zone: yardOf(seat), cell }, { owner: seat });
    }
    const turn = random.pick(order);
    table.spawn("die", { zone: trayOf(turn) });
    setActive([turn]);
    // No timer can be set here: the first roll of all waits for as long as it takes.
    return { order, home: [], turn, phase: "roll", rolled: 0, sixes: 0, deadline: null };
  },

  handle(intent, ctx) {
    const { table, state, options } = ctx;
    const seat = state.turn;
    if (intent.kind === "timeout") {
      if (intent.timer === "pass") {
        // A six that can't be played still rolls again.
        if (state.rolled === 6 && state.sixes < 3) toRoll(ctx);
        else passOn(ctx);
      } else if (intent.timer === "forced") {
        play(ctx, movesFor(table, seat, state.rolled, options)[0]!);
      } else if (state.deadline !== null && ctx.now >= state.deadline) {
        ctx.log(`${NAME[seat]} ran out of time`);
        if (state.phase === "roll") roll(ctx);
        else play(ctx, bestOf(table, seat, movesFor(table, seat, state.rolled, options)));
      } else if (state.deadline !== null) {
        ctx.timer("tick", Math.min(1000, state.deadline - ctx.now));
      }
      return;
    }
    if (intent.kind === "settled") return rolled(ctx, intent.dice[0]!.value);

    if (intent.seat !== seat) return ctx.reject(`It's ${NAME[seat]}'s turn.`);
    if (intent.kind === "button" || intent.kind === "roll") {
      if (state.phase !== "roll") return ctx.reject(state.phase === "move" ? "Move a piece first." : "You have rolled.");
      return roll(ctx, intent.kind === "roll");
    }
    if (intent.kind !== "move") return ctx.reject("Roll the die, then move a piece.");
    const object = table.object(intent.object)!;
    if (object.proto === "die") return ctx.reject("Click the die to roll it.");
    if (object.owner !== seat) return ctx.reject("That isn't your piece.");
    if (state.phase !== "move") return ctx.reject(state.phase === "roll" ? "Roll the die first." : "Wait for the die.");
    const move = movesFor(table, seat, state.rolled, options).find((m) => m.piece === object.id);
    if (!move) {
      const from = stepOf(seat, object.location);
      if (from === IN_YARD) return ctx.reject(`A piece comes out on a ${options.enter === "6" ? "6" : "1 or a 6"}.`);
      if (from === HOME) return ctx.reject("That piece is home.");
      return ctx.reject(from + state.rolled > HOME ? `It needs exactly ${HOME - from} to get home.` : "Two pieces together block its way.");
    }
    const { to } = intent;
    if (!("cell" in to) || to.zone !== "board" || !sameCell(to.cell, WAY[seat][move.to]!)) {
      return ctx.reject(move.from === IN_YARD ? "It comes out on your start square." : `It moves ${state.rolled}, to the marked square.`);
    }
    play(ctx, move);
  },

  hints(seat, object, { table, state, options, result }) {
    if (result || seat !== state.turn || state.phase !== "move") return [];
    const move = movesFor(table, seat, state.rolled, options).find((m) => m.piece === object);
    return move ? [boardAt(WAY[seat][move.to]!)] : [];
  },

  status(seat, { state, result, now }) {
    if (result) return `${NAME[result.winners[0]!]} wins`;
    const mine = seat === state.turn;
    const who = NAME[state.turn];
    const left = secondsLeft(state, now);
    switch (state.phase) {
      case "roll":
        // `sixes` is what the last roll was, until the turn passes.
        if (mine) return `${state.sixes ? "A six! Roll again" : "Your turn: roll the die"}${left}`;
        return `${who} to roll${left}`;
      case "rolling":
        return "Rolling…";
      case "move":
        return mine ? `You rolled ${state.rolled}: move a piece${left}` : `${who} rolled ${state.rolled}${left}`;
      case "pass": {
        const why = state.sixes === 3 ? "a third 6, so the turn is over" : `${state.rolled}, and can't move`;
        return `${mine ? "You" : who} rolled ${why}`;
      }
    }
  },

  ui(seat, { table, state, options, result }) {
    const panels: Panel[] = [
      {
        id: "race",
        title: "The race",
        place: "left",
        body: [
          {
            kind: "table",
            head: ["", "Home", "Steps to go"],
            rows: state.order.map((s) => [NAME[s], `${homeCount(table, s)} of ${options.pieces}`, toGo(table, s)]),
          },
        ],
      },
    ];
    if (!result && seat === state.turn && state.phase === "roll") {
      panels.push({ id: "turn", place: "bottom", body: [button("roll", "Roll", { primary: true })] });
    }
    panels.push({
      id: "rules",
      title: "How to play",
      place: "right",
      body: [
        text(`A ${options.enter} brings a piece out. Race it clockwise, then up your colour to the middle by an exact roll.`),
        text("Land on others to send them back, except on a star or a start square."),
        text(`A 6${options.bonus === "on" ? ", a capture or a piece home" : ""} rolls again. A third 6 in a row ends your turn.`),
        ...(options.blocks === "on" ? [text("Two of a colour together can't be passed, except on a star or a start square.")] : []),
        text(manifest.about, "muted"),
      ],
    });
    return panels;
  },
});

/** For tests, and for the board's art. */
export const internals = { WAY, SAFE_STEPS, HOME, LAST_SHARED, CLOCKWISE, stepOf };
