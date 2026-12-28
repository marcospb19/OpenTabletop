// Chess, written against the draft SDK.
//
// Full move legality: check, pins, castling (not out of, through or into check),
// en passant, and promotion with a choice of piece. Checkmate and stalemate end
// the game. A threefold repetition or 50 moves without a capture or pawn move
// can be claimed as a draw; a fivefold repetition, 75 moves, or too little
// material to mate end it automatically. Players can resign or offer a draw.
// Options add a chess clock (timers: losing on time) and a series of games with
// players swapping colours each game (matches with `rotateSeats`).
//
// This pack exercises captures by dropping onto an occupied square (the engine
// checks capacity on the result), castling as one intent that moves two pieces,
// remove-and-spawn on promotion, and several prompts.

import {
  button,
  cellName,
  text,
  defineGame,
  defineManifest,
  type Cell,
  type CtxBase,
  type DeepReadonly,
  type HandleCtx,
  type Location,
  type NamesOf,
  type ObjectId,
  type Panel,
  type Prototype,
  type SeenTable,
  type UiNode,
} from "../../sdk/src/index.ts";

const COLORS = ["white", "black"] as const;
const TYPES = ["pawn", "knight", "bishop", "rook", "queen", "king"] as const;
type Color = (typeof COLORS)[number];
type Type = (typeof TYPES)[number];
const LETTER: Record<Type, string> = { pawn: "", knight: "N", bishop: "B", rook: "R", queen: "Q", king: "K" };

const manifest = defineManifest({
  id: "org.tabletop.chess",
  name: "Chess",
  about: "You know this one 😎",
  version: "0.1.0",
  sdk: 0,
  seats: [
    { id: "white", name: "White", color: "#eee", side: 0 },
    { id: "black", name: "Black", color: "#222", side: 180 },
  ],
  assets: {
    cover: { kind: "image", path: "cover.webp" },
    board: { kind: "image", path: "board.svg" },
    ...(Object.fromEntries(
      COLORS.flatMap((c) => TYPES.map((t) => [`${c}-${t}`, { kind: "model", path: `${c}-${t}.glb` }])),
    ) as Record<`${Color}-${Type}`, { kind: "model"; path: string }>),
  },
  prototypes: {
    board: { appearance: { shape: "board", size: [44, 44], thickness: 1.5, image: "board" }, fixed: true },
    ...(Object.fromEntries(
      COLORS.flatMap((c) => TYPES.map((t) => [`${c}-${t}`, { appearance: { shape: "model", model: `${c}-${t}` }, physics: false }])),
    ) as Record<`${Color}-${Type}`, Prototype>),
  },
  zones: {
    // Row 0 is rank 1, column 0 is file a.
    board: { kind: "grid", at: [0, 0], cols: 8, rows: 8, cell: 5 },
    "taken-by-white": { kind: "area", at: [30, 10], size: [10, 20] },
    "taken-by-black": { kind: "area", at: [-30, -10], size: [10, 20] },
  },
  objects: [{ proto: "board", at: { free: [0, 0, 0] } }],
  options: {
    clock: { label: "Clock (minutes + seconds a move)", choices: ["none", "3+2", "5+0", "10+5"], default: "none" },
    series: { label: "Games, swapping colours", choices: [1, 2, 4, 6], default: 1 },
  },
});

type N = NamesOf<typeof manifest>;
type Table = SeenTable<N>;

type State = {
  turn: Color;
  /** Castling still allowed, as in FEN: some of "KQkq". */
  castling: string;
  /** The square a pawn could capture onto en passant, if any. */
  ep: number | null;
  /** Half-moves since the last capture or pawn move. */
  halfmove: number;
  /** A key per position reached, for repetitions. */
  history: string[];
  /** A pawn that reached the last rank and waits for its new piece. */
  promoting: ObjectId | null;
  /** The move being promoted, for the log. */
  pending: string | null;
  /** The player a draw has been offered to. */
  drawOffer: Color | null;
  /** Time left per side in ms, when there is a clock. */
  clock: Record<Color, number> | null;
  /** When the side to move started thinking; null before White's first move. */
  since: number | null;
};

/** What a series carries from game to game: points so far, by player. */
type Series = { score: { [player: string]: number } };

const other = (c: Color): Color => (c === "white" ? "black" : "white");
const NAME: Record<Color, string> = { white: "White", black: "Black" };

// ---------------------------------------------------------------- the position

interface Piece {
  color: Color;
  type: Type;
  id: ObjectId;
}
/** 64 squares, index row * 8 + col. */
type Board = (Piece | null)[];

const sq = (c: number, r: number) => r * 8 + c;
const colOf = (s: number) => s % 8;
const rowOf = (s: number) => Math.floor(s / 8);
const cellOf = (s: number): Cell => ({ col: colOf(s), row: rowOf(s) });
const name = (s: number) => cellName(cellOf(s));
const squareOf = (loc: Location<N["zone"]>): number | null =>
  "cell" in loc && loc.zone === "board" ? sq(loc.cell.col, loc.cell.row) : null;

/** The board from the table. (Every piece is public, so proto is never null.) */
function boardOf(table: Table): Board {
  const board: Board = Array(64).fill(null);
  for (const o of table.objects({ zone: "board" })) {
    const [color, type] = o.proto!.split("-") as [Color, Type];
    board[squareOf(o.location)!] = { color, type, id: o.id };
  }
  return board;
}

interface Move {
  from: number;
  to: number;
  piece: Piece;
  /** The square of the captured piece: `to`, or beside it for en passant. */
  capture: number | null;
  castle: "K" | "Q" | null;
  promotes: boolean;
}

const KNIGHT = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]] as const;
const KING = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]] as const;
const ROOK = [[1, 0], [0, 1], [-1, 0], [0, -1]] as const;
const BISHOP = [[1, 1], [-1, 1], [-1, -1], [1, -1]] as const;

const on = (c: number, r: number) => c >= 0 && c < 8 && r >= 0 && r < 8;
const forward = (c: Color) => (c === "white" ? 1 : -1);

function attacked(board: Board, s: number, by: Color): boolean {
  const c = colOf(s);
  const r = rowOf(s);
  const is = (cc: number, rr: number, ...types: Type[]) => {
    const p = on(cc, rr) ? board[sq(cc, rr)] : null;
    return !!p && p.color === by && types.includes(p.type);
  };
  const back = -forward(by);
  if (is(c - 1, r + back, "pawn") || is(c + 1, r + back, "pawn")) return true;
  if (KNIGHT.some(([dc, dr]) => is(c + dc, r + dr, "knight"))) return true;
  if (KING.some(([dc, dr]) => is(c + dc, r + dr, "king"))) return true;
  const ray = (dirs: readonly (readonly [number, number])[], types: Type[]) =>
    dirs.some(([dc, dr]) => {
      for (let cc = c + dc, rr = r + dr; on(cc, rr); cc += dc, rr += dr) {
        const p = board[sq(cc, rr)];
        if (p) return p.color === by && types.includes(p.type);
      }
      return false;
    });
  return ray(ROOK, ["rook", "queen"]) || ray(BISHOP, ["bishop", "queen"]);
}

function pseudoMoves(board: Board, st: DeepReadonly<State>): Move[] {
  const me = st.turn;
  const out: Move[] = [];
  const add = (from: number, to: number, piece: Piece, extra: Partial<Move> = {}) => {
    const victim = board[to];
    out.push({ from, to, piece, capture: victim ? to : null, castle: null, promotes: false, ...extra });
  };
  for (let from = 0; from < 64; from++) {
    const p = board[from];
    if (!p || p.color !== me) continue;
    const c = colOf(from);
    const r = rowOf(from);
    const free = (cc: number, rr: number) => on(cc, rr) && !board[sq(cc, rr)];
    const enemy = (cc: number, rr: number) => on(cc, rr) && board[sq(cc, rr)]?.color === other(me);
    const steps = (dirs: readonly (readonly [number, number])[], slide: boolean) => {
      for (const [dc, dr] of dirs) {
        for (let cc = c + dc, rr = r + dr; on(cc, rr); cc += dc, rr += dr) {
          if (free(cc, rr)) add(from, sq(cc, rr), p);
          else {
            if (enemy(cc, rr)) add(from, sq(cc, rr), p);
            break;
          }
          if (!slide) break;
        }
      }
    };
    switch (p.type) {
      case "pawn": {
        const f = forward(me);
        const last = me === "white" ? 7 : 0;
        const promotes = r + f === last;
        if (free(c, r + f)) {
          add(from, sq(c, r + f), p, { promotes });
          if (r === (me === "white" ? 1 : 6) && free(c, r + 2 * f)) add(from, sq(c, r + 2 * f), p);
        }
        for (const dc of [-1, 1]) {
          if (enemy(c + dc, r + f)) add(from, sq(c + dc, r + f), p, { promotes });
          if (on(c + dc, r + f) && st.ep === sq(c + dc, r + f)) add(from, st.ep, p, { capture: sq(c + dc, r) });
        }
        break;
      }
      case "knight": steps(KNIGHT, false); break;
      case "bishop": steps(BISHOP, true); break;
      case "rook": steps(ROOK, true); break;
      case "queen": steps([...ROOK, ...BISHOP], true); break;
      case "king": {
        steps(KING, false);
        const home = me === "white" ? 0 : 7;
        const [k, q] = me === "white" ? ["K", "Q"] : ["k", "q"];
        const safe = (...cols: number[]) => cols.every((cc) => !attacked(board, sq(cc, home), other(me)));
        const empty = (...cols: number[]) => cols.every((cc) => !board[sq(cc, home)]);
        if (from === sq(4, home)) {
          if (st.castling.includes(k) && empty(5, 6) && safe(4, 5, 6)) add(from, sq(6, home), p, { castle: "K" });
          if (st.castling.includes(q) && empty(1, 2, 3) && safe(4, 3, 2)) add(from, sq(2, home), p, { castle: "Q" });
        }
        break;
      }
    }
  }
  return out;
}

function make(board: Board, m: Move): Board {
  const b = [...board];
  if (m.capture !== null) b[m.capture] = null;
  b[m.to] = b[m.from]!;
  b[m.from] = null;
  if (m.castle) {
    const home = rowOf(m.from);
    const [rf, rt] = m.castle === "K" ? [7, 5] : [0, 3];
    b[sq(rt, home)] = b[sq(rf, home)]!;
    b[sq(rf, home)] = null;
  }
  return b;
}

const kingOf = (board: Board, color: Color) => board.findIndex((p) => p?.color === color && p.type === "king");

function legalMoves(board: Board, st: DeepReadonly<State>): Move[] {
  return pseudoMoves(board, st).filter((m) => {
    const after = make(board, m);
    return !attacked(after, kingOf(after, st.turn), other(st.turn));
  });
}

/** Castling rights, en passant and the 50-move count after `m`. */
function advance(st: DeepReadonly<State>, m: Move): Pick<State, "castling" | "ep" | "halfmove"> {
  let castling = st.castling;
  const lose = (s: number, rights: string) => {
    if (m.from === s || m.to === s) castling = castling.replace(new RegExp(`[${rights}]`, "g"), "");
  };
  lose(sq(4, 0), "KQ"); lose(sq(7, 0), "K"); lose(sq(0, 0), "Q");
  lose(sq(4, 7), "kq"); lose(sq(7, 7), "k"); lose(sq(0, 7), "q");
  const double = m.piece.type === "pawn" && Math.abs(rowOf(m.to) - rowOf(m.from)) === 2;
  return {
    castling,
    ep: double ? (m.from + m.to) / 2 : null,
    halfmove: m.piece.type === "pawn" || m.capture !== null ? 0 : st.halfmove + 1,
  };
}

const inCheck = (board: Board, color: Color) => attacked(board, kingOf(board, color), other(color));

function keyOf(board: Board, st: DeepReadonly<State>): string {
  const pieces = board.map((p) => (p ? (p.color === "white" ? LETTER[p.type] || "P" : (LETTER[p.type] || "P").toLowerCase()) : ".")).join("");
  // En passant only counts when a capture is actually possible.
  const ep = st.ep !== null && legalMoves(board, st).some((m) => m.to === st.ep && m.piece.type === "pawn") ? st.ep : "-";
  return `${pieces} ${st.turn} ${st.castling || "-"} ${ep}`;
}

function insufficient(board: Board): boolean {
  const rest = board.filter((p) => p && p.type !== "king") as Piece[];
  return rest.length === 0 || (rest.length === 1 && (rest[0]!.type === "bishop" || rest[0]!.type === "knight"));
}

/** `color` alone could never mate: a bare king, or king and one minor piece. */
function cannotMate(board: Board, color: Color): boolean {
  const rest = board.filter((p) => p && p.color === color && p.type !== "king") as Piece[];
  return rest.length === 0 || (rest.length === 1 && (rest[0]!.type === "bishop" || rest[0]!.type === "knight"));
}

const repetitions = (st: DeepReadonly<State>) => st.history.filter((k) => k === st.history.at(-1)).length;
const canClaim = (st: DeepReadonly<State>) => repetitions(st) >= 3 || st.halfmove >= 100;

function findMove(table: Table, st: DeepReadonly<State>, id: ObjectId, from: number, to: number): Move | undefined {
  return legalMoves(boardOf(table), st).find((m) => m.piece.id === id && m.from === from && m.to === to);
}

// ---------------------------------------------------------------- clocks and series

const CLOCKS = { "3+2": [3, 2], "5+0": [5, 0], "10+5": [10, 5] } as const;

/** Time left for `color` right now. */
function timeLeft(st: DeepReadonly<State>, color: Color, now: number): number {
  const left = st.clock![color];
  return color === st.turn && st.since !== null ? Math.max(0, left - (now - st.since)) : left;
}

const showTime = (ms: number) => {
  const s = Math.ceil(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

const seriesOf = (ctx: CtxBase<N>): Series =>
  (ctx.match.carry as Series | null) ?? { score: Object.fromEntries(ctx.seats.map((s) => [ctx.players[s], 0])) };

const half = (n: number) => (n % 1 ? `${Math.floor(n) || ""}½` : `${n}`);

/**
 * Ends this game: `winner` (null for a draw) and why. In a series, carries the
 * score on to the next game with colours swapped, or ends the series with its
 * overall winner after the last game.
 */
function conclude(ctx: HandleCtx<State, N>, winner: Color | null, reason: string) {
  ctx.timer("flag", null);
  const points = winner ? { [winner]: 1 } : { white: 0.5, black: 0.5 };
  const games = ctx.options.series;
  if (games === 1) return ctx.end({ winners: winner ? [winner] : [], reason, points });

  const score = { ...seriesOf(ctx).score };
  for (const c of COLORS) score[ctx.players[c]]! += points[c] ?? 0;
  const tally = COLORS.map((c) => `${ctx.players[c]} ${half(score[ctx.players[c]]!)}`).join(", ");
  if (ctx.match.game < games) {
    return ctx.end({
      winners: winner ? [winner] : [],
      reason: `${reason} Game ${ctx.match.game} of ${games}: ${tally}.`,
      points,
      next: { carry: { score } satisfies Series, rotateSeats: true },
    });
  }
  // The last game's winners are the series' winners.
  const best = Math.max(...COLORS.map((c) => score[ctx.players[c]]!));
  const winners = COLORS.filter((c) => score[ctx.players[c]] === best);
  ctx.end({
    winners: winners.length === 1 ? winners : [],
    reason: `${reason} ${winners.length === 1 ? `${ctx.players[winners[0]!]} wins the series` : "The series is drawn"}: ${tally}.`,
    points,
  });
}


// ---------------------------------------------------------------- the game

export default defineGame(manifest, {
  setup({ table, options, setActive }): State {
    const back: Type[] = ["rook", "knight", "bishop", "queen", "king", "bishop", "knight", "rook"];
    for (const color of COLORS) {
      const [home, pawns] = color === "white" ? [0, 1] : [7, 6];
      back.forEach((type, col) => table.spawn(`${color}-${type}`, { zone: "board", cell: { col, row: home } }, { owner: color }));
      for (let col = 0; col < 8; col++) table.spawn(`${color}-pawn`, { zone: "board", cell: { col, row: pawns } }, { owner: color });
    }
    const minutes = options.clock === "none" ? null : CLOCKS[options.clock][0] * 60_000;
    const st: State = {
      turn: "white",
      castling: "KQkq",
      ep: null,
      halfmove: 0,
      history: [],
      promoting: null,
      pending: null,
      drawOffer: null,
      clock: minutes === null ? null : { white: minutes, black: minutes },
      since: null,
    };
    st.history.push(keyOf(boardOf(table), st));
    setActive(["white"]);
    return st;
  },

  handle(intent, ctx) {
    const { table, state } = ctx;
    const me = state.turn;
    /** Whoever has something to do: the side to move, and anyone answering a draw offer. */
    const activate = () => ctx.setActive(state.drawOffer && state.drawOffer !== state.turn ? [state.turn, state.drawOffer] : [state.turn]);

    /** The rest of a turn, once the move is complete: clocks, switch sides, look for the end. */
    const finish = (text: string) => {
      if (state.clock && ctx.options.clock !== "none") {
        // White's first move is free; after that each move costs its time and earns the increment.
        if (state.since !== null) state.clock[me] = timeLeft(state, me, ctx.now) + CLOCKS[ctx.options.clock][1] * 1000;
        state.since = ctx.now;
      }
      state.turn = other(me);
      if (state.clock) ctx.timer("flag", state.clock[state.turn]);
      activate();
      const board = boardOf(table);
      state.history.push(keyOf(board, state));
      const moves = legalMoves(board, state);
      const check = inCheck(board, state.turn);
      ctx.log(`${text}${check ? (moves.length ? "+" : "#") : ""}`);
      if (!moves.length) conclude(ctx, check ? me : null, check ? "Checkmate." : "Stalemate.");
      else if (repetitions(state) >= 5) conclude(ctx, null, "Fivefold repetition.");
      else if (state.halfmove >= 150) conclude(ctx, null, "75 moves without a capture or pawn move.");
      else if (insufficient(board)) conclude(ctx, null, "Neither side can checkmate.");
    };

    switch (intent.kind) {
      case "settled":
      case "flip":
      case "roll":
        return ctx.reject("Move pieces, or use the buttons.");

      case "timeout": {
        // The side to move ran out of time. They lose, unless the other side
        // couldn't possibly mate them.
        state.clock![me] = 0;
        const flagged = `${NAME[me]} ran out of time.`;
        return cannotMate(boardOf(table), other(me)) ? conclude(ctx, null, `${flagged} ${NAME[other(me)]} can't mate: a draw.`) : conclude(ctx, other(me), flagged);
      }

      case "button": {
        // Only the buttons the ui hook shows to this seat get here.
        const [action, arg] = intent.button.split(":") as [string, Type | undefined];
        switch (action) {
          case "promote": {
            const pawn = table.object(state.promoting!)!;
            table.remove(pawn.id);
            table.spawn(`${me}-${arg!}`, pawn.location, { owner: me });
            state.promoting = null;
            finish(`${state.pending!}=${LETTER[arg!]}`);
            state.pending = null;
            return;
          }
          case "resign":
            return conclude(ctx, other(intent.seat), `${NAME[intent.seat]} resigned.`);
          case "offer-draw":
            state.drawOffer = other(intent.seat);
            ctx.log(`${NAME[intent.seat]} offers a draw`);
            return activate();
          case "accept-draw":
            return conclude(ctx, null, "Draw agreed.");
          case "decline-draw":
            state.drawOffer = null;
            ctx.log(`${NAME[intent.seat]} declines the draw`);
            return activate();
          case "claim-draw":
            return conclude(ctx, null, state.halfmove >= 100 ? "50 moves without a capture or pawn move." : "Threefold repetition.");
        }
        return;
      }

      case "move": {
        if (intent.seat !== me) return ctx.reject("It isn't your turn.");
        if (state.promoting) return ctx.reject("Choose a piece for your pawn first.");
        if (table.object(intent.object)?.owner !== me) return ctx.reject("That isn't your piece.");
        const from = squareOf(intent.from);
        const to = squareOf(intent.to);
        if (from === null || to === null) return ctx.reject("Pieces stay on the board.");
        const m = findMove(table, state, intent.object, from, to);
        if (!m) return ctx.reject(inCheck(boardOf(table), me) ? "You are in check." : "That piece can't move there.");

        // Clear away what it takes, and the rook when castling, then the move itself.
        if (m.capture !== null) table.move(boardOf(table)[m.capture]!.id, { zone: `taken-by-${me}` });
        if (m.castle) {
          const home = rowOf(from);
          const [rf, rt] = m.castle === "K" ? [7, 5] : [0, 3];
          const rook = table.grid("board").top({ col: rf, row: home })!;
          table.move(rook.id, { zone: "board", cell: { col: rt, row: home } });
        }
        ctx.perform();

        Object.assign(state, advance(state, m));
        // Moving instead of answering declines a draw offered to you; an offer
        // you made yourself stands while your opponent thinks about it.
        if (state.drawOffer === me) state.drawOffer = null;

        const text = m.castle
          ? m.castle === "K" ? "O-O" : "O-O-O"
          : `${LETTER[m.piece.type]}${name(from)}${m.capture !== null ? "×" : "–"}${name(to)}`;
        if (m.promotes) {
          state.promoting = m.piece.id;
          state.pending = text;
          return;
        }
        return finish(text);
      }
    }
  },

  hints(seat, object, { table, state }) {
    const piece = table.object(object);
    if (!piece || seat !== state.turn || piece.owner !== seat || state.promoting) return [];
    return legalMoves(boardOf(table), state)
      .filter((m) => m.piece.id === object)
      .map((m) => ({ zone: "board" as const, cell: cellOf(m.to) }));
  },

  status(seat, { table, state, result }) {
    if (result) return result.winners.length ? `${NAME[result.winners[0] as Color]} wins. ${result.reason}` : `Draw. ${result.reason}`;
    if (state.drawOffer && seat === state.drawOffer) return `${NAME[other(seat)]} offers a draw`;
    if (seat !== state.turn) return `${NAME[state.turn]} to move`;
    if (state.promoting) return "Choose a piece for your pawn";
    return inCheck(boardOf(table), state.turn) ? "Your move: you are in check" : "Your move";
  },

  ui(seat, ctx) {
    const { state, result } = ctx;
    const panels: Panel[] = [];
    const info: UiNode[] = [];
    if (state.clock) {
      for (const c of COLORS) info.push(text(`${NAME[c]} ${showTime(timeLeft(state, c, ctx.now))}`, c === state.turn && !result ? "strong" : "normal"));
    }
    if (ctx.options.series > 1) {
      const { score } = seriesOf(ctx);
      info.push(
        text(`Game ${ctx.match.game} of ${ctx.options.series}`, "muted"),
        ...COLORS.map((c) => text(`${ctx.players[c]} (${NAME[c]}): ${half(score[ctx.players[c]]!)}`)),
      );
    }
    if (info.length) panels.push({ id: "info", place: "left", body: info });
    if (result || seat === null) return panels;

    panels.push({ id: "resign", place: "top", body: [button("resign", "Resign", { confirm: "Yes, resign", icon: "flag" })] });
    const actions: UiNode[] = [];
    if (state.drawOffer === null) actions.push(button("offer-draw", "Offer a draw"));
    if (seat === state.turn && canClaim(state)) actions.push(button("claim-draw", "Claim a draw", { primary: true }));
    if (actions.length) panels.push({ id: "actions", place: "bottom", body: actions });

    if (seat === state.turn && state.promoting) {
      panels.push({
        id: "promote",
        title: "Promote to",
        place: "modal",
        body: (["queen", "rook", "bishop", "knight"] as const).map((t) => button(`promote:${t}`, t[0]!.toUpperCase() + t.slice(1), { primary: t === "queen" })),
      });
    }
    if (seat === state.drawOffer) {
      panels.push({
        id: "draw-offer",
        title: `${NAME[other(seat)]} offers a draw`,
        place: "modal",
        body: [button("accept-draw", "Accept"), button("decline-draw", "Decline", { primary: true })],
      });
    }
    return panels;
  },
});

/** For tests: the pure move generator, to check it with perft. */
export const internals = { legalMoves, make, advance, other };
export type { Board, Piece, State };
