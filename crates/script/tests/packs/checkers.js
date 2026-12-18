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

  // games/checkers/game.ts
  var SIZE = 8;
  var CELL = 5;
  var manifest = defineManifest({
    id: "org.tabletop.checkers",
    name: "Checkers",
    version: "0.1.0",
    sdk: 0,
    seats: [
      { id: "black", name: "Black", color: "#222", side: 0 },
      { id: "red", name: "Red", color: "#c22", side: 180 }
    ],
    assets: {
      board: { kind: "image", path: "board.png" }
    },
    prototypes: {
      board: {
        appearance: { shape: "board", size: [SIZE * CELL + 4, SIZE * CELL + 4], thickness: 1.5, image: "board" },
        fixed: true
      },
      "black-piece": {
        appearance: { shape: "token", diameter: 4, height: 0.8, color: "#222" },
        states: { man: {}, king: { height: 1.6 } },
        physics: false
      },
      "red-piece": {
        appearance: { shape: "token", diameter: 4, height: 0.8, color: "#c22" },
        states: { man: {}, king: { height: 1.6 } },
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
    objects: [{ proto: "board", at: { free: [0, 0, 0] } }]
  });
  var other = (seat) => seat === "black" ? "red" : "black";
  var forward = (seat) => seat === "black" ? 1 : -1;
  var crownRow = (seat) => seat === "black" ? SIZE - 1 : 0;
  function directions(piece) {
    const f = forward(piece.owner);
    const dirs = [[-1, f], [1, f]];
    if (piece.state === "king") dirs.push([-1, -f], [1, -f]);
    return dirs;
  }
  function captures(board, piece) {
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
    return table.objects({ owner: seat, zone: "board" }).some((p) => captures(board, p).length > 0);
  }
  function targets(table, state, piece) {
    if (piece.owner !== state.turn) return [];
    const board = table.grid("board");
    if (state.jumping) return state.jumping === piece.id ? captures(board, piece) : [];
    return mustCapture(table, state.turn) ? captures(board, piece) : steps(board, piece);
  }
  function hasAnyMove(table, seat) {
    const s = { turn: seat, jumping: null };
    return table.objects({ owner: seat, zone: "board" }).some((p) => targets(table, s, p).length > 0);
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
      return { turn: "black", jumping: null };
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
      if (jumped && !crowned && captures(board, moved).length > 0) {
        state.jumping = moved.id;
        return;
      }
      state.jumping = null;
      state.turn = other(seat);
      ctx.setActive([state.turn]);
      if (!hasAnyMove(table, state.turn)) {
        ctx.end({ winners: [seat], reason: `${NAME[state.turn]} has no legal move.`, points: { [seat]: 1 } });
      }
    },
    hints(seat, object, { table, state }) {
      const piece = table.object(object);
      if (!piece || piece.owner !== seat) return [];
      return targets(table, state, piece).map((cell) => ({ zone: "board", cell }));
    },
    status(seat, { state, result }) {
      if (result) return result.winners.length ? `${NAME[result.winners[0]]} wins` : "Draw";
      if (seat !== state.turn) return `${NAME[state.turn]} to move`;
      return state.jumping ? "Keep jumping" : "Your move";
    }
  });
  return __toCommonJS(game_exports);
})();
