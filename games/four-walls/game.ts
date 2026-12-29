// Four Walls: plays like Wall Go II, from the third season of The Devil's Plan.
// Rules of play aren't anyone's to own, but a game's name and art are, so this
// pack's are its own.
//
// Rules: a board of seven by seven squares. Players take turns to move one of their
// pieces and then build a wall beside it, to close off land of their own.
//
// - Who goes first is drawn. Three players have a □ and a ○ each, and place them one
//   at a time on any empty square, in the order 1-2-3-3-2-1. Two players have two of
//   each: the ○ start on B2 and F6, and on F2 and B6, and the □ are placed, 1-2-2-1.
// - On your turn you must move a piece: there is no staying put.
//     □  one or two squares in a straight line
//     ○  one square, and then one more at a right angle if you like
//   Pieces and walls are in the way of both.
// - Then you build a wall on a side of the square your piece is now on: one that has
//   no wall, and isn't the edge of the board. (There always is one: the side it came
//   in by.) Walls are there for good.
// - With three players, each may once a game break a wall: a move goes through it,
//   whoever built it, and it's gone. You build as usual afterwards.
// - A player who can't move is passed over, but not if breaking a wall would let them.
// - The game ends when no area has pieces of two players in it. One where they've shut
//   each other in, so that none can move, stays shared for good: it doesn't hold up the
//   end (unless a wall may still be broken), and it's nobody's. An area with one
//   player's pieces only is theirs, a point a square. The most points win; if that's
//   a tie, the largest single area; if that is too, they share it.
// - Anyone may resign, at any time. Of two players, the other wins. Of three, their
//   pieces are taken off, their walls stay, and the others play on.
//
// A turn, both parts of it, has 90 seconds. When they run out, what's left of it is
// done at random. The rules can't set a timer while they lay out the table, so the
// first piece of all is placed without one.
//
// The computer can play any seat, at three levels: see think.ts.

import {
  button,
  defineGame,
  defineManifest,
  sameCell,
  text,
  type AreaZone,
  type Cell,
  type DeepReadonly,
  type HandleCtx,
  type NamesOf,
  type Panel,
  type Prototype,
  type SeenObject,
  type SeenTable,
  type UiNode,
} from "../../sdk/src/index.ts";
import { SIZE, WIDE, choose, place, type Position as Seen } from "./think.ts";

const SEATS = ["red", "blue", "yellow"] as const;
type Seat = (typeof SEATS)[number];

/** Between the centres of neighbouring squares, in cm. */
const CELL = 6;

const COLOR: Record<Seat, string> = { red: "#d23a32", blue: "#2f6fd0", yellow: "#e8b923" };
const NAME: Record<Seat, string> = { red: "Red", blue: "Blue", yellow: "Yellow" };
/** Where each seat sits, in degrees (see SeatDef.side). */
const SIDE: Record<Seat, number> = { red: 0, blue: 180, yellow: 90 };

const image = (path: string) => ({ kind: "image", path }) as const;

/** One entry per seat, named `${seat}-${suffix}`. */
const perSeat = <S extends string, T>(suffix: S, make: (seat: Seat) => T) =>
  Object.fromEntries(SEATS.map((s) => [`${s}-${suffix}`, make(s)])) as Record<`${Seat}-${S}`, T>;

/** A seat's tray, in front of it. */
const tray = (seat: Seat): AreaZone => {
  const FAR = 29;
  const at = { red: [0, FAR], blue: [0, -FAR], yellow: [-FAR, 0] } as const;
  return { kind: "area", at: at[seat], size: [24, 6], rotation: SIDE[seat] };
};

const manifest = defineManifest({
  id: "org.tabletop.four-walls",
  name: "Four Walls",
  about: "Plays like Wall Go II, from The Devil's Plan.",
  version: "0.1.0",
  sdk: 0,
  seats: [
    { id: "red", name: NAME.red, color: COLOR.red, side: SIDE.red },
    { id: "blue", name: NAME.blue, color: COLOR.blue, side: SIDE.blue },
    { id: "yellow", name: NAME.yellow, color: COLOR.yellow, side: SIDE.yellow },
  ],
  minPlayers: 2,
  assets: {
    cover: image("cover.webp"),
    board: image("board.svg"),
    ...perSeat("square", (s) => image(`${s}-square.svg`)),
    ...perSeat("round", (s) => image(`${s}-round.svg`)),
    ...perSeat("wall", (s) => image(`${s}-wall.svg`)),
  },
  prototypes: {
    // The squares and a 2 cm border, with their names on it.
    board: { appearance: { shape: "board", size: [SIZE * CELL + 4, SIZE * CELL + 4], thickness: 1, image: "board" }, fixed: true },
    // A block: a tile with four sides would stand on its corner.
    ...perSeat("square", (s): Prototype => ({
      appearance: { shape: "board", size: [3.8, 3.8], thickness: 1.5, image: `${s}-square`, color: COLOR[s] },
      physics: false,
    })),
    ...perSeat("round", (s): Prototype => ({
      appearance: { shape: "token", diameter: 4.1, height: 1.5, image: `${s}-round`, color: COLOR[s] },
      physics: false,
    })),
    ...perSeat("wall", (s): Prototype => ({
      appearance: { shape: "board", size: [5.6, 2.4], thickness: 0.7, image: `${s}-wall`, color: COLOR[s], upright: true },
      // Having moved, you click where you want it.
      ready: true,
      physics: false,
    })),
  },
  zones: {
    // Before the walls' grids, which lie over it: a loose drop means a square.
    board: { kind: "grid", at: [0, 0], cols: SIZE, rows: SIZE, cell: CELL },
    /** Walls between rows: (col, row) is between rows `row` and `row + 1`. */
    "walls-across": { kind: "grid", at: [0, 0], cols: SIZE, rows: SIZE - 1, cell: CELL },
    /**
     * Walls between columns: the same, turned a quarter, and the walls in it with
     * it. (col, row) is between the board's columns `row` and `row + 1`, on its row
     * `SIZE - 1 - col`.
     */
    "walls-along": { kind: "grid", at: [0, 0], cols: SIZE, rows: SIZE - 1, cell: CELL, rotation: 90 },
    /** Pieces to place; then, for whoever has moved, the wall to build. */
    ...perSeat("tray", tray),
  },
  objects: [{ proto: "board", at: { free: [0, 0, 0] } }],
  options: {
    turnTime: { label: "Seconds a turn", choices: [60, 90, 120, "none"], default: 90 },
    level: { label: "How well the computer plays", choices: ["easy", "medium", "hard"], default: "medium" },
  },
});

type N = NamesOf<typeof manifest>;
type Table = SeenTable<N>;
type Ctx = HandleCtx<State, N>;

/** A `Cell`, as the state holds it: plain data, which an interface doesn't count as. */
type Square = { col: number; row: number };

export type State = {
  /** The seats playing, whoever goes first at the front. */
  order: Seat[];
  /** Those who have resigned. */
  resigned: Seat[];
  turn: Seat;
  /**
   * What `turn` is to do. "choose": a ○ moved to where either of two walls could
   * have been in its way, and its player says which to break.
   */
  phase: "place" | "move" | "choose" | "build";
  /** Who places a piece after this one, in turn. */
  toPlace: Seat[];
  /** Where the piece that has just moved is. */
  moved: Square | null;
  /** The walls to choose between. */
  choices: Wall[];
  /** The walls each seat may still break. */
  breaks: Partial<Record<Seat, number>>;
  /** This move is to break a wall. */
  breaking: boolean;
  /** When the time for this turn runs out, by `ctx.now`; null if it doesn't. */
  deadline: number | null;
};

// ---------------------------------------------------------------- squares and walls

type Kind = "square" | "round";
/** A place for a wall. */
type Wall = { zone: "walls-across" | "walls-along"; cell: Square };

const SIGN: Record<Kind, string> = { square: "□", round: "○" };
const key = (c: Cell) => `${c.col},${c.row}`;
const wallKey = (w: DeepReadonly<Wall>) => `${w.zone}:${key(w.cell)}`;

/** A square's name: columns from A, rows from 1 at the top, as on the board. */
const squareName = (c: Cell) => `${String.fromCharCode(65 + c.col)}${SIZE - c.row}`;

const STEPS = [[1, 0], [0, 1], [-1, 0], [0, -1]] as const;

const onBoard = (c: Cell) => c.col >= 0 && c.row >= 0 && c.col < SIZE && c.row < SIZE;
const step = (c: Cell, [dc, dr]: readonly [number, number]): Cell => ({ col: c.col + dc, row: c.row + dr });

/** Where the wall between two neighbouring squares goes. */
function wallBetween(a: Cell, b: Cell): Wall {
  return a.col === b.col
    ? { zone: "walls-across", cell: { col: a.col, row: Math.min(a.row, b.row) } }
    : { zone: "walls-along", cell: { col: SIZE - 1 - a.row, row: Math.min(a.col, b.col) } };
}

/** The two squares a wall is between. */
function sidesOf({ zone, cell }: DeepReadonly<Wall>): [Cell, Cell] {
  if (zone === "walls-across") return [cell, step(cell, [0, 1])];
  const a = { col: cell.row, row: SIZE - 1 - cell.col };
  return [a, step(a, [1, 0])];
}

/** The squares a wall is between, as players are told. */
const squaresBeside = (w: DeepReadonly<Wall>) => sidesOf(w).map(squareName).join(" and ");

/** What's on the board, by square and by wall. */
interface Position {
  readonly pieces: ReadonlyMap<string, { readonly owner: Seat; readonly kind: Kind; readonly at: Cell }>;
  readonly walls: ReadonlySet<string>;
}

const kindOf = (proto: string) => proto.slice(proto.indexOf("-") + 1) as Kind | "wall";

function positionOf(table: Table): Position {
  const pieces = new Map<string, { owner: Seat; kind: Kind; at: Cell }>();
  for (const o of table.objects({ zone: "board" })) {
    const at = table.grid("board").cellOf(o.location)!;
    pieces.set(key(at), { owner: o.owner!, kind: kindOf(o.proto!) as Kind, at });
  }
  const walls = new Set<string>();
  for (const zone of ["walls-across", "walls-along"] as const) {
    for (const o of table.objects({ zone })) walls.add(wallKey({ zone, cell: table.grid(zone).cellOf(o.location)! }));
  }
  return { pieces, walls };
}

/** Places for a wall around a square that have none. */
const freeSides = (p: Position, at: Cell): Wall[] =>
  STEPS.map((s) => step(at, s))
    .filter(onBoard)
    .map((next) => wallBetween(at, next))
    .filter((w) => !p.walls.has(wallKey(w)));

interface Move {
  readonly from: Cell;
  readonly to: Cell;
  /** The wall it goes through. */
  readonly breaks: Wall | null;
}

/** The moves of the piece at `from`: those through no wall, or those through exactly one. */
function movesFrom(p: Position, from: Cell, breaking: boolean): Move[] {
  const { kind } = p.pieces.get(key(from))!;
  const out = new Map<string, Move>();
  const walk = (at: Cell, by: readonly [number, number], through: Wall | null, first: boolean) => {
    const to = step(at, by);
    if (!onBoard(to) || p.pieces.has(key(to))) return;
    const side = wallBetween(at, to);
    if (p.walls.has(wallKey(side))) {
      if (!breaking || through) return;
      through = side;
    }
    if (!breaking || through) out.set(`${key(to)} ${through ? wallKey(through) : ""}`, { from, to, breaks: through });
    if (!first) return;
    const [dc, dr] = by;
    if (kind === "square") walk(to, by, through, false);
    else for (const turned of [[dr, dc], [-dr, -dc]] as const) walk(to, turned, through, false);
  };
  for (const by of STEPS) walk(from, by, null, true);
  return [...out.values()];
}

const movesOf = (p: Position, seat: Seat, breaking: boolean): Move[] =>
  [...p.pieces.values()].filter((o) => o.owner === seat).flatMap((o) => movesFrom(p, o.at, breaking));

interface Area {
  readonly size: number;
  /** Whose pieces are in it. */
  readonly owners: readonly Seat[];
  /** Where they are. */
  readonly pieces: readonly Cell[];
}

/** The board as the walls divide it. Pieces don't: they may move on. */
function areasOf(p: Position): Area[] {
  const seen = new Set<string>();
  const out: Area[] = [];
  for (let col = 0; col < SIZE; col++) {
    for (let row = 0; row < SIZE; row++) {
      if (seen.has(key({ col, row }))) continue;
      seen.add(key({ col, row }));
      const squares: Cell[] = [{ col, row }];
      const owners = new Set<Seat>();
      const pieces: Cell[] = [];
      // Grows as it goes.
      for (const at of squares) {
        const piece = p.pieces.get(key(at));
        if (piece) {
          owners.add(piece.owner);
          pieces.push(at);
        }
        for (const s of STEPS) {
          const next = step(at, s);
          if (!onBoard(next) || seen.has(key(next)) || p.walls.has(wallKey(wallBetween(at, next)))) continue;
          seen.add(key(next));
          squares.push(next);
        }
      }
      out.push({ size: squares.length, owners: [...owners], pieces });
    }
  }
  return out;
}

/** What a seat has closed off: its squares in all, and its largest single area. */
function landOf(areas: readonly Area[], seat: Seat): { total: number; largest: number } {
  const sizes = areas.filter((a) => a.owners.length === 1 && a.owners[0] === seat).map((a) => a.size);
  return { total: sizes.reduce((a, b) => a + b, 0), largest: Math.max(0, ...sizes) };
}

// ---------------------------------------------------------------- turns

const trayOf = (seat: Seat) => `${seat}-tray` as const;
const inTray = (o: SeenObject<N>, seat: Seat) => "zone" in o.location && o.location.zone === trayOf(seat);

const emptySquares = (table: Table): Cell[] => table.grid("board").cells().filter((c) => !table.grid("board").top(c));

/** Starts the time `turn` has: to place a piece, or to move and build. */
function startClock(ctx: Ctx) {
  const { state, options, now } = ctx;
  const seconds = options.turnTime;
  state.deadline = seconds === "none" ? null : now + seconds * 1000;
  // A second at a time, so that everyone sees it run down.
  ctx.timer("tick", state.deadline === null ? null : 1000);
}

function stopClock(ctx: Ctx) {
  ctx.state.deadline = null;
  ctx.timer("tick", null);
}

/** A piece has been placed: on to the next, or to the first move. */
function placed(ctx: Ctx) {
  const { state } = ctx;
  const next = state.toPlace.shift();
  if (next === undefined) return begin(ctx, state.order);
  state.turn = next;
  ctx.setActive([next]);
  startClock(ctx);
}

/** The turn of the first of `seats` that can move. If none can, the game is over. */
function begin(ctx: Ctx, seats: readonly Seat[]) {
  const { table, state } = ctx;
  const position = positionOf(table);
  const passed: Seat[] = [];
  for (const seat of seats) {
    const free = movesOf(position, seat, false).length > 0;
    if (free || (state.breaks[seat]! > 0 && movesOf(position, seat, true).length > 0)) {
      for (const s of passed) ctx.log(`${NAME[s]} can't move, and is passed over`);
      state.turn = seat;
      state.phase = "move";
      // Walled in, with a wall left to break: it has to be now.
      state.breaking = !free;
      ctx.setActive([seat]);
      startClock(ctx);
      return;
    }
    passed.push(seat);
  }
  finish(ctx, "Nobody can move.");
}

/** `turn` has moved, through `breaks` if it isn't null, and has a wall to build in the time left. */
function moved(ctx: Ctx, breaks: DeepReadonly<Wall> | null) {
  const { table, state } = ctx;
  const seat = state.turn;
  if (breaks) {
    table.remove(table.grid(breaks.zone).top(breaks.cell)!.id);
    state.breaks[seat]! -= 1;
    const [a, b] = sidesOf(breaks);
    ctx.log(`${NAME[seat]} breaks the wall between ${squareName(a)} and ${squareName(b)}`);
  }
  state.breaking = false;
  state.choices = [];
  state.phase = "build";
  table.spawn(`${seat}-wall`, { zone: trayOf(seat) }, { owner: seat });
}

/** Why the game is over, if it is. */
function whyOver({ table, state }: Ctx): string | null {
  const position = positionOf(table);
  const shared = areasOf(position).filter((a) => a.owners.length > 1);
  if (!shared.length) return "Everyone is walled off.";
  // Pieces keep to their area, so if none in it can move, none ever will, and
  // nobody can build there: only breaking a wall could change that.
  const stuck = shared.every((a) => a.pieces.every((at) => !movesFrom(position, at, false).length));
  return stuck && state.order.every((s) => !state.breaks[s]) ? "Everyone is walled off or stuck." : null;
}

/** The seats in turn, from the one after `seat` round to `seat` itself. */
function after(order: readonly Seat[], seat: Seat): Seat[] {
  const at = order.indexOf(seat) + 1;
  return [...order.slice(at), ...order.slice(0, at)];
}

/** `turn`'s wall is up: the end, or the next player's turn. */
function built(ctx: Ctx) {
  const { state } = ctx;
  state.moved = null;
  const over = whyOver(ctx);
  if (over) return finish(ctx, over);
  begin(ctx, after(state.order, state.turn));
}

/** `seat` gives up: the last one left wins, or the others play on without them. */
function resign(ctx: Ctx, seat: Seat) {
  const { table, state } = ctx;
  const next = after(state.order, seat).filter((s) => s !== seat);
  state.order = state.order.filter((s) => s !== seat);
  state.resigned.push(seat);
  if (next.length === 1) {
    stopClock(ctx);
    return ctx.end({ winners: next, reason: `${NAME[seat]} resigned.`, points: { [next[0]!]: 1 } });
  }
  ctx.log(`${NAME[seat]} resigns`);
  // Their pieces go, and a wall they had yet to build; those they built stay.
  for (const zone of ["board", trayOf(seat)] as const) {
    for (const o of table.objects({ zone })) if (o.owner === seat) table.remove(o.id);
  }
  if (state.phase === "place") {
    state.toPlace = state.toPlace.filter((s) => s !== seat);
    if (state.turn === seat) placed(ctx);
    return;
  }
  const theirs = state.turn === seat;
  // In the middle of someone else's turn: they still have their wall to build.
  if (!theirs && state.phase !== "move") return;
  const over = whyOver(ctx);
  if (over) return finish(ctx, over);
  if (!theirs) return;
  state.moved = null;
  state.choices = [];
  begin(ctx, next);
}

function finish(ctx: Ctx, why: string) {
  stopClock(ctx);
  const areas = areasOf(positionOf(ctx.table));
  const land = ctx.state.order.map((seat) => ({ seat, ...landOf(areas, seat) })).sort((a, b) => b.total - a.total || b.largest - a.largest);
  const best = land[0]!;
  const tally = land.map((l) => `${NAME[l.seat]} ${l.total}`).join(", ");
  if (best.total === 0) return ctx.end({ winners: [], reason: `${why} Nobody has any land.` });
  const winners = land.filter((l) => l.total === best.total && l.largest === best.largest).map((l) => l.seat);
  const byLargest = land[winners.length]?.total === best.total;
  ctx.end({
    winners,
    reason: `${why} ${tally}.${byLargest ? ` The largest single area, of ${best.largest}, decides it.` : ""}`,
    points: Object.fromEntries(winners.map((s) => [s, 1])),
  });
}

/** Time's up: does at random what `turn` was to do, and builds a wall if that was a move. */
function playForThem(ctx: Ctx) {
  const { table, state, random } = ctx;
  const seat = state.turn;
  ctx.log(`${NAME[seat]} ran out of time`);
  if (state.phase === "place") {
    const piece = random.pick(table.pile(trayOf(seat)).objects);
    const cell = random.pick(emptySquares(table));
    table.move(piece.id, { zone: "board", cell });
    ctx.log(`${NAME[seat]} places ${SIGN[kindOf(piece.proto) as Kind]} on ${squareName(cell)}`);
    return placed(ctx);
  }
  if (state.phase === "move") {
    const position = positionOf(table);
    // Without breaking a wall, whatever they were about to do, if there's a way.
    const free = movesOf(position, seat, false);
    const move = random.pick(free.length ? free : movesOf(position, seat, true));
    const piece = table.grid("board").top(move.from)!;
    table.move(piece.id, { zone: "board", cell: move.to });
    state.moved = move.to;
    ctx.log(`${NAME[seat]} moves ${SIGN[kindOf(piece.proto) as Kind]} to ${squareName(move.to)}`);
    moved(ctx, move.breaks);
  } else if (state.phase === "choose") {
    moved(ctx, random.pick(state.choices));
  }
  const wall = table.pile(trayOf(seat)).objects[0]!;
  const side = random.pick(freeSides(positionOf(table), state.moved!));
  table.move(wall.id, side);
  ctx.log(`${NAME[seat]} builds a wall between ${squaresBeside(side)}`);
  built(ctx);
}

// ---------------------------------------------------------------- the computer

// As think.ts numbers them.
const squareOf = (c: Cell) => c.col + c.row * WIDE;
const cellOf = (square: number): Cell => ({ col: square % WIDE, row: Math.floor(square / WIDE) });
const wallNumber = (w: DeepReadonly<Wall>) => {
  const [a, b] = sidesOf(w);
  return 2 * squareOf(a) + (a.row === b.row ? 0 : 1);
};
const wallOf = (n: number): Wall => {
  const a = cellOf(n >> 1);
  return wallBetween(a, step(a, n & 1 ? [0, 1] : [1, 0]));
};

/** The board as the computer sees it: a player is their place in `order`. */
function seenBy(table: Table, state: DeepReadonly<State>): Seen {
  const board = table.grid("board");
  return {
    pieces: table.objects({ zone: "board" }).map((o) => ({
      owner: state.order.indexOf(o.owner!),
      round: kindOf(o.proto!) === "round",
      at: squareOf(board.cellOf(o.location)!),
    })),
    walls: (["walls-across", "walls-along"] as const).flatMap((zone) =>
      table.objects({ zone }).map((o) => wallNumber({ zone, cell: table.grid(zone).cellOf(o.location)! })),
    ),
    breaks: state.order.map((s) => state.breaks[s]!),
  };
}

// ---------------------------------------------------------------- the game

export default defineGame(manifest, {
  setup({ table, seats, random, setActive }): State {
    const first = random.int(0, seats.length - 1);
    const order = [...seats.slice(first), ...seats.slice(0, first)];
    const duel = seats.length < 3;
    /** Where two players' ○ start: B2 and F6, and F2 and B6. */
    const fixed: Cell[][] = [
      [{ col: 1, row: 5 }, { col: 5, row: 1 }],
      [{ col: 5, row: 5 }, { col: 1, row: 1 }],
    ];
    order.forEach((seat, i) => {
      for (const kind of duel ? (["square", "square"] as const) : (["square", "round"] as const)) {
        table.spawn(`${seat}-${kind}`, { zone: trayOf(seat) }, { owner: seat });
      }
      if (duel) for (const cell of fixed[i]!) table.spawn(`${seat}-round`, { zone: "board", cell }, { owner: seat });
    });
    setActive([order[0]!]);
    return {
      order,
      resigned: [],
      turn: order[0]!,
      phase: "place",
      toPlace: [...order.slice(1), ...order.toReversed()],
      moved: null,
      choices: [],
      breaks: Object.fromEntries(order.map((s) => [s, duel ? 0 : 1])),
      breaking: false,
      deadline: null,
    };
  },

  handle(intent, ctx) {
    const { table, state } = ctx;
    if (intent.kind === "timeout") {
      if (state.deadline === null) return;
      if (ctx.now >= state.deadline) playForThem(ctx);
      else ctx.timer("tick", Math.min(1000, state.deadline - ctx.now));
      return;
    }
    // At any time, in anyone's turn.
    if (intent.kind === "button" && intent.button === "resign") return resign(ctx, intent.seat);
    const seat = state.turn;
    if (intent.seat !== seat) return ctx.reject("It isn't your turn.");

    if (intent.kind === "button") {
      if (intent.button === "break") state.breaking = !state.breaking;
      else moved(ctx, state.choices.find((w) => `break:${wallKey(w)}` === intent.button)!);
      return;
    }
    if (intent.kind !== "move") return ctx.reject("Move your pieces, and build walls.");
    const object = table.object(intent.object)!;
    if (object.owner !== seat) return ctx.reject("That isn't yours.");
    const kind = kindOf(object.proto);
    const board = table.grid("board");
    const from = board.cellOf(intent.from);
    const to = board.cellOf(intent.to);

    if (state.phase === "choose") return ctx.reject("First choose which wall to break.");

    if (state.phase === "build") {
      if (kind !== "wall") return ctx.reject("You have moved: now build a wall.");
      if (!inTray(object, seat)) return ctx.reject("A wall stays where it was built.");
      const target = intent.to;
      const free = freeSides(positionOf(table), state.moved!);
      if (!("cell" in target) || !free.some((w) => w.zone === target.zone && sameCell(w.cell, target.cell))) {
        return ctx.reject("Build on a free side of the piece you moved.");
      }
      ctx.perform();
      ctx.log(`${NAME[seat]} builds a wall between ${squaresBeside(target as Wall)}`);
      return built(ctx);
    }

    if (kind === "wall") return ctx.reject("A wall stays where it was built.");
    if (state.phase === "place") {
      if (from) return ctx.reject("First everyone places their pieces.");
      if (!to || board.top(to)) return ctx.reject("Place it on an empty square.");
      ctx.perform();
      ctx.log(`${NAME[seat]} places ${SIGN[kind]} on ${squareName(to)}`);
      return placed(ctx);
    }

    const moves = to ? movesFrom(positionOf(table), from!, state.breaking).filter((m) => sameCell(m.to, to)) : [];
    if (!to || !moves.length) {
      if (state.breaking) return ctx.reject("This move has to go through exactly one wall.");
      return ctx.reject(
        kind === "square"
          ? "□ moves one or two squares in a straight line, with nothing in its way."
          : "○ moves one square, and one more at a right angle if you like, with nothing in its way.",
      );
    }
    ctx.perform();
    ctx.log(`${NAME[seat]} moves ${SIGN[kind]} to ${squareName(to)}`);
    state.moved = to;
    if (moves.length > 1) {
      // Round either corner, through one wall or another. The time goes on.
      state.phase = "choose";
      state.choices = moves.map((m) => m.breaks!);
      return;
    }
    moved(ctx, moves[0]!.breaks);
  },

  hints(seat, object, { table, state, result }) {
    const o = table.object(object);
    if (result || seat !== state.turn || !o || o.owner !== seat) return [];
    const at = table.grid("board").cellOf(o.location);
    const squares = (cells: readonly Cell[]) => cells.map((cell) => ({ zone: "board" as const, cell }));
    switch (state.phase) {
      case "place":
        return inTray(o, seat) ? squares(emptySquares(table)) : [];
      case "move": {
        if (!at) return [];
        const to = new Map(movesFrom(positionOf(table), at, state.breaking).map((m) => [key(m.to), m.to]));
        return squares([...to.values()]);
      }
      case "choose":
        return [];
      case "build":
        return inTray(o, seat) ? freeSides(positionOf(table), state.moved!) : [];
    }
  },

  bot(seat, { table, state, options, random }) {
    const seen = seenBy(table, state);
    const me = state.order.indexOf(seat);
    if (state.phase === "place") {
      const cell = cellOf(place(seen, me, options.level, random));
      return { kind: "move", object: table.pile(trayOf(seat)).objects[0]!.id, to: { zone: "board", cell } };
    }
    const done = { moved: state.moved && squareOf(state.moved), breaking: state.breaking, choices: state.choices.map(wallNumber) };
    const turn = choose(seen, me, done, options.level, random);
    if (state.phase === "build") return { kind: "move", object: table.pile(trayOf(seat)).objects[0]!.id, to: wallOf(turn!.wall) };
    if (state.phase === "choose") return { kind: "button", button: `break:${wallKey(wallOf(turn!.breaks!))}` };
    // Through a wall or not: the button says which, before the move.
    if (!turn || (turn.breaks !== null) !== state.breaking) return { kind: "button", button: "break" };
    return { kind: "move", object: table.grid("board").top(cellOf(turn.from))!.id, to: { zone: "board", cell: cellOf(turn.to) } };
  },

  status(seat, { state, result, now }) {
    if (result) return result.winners.length ? `${result.winners.map((s) => NAME[s]).join(" and ")} ${result.winners.length > 1 ? "win" : "wins"}` : "Draw";
    const left = state.deadline === null ? "" : ` · ${Math.max(0, Math.ceil((state.deadline - now) / 1000))} s`;
    if (seat !== state.turn) {
      const doing = { place: "to place a piece", move: "to move", choose: "to break a wall", build: "to build a wall" };
      return `${NAME[state.turn]} ${doing[state.phase]}${left}`;
    }
    const todo = {
      place: "Place a piece",
      move: state.breaking ? "Move through a wall" : "Move a piece",
      choose: "Choose a wall to break",
      build: "Build a wall beside it",
    };
    return `${todo[state.phase]}${left}`;
  },

  ui(seat, { table, state, result }) {
    const panels: Panel[] = [];
    const three = state.order.length + state.resigned.length > 2;
    const position = positionOf(table);
    const areas = areasOf(position);
    if (!result && seat !== null && state.order.includes(seat)) {
      panels.push({ id: "resign", place: "top", body: [button("resign", "Resign", { confirm: "Yes, resign", icon: "flag" })] });
    }
    panels.push({
      id: "land",
      title: "Land",
      place: "left",
      body: [
        {
          kind: "table",
          head: three ? ["", "Squares", "Wallbreak"] : ["", "Squares"],
          // While pieces are still going down, the whole board would be the first one's.
          rows: state.order.map((s) => [NAME[s], state.phase === "place" ? 0 : landOf(areas, s).total, ...(three ? [state.breaks[s] ? "ready" : "used"] : [])]),
        },
        ...state.resigned.map((s) => text(`${NAME[s]} resigned.`, "muted")),
      ],
    });

    if (!result && seat !== null && seat === state.turn) {
      const actions: UiNode[] = [];
      if (state.phase === "choose") {
        actions.push(text("Which wall do you break?", "strong"));
        for (const w of state.choices) actions.push(button(`break:${wallKey(w)}`, `Between ${squaresBeside(w)}`));
      } else if (state.phase === "move" && state.breaks[seat]) {
        if (!movesOf(position, seat, false).length) actions.push(text("You're walled in: move through a wall to break it."));
        else if (state.breaking) actions.push(text("Move through any one wall."), button("break", "Don't break a wall"));
        else actions.push(button("break", "Break a wall", { disabled: !movesOf(position, seat, true).length }));
      }
      if (actions.length) panels.push({ id: "actions", place: "bottom", body: actions });
    }

    panels.push({
      id: "rules",
      title: "How to play",
      place: "right",
      body: [
        text("Move a piece, then click a side of it to build a wall."),
        text("□ goes 1–2 squares straight. ○ goes 1, then 1 more round a corner if you like."),
        ...(three ? [text("Once a game, break a wall by moving through it.")] : []),
        text("Once everyone is walled off, the most land wins. Shared land is nobody's."),
        text(manifest.about, "muted"),
      ],
    });
    return panels;
  },
});

/** For tests. */
export const internals = { wallBetween, sidesOf, areasOf, landOf };
