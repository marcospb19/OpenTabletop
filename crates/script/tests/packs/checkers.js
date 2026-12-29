"use strict";
var pack = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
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

  // games/checkers/game.ts
  var game_exports = {};
  __export(game_exports, {
    QUIET: () => QUIET,
    default: () => game_default
  });

  // sdk/src/index.ts
  function defineManifest(manifest2) {
    return manifest2;
  }
  function defineGame(manifest2, rules) {
    return rules ? { manifest: manifest2, rules } : { manifest: manifest2 };
  }
  function sameCell(a, b) {
    return a.col === b.col && a.row === b.row;
  }
  function cellName(cell) {
    return String.fromCharCode(97 + cell.col) + (cell.row + 1);
  }

  // games/checkers/think.ts
  var SIZE = 8;
  var LEVELS = {
    easy: { ahead: 1, positions: 500, slips: 25 },
    medium: { ahead: 3, positions: 1e3, slips: 0 },
    hard: { ahead: 30, positions: 1200, slips: 0 }
  };
  var named = (squares2, side) => squares2.filter((_, i) => (i + Math.floor(i / SIZE)) % 2 === 0).map((v) => "RrobB"[v + 2]).join("") + (side === 1 ? "b" : "r");
  var WIDE = SIZE + 2;
  var EDGE = 9;
  var at = (square) => (Math.floor(square / SIZE) + 1) * WIDE + square % SIZE + 1;
  var squareAt = (c) => (Math.floor(c / WIDE) - 1) * SIZE + c % WIDE - 1;
  var rowOf = (c) => Math.floor(c / WIDE) - 1;
  var DARK = Array.from({ length: SIZE * SIZE }, (_, i) => i).filter((i) => (i + Math.floor(i / SIZE)) % 2 === 0).map(at);
  var WAYS = { [1]: [WIDE - 1, WIDE + 1, -WIDE - 1, -WIDE + 1], [-1]: [-WIDE - 1, -WIDE + 1, WIDE - 1, WIDE + 1] };
  var CROWN = { [1]: SIZE - 1, [-1]: 0 };
  var MAN = 100;
  var KING = 150;
  var WIN = 1e5;
  var AS_GOOD = 3;
  var MAN_AT = new Array(WIDE * WIDE).fill(0);
  var KING_AT = new Array(WIDE * WIDE).fill(0);
  for (const c of DARK) {
    const [col, row2] = [c % WIDE - 1, rowOf(c)];
    const inset = Math.min(col, SIZE - 1 - col, row2, SIZE - 1 - row2);
    MAN_AT[c] = MAN + (row2 === 0 ? 10 : row2 * 2 + (row2 === 6 ? 8 : 0)) + (col >= 2 && col <= 5 ? 3 : 0);
    KING_AT[c] = KING + inset * 4;
  }
  var turned = (c) => WIDE * WIDE - 1 - c;
  var ENOUGH = /* @__PURE__ */ Symbol("enough");
  function jumps(board, side, piece, c, path, out) {
    const ways = WAYS[side];
    const count = piece === side ? 2 : 4;
    let more = false;
    for (let i = 0; i < count; i++) {
      const over = c + ways[i];
      const victim = board[over];
      if (victim * side >= 0 || victim === EDGE) continue;
      const to = over + ways[i];
      if (board[to] !== 0) continue;
      more = true;
      path.push(to);
      if (piece === side && rowOf(to) === CROWN[side]) out.push(path.slice());
      else {
        board[over] = 0;
        jumps(board, side, piece, to, path, out);
        board[over] = victim;
      }
      path.pop();
    }
    if (!more && path.length > 1) out.push(path.slice());
  }
  function capturesOf(board, side, from = DARK) {
    const out = [];
    const ways = WAYS[side];
    for (let k = 0; k < from.length; k++) {
      const c = from[k];
      const piece = board[c];
      if (piece * side <= 0) continue;
      const count = piece === side ? 2 : 4;
      for (let i = 0; i < count; i++) {
        const way = ways[i];
        const victim = board[c + way];
        if (victim * side >= 0 || victim === EDGE || board[c + 2 * way] !== 0) continue;
        board[c] = 0;
        jumps(board, side, piece, c, [c], out);
        board[c] = piece;
        break;
      }
    }
    return out;
  }
  function stepsOf(board, side) {
    const out = [];
    const ways = WAYS[side];
    for (let k = 0; k < DARK.length; k++) {
      const c = DARK[k];
      const piece = board[c];
      if (piece * side <= 0) continue;
      const count = piece === side ? 2 : 4;
      for (let i = 0; i < count; i++) if (board[c + ways[i]] === 0) out.push([c, c + ways[i]]);
    }
    return out;
  }
  var captures = (turn) => Math.abs(rowOf(turn[1]) - rowOf(turn[0])) === 2;
  function take(board, side, turn) {
    const piece = board[turn[0]];
    const last = turn[turn.length - 1];
    const taken = [piece];
    board[turn[0]] = 0;
    if (captures(turn)) {
      for (let i = 1; i < turn.length; i++) {
        const over = (turn[i - 1] + turn[i]) / 2;
        taken.push(board[over]);
        board[over] = 0;
      }
    }
    board[last] = piece === side && rowOf(last) === CROWN[side] ? 2 * side : piece;
    return taken;
  }
  function undo(board, turn, taken) {
    board[turn[turn.length - 1]] = 0;
    for (let i = 1; i < taken.length; i++) board[(turn[i - 1] + turn[i]) / 2] = taken[i];
    board[turn[0]] = taken[0];
  }
  function judge(board) {
    let [black, red] = [0, 0];
    for (let i = 0; i < DARK.length; i++) {
      const c = DARK[i];
      const piece = board[c];
      if (piece === 0) continue;
      if (piece > 0) black += piece === 1 ? MAN_AT[c] : KING_AT[c];
      else red += piece === -1 ? MAN_AT[turned(c)] : KING_AT[turned(c)];
    }
    const ahead = black - red;
    const all = black + red;
    const worth = ahead + Math.round(ahead * MAN * 4 / (all + MAN));
    if (all > 10 * MAN || Math.abs(ahead) < MAN / 2) return worth;
    return worth - Math.sign(ahead) * apart(board, ahead > 0 ? 1 : -1);
  }
  function apart(board, side) {
    let total = 0;
    for (const c of DARK) {
      if (board[c] !== 2 * side) continue;
      for (const d of DARK) {
        if (board[d] * side < 0) total += Math.max(Math.abs(rowOf(c) - rowOf(d)), Math.abs(c % WIDE - d % WIDE));
      }
    }
    return total;
  }
  function best(board, side, turns, { ahead, positions }, before) {
    const killers = [];
    const search = (side2, ahead2, far, low, high) => {
      if (positions-- <= 0) throw ENOUGH;
      let turns2 = capturesOf(board, side2);
      const quiet = turns2.length === 0;
      if (ahead2 <= 0 && quiet) return side2 * judge(board);
      if (quiet) {
        turns2 = stepsOf(board, side2);
        if (turns2.length === 0) return far - WIN;
        const killer = turns2.findIndex((t) => t[0] * 100 + t[1] === killers[far]);
        if (killer > 0) [turns2[0], turns2[killer]] = [turns2[killer], turns2[0]];
      }
      for (let i = 0; i < turns2.length; i++) {
        const turn = turns2[i];
        const taken = take(board, side2, turn);
        const worth = -search(side2 === 1 ? -1 : 1, ahead2 - 1, far + 1, -high, -low);
        undo(board, turn, taken);
        if (worth >= high) {
          if (quiet) killers[far] = turn[0] * 100 + turn[1];
          return worth;
        }
        if (worth > low) low = worth;
      }
      return low;
    };
    const start = board.slice();
    let found = turns;
    for (let depth = 1; depth <= ahead; depth++) {
      let top = -WIN;
      const worths = /* @__PURE__ */ new Map();
      try {
        for (const turn of turns) {
          const taken = take(board, side, turn);
          const squares2 = DARK.reduce((all, c) => (all[squareAt(c)] = board[c], all), new Array(SIZE * SIZE).fill(0));
          const seen = before.has(named(squares2, side === 1 ? -1 : 1));
          const worth = seen ? 0 : -search(side === 1 ? -1 : 1, depth - 1, 1, -WIN, AS_GOOD + 1 - top);
          undo(board, turn, taken);
          worths.set(turn, worth);
          top = Math.max(top, worth);
        }
      } catch (e) {
        if (e !== ENOUGH) throw e;
        start.forEach((piece, c) => board[c] = piece);
        break;
      }
      const settled = Math.abs(top) > WIN / 2;
      found = turns.filter((t) => worths.get(t) >= top - (settled ? 0 : AS_GOOD));
      turns = [...turns].sort((a, b) => worths.get(b) - worths.get(a));
      if (settled) break;
    }
    return found;
  }
  function choose(squares2, side, jumping, before, level, random) {
    const thinking = typeof level === "string" ? LEVELS[level] : level;
    const board = new Array(WIDE * WIDE).fill(EDGE);
    squares2.forEach((piece, i) => board[at(i)] = piece);
    let turns = capturesOf(board, side, jumping === null ? DARK : [at(jumping)]);
    if (turns.length === 0) turns = stepsOf(board, side);
    const any = turns.length === 1 || random.int(1, 100) <= thinking.slips;
    const [from, to] = random.pick(any ? turns : best(board, side, turns, thinking, before));
    return { from: squareAt(from), to: squareAt(to) };
  }

  // games/checkers/game.ts
  var CELL = 5;
  var KING2 = { height: 1.6, ring: "#d8b13a" };
  var manifest = defineManifest({
    id: "org.tabletop.checkers",
    name: "Checkers",
    about: "Simple moves, forced jumps, and kings that go both ways!",
    version: "0.1.0",
    sdk: 0,
    seats: [
      { id: "black", name: "Black", color: "#222", side: 0 },
      { id: "red", name: "Red", color: "#c22", side: 180 }
    ],
    assets: {
      cover: { kind: "image", path: "cover.webp" },
      board: { kind: "image", path: "board.svg" }
    },
    prototypes: {
      board: {
        appearance: { shape: "board", size: [SIZE * CELL + 4, SIZE * CELL + 4], thickness: 1.5, image: "board" },
        fixed: true
      },
      "black-piece": {
        appearance: { shape: "token", diameter: 4, height: 0.8, color: "#222" },
        states: { man: {}, king: KING2 },
        physics: false
      },
      "red-piece": {
        appearance: { shape: "token", diameter: 4, height: 0.8, color: "#c22" },
        states: { man: {}, king: KING2 },
        physics: false
      }
    },
    zones: {
      board: {
        kind: "grid",
        at: [0, 0],
        cols: SIZE,
        rows: SIZE,
        cell: CELL,
        // Row 0 is black's back row; a1 is dark.
        mask: Array.from({ length: SIZE }, (_, row2) => (row2 % 2 === 0 ? "x." : ".x").repeat(SIZE / 2))
      },
      "taken-by-black": { kind: "area", at: [28, 10], size: [10, 20] },
      "taken-by-red": { kind: "area", at: [-28, -10], size: [10, 20] }
    },
    objects: [{ proto: "board", at: { free: [0, 0, 0] } }],
    options: {
      level: { label: "How well the computer plays", choices: ["easy", "medium", "hard"], default: "medium" }
    }
  });
  var QUIET = 80;
  var other = (seat) => seat === "black" ? "red" : "black";
  var forward = (seat) => seat === "black" ? 1 : -1;
  var crownRow = (seat) => seat === "black" ? SIZE - 1 : 0;
  function directions(piece) {
    const f = forward(piece.owner);
    const dirs = [[-1, f], [1, f]];
    if (piece.state === "king") dirs.push([-1, -f], [1, -f]);
    return dirs;
  }
  function captures2(board, piece) {
    const from = board.cellOf(piece.location);
    if (!from) return [];
    const out = [];
    for (const [dc, dr] of directions(piece)) {
      const over = { col: from.col + dc, row: from.row + dr };
      const land = { col: from.col + 2 * dc, row: from.row + 2 * dr };
      const victim = board.top(over);
      if (victim && victim.owner !== piece.owner && board.usable(land) && !board.top(land)) out.push(land);
    }
    return out;
  }
  function steps(board, piece) {
    const from = board.cellOf(piece.location);
    if (!from) return [];
    return directions(piece).map(([dc, dr]) => ({ col: from.col + dc, row: from.row + dr })).filter((to) => board.usable(to) && !board.top(to));
  }
  function mustCapture(table, seat) {
    const board = table.grid("board");
    return table.objects({ owner: seat, zone: "board" }).some((p) => captures2(board, p).length > 0);
  }
  function targets(table, state, piece) {
    if (piece.owner !== state.turn) return [];
    const board = table.grid("board");
    if (state.jumping) return state.jumping === piece.id ? captures2(board, piece) : [];
    return mustCapture(table, state.turn) ? captures2(board, piece) : steps(board, piece);
  }
  function hasAnyMove(table, seat) {
    const s = { turn: seat, jumping: null, history: [] };
    return table.objects({ owner: seat, zone: "board" }).some((p) => targets(table, s, p).length > 0);
  }
  var SIDE = { black: 1, red: -1 };
  function squares(table) {
    const out = new Array(SIZE * SIZE).fill(0);
    const board = table.grid("board");
    for (const piece of table.objects({ zone: "board" })) {
      const { col, row: row2 } = board.cellOf(piece.location);
      if (piece.owner) out[col + row2 * SIZE] = SIDE[piece.owner] * (piece.state === "king" ? 2 : 1);
    }
    return out;
  }
  var NAME = { black: "Black", red: "Red" };
  var game_default = defineGame(manifest, {
    setup({ table, setActive }) {
      for (const seat of ["black", "red"]) {
        const rows = seat === "black" ? [0, 1, 2] : [5, 6, 7];
        for (const row2 of rows) {
          for (let col = 0; col < SIZE; col++) {
            if ((col + row2) % 2 !== 0) continue;
            table.spawn(`${seat}-piece`, { zone: "board", cell: { col, row: row2 } }, { owner: seat, state: "man" });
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
      const from = board.cellOf(intent.from);
      const to = board.cellOf(intent.to);
      if (!to) return ctx.reject("Pieces stay on the dark squares of the board.");
      if (!targets(table, state, piece).some((c) => sameCell(c, to))) {
        if (state.jumping) return ctx.reject("You must keep jumping with the same piece.");
        if (mustCapture(table, seat)) return ctx.reject("A capture is available, so you must take it.");
        return ctx.reject("Pieces move one square diagonally forward; kings move both ways.");
      }
      const jumped = Math.abs(to.row - from.row) === 2;
      if (jumped) {
        const victim = board.top({ col: (from.col + to.col) / 2, row: (from.row + to.row) / 2 });
        table.move(victim.id, { zone: seat === "black" ? "taken-by-black" : "taken-by-red" });
      }
      ctx.perform();
      const crowned = piece.state === "man" && to.row === crownRow(seat);
      const moved = crowned ? table.setState(piece.id, "king") : table.object(piece.id);
      ctx.log(`${NAME[seat]} ${cellName(from)}${jumped ? "×" : "–"}${cellName(to)}${crowned ? " (crowned)" : ""}`);
      if (jumped && !crowned && captures2(board, moved).length > 0) {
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
      return targets(table, state, piece).map((cell) => ({ zone: "board", cell }));
    },
    bot(seat, { table, state, options, random }) {
      const board = table.grid("board");
      const jumper = table.objects({ owner: seat, zone: "board" }).find((p) => p.id === state.jumping);
      const at2 = jumper ? board.cellOf(jumper.location) : null;
      const jumping = at2 ? at2.col + at2.row * SIZE : null;
      const { from, to } = choose(squares(table), SIDE[seat], jumping, new Set(state.history), options.level, random);
      const cell = (square) => ({ col: square % SIZE, row: Math.floor(square / SIZE) });
      return { kind: "move", object: board.top(cell(from)).id, to: { zone: "board", cell: cell(to) } };
    },
    status(seat, { state, result }) {
      if (result) return result.winners.length ? `${NAME[result.winners[0]]} wins` : "Draw";
      if (seat !== state.turn) return `${NAME[state.turn]} to move`;
      return state.jumping ? "Keep jumping" : "Your move";
    }
  });
  return __toCommonJS(game_exports);
})();
