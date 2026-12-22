// Four in a Row: plays like Connect Four. The rules are old and nobody's to own;
// the name "Connect Four" is a trademark, so this pack goes by the game's generic one.
//
// Rules: a frame seven columns wide and six holes tall. Red goes first. On your
// turn, drop one of your discs into a column with room in it; it falls to the
// lowest empty hole. Four of your discs in a line (across, up or diagonally) wins.
// A full frame with no line is a draw.
//
// The frame stands up on the table, facing the players, who both sit in front
// of it. A disc dropped anywhere over a column falls to the bottom of it.

import {
  defineGame,
  defineManifest,
  text,
  type Cell,
  type DeepReadonly,
  type NamesOf,
  type SeenTable,
} from "../../sdk/src/index.ts";

const COLS = 7;
const ROWS = 6;
const CELL = 5;
/** Discs each player has: enough to fill half the frame. */
const DISCS = (COLS * ROWS) / 2;

const disc = <const S extends string>(color: string, image: S, win: string) =>
  ({
    appearance: { shape: "token", diameter: 4.4, height: 0.9, color, image },
    // Lit up when the disc is part of the winning line.
    states: { disc: {}, won: { image: win } },
    physics: false,
  }) as const;

const image = (path: string) => ({ kind: "image", path }) as const;

const manifest = defineManifest({
  id: "org.tabletop.four-in-a-row",
  name: "Four in a Row",
  about: "Plays like Connect Four, a game by Howard Wexler and Ned Strongin.",
  version: "0.1.0",
  sdk: 0,
  // Both players sit in front of the frame.
  seats: [
    { id: "red", name: "Red", color: "#d23a32", side: 0 },
    { id: "yellow", name: "Yellow", color: "#e8b923", side: 0 },
  ],
  assets: {
    cover: image("cover.svg"),
    frame: image("frame.svg"),
    red: image("red.svg"),
    "red-won": image("red-won.svg"),
    yellow: image("yellow.svg"),
    "yellow-won": image("yellow-won.svg"),
  },
  prototypes: {
    frame: {
      // Standing, with a 2 cm border round the holes; thick enough to hold a disc.
      appearance: {
        shape: "board",
        size: [COLS * CELL + 4, ROWS * CELL + 4],
        thickness: 1.4,
        image: "frame",
        color: "#2456b0",
        upright: true,
      },
      fixed: true,
    },
    "red-disc": disc("#d23a32", "red", "red-won"),
    "yellow-disc": disc("#f0c23a", "yellow", "yellow-won"),
  },
  zones: {
    // The holes of the frame, row 0 at the bottom, above its 2 cm border.
    frame: {
      kind: "grid",
      upright: true,
      elevation: 2,
      at: [0, -4],
      cols: COLS,
      rows: ROWS,
      cell: CELL,
      // On your turn, point at a column and click: your next disc falls in.
      drop: { red: "red-discs", yellow: "yellow-discs" },
    },
    // In front of the frame, where both players can reach them.
    "red-discs": { kind: "area", at: [-10.5, 12], size: [18, 12] },
    "yellow-discs": { kind: "area", at: [10.5, 12], size: [18, 12] },
  },
  objects: [{ proto: "frame", at: { free: [0, 0, -4] } }],
});

type N = NamesOf<typeof manifest>;
type Seat = N["seat"];
type Table = SeenTable<N>;

type State = { turn: Seat };

const NAME: Record<Seat, string> = { red: "Red", yellow: "Yellow" };
const other = (seat: Seat): Seat => (seat === "red" ? "yellow" : "red");
const supply = (seat: Seat) => (seat === "red" ? "red-discs" : "yellow-discs");

/** Who has a disc in each hole, by [col][row]. */
function holes(table: Table): (Seat | null)[][] {
  const frame = table.grid("frame");
  return Array.from({ length: COLS }, (_, col) =>
    Array.from({ length: ROWS }, (_, row) => (frame.top({ col, row })?.owner as Seat | undefined) ?? null),
  );
}

/** Where a disc dropped into `col` comes to rest, or null if the column is full. */
function landing(table: Table, col: number): Cell | null {
  const row = holes(table)[col]!.indexOf(null);
  return row < 0 ? null : { col, row };
}

/** Every hole a disc can land in right now: one per column with room. */
function landings(table: Table): Cell[] {
  const out: Cell[] = [];
  for (let col = 0; col < COLS; col++) {
    const at = landing(table, col);
    if (at) out.push(at);
  }
  return out;
}

const LINES = [
  [1, 0],
  [0, 1],
  [1, 1],
  [1, -1],
] as const;

/** The longest line of `seat`'s discs through `at`, if it's four or more. */
function line(grid: DeepReadonly<(Seat | null)[][]>, at: Cell, seat: Seat): Cell[] | null {
  const mine = (col: number, row: number) => grid[col]?.[row] === seat;
  for (const [dc, dr] of LINES) {
    const cells: Cell[] = [at];
    for (const sign of [1, -1]) {
      for (let k = 1; mine(at.col + sign * k * dc, at.row + sign * k * dr); k++) {
        cells.push({ col: at.col + sign * k * dc, row: at.row + sign * k * dr });
      }
    }
    if (cells.length >= 4) return cells;
  }
  return null;
}

// ---------------------------------------------------------------- the game

export default defineGame(manifest, {
  setup({ table, setActive }): State {
    for (const seat of ["red", "yellow"] as const) {
      for (let i = 0; i < DISCS; i++) table.spawn(`${seat}-disc`, { zone: supply(seat) }, { owner: seat, state: "disc" });
    }
    setActive(["red"]);
    return { turn: "red" };
  },

  handle(intent, ctx) {
    const { table, state } = ctx;
    if (intent.kind !== "move") return ctx.reject("Drop your discs into the frame.");
    const seat = state.turn;
    if (intent.seat !== seat) return ctx.reject("It isn't your turn.");
    const piece = table.object(intent.object);
    if (!piece || piece.owner !== seat) return ctx.reject("That isn't one of your discs.");
    const frame = table.grid("frame");
    if (frame.cellOf(intent.from)) return ctx.reject("A disc stays where it fell.");
    const to = frame.cellOf(intent.to);
    if (!to) return ctx.reject("Drop it into one of the frame's columns.");
    const at = landing(table, to.col);
    if (!at) return ctx.reject("That column is full.");

    ctx.perform();
    // It falls to the bottom of the column.
    if (at.row !== to.row) table.move(piece.id, { zone: "frame", cell: at });
    ctx.log(`${NAME[seat]} drops a disc in column ${at.col + 1}`);

    const won = line(holes(table), at, seat);
    if (won) {
      for (const cell of won) table.setState(frame.top(cell)!.id, "won");
      ctx.end({ winners: [seat], reason: `${NAME[seat]} connects four.`, points: { [seat]: 1 } });
      return;
    }
    if (landings(table).length === 0) {
      ctx.end({ winners: [], reason: "The frame is full." });
      return;
    }
    state.turn = other(seat);
    ctx.setActive([state.turn]);
  },

  hints(seat, object, { table, state, result }) {
    const o = table.object(object);
    if (result || seat !== state.turn || o?.owner !== seat || table.grid("frame").cellOf(o.location)) return [];
    return landings(table).map((cell) => ({ zone: "frame" as const, cell }));
  },

  status(seat, { state, result }) {
    if (result) return result.winners.length ? `${NAME[result.winners[0]!]} wins` : "Draw";
    return seat === state.turn ? "Your move" : `${NAME[state.turn]} to move`;
  },

  ui() {
    return [
      {
        id: "rules",
        title: "How to play",
        place: "right",
        body: [
          text("Take turns dropping a disc into a column. It falls to the lowest empty hole.", "muted"),
          text("Get four of your discs in a line, across, up or diagonally, to win.", "strong"),
          text("If the frame fills up first, it's a draw.", "muted"),
          text(manifest.about, "muted"),
        ],
      },
    ];
  },
});
