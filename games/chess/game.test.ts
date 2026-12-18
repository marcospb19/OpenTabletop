import { test } from "node:test";
import assert from "node:assert/strict";
import type { ObjectId } from "../../sdk/src/index.ts";
import { harness } from "../../sdk/testing/harness.ts";
import game, { internals, type Board, type State } from "./game.ts";

type Color = "white" | "black";
type H = ReturnType<typeof harness<typeof game.manifest, State>>;

const TYPE: Record<string, string> = { p: "pawn", n: "knight", b: "bishop", r: "rook", q: "queen", k: "king" };
const sqOf = (name: string) => (+name[1]! - 1) * 8 + (name.charCodeAt(0) - 97);
const cell = (name: string) => ({ col: name.charCodeAt(0) - 97, row: +name[1]! - 1 });

/** FEN's placement, side, castling and en passant fields. */
function parseFen(fen: string) {
  const [placement, side, castling, ep] = fen.split(" ") as [string, string, string, string];
  const pieces: { color: Color; type: string; square: number }[] = [];
  placement.split("/").forEach((rank, i) => {
    let col = 0;
    for (const ch of rank) {
      if (/\d/.test(ch)) col += +ch;
      else pieces.push({ color: ch === ch.toUpperCase() ? "white" : "black", type: TYPE[ch.toLowerCase()]!, square: (7 - i) * 8 + col++ });
    }
  });
  return {
    pieces,
    turn: (side === "w" ? "white" : "black") as Color,
    castling: castling === "-" ? "" : castling,
    ep: ep === "-" ? null : sqOf(ep),
  };
}

// ---------------------------------------------------------------- perft
//
// Counting every legal move sequence to a fixed depth, against published totals,
// is the standard check for a chess move generator.

function perft(board: Board, st: State, depth: number): number {
  if (depth === 0) return 1;
  let n = 0;
  for (const m of internals.legalMoves(board, st)) {
    n += perft(internals.make(board, m), { ...st, ...internals.advance(st, m), turn: internals.other(st.turn) }, depth - 1);
  }
  return n;
}

function perftFrom(fen: string, depth: number) {
  const f = parseFen(fen);
  const board: Board = Array(64).fill(null);
  f.pieces.forEach((p, i) => (board[p.square] = { color: p.color, type: p.type as never, id: `p${i}` as ObjectId }));
  const st: State = { turn: f.turn, castling: f.castling, ep: f.ep, halfmove: 0, history: [], promoting: null, pending: null, drawOffer: null, clock: null, since: null };
  return perft(board, st, depth);
}

test("perft: the starting position", () => {
  const start = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq -";
  assert.equal(perftFrom(start, 3), 8902);
  assert.equal(perftFrom(start, 4), 197281);
});

test("perft: castling, pins and checks (Kiwipete)", () => {
  const fen = "r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq -";
  assert.equal(perftFrom(fen, 1), 48);
  assert.equal(perftFrom(fen, 2), 2039);
});

test("perft: en passant and discovered checks", () => {
  assert.equal(perftFrom("8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - -", 4), 43238);
});

// ---------------------------------------------------------------- playing through the SDK

/** A game set to the given FEN. */
function fromFen(fen: string): H {
  const h = harness(game);
  for (const o of h.table.objects({ zone: "board" })) h.table.remove(o.id);
  const f = parseFen(fen);
  for (const p of f.pieces)
    h.table.spawn(`${p.color}-${p.type}` as never, { zone: "board", cell: { col: p.square % 8, row: Math.floor(p.square / 8) } }, { owner: p.color });
  h.edit((s) => Object.assign(s, { turn: f.turn, castling: f.castling, ep: f.ep, history: [] }));
  return h;
}

function go(h: H, seat: Color, from: string, to: string) {
  const piece = h.table.grid("board").top(cell(from));
  assert.ok(piece, `nothing on ${from}`);
  return h.move(seat, piece.id, { zone: "board", cell: cell(to) });
}

function line(h: H, ...moves: string[]) {
  moves.forEach((m) => {
    const [from, to] = m.split("-") as [string, string];
    const v = go(h, h.state.turn, from, to);
    assert.ok(v.ok, `${m}: ${(v as { reason?: string }).reason}`);
  });
}

const reason = (v: { ok: boolean }) => (v as { reason?: string }).reason ?? "";
const at = (h: H, square: string) => h.table.grid("board").top(cell(square))?.proto;

test("moves, turns and refusals", () => {
  const h = harness(game);
  assert.equal(h.table.objects({ zone: "board" }).length, 32);
  assert.match(reason(go(h, "black", "e7", "e5")), /isn't your turn/);
  assert.match(reason(go(h, "white", "e2", "e5")), /can't move there/);
  assert.match(reason(go(h, "white", "a1", "a2")), /can't move there/, "can't take your own piece");
  assert.equal(h.hints("white", h.table.grid("board").top(cell("g1"))!.id).length, 2);
  line(h, "e2-e4", "e7-e5", "g1-f3");
  assert.deepEqual(h.log, ["e2–e4", "e7–e5", "Ng1–f3"]);
  assert.equal(h.status("black"), "Your move");
});

test("capturing drops onto the victim, which goes to the tray", () => {
  const h = harness(game);
  line(h, "e2-e4", "d7-d5", "e4-d5");
  assert.equal(at(h, "d5"), "white-pawn");
  assert.deepEqual(h.table.pile("taken-by-white").objects.map((o) => o.proto), ["black-pawn"]);
  assert.equal(h.log.at(-1), "e4×d5");
});

test("pins and checks", () => {
  // The e2 knight is pinned by the e8 rook.
  const h = fromFen("4r2k/8/8/8/8/8/4N3/4K3 w - -");
  assert.equal(go(h, "white", "e2", "c3").ok, false);
  const c = fromFen("4r2k/8/8/8/8/8/3N4/4K3 w - -");
  assert.match(reason(go(c, "white", "d2", "b3")), /in check/);
  assert.ok(go(c, "white", "d2", "e4").ok, "blocking is fine");
});

test("castling", () => {
  const h = fromFen("r3k2r/8/8/8/8/8/8/R3K2R w KQkq -");
  assert.ok(go(h, "white", "e1", "g1").ok);
  assert.equal(at(h, "f1"), "white-rook", "the rook moves too");
  assert.equal(at(h, "h1"), undefined);
  assert.equal(h.log.at(-1), "O-O");
  assert.equal(h.state.castling, "kq");

  const through = fromFen("r3k2r/8/8/8/8/8/5r2/R3K2R w KQ -"); // f2 rook attacks f1
  assert.equal(go(through, "white", "e1", "g1").ok, false, "not through check");
  assert.ok(go(through, "white", "e1", "c1").ok, "the other side is fine");

  const moved = fromFen("r3k2r/8/8/8/8/8/8/R3K2R w KQkq -");
  line(moved, "e1-e2", "a8-b8", "e2-e1", "b8-a8");
  assert.equal(go(moved, "white", "e1", "g1").ok, false, "not after the king has moved");
});

test("en passant, only straight away", () => {
  const h = fromFen("4k3/3p4/8/4P3/8/8/8/4K3 b - -");
  line(h, "d7-d5");
  assert.ok(go(h, "white", "e5", "d6").ok);
  assert.equal(at(h, "d5"), undefined, "the passed pawn is taken");
  assert.equal(h.table.pile("taken-by-white").objects.length, 1);

  const late = fromFen("4k3/3p3p/8/4P3/8/8/8/4K2N b - -");
  line(late, "d7-d5", "h1-g3", "h7-h6");
  assert.equal(go(late, "white", "e5", "d6").ok, false);
});

test("promotion asks which piece", () => {
  const h = fromFen("7k/P7/8/8/8/8/8/K7 w - -");
  assert.ok(go(h, "white", "a7", "a8").ok);
  assert.equal(h.state.turn, "white", "the move isn't finished");
  assert.equal(h.ui("white").find((p) => p.place === "modal")?.id, "promote");
  assert.equal(h.ui("black").find((p) => p.place === "modal"), undefined);
  assert.match(reason(go(h, "white", "a1", "b1")), /Choose a piece/);
  assert.ok(h.press("white", "promote:knight").ok);
  assert.equal(at(h, "a8"), "white-knight");
  assert.equal(h.log.at(-1), "a7–a8=N");
  assert.equal(h.state.turn, "black");
});

test("checkmate", () => {
  const h = harness(game);
  line(h, "f2-f3", "e7-e5", "g2-g4", "d8-h4");
  assert.deepEqual(h.result, { winners: ["black"], reason: "Checkmate.", points: { black: 1 } });
  assert.equal(h.log.at(-1), "Qd8–h4#");
});

test("stalemate", () => {
  const h = fromFen("7k/4Q3/6K1/8/8/8/8/8 w - -");
  assert.ok(go(h, "white", "e7", "f7").ok);
  assert.deepEqual(h.result, { winners: [], reason: "Stalemate.", points: { white: 0.5, black: 0.5 } });
});

test("too little material to mate ends the game", () => {
  const h = fromFen("k7/8/8/8/8/8/1r6/KN6 w - -");
  assert.ok(go(h, "white", "a1", "b2").ok);
  assert.equal(h.result?.reason, "Neither side can checkmate.");
});

test("a threefold repetition can be claimed", () => {
  const h = harness(game);
  const claim = () => h.ui(h.state.turn).flatMap((p) => p.body).some((n) => n.kind === "button" && n.id === "claim-draw");
  line(h, "g1-f3", "g8-f6", "f3-g1", "f6-g8");
  assert.equal(claim(), false, "twice is not enough");
  line(h, "g1-f3", "g8-f6", "f3-g1", "f6-g8");
  assert.equal(claim(), true);
  assert.ok(h.press("white", "claim-draw").ok);
  assert.deepEqual(h.result, { winners: [], reason: "Threefold repetition.", points: { white: 0.5, black: 0.5 } });
});

test("draw offers and resignation", () => {
  const h = harness(game);
  assert.ok(h.press("white", "offer-draw").ok);
  assert.equal(h.ui("black").find((p) => p.place === "modal")?.id, "draw-offer");
  assert.equal(h.status("black"), "White offers a draw");
  assert.equal(h.press("white", "accept-draw").ok, false, "you can't accept your own offer");
  assert.ok(h.press("black", "decline-draw").ok);
  assert.equal(h.state.drawOffer, null);

  assert.ok(h.press("black", "offer-draw").ok);
  assert.deepEqual(h.active, ["white"], "it's White's move, and the offer is to White anyway");
  assert.ok(go(h, "white", "e2", "e4").ok);
  assert.equal(h.state.drawOffer, null, "moving declines an offer made to you");

  // The usual way: offer, then move. The offer stands while the opponent thinks.
  assert.ok(h.press("black", "offer-draw").ok);
  assert.ok(go(h, "black", "e7", "e5").ok);
  assert.equal(h.state.drawOffer, "white", "your own move doesn't withdraw your offer");
  assert.ok(h.press("white", "accept-draw").ok);
  assert.deepEqual(h.result, { winners: [], reason: "Draw agreed.", points: { white: 0.5, black: 0.5 } });

  const r = harness(game);
  assert.ok(r.press("black", "resign").ok, "you may resign when it isn't your turn");
  assert.deepEqual(r.result, { winners: ["white"], reason: "Black resigned.", points: { white: 1 } });
});

test("a clock: time runs for the side to move, with an increment", () => {
  const h = harness(game, { options: { clock: "3+2" } });
  const clocks = () => h.ui("white")[0]!.body.map((n) => (n as { text: string }).text);
  assert.deepEqual(clocks(), ["White 3:00", "Black 3:00"]);
  h.clock(10_000);
  line(h, "e2-e4");
  assert.deepEqual(clocks(), ["White 3:00", "Black 3:00"], "White's first move is free");
  h.clock(20_000);
  assert.deepEqual(clocks(), ["White 3:00", "Black 2:40"]);
  line(h, "e7-e5");
  assert.deepEqual(clocks(), ["White 3:00", "Black 2:42"], "plus the 2-second increment");
  h.clock(179_000);
  assert.equal(h.result, null);
  h.clock(1_000);
  assert.deepEqual(h.result, { winners: ["black"], reason: "White ran out of time.", points: { black: 1 } });
  assert.equal(go(h, "white", "g1", "f3").ok, false, "the game is over");
});

test("running out of time is a draw if the other side could never mate", () => {
  for (const [fen, reason] of [
    ["r3k3/8/8/8/8/8/8/1N2K3 w - -", "Black ran out of time. White can't mate: a draw."],
    ["r3k3/8/8/8/8/8/8/R3K3 w - -", "Black ran out of time."],
  ] as const) {
    const h = fromFen(fen);
    // fromFen uses the default options; start a clock by hand.
    h.edit((s) => Object.assign(s, { clock: { white: 60_000, black: 60_000 }, since: 0 }));
    const piece = h.table.objects({ zone: "board" }).find((o) => o.proto !== "white-king" && o.owner === "white")!;
    assert.ok(h.hints("white", piece.id).length);
    assert.ok(h.move("white", piece.id, h.hints("white", piece.id)[0]!).ok);
    h.clock(60_000);
    assert.equal(h.result?.reason, reason);
  }
});

test("a series swaps colours each game and keeps score by player", () => {
  const h = harness(game, { options: { series: 2 }, players: ["ana", "ben"] });
  assert.deepEqual(h.players, { white: "ana", black: "ben" });
  line(h, "f2-f3", "e7-e5", "g2-g4", "d8-h4"); // fool's mate: ben wins
  assert.equal(h.match.game, 2);
  assert.deepEqual(h.players, { white: "ben", black: "ana" }, "colours swapped");
  assert.deepEqual(h.match.carry, { score: { ana: 0, ben: 1 } });
  assert.equal(h.match.history[0]!.result.reason, "Checkmate. Game 1 of 2: ana 0, ben 1.");
  assert.deepEqual(h.match.history[0]!.players, { white: "ana", black: "ben" });
  assert.equal(h.table.objects({ zone: "board" }).length, 32, "a fresh board");

  assert.ok(h.press("white", "offer-draw").ok);
  assert.ok(h.press("black", "accept-draw").ok);
  assert.deepEqual(h.result, {
    winners: ["white"],
    reason: "Draw agreed. ben wins the series: ben 1½, ana ½.",
    points: { white: 0.5, black: 0.5 },
  });
});
