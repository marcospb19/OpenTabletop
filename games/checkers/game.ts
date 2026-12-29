// Checkers (American / English draughts), written against the draft SDK.
//
// Rules: 8×8, play on the dark squares, black moves first. Men move and capture
// diagonally forward; kings both ways. Captures are compulsory, and a capturing
// piece must keep jumping while it can, except that a man crowned by a jump ends
// the turn. A player with no legal move on their turn loses. It's a draw when the
// same position comes up for the third time, or after 40 moves each without a
// capture or a man moved.
//
// The computer can play either side, at three levels: see think.ts.

import {
  cellName,
  defineGame,
  defineManifest,
  sameCell,
  type Cell,
  type DeepReadonly,
  type GridView,
  type NamesOf,
  type ObjectId,
  type SeenObject,
  type SeenTable,
} from "../../sdk/src/index.ts";
import { SIZE, choose, named } from "./think.ts";

const CELL = 5;

/** A crowned piece is two high, with a gold ring. */
const KING = { height: 1.6, ring: "#d8b13a" };

const manifest = defineManifest({
  id: "org.tabletop.checkers",
  name: "Checkers",
  about: "Simple moves, forced jumps, and kings that go both ways!",
  version: "0.1.0",
  sdk: 0,
  seats: [
    { id: "black", name: "Black", color: "#222", side: 0 },
    { id: "red", name: "Red", color: "#c22", side: 180 },
  ],
  assets: {
    cover: { kind: "image", path: "cover.webp" },
    board: { kind: "image", path: "board.svg" },
  },
  prototypes: {
    board: {
      appearance: { shape: "board", size: [SIZE * CELL + 4, SIZE * CELL + 4], thickness: 1.5, image: "board" },
      fixed: true,
    },
    "black-piece": {
      appearance: { shape: "token", diameter: 4, height: 0.8, color: "#222" },
      states: { man: {}, king: KING },
      physics: false,
    },
    "red-piece": {
      appearance: { shape: "token", diameter: 4, height: 0.8, color: "#c22" },
      states: { man: {}, king: KING },
      physics: false,
    },
  },
  zones: {
    board: {
      kind: "grid",
      at: [0, 0],
      cols: SIZE,
      rows: SIZE,
      cell: CELL,
      // Row 0 is black's back row; a1 is dark.
      mask: Array.from({ length: SIZE }, (_, row) => (row % 2 === 0 ? "x." : ".x").repeat(SIZE / 2)),
    },
    "taken-by-black": { kind: "area", at: [28, 10], size: [10, 20] },
    "taken-by-red": { kind: "area", at: [-28, -10], size: [10, 20] },
  },
  objects: [{ proto: "board", at: { free: [0, 0, 0] } }],
  options: {
    level: { label: "How well the computer plays", choices: ["easy", "medium", "hard"], default: "medium" },
  },
});

type N = NamesOf<typeof manifest>;
type Seat = N["seat"];
// Helpers take what a seat sees, so the same code serves handle and the view hooks.
type Piece = SeenObject<N>;
type Table = SeenTable<N>;

type State = {
  turn: Seat;
  /** The piece that has to keep jumping this turn, if any. */
  jumping: ObjectId | null;
  /** The positions since the last capture or man's move, by name: none from before can come up again. */
  history: string[];
};

/** How many moves, both sides' together, may go by without a capture or a man moved. */
export const QUIET = 80;

// ---------------------------------------------------------------- move generation

const other = (seat: Seat): Seat => (seat === "black" ? "red" : "black");
const forward = (seat: Seat) => (seat === "black" ? 1 : -1);
const crownRow = (seat: Seat) => (seat === "black" ? SIZE - 1 : 0);

function directions(piece: Piece): [number, number][] {
  const f = forward(piece.owner!);
  const dirs: [number, number][] = [[-1, f], [1, f]];
  if (piece.state === "king") dirs.push([-1, -f], [1, -f]);
  return dirs;
}

function captures(board: GridView<N, Piece>, piece: Piece): Cell[] {
  const from = board.cellOf(piece.location);
  if (!from) return [];
  const out: Cell[] = [];
  for (const [dc, dr] of directions(piece)) {
    const over = { col: from.col + dc, row: from.row + dr };
    const land = { col: from.col + 2 * dc, row: from.row + 2 * dr };
    const victim = board.top(over);
    if (victim && victim.owner !== piece.owner && board.usable(land) && !board.top(land)) out.push(land);
  }
  return out;
}

function steps(board: GridView<N, Piece>, piece: Piece): Cell[] {
  const from = board.cellOf(piece.location);
  if (!from) return [];
  return directions(piece)
    .map(([dc, dr]) => ({ col: from.col + dc, row: from.row + dr }))
    .filter((to) => board.usable(to) && !board.top(to));
}

function mustCapture(table: Table, seat: Seat): boolean {
  const board = table.grid("board");
  return table.objects({ owner: seat, zone: "board" }).some((p) => captures(board, p).length > 0);
}

/** Where `piece` may go right now, given whose turn it is. */
function targets(table: Table, state: DeepReadonly<State>, piece: Piece): Cell[] {
  if (piece.owner !== state.turn) return [];
  const board = table.grid("board");
  if (state.jumping) return state.jumping === piece.id ? captures(board, piece) : [];
  return mustCapture(table, state.turn) ? captures(board, piece) : steps(board, piece);
}

function hasAnyMove(table: Table, seat: Seat): boolean {
  const s = { turn: seat, jumping: null, history: [] };
  return table.objects({ owner: seat, zone: "board" }).some((p) => targets(table, s, p).length > 0);
}

const SIDE = { black: 1, red: -1 } as const;

/** What's on the board as think.ts knows it. */
function squares(table: Table): number[] {
  const out = new Array<number>(SIZE * SIZE).fill(0);
  const board = table.grid("board");
  for (const piece of table.objects({ zone: "board" })) {
    const { col, row } = board.cellOf(piece.location)!;
    if (piece.owner) out[col + row * SIZE] = SIDE[piece.owner] * (piece.state === "king" ? 2 : 1);
  }
  return out;
}

const NAME: Record<Seat, string> = { black: "Black", red: "Red" };

// ---------------------------------------------------------------- the game

export default defineGame(manifest, {
  setup({ table, setActive }): State {
    for (const seat of ["black", "red"] as const) {
      const rows = seat === "black" ? [0, 1, 2] : [5, 6, 7];
      for (const row of rows) {
        for (let col = 0; col < SIZE; col++) {
          if ((col + row) % 2 !== 0) continue;
          table.spawn(`${seat}-piece`, { zone: "board", cell: { col, row } }, { owner: seat, state: "man" });
        }
      }
    }
    setActive(["black"]);
    return { turn: "black", jumping: null, history: [named(squares(table), SIDE.black)] };
  },

  handle(intent, ctx) {
    const { table, state } = ctx;
    if (intent.kind !== "move") return ctx.reject("In checkers you can only move pieces.");
    const seat = state.turn;
    if (intent.seat !== seat) return ctx.reject("It isn't your turn.");

    const piece = table.object(intent.object);
    if (!piece || piece.owner !== seat) return ctx.reject("That isn't your piece.");
    const board = table.grid("board");
    const from = board.cellOf(intent.from)!;
    const to = board.cellOf(intent.to);
    if (!to) return ctx.reject("Pieces stay on the dark squares of the board.");
    if (!targets(table, state, piece).some((c) => sameCell(c, to))) {
      if (state.jumping) return ctx.reject("You must keep jumping with the same piece.");
      if (mustCapture(table, seat)) return ctx.reject("A capture is available, so you must take it.");
      return ctx.reject("Pieces move one square diagonally forward; kings move both ways.");
    }

    const jumped = Math.abs(to.row - from.row) === 2;
    if (jumped) {
      const victim = board.top({ col: (from.col + to.col) / 2, row: (from.row + to.row) / 2 })!;
      table.move(victim.id, { zone: seat === "black" ? "taken-by-black" : "taken-by-red" });
    }
    ctx.perform();

    const crowned = piece.state === "man" && to.row === crownRow(seat);
    const moved = crowned ? table.setState(piece.id, "king") : table.object(piece.id)!;
    ctx.log(`${NAME[seat]} ${cellName(from)}${jumped ? "×" : "–"}${cellName(to)}${crowned ? " (crowned)" : ""}`);

    if (jumped && !crowned && captures(board, moved).length > 0) {
      state.jumping = moved.id;
      return;
    }

    state.jumping = null;
    state.turn = other(seat);
    ctx.setActive([state.turn]);
    if (!hasAnyMove(table, state.turn)) {
      return ctx.end({ winners: [seat], reason: `${NAME[state.turn]} has no legal move.`, points: { [seat]: 1 } });
    }
    const now = named(squares(table), SIDE[state.turn]);
    if (jumped || piece.state === "man") state.history = [];
    state.history.push(now);
    if (state.history.filter((then) => then === now).length === 3) ctx.end({ winners: [], reason: "The same position, three times." });
    else if (state.history.length > QUIET) ctx.end({ winners: [], reason: `${QUIET / 2} moves each without a capture or a man moved.` });
  },

  hints(seat, object, { table, state }) {
    const piece = table.object(object);
    if (!piece || piece.owner !== seat) return [];
    return targets(table, state, piece).map((cell) => ({ zone: "board" as const, cell }));
  },

  bot(seat, { table, state, options, random }) {
    const board = table.grid("board");
    const jumper = table.objects({ owner: seat, zone: "board" }).find((p) => p.id === state.jumping);
    const at = jumper ? board.cellOf(jumper.location) : null;
    const jumping = at ? at.col + at.row * SIZE : null;
    const { from, to } = choose(squares(table), SIDE[seat], jumping, new Set(state.history), options.level, random);
    const cell = (square: number): Cell => ({ col: square % SIZE, row: Math.floor(square / SIZE) });
    return { kind: "move", object: board.top(cell(from))!.id, to: { zone: "board", cell: cell(to) } };
  },

  status(seat, { state, result }) {
    if (result) return result.winners.length ? `${NAME[result.winners[0]!]} wins` : "Draw";
    if (seat !== state.turn) return `${NAME[state.turn]} to move`;
    return state.jumping ? "Keep jumping" : "Your move";
  },
});
