"use strict";
var pack = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __export = (target, all) => {
    for (var name2 in all)
      __defProp(target, name2, { get: all[name2], enumerable: true });
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

  // games/chess/game.ts
  var game_exports = {};
  __export(game_exports, {
    default: () => game_default,
    internals: () => internals
  });

  // sdk/src/ui.ts
  var text = (text2, tone, short) => ({
    kind: "text",
    text: text2,
    ...tone === void 0 ? {} : { tone },
    ...short === void 0 ? {} : { short }
  });
  var button = (id, label, opts = {}) => ({
    kind: "button",
    id,
    label,
    ...opts
  });

  // sdk/src/index.ts
  function defineManifest(manifest2) {
    return manifest2;
  }
  function defineGame(manifest2, rules) {
    return rules ? { manifest: manifest2, rules } : { manifest: manifest2 };
  }
  function cellName(cell) {
    return String.fromCharCode(97 + cell.col) + (cell.row + 1);
  }

  // games/chess/game.ts
  var COLORS = ["white", "black"];
  var TYPES = ["pawn", "knight", "bishop", "rook", "queen", "king"];
  var LETTER = { pawn: "", knight: "N", bishop: "B", rook: "R", queen: "Q", king: "K" };
  var manifest = defineManifest({
    id: "org.tabletop.chess",
    name: "Chess",
    about: "You know this one 😎",
    version: "0.1.0",
    sdk: 0,
    seats: [
      { id: "white", name: "White", color: "#eee", side: 0 },
      { id: "black", name: "Black", color: "#222", side: 180 }
    ],
    assets: {
      cover: { kind: "image", path: "cover.webp" },
      board: { kind: "image", path: "board.svg" },
      ...Object.fromEntries(
        COLORS.flatMap((c) => TYPES.map((t) => [`${c}-${t}`, { kind: "model", path: `${c}-${t}.glb` }]))
      )
    },
    prototypes: {
      board: { appearance: { shape: "board", size: [44, 44], thickness: 1.5, image: "board" }, fixed: true },
      ...Object.fromEntries(
        COLORS.flatMap((c) => TYPES.map((t) => [`${c}-${t}`, { appearance: { shape: "model", model: `${c}-${t}` }, physics: false }]))
      )
    },
    zones: {
      // Row 0 is rank 1, column 0 is file a.
      board: { kind: "grid", at: [0, 0], cols: 8, rows: 8, cell: 5 },
      "taken-by-white": { kind: "area", at: [30, 10], size: [10, 20] },
      "taken-by-black": { kind: "area", at: [-30, -10], size: [10, 20] }
    },
    objects: [{ proto: "board", at: { free: [0, 0, 0] } }],
    options: {
      clock: { label: "Clock (minutes + seconds a move)", choices: ["none", "3+2", "5+0", "10+5"], default: "none" },
      series: { label: "Games, swapping colours", choices: [1, 2, 4, 6], default: 1 }
    }
  });
  var other = (c) => c === "white" ? "black" : "white";
  var NAME = { white: "White", black: "Black" };
  var sq = (c, r) => r * 8 + c;
  var colOf = (s) => s % 8;
  var rowOf = (s) => Math.floor(s / 8);
  var cellOf = (s) => ({ col: colOf(s), row: rowOf(s) });
  var name = (s) => cellName(cellOf(s));
  var squareOf = (loc) => "cell" in loc && loc.zone === "board" ? sq(loc.cell.col, loc.cell.row) : null;
  function boardOf(table) {
    const board = Array(64).fill(null);
    for (const o of table.objects({ zone: "board" })) {
      const [color, type] = o.proto.split("-");
      board[squareOf(o.location)] = { color, type, id: o.id };
    }
    return board;
  }
  var KNIGHT = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]];
  var KING = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
  var ROOK = [[1, 0], [0, 1], [-1, 0], [0, -1]];
  var BISHOP = [[1, 1], [-1, 1], [-1, -1], [1, -1]];
  var on = (c, r) => c >= 0 && c < 8 && r >= 0 && r < 8;
  var forward = (c) => c === "white" ? 1 : -1;
  function attacked(board, s, by) {
    const c = colOf(s);
    const r = rowOf(s);
    const is = (cc, rr, ...types) => {
      const p = on(cc, rr) ? board[sq(cc, rr)] : null;
      return !!p && p.color === by && types.includes(p.type);
    };
    const back = -forward(by);
    if (is(c - 1, r + back, "pawn") || is(c + 1, r + back, "pawn")) return true;
    if (KNIGHT.some(([dc, dr]) => is(c + dc, r + dr, "knight"))) return true;
    if (KING.some(([dc, dr]) => is(c + dc, r + dr, "king"))) return true;
    const ray = (dirs, types) => dirs.some(([dc, dr]) => {
      for (let cc = c + dc, rr = r + dr; on(cc, rr); cc += dc, rr += dr) {
        const p = board[sq(cc, rr)];
        if (p) return p.color === by && types.includes(p.type);
      }
      return false;
    });
    return ray(ROOK, ["rook", "queen"]) || ray(BISHOP, ["bishop", "queen"]);
  }
  function pseudoMoves(board, st) {
    const me = st.turn;
    const out = [];
    const add = (from, to, piece, extra = {}) => {
      const victim = board[to];
      out.push({ from, to, piece, capture: victim ? to : null, castle: null, promotes: false, ...extra });
    };
    for (let from = 0; from < 64; from++) {
      const p = board[from];
      if (!p || p.color !== me) continue;
      const c = colOf(from);
      const r = rowOf(from);
      const free = (cc, rr) => on(cc, rr) && !board[sq(cc, rr)];
      const enemy = (cc, rr) => on(cc, rr) && board[sq(cc, rr)]?.color === other(me);
      const steps = (dirs, slide) => {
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
        case "knight":
          steps(KNIGHT, false);
          break;
        case "bishop":
          steps(BISHOP, true);
          break;
        case "rook":
          steps(ROOK, true);
          break;
        case "queen":
          steps([...ROOK, ...BISHOP], true);
          break;
        case "king": {
          steps(KING, false);
          const home = me === "white" ? 0 : 7;
          const [k, q] = me === "white" ? ["K", "Q"] : ["k", "q"];
          const safe = (...cols) => cols.every((cc) => !attacked(board, sq(cc, home), other(me)));
          const empty = (...cols) => cols.every((cc) => !board[sq(cc, home)]);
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
  function make(board, m) {
    const b = [...board];
    if (m.capture !== null) b[m.capture] = null;
    b[m.to] = b[m.from];
    b[m.from] = null;
    if (m.castle) {
      const home = rowOf(m.from);
      const [rf, rt] = m.castle === "K" ? [7, 5] : [0, 3];
      b[sq(rt, home)] = b[sq(rf, home)];
      b[sq(rf, home)] = null;
    }
    return b;
  }
  var kingOf = (board, color) => board.findIndex((p) => p?.color === color && p.type === "king");
  function legalMoves(board, st) {
    return pseudoMoves(board, st).filter((m) => {
      const after = make(board, m);
      return !attacked(after, kingOf(after, st.turn), other(st.turn));
    });
  }
  function advance(st, m) {
    let castling = st.castling;
    const lose = (s, rights) => {
      if (m.from === s || m.to === s) castling = castling.replace(new RegExp(`[${rights}]`, "g"), "");
    };
    lose(sq(4, 0), "KQ");
    lose(sq(7, 0), "K");
    lose(sq(0, 0), "Q");
    lose(sq(4, 7), "kq");
    lose(sq(7, 7), "k");
    lose(sq(0, 7), "q");
    const double = m.piece.type === "pawn" && Math.abs(rowOf(m.to) - rowOf(m.from)) === 2;
    return {
      castling,
      ep: double ? (m.from + m.to) / 2 : null,
      halfmove: m.piece.type === "pawn" || m.capture !== null ? 0 : st.halfmove + 1
    };
  }
  var inCheck = (board, color) => attacked(board, kingOf(board, color), other(color));
  function keyOf(board, st) {
    const pieces = board.map((p) => p ? p.color === "white" ? LETTER[p.type] || "P" : (LETTER[p.type] || "P").toLowerCase() : ".").join("");
    const ep = st.ep !== null && legalMoves(board, st).some((m) => m.to === st.ep && m.piece.type === "pawn") ? st.ep : "-";
    return `${pieces} ${st.turn} ${st.castling || "-"} ${ep}`;
  }
  function insufficient(board) {
    const rest = board.filter((p) => p && p.type !== "king");
    return rest.length === 0 || rest.length === 1 && (rest[0].type === "bishop" || rest[0].type === "knight");
  }
  function cannotMate(board, color) {
    const rest = board.filter((p) => p && p.color === color && p.type !== "king");
    return rest.length === 0 || rest.length === 1 && (rest[0].type === "bishop" || rest[0].type === "knight");
  }
  var repetitions = (st) => st.history.filter((k) => k === st.history.at(-1)).length;
  var canClaim = (st) => repetitions(st) >= 3 || st.halfmove >= 100;
  function findMove(table, st, id, from, to) {
    return legalMoves(boardOf(table), st).find((m) => m.piece.id === id && m.from === from && m.to === to);
  }
  var CLOCKS = { "3+2": [3, 2], "5+0": [5, 0], "10+5": [10, 5] };
  function timeLeft(st, color, now) {
    const left = st.clock[color];
    return color === st.turn && st.since !== null ? Math.max(0, left - (now - st.since)) : left;
  }
  var showTime = (ms) => {
    const s = Math.ceil(ms / 1e3);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  };
  var seriesOf = (ctx) => ctx.match.carry ?? { score: Object.fromEntries(ctx.seats.map((s) => [ctx.players[s], 0])) };
  var half = (n) => n % 1 ? `${Math.floor(n) || ""}½` : `${n}`;
  function conclude(ctx, winner, reason) {
    ctx.timer("flag", null);
    const points = winner ? { [winner]: 1 } : { white: 0.5, black: 0.5 };
    const games = ctx.options.series;
    if (games === 1) return ctx.end({ winners: winner ? [winner] : [], reason, points });
    const score = { ...seriesOf(ctx).score };
    for (const c of COLORS) score[ctx.players[c]] += points[c] ?? 0;
    const tally = COLORS.map((c) => `${ctx.players[c]} ${half(score[ctx.players[c]])}`).join(", ");
    if (ctx.match.game < games) {
      return ctx.end({
        winners: winner ? [winner] : [],
        reason: `${reason} Game ${ctx.match.game} of ${games}: ${tally}.`,
        points,
        next: { carry: { score }, rotateSeats: true }
      });
    }
    const best = Math.max(...COLORS.map((c) => score[ctx.players[c]]));
    const winners = COLORS.filter((c) => score[ctx.players[c]] === best);
    ctx.end({
      winners: winners.length === 1 ? winners : [],
      reason: `${reason} ${winners.length === 1 ? `${ctx.players[winners[0]]} wins the series` : "The series is drawn"}: ${tally}.`,
      points
    });
  }
  var game_default = defineGame(manifest, {
    setup({ table, options, setActive }) {
      const back = ["rook", "knight", "bishop", "queen", "king", "bishop", "knight", "rook"];
      for (const color of COLORS) {
        const [home, pawns] = color === "white" ? [0, 1] : [7, 6];
        back.forEach((type, col) => table.spawn(`${color}-${type}`, { zone: "board", cell: { col, row: home } }, { owner: color }));
        for (let col = 0; col < 8; col++) table.spawn(`${color}-pawn`, { zone: "board", cell: { col, row: pawns } }, { owner: color });
      }
      const minutes = options.clock === "none" ? null : CLOCKS[options.clock][0] * 6e4;
      const st = {
        turn: "white",
        castling: "KQkq",
        ep: null,
        halfmove: 0,
        history: [],
        promoting: null,
        pending: null,
        drawOffer: null,
        clock: minutes === null ? null : { white: minutes, black: minutes },
        since: null
      };
      st.history.push(keyOf(boardOf(table), st));
      setActive(["white"]);
      return st;
    },
    handle(intent, ctx) {
      const { table, state } = ctx;
      const me = state.turn;
      const activate = () => ctx.setActive(state.drawOffer && state.drawOffer !== state.turn ? [state.turn, state.drawOffer] : [state.turn]);
      const finish = (text2) => {
        if (state.clock && ctx.options.clock !== "none") {
          if (state.since !== null) state.clock[me] = timeLeft(state, me, ctx.now) + CLOCKS[ctx.options.clock][1] * 1e3;
          state.since = ctx.now;
        }
        state.turn = other(me);
        if (state.clock) ctx.timer("flag", state.clock[state.turn]);
        activate();
        const board = boardOf(table);
        state.history.push(keyOf(board, state));
        const moves = legalMoves(board, state);
        const check = inCheck(board, state.turn);
        ctx.log(`${text2}${check ? moves.length ? "+" : "#" : ""}`);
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
          state.clock[me] = 0;
          const flagged = `${NAME[me]} ran out of time.`;
          return cannotMate(boardOf(table), other(me)) ? conclude(ctx, null, `${flagged} ${NAME[other(me)]} can't mate: a draw.`) : conclude(ctx, other(me), flagged);
        }
        case "button": {
          const [action, arg] = intent.button.split(":");
          switch (action) {
            case "promote": {
              const pawn = table.object(state.promoting);
              table.remove(pawn.id);
              table.spawn(`${me}-${arg}`, pawn.location, { owner: me });
              state.promoting = null;
              finish(`${state.pending}=${LETTER[arg]}`);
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
          if (m.capture !== null) table.move(boardOf(table)[m.capture].id, { zone: `taken-by-${me}` });
          if (m.castle) {
            const home = rowOf(from);
            const [rf, rt] = m.castle === "K" ? [7, 5] : [0, 3];
            const rook = table.grid("board").top({ col: rf, row: home });
            table.move(rook.id, { zone: "board", cell: { col: rt, row: home } });
          }
          ctx.perform();
          Object.assign(state, advance(state, m));
          if (state.drawOffer === me) state.drawOffer = null;
          const text2 = m.castle ? m.castle === "K" ? "O-O" : "O-O-O" : `${LETTER[m.piece.type]}${name(from)}${m.capture !== null ? "×" : "–"}${name(to)}`;
          if (m.promotes) {
            state.promoting = m.piece.id;
            state.pending = text2;
            return;
          }
          return finish(text2);
        }
      }
    },
    hints(seat, object, { table, state }) {
      const piece = table.object(object);
      if (!piece || seat !== state.turn || piece.owner !== seat || state.promoting) return [];
      return legalMoves(boardOf(table), state).filter((m) => m.piece.id === object).map((m) => ({ zone: "board", cell: cellOf(m.to) }));
    },
    status(seat, { table, state, result }) {
      if (result) return result.winners.length ? `${NAME[result.winners[0]]} wins. ${result.reason}` : `Draw. ${result.reason}`;
      if (state.drawOffer && seat === state.drawOffer) return `${NAME[other(seat)]} offers a draw`;
      if (seat !== state.turn) return `${NAME[state.turn]} to move`;
      if (state.promoting) return "Choose a piece for your pawn";
      return inCheck(boardOf(table), state.turn) ? "Your move: you are in check" : "Your move";
    },
    ui(seat, ctx) {
      const { state, result } = ctx;
      const panels = [];
      const info = [];
      if (state.clock) {
        for (const c of COLORS) info.push(text(`${NAME[c]} ${showTime(timeLeft(state, c, ctx.now))}`, c === state.turn && !result ? "strong" : "normal"));
      }
      if (ctx.options.series > 1) {
        const { score } = seriesOf(ctx);
        info.push(
          text(`Game ${ctx.match.game} of ${ctx.options.series}`, "muted"),
          ...COLORS.map((c) => text(`${ctx.players[c]} (${NAME[c]}): ${half(score[ctx.players[c]])}`))
        );
      }
      if (info.length) panels.push({ id: "info", place: "left", body: info });
      if (result || seat === null) return panels;
      panels.push({ id: "resign", place: "top", body: [button("resign", "Resign", { confirm: "Yes, resign", icon: "flag" })] });
      const actions = [];
      if (state.drawOffer === null) actions.push(button("offer-draw", "Offer a draw"));
      if (seat === state.turn && canClaim(state)) actions.push(button("claim-draw", "Claim a draw", { primary: true }));
      if (actions.length) panels.push({ id: "actions", place: "bottom", body: actions });
      if (seat === state.turn && state.promoting) {
        panels.push({
          id: "promote",
          title: "Promote to",
          place: "modal",
          body: ["queen", "rook", "bishop", "knight"].map((t) => button(`promote:${t}`, t[0].toUpperCase() + t.slice(1), { primary: t === "queen" }))
        });
      }
      if (seat === state.drawOffer) {
        panels.push({
          id: "draw-offer",
          title: `${NAME[other(seat)]} offers a draw`,
          place: "modal",
          body: [button("accept-draw", "Accept"), button("decline-draw", "Decline", { primary: true })]
        });
      }
      return panels;
    }
  });
  var internals = { legalMoves, make, advance, other };
  return __toCommonJS(game_exports);
})();
