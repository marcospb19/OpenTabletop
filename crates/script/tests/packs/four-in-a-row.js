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

  // games/four-in-a-row/game.ts
  var game_exports = {};
  __export(game_exports, {
    default: () => game_default
  });

  // sdk/src/ui.ts
  var text = (text2, tone) => tone === void 0 ? { kind: "text", text: text2 } : { kind: "text", text: text2, tone };

  // sdk/src/index.ts
  function defineManifest(manifest2) {
    return manifest2;
  }
  function defineGame(manifest2, rules) {
    return rules ? { manifest: manifest2, rules } : { manifest: manifest2 };
  }

  // games/four-in-a-row/game.ts
  var COLS = 7;
  var ROWS = 6;
  var CELL = 5;
  var DISCS = COLS * ROWS / 2;
  var disc = (color, image2, win) => ({
    appearance: { shape: "token", diameter: 4.4, height: 0.9, color, image: image2 },
    // Lit up when the disc is part of the winning line.
    states: { disc: {}, won: { image: win } },
    physics: false
  });
  var image = (path) => ({ kind: "image", path });
  var manifest = defineManifest({
    id: "org.tabletop.four-in-a-row",
    name: "Four in a Row",
    about: "Plays like Connect Four, a game by Howard Wexler and Ned Strongin.",
    version: "0.1.0",
    sdk: 0,
    // Both players sit in front of the frame.
    seats: [
      { id: "red", name: "Red", color: "#d23a32", side: 0 },
      { id: "yellow", name: "Yellow", color: "#e8b923", side: 0 }
    ],
    assets: {
      cover: image("cover.svg"),
      frame: image("frame.svg"),
      red: image("red.svg"),
      "red-won": image("red-won.svg"),
      yellow: image("yellow.svg"),
      "yellow-won": image("yellow-won.svg")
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
          upright: true
        },
        fixed: true
      },
      "red-disc": disc("#d23a32", "red", "red-won"),
      "yellow-disc": disc("#f0c23a", "yellow", "yellow-won")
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
        drop: { red: "red-discs", yellow: "yellow-discs" }
      },
      // In front of the frame, where both players can reach them.
      "red-discs": { kind: "area", at: [-10.5, 12], size: [18, 12] },
      "yellow-discs": { kind: "area", at: [10.5, 12], size: [18, 12] }
    },
    objects: [{ proto: "frame", at: { free: [0, 0, -4] } }]
  });
  var NAME = { red: "Red", yellow: "Yellow" };
  var other = (seat) => seat === "red" ? "yellow" : "red";
  var supply = (seat) => seat === "red" ? "red-discs" : "yellow-discs";
  function holes(table) {
    const frame = table.grid("frame");
    return Array.from(
      { length: COLS },
      (_, col) => Array.from({ length: ROWS }, (_2, row2) => frame.top({ col, row: row2 })?.owner ?? null)
    );
  }
  function landing(table, col) {
    const row2 = holes(table)[col].indexOf(null);
    return row2 < 0 ? null : { col, row: row2 };
  }
  function landings(table) {
    const out = [];
    for (let col = 0; col < COLS; col++) {
      const at = landing(table, col);
      if (at) out.push(at);
    }
    return out;
  }
  var LINES = [
    [1, 0],
    [0, 1],
    [1, 1],
    [1, -1]
  ];
  function line(grid, at, seat) {
    const mine = (col, row2) => grid[col]?.[row2] === seat;
    for (const [dc, dr] of LINES) {
      const cells = [at];
      for (const sign of [1, -1]) {
        for (let k = 1; mine(at.col + sign * k * dc, at.row + sign * k * dr); k++) {
          cells.push({ col: at.col + sign * k * dc, row: at.row + sign * k * dr });
        }
      }
      if (cells.length >= 4) return cells;
    }
    return null;
  }
  var game_default = defineGame(manifest, {
    setup({ table, setActive }) {
      for (const seat of ["red", "yellow"]) {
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
      if (at.row !== to.row) table.move(piece.id, { zone: "frame", cell: at });
      ctx.log(`${NAME[seat]} drops a disc in column ${at.col + 1}`);
      const won = line(holes(table), at, seat);
      if (won) {
        for (const cell of won) table.setState(frame.top(cell).id, "won");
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
      return landings(table).map((cell) => ({ zone: "frame", cell }));
    },
    status(seat, { state, result }) {
      if (result) return result.winners.length ? `${NAME[result.winners[0]]} wins` : "Draw";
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
            text(manifest.about, "muted")
          ]
        }
      ];
    }
  });
  return __toCommonJS(game_exports);
})();
