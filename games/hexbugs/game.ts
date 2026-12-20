// Hexbugs: plays like Hive, a game by John Yianni. Rules of play aren't anyone's
// to own, but a game's name, art and rulebook are, so this pack's are its own.
//
// Rules: each player has eleven bugs, all off the table to begin with. On a turn you
// either bring a bug in or move one of yours that's already in. Together the bugs
// make one hive, which must never come apart, not even while a bug is moving.
//
// - Bringing a bug in: the first goes in the middle and the second next to it.
//   After that, a new bug must touch at least one of your own and none of your
//   opponent's (counting only the top of each stack).
// - Your queen must be in by your fourth turn, and none of your bugs can move until
//   she is.
// - Bugs slide from cell to cell around the hive, keeping in touch with it. A bug
//   can't squeeze between two bugs to get somewhere.
//     queen        one cell
//     beetle       one cell, and may climb onto the hive; a bug under it can't move,
//                  and the stack counts as the beetle's colour
//     spider       exactly three cells, never back over its own path
//     grasshopper  jumps in a straight line over the bugs next to it, to the first
//                  gap; the only bug that doesn't slide
//     ant          any number of cells
// - A queen with all six cells around her filled is surrounded, and her side loses.
//   Both at once is a draw.
// - A player who can do nothing passes. If neither can, it's a draw.
//
// The hive can go anywhere, but the table is finite: when it nears an edge, the
// whole hive is moved back toward the middle. Nothing about the game changes.

import {
  defineGame,
  defineManifest,
  sameCell,
  text,
  type Cell,
  type DeepReadonly,
  type NamesOf,
  type ObjectId,
  type SeenObject,
  type SeenTable,
  type Table as FullTable,
} from "../../sdk/src/index.ts";

const COLS = 15;
const ROWS = 13;
/** Between the centres of neighbouring cells, in cm. */
const CELL = 4.2;
const MIDDLE: Cell = { col: 7, row: 6 };

const IVORY = "#ece3cf";
const EBONY = "#2a2825";

/** A hexagonal tile with a bug drawn on it. */
const tile = <const I extends string>(color: string, image: I) =>
  ({
    appearance: {
      shape: "token",
      // Corner to corner, a little under a cell, so tiles side by side don't touch.
      diameter: Math.round(((CELL * 0.95 * 2) / Math.sqrt(3)) * 100) / 100,
      height: 1.1,
      sides: 6,
      color,
      image,
    },
    physics: false,
  }) as const;

const image = (path: string) => ({ kind: "image", path }) as const;

const manifest = defineManifest({
  id: "org.tabletop.hexbugs",
  name: "Hexbugs",
  about: "Plays like Hive, a game by John Yianni.",
  version: "0.1.0",
  sdk: 0,
  seats: [
    { id: "white", name: "White", color: "#eee", side: 0 },
    { id: "black", name: "Black", color: "#222", side: 180 },
  ],
  assets: {
    cover: image("cover.svg"),
    "white-queen": image("white-queen.svg"),
    "white-beetle": image("white-beetle.svg"),
    "white-spider": image("white-spider.svg"),
    "white-grasshopper": image("white-grasshopper.svg"),
    "white-ant": image("white-ant.svg"),
    "black-queen": image("black-queen.svg"),
    "black-beetle": image("black-beetle.svg"),
    "black-spider": image("black-spider.svg"),
    "black-grasshopper": image("black-grasshopper.svg"),
    "black-ant": image("black-ant.svg"),
  },
  prototypes: {
    "white-queen": tile(IVORY, "white-queen"),
    "white-beetle": tile(IVORY, "white-beetle"),
    "white-spider": tile(IVORY, "white-spider"),
    "white-grasshopper": tile(IVORY, "white-grasshopper"),
    "white-ant": tile(IVORY, "white-ant"),
    "black-queen": tile(EBONY, "black-queen"),
    "black-beetle": tile(EBONY, "black-beetle"),
    "black-spider": tile(EBONY, "black-spider"),
    "black-grasshopper": tile(EBONY, "black-grasshopper"),
    "black-ant": tile(EBONY, "black-ant"),
  },
  zones: {
    // Room for a hive 13 wide; it's moved back to the middle as it grows.
    // The queen, two beetles and two more beetles on top make five.
    board: { kind: "grid", shape: "hex", at: [0, 0], cols: COLS, rows: ROWS, cell: CELL, capacity: 5 },
    "white-bugs": { kind: "area", at: [0, 33], size: [44, 12] },
    "black-bugs": { kind: "area", at: [0, -33], size: [44, 12], rotation: 180 },
  },
});

type N = NamesOf<typeof manifest>;
type Seat = N["seat"];
type Table = SeenTable<N>;

type State = {
  turn: Seat;
  /** Turns each seat has had, passes included: the queen is due by the fourth. */
  turns: Record<Seat, number>;
};

const BUGS = ["queen", "beetle", "spider", "grasshopper", "ant"] as const;
type Bug = (typeof BUGS)[number];
const COUNT: Record<Bug, number> = { queen: 1, beetle: 2, spider: 2, grasshopper: 3, ant: 3 };

const NAME: Record<Seat, string> = { white: "White", black: "Black" };
const A: Record<Bug, string> = { queen: "their queen", beetle: "a beetle", spider: "a spider", grasshopper: "a grasshopper", ant: "an ant" };

/** What each bug does, as players are told. */
const MOVES: Record<Bug, string> = {
  queen: "Moves one cell.",
  beetle: "Moves one cell, and may climb onto the hive. A bug under it is stuck.",
  spider: "Moves exactly three cells around the hive, never back the way it came.",
  grasshopper: "Jumps in a straight line over the bugs beside it, to the first gap.",
  ant: "Moves any number of cells around the hive.",
};

const other = (seat: Seat): Seat => (seat === "white" ? "black" : "white");
const bugOf = (proto: string): Bug => proto.slice(proto.indexOf("-") + 1) as Bug;
const reserve = (seat: Seat) => `${seat}-bugs` as const;

// ---------------------------------------------------------------- the hive
//
// Worked out in axial coordinates (q, r), where the six neighbours are the same
// steps from every cell. The board's cells are offset rows: odd rows sit half a
// cell toward higher columns (see `hexNeighbours` in the SDK).

type Hex = readonly [q: number, r: number];

/** Around a cell, in order, so that DIRS[i - 1] and DIRS[i + 1] flank DIRS[i]. */
const DIRS: readonly Hex[] = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];

const toHex = (c: Cell): Hex => [c.col - (c.row - (c.row & 1)) / 2, c.row];
const toCell = ([q, r]: Hex): Cell => ({ col: q + (r - (r & 1)) / 2, row: r });
const key = ([q, r]: Hex) => `${q},${r}`;
const parse = (k: string): Hex => k.split(",").map(Number) as unknown as Hex;
const add = (a: Hex, b: Hex): Hex => [a[0] + b[0], a[1] + b[1]];

interface Tile {
  readonly id: ObjectId;
  readonly owner: Seat;
  readonly bug: Bug;
}

/** Every occupied cell's stack, bottom first. */
type Stacks = ReadonlyMap<string, readonly Tile[]>;

function stacksOf(table: Table): Stacks {
  const board = table.grid("board");
  const out = new Map<string, Tile[]>();
  for (const o of table.objects({ zone: "board" })) {
    const cell = board.cellOf(o.location)!;
    const k = key(toHex(cell));
    if (out.has(k)) continue;
    out.set(k, board.at(cell).map((t) => ({ id: t.id, owner: t.owner!, bug: bugOf(t.proto!) })));
  }
  return out;
}

const height = (s: Stacks, h: Hex) => s.get(key(h))?.length ?? 0;
const topOf = (s: Stacks, h: Hex) => s.get(key(h))?.at(-1);

/** The hive with the top bug at `h` picked up. */
function lift(s: Stacks, h: Hex): Stacks {
  const out = new Map(s);
  const stack = s.get(key(h))!;
  if (stack.length > 1) out.set(key(h), stack.slice(0, -1));
  else out.delete(key(h));
  return out;
}

/** Whether every bug is joined to every other. */
function connected(s: Stacks): boolean {
  const first = s.keys().next();
  if (first.done) return true;
  const seen = new Set([first.value]);
  const todo = [parse(first.value)];
  while (todo.length) {
    const h = todo.pop()!;
    for (const d of DIRS) {
      const k = key(add(h, d));
      if (s.has(k) && !seen.has(k)) {
        seen.add(k);
        todo.push(parse(k));
      }
    }
  }
  return seen.size === s.size;
}

/**
 * One slide along the ground from `h`, on a hive the moving bug has left. To
 * slide past a cell's edge, exactly one of the two cells flanking that edge must
 * be filled: both, and the gap is too narrow; neither, and the bug would leave the
 * hive on its way.
 */
function slides(s: Stacks, h: Hex): Hex[] {
  const out: Hex[] = [];
  for (let i = 0; i < 6; i++) {
    const to = add(h, DIRS[i]!);
    if (height(s, to)) continue;
    const left = height(s, add(h, DIRS[(i + 5) % 6]!)) > 0;
    const right = height(s, add(h, DIRS[(i + 1) % 6]!)) > 0;
    if (left !== right) out.push(to);
  }
  return out;
}

/** Where the top bug at `from` can go, as far as the hive is concerned. */
function movesFrom(s: Stacks, from: Hex): Hex[] {
  const bug = topOf(s, from)!.bug;
  const rest = lift(s, from);
  // One hive: picking up a bug from the ground mustn't split the rest.
  if (height(s, from) === 1 && !connected(rest)) return [];
  switch (bug) {
    case "queen":
      return slides(rest, from);
    case "ant": {
      const seen = new Map([[key(from), from]]);
      const todo = [from];
      while (todo.length) {
        for (const next of slides(rest, todo.pop()!)) {
          if (seen.has(key(next))) continue;
          seen.set(key(next), next);
          todo.push(next);
        }
      }
      seen.delete(key(from));
      return [...seen.values()];
    }
    case "spider": {
      const ends = new Map<string, Hex>();
      const path = new Set([key(from)]);
      const walk = (h: Hex, steps: number) => {
        if (steps === 3) {
          ends.set(key(h), h);
          return;
        }
        for (const next of slides(rest, h)) {
          if (path.has(key(next))) continue;
          path.add(key(next));
          walk(next, steps + 1);
          path.delete(key(next));
        }
      };
      walk(from, 0);
      return [...ends.values()];
    }
    case "grasshopper": {
      const out: Hex[] = [];
      for (const d of DIRS) {
        let h = add(from, d);
        if (!height(rest, h)) continue;
        while (height(rest, h)) h = add(h, d);
        out.push(h);
      }
      return out;
    }
    case "beetle": {
      const out: Hex[] = [];
      const below = height(rest, from);
      for (let i = 0; i < 6; i++) {
        const to = add(from, DIRS[i]!);
        const there = height(rest, to);
        const left = height(rest, add(from, DIRS[(i + 5) % 6]!));
        const right = height(rest, add(from, DIRS[(i + 1) % 6]!));
        if (below === 0 && there === 0) {
          if (left > 0 !== right > 0) out.push(to);
        } else if (Math.min(left, right) <= Math.max(below, there)) {
          // Up on the hive, a gap is too narrow only between two stacks taller
          // than both where it starts and where it lands.
          out.push(to);
        }
      }
      return out;
    }
  }
}

/** Empty cells where `seat` may bring in a bug. */
function placements(s: Stacks, seat: Seat): Hex[] {
  if (s.size === 0) return [toHex(MIDDLE)];
  const mine = [...s.values()].some((stack) => stack.some((t) => t.owner === seat));
  const out = new Map<string, Hex>();
  for (const k of s.keys()) {
    for (const d of DIRS) {
      const h = add(parse(k), d);
      if (height(s, h) || out.has(key(h))) continue;
      // The game's second bug touches the first, whoever's it is.
      const tops = DIRS.map((e) => topOf(s, add(h, e))).filter((t) => t !== undefined);
      if (!mine || tops.every((t) => t.owner === seat)) out.set(key(h), h);
    }
  }
  return [...out.values()];
}

const queenIn = (table: Table, seat: Seat) => table.objects({ proto: `${seat}-queen`, zone: "board" }).length > 0;
/** Bringing in the queen is all this seat may do. */
const queenDue = (table: Table, state: DeepReadonly<State>, seat: Seat) => !queenIn(table, seat) && state.turns[seat] >= 3;

/** The cells a bug of `seat`'s may go to now (whether or not it's their turn). */
function targets(table: Table, state: DeepReadonly<State>, seat: Seat, object: SeenObject<N>): Cell[] {
  if (object.owner !== seat || !object.proto) return [];
  const board = table.grid("board");
  const s = stacksOf(table);
  const at = board.cellOf(object.location);
  let found: Hex[];
  if (!at) {
    if (!("zone" in object.location) || object.location.zone !== reserve(seat)) return [];
    if (queenDue(table, state, seat) && bugOf(object.proto) !== "queen") return [];
    found = placements(s, seat);
  } else {
    const h = toHex(at);
    if (!queenIn(table, seat) || topOf(s, h)?.id !== object.id) return [];
    found = movesFrom(s, h);
  }
  return found.map(toCell).filter((c) => board.usable(c));
}

/** Whether `seat` has anything at all they could do. */
function canAct(table: Table, state: DeepReadonly<State>, seat: Seat): boolean {
  const tried = new Set<string>();
  for (const o of [...table.pile(reserve(seat)).objects, ...table.objects({ owner: seat, zone: "board" })]) {
    // Bugs of a kind waiting to come in can all go to the same places.
    const inReserve = !table.grid("board").cellOf(o.location);
    if (inReserve && tried.has(o.proto!)) continue;
    if (inReserve) tried.add(o.proto!);
    if (targets(table, state, seat, o).length) return true;
  }
  return false;
}

/** Whose queens are surrounded. */
function surrounded(table: Table): Seat[] {
  const s = stacksOf(table);
  const board = table.grid("board");
  const out: Seat[] = [];
  for (const seat of ["white", "black"] as const) {
    const queen = table.objects({ proto: `${seat}-queen`, zone: "board" })[0];
    const at = queen && board.cellOf(queen.location);
    if (at && DIRS.every((d) => height(s, add(toHex(at), d)) > 0)) out.push(seat);
  }
  return out;
}

/** Moves the whole hive back toward the middle, if it has come near an edge. */
function recentre(table: FullTable<N>) {
  const board = table.grid("board");
  const stacks = new Map<string, { cell: Cell; ids: ObjectId[] }>();
  for (const o of table.objects({ zone: "board" })) {
    const cell = board.cellOf(o.location)!;
    stacks.set(`${cell.col},${cell.row}`, { cell, ids: board.at(cell).map((t) => t.id) });
  }
  const cells = [...stacks.values()].map((s) => s.cell);
  if (!cells.length) return;
  const cols = cells.map((c) => c.col);
  const rows = cells.map((c) => c.row);
  const [left, right, near, far] = [Math.min(...cols), Math.max(...cols), Math.min(...rows), Math.max(...rows)];
  const EDGE = 2;
  if (left >= EDGE && right < COLS - EDGE && near >= EDGE && far < ROWS - EDGE) return;
  // Rows move two at a time, so that odd rows stay odd and the shape is kept.
  const dr = Math.round(((ROWS - 1) / 2 - (near + far) / 2) / 2) * 2;
  const dc = Math.round((COLS - 1) / 2 - (left + right) / 2);
  if (!dr && !dc) return;
  // Each stack bottom first, so it arrives in the same order. Capacity only
  // counts once the turn is done, so stacks may pass through each other.
  for (const { cell, ids } of stacks.values()) {
    for (const id of ids) table.move(id, { zone: "board", cell: { col: cell.col + dc, row: cell.row + dr } });
  }
}

/** Why a bug can't go where it was put. */
function why(table: Table, state: DeepReadonly<State>, seat: Seat, object: SeenObject<N>, placing: boolean): string {
  const bug = bugOf(object.proto!);
  const s = stacksOf(table);
  if (placing) {
    if (queenDue(table, state, seat) && bug !== "queen") return "Your queen must come in by your fourth turn.";
    if (s.size === 0) return "The first bug goes in the middle.";
    if (s.size === 1) return "The second bug goes next to the first.";
    return "A new bug must touch your own bugs, and none of your opponent's.";
  }
  if (!queenIn(table, seat)) return "Bring in your queen before moving any bugs.";
  const at = toHex(table.grid("board").cellOf(object.location)!);
  if (topOf(s, at)?.id !== object.id) return "That bug is stuck under a beetle.";
  if (height(s, at) === 1 && !connected(lift(s, at))) return "Moving that bug would split the hive in two.";
  return `Not there. The ${bug}: ${MOVES[bug].toLowerCase()}`;
}

// ---------------------------------------------------------------- the game

export default defineGame(manifest, {
  setup({ table, setActive }): State {
    for (const seat of ["white", "black"] as const) {
      for (const bug of BUGS) {
        for (let i = 0; i < COUNT[bug]; i++) table.spawn(`${seat}-${bug}`, { zone: reserve(seat) }, { owner: seat });
      }
    }
    setActive(["white"]);
    return { turn: "white", turns: { white: 0, black: 0 } };
  },

  handle(intent, ctx) {
    const { table, state } = ctx;
    if (intent.kind !== "move") return ctx.reject("In Hexbugs you move bugs.");
    const seat = state.turn;
    if (intent.seat !== seat) return ctx.reject("It isn't your turn.");
    const object = table.object(intent.object);
    if (!object || object.owner !== seat) return ctx.reject("That isn't one of your bugs.");
    const board = table.grid("board");
    const placing = !board.cellOf(intent.from);
    const to = board.cellOf(intent.to);
    if (!to) return ctx.reject(placing ? "Bring bugs in next to the hive." : "Once in, a bug stays in the hive.");
    if (!targets(table, state, seat, object).some((c) => sameCell(c, to))) {
      return ctx.reject(why(table, state, seat, object, placing));
    }

    ctx.perform();
    const bug = bugOf(object.proto);
    const climbed = board.at(to).length > 1;
    ctx.log(
      placing
        ? `${NAME[seat]} brings in ${A[bug]}`
        : `${NAME[seat]} moves ${A[bug]}${climbed ? " onto the hive" : ""}`,
    );
    state.turns[seat] += 1;
    recentre(table);

    const lost = surrounded(table);
    if (lost.length === 2) {
      ctx.end({ winners: [], reason: "Both queens are surrounded." });
      return;
    }
    if (lost.length === 1) {
      const winner = other(lost[0]!);
      ctx.end({ winners: [winner], reason: `${NAME[lost[0]!]}'s queen is surrounded.`, points: { [winner]: 1 } });
      return;
    }

    let next = other(seat);
    if (!canAct(table, state, next)) {
      if (!canAct(table, state, seat)) {
        ctx.end({ winners: [], reason: "Neither player can move." });
        return;
      }
      ctx.log(`${NAME[next]} can't do anything, and passes`);
      state.turns[next] += 1;
      next = seat;
    }
    state.turn = next;
    ctx.setActive([next]);
  },

  hints(seat, object, { table, state, result }) {
    const o = table.object(object);
    if (result || seat !== state.turn || !o) return [];
    return targets(table, state, seat, o).map((cell) => ({ zone: "board" as const, cell }));
  },

  status(seat, { table, state, result }) {
    if (result) return result.winners.length ? `${NAME[result.winners[0]!]} wins` : "Draw";
    if (seat !== state.turn) return `${NAME[state.turn]} to move`;
    return queenDue(table, state, seat) ? "Bring in your queen" : "Your move";
  },

  ui() {
    return [
      {
        id: "bugs",
        title: "How bugs move",
        place: "right",
        body: [
          { kind: "table", rows: BUGS.map((bug) => [`${bug[0]!.toUpperCase()}${bug.slice(1)} ×${COUNT[bug]}`, MOVES[bug]]) },
          text("Bugs slide around the hive and can't squeeze through gaps; only the grasshopper jumps. The hive must never come apart.", "muted"),
          text("New bugs touch only your own. Your queen must be in by your fourth turn, and nothing moves until she is.", "muted"),
          text("Surround the other queen on all six sides to win.", "strong"),
          text(manifest.about, "muted"),
        ],
      },
    ];
  },
});
