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
      for (let key2 of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key2) && key2 !== except)
          __defProp(to, key2, { get: () => from[key2], enumerable: !(desc = __getOwnPropDesc(from, key2)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

  // games/hexbugs/game.ts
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
  function sameCell(a, b) {
    return a.col === b.col && a.row === b.row;
  }

  // games/hexbugs/game.ts
  var COLS = 15;
  var ROWS = 13;
  var CELL = 4.2;
  var MIDDLE = { col: 7, row: 6 };
  var IVORY = "#ece3cf";
  var EBONY = "#2a2825";
  var tile = (color, image2) => ({
    appearance: {
      shape: "token",
      // Corner to corner, a little under a cell, so tiles side by side don't touch.
      diameter: Math.round(CELL * 0.95 * 2 / Math.sqrt(3) * 100) / 100,
      height: 1.1,
      sides: 6,
      color,
      image: image2
    },
    physics: false
  });
  var image = (path) => ({ kind: "image", path });
  var manifest = defineManifest({
    id: "org.tabletop.hexbugs",
    name: "Hexbugs",
    about: "Plays like Hive, a game by John Yianni.",
    version: "0.1.0",
    sdk: 0,
    seats: [
      { id: "white", name: "White", color: "#eee", side: 0 },
      { id: "black", name: "Black", color: "#222", side: 180 }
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
      "black-ant": image("black-ant.svg")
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
      "black-ant": tile(EBONY, "black-ant")
    },
    zones: {
      // Room for a hive 13 wide; it's moved back to the middle as it grows.
      // The queen, two beetles and two more beetles on top make five.
      board: { kind: "grid", shape: "hex", at: [0, 0], cols: COLS, rows: ROWS, cell: CELL, capacity: 5 },
      "white-bugs": { kind: "area", at: [0, 33], size: [44, 12] },
      "black-bugs": { kind: "area", at: [0, -33], size: [44, 12], rotation: 180 }
    }
  });
  var BUGS = ["queen", "beetle", "spider", "grasshopper", "ant"];
  var COUNT = { queen: 1, beetle: 2, spider: 2, grasshopper: 3, ant: 3 };
  var NAME = { white: "White", black: "Black" };
  var A = { queen: "their queen", beetle: "a beetle", spider: "a spider", grasshopper: "a grasshopper", ant: "an ant" };
  var MOVES = {
    queen: "Moves one cell.",
    beetle: "Moves one cell, and may climb onto the hive. A bug under it is stuck.",
    spider: "Moves exactly three cells around the hive, never back the way it came.",
    grasshopper: "Jumps in a straight line over the bugs beside it, to the first gap.",
    ant: "Moves any number of cells around the hive."
  };
  var other = (seat) => seat === "white" ? "black" : "white";
  var bugOf = (proto) => proto.slice(proto.indexOf("-") + 1);
  var reserve = (seat) => `${seat}-bugs`;
  var DIRS = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];
  var toHex = (c) => [c.col - (c.row - (c.row & 1)) / 2, c.row];
  var toCell = ([q, r]) => ({ col: q + (r - (r & 1)) / 2, row: r });
  var key = ([q, r]) => `${q},${r}`;
  var parse = (k) => k.split(",").map(Number);
  var add = (a, b) => [a[0] + b[0], a[1] + b[1]];
  function stacksOf(table) {
    const board = table.grid("board");
    const out = /* @__PURE__ */ new Map();
    for (const o of table.objects({ zone: "board" })) {
      const cell = board.cellOf(o.location);
      const k = key(toHex(cell));
      if (out.has(k)) continue;
      out.set(k, board.at(cell).map((t) => ({ id: t.id, owner: t.owner, bug: bugOf(t.proto) })));
    }
    return out;
  }
  var height = (s, h) => s.get(key(h))?.length ?? 0;
  var topOf = (s, h) => s.get(key(h))?.at(-1);
  function lift(s, h) {
    const out = new Map(s);
    const stack = s.get(key(h));
    if (stack.length > 1) out.set(key(h), stack.slice(0, -1));
    else out.delete(key(h));
    return out;
  }
  function connected(s) {
    const first = s.keys().next();
    if (first.done) return true;
    const seen = /* @__PURE__ */ new Set([first.value]);
    const todo = [parse(first.value)];
    while (todo.length) {
      const h = todo.pop();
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
  function slides(s, h) {
    const out = [];
    for (let i = 0; i < 6; i++) {
      const to = add(h, DIRS[i]);
      if (height(s, to)) continue;
      const left = height(s, add(h, DIRS[(i + 5) % 6])) > 0;
      const right = height(s, add(h, DIRS[(i + 1) % 6])) > 0;
      if (left !== right) out.push(to);
    }
    return out;
  }
  function movesFrom(s, from) {
    const bug = topOf(s, from).bug;
    const rest = lift(s, from);
    if (height(s, from) === 1 && !connected(rest)) return [];
    switch (bug) {
      case "queen":
        return slides(rest, from);
      case "ant": {
        const seen = /* @__PURE__ */ new Map([[key(from), from]]);
        const todo = [from];
        while (todo.length) {
          for (const next of slides(rest, todo.pop())) {
            if (seen.has(key(next))) continue;
            seen.set(key(next), next);
            todo.push(next);
          }
        }
        seen.delete(key(from));
        return [...seen.values()];
      }
      case "spider": {
        const ends = /* @__PURE__ */ new Map();
        const path = /* @__PURE__ */ new Set([key(from)]);
        const walk = (h, steps) => {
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
        const out = [];
        for (const d of DIRS) {
          let h = add(from, d);
          if (!height(rest, h)) continue;
          while (height(rest, h)) h = add(h, d);
          out.push(h);
        }
        return out;
      }
      case "beetle": {
        const out = [];
        const below = height(rest, from);
        for (let i = 0; i < 6; i++) {
          const to = add(from, DIRS[i]);
          const there = height(rest, to);
          const left = height(rest, add(from, DIRS[(i + 5) % 6]));
          const right = height(rest, add(from, DIRS[(i + 1) % 6]));
          if (below === 0 && there === 0) {
            if (left > 0 !== right > 0) out.push(to);
          } else if (Math.min(left, right) <= Math.max(below, there)) {
            out.push(to);
          }
        }
        return out;
      }
    }
  }
  function placements(s, seat) {
    if (s.size === 0) return [toHex(MIDDLE)];
    const mine = [...s.values()].some((stack) => stack.some((t) => t.owner === seat));
    const out = /* @__PURE__ */ new Map();
    for (const k of s.keys()) {
      for (const d of DIRS) {
        const h = add(parse(k), d);
        if (height(s, h) || out.has(key(h))) continue;
        const tops = DIRS.map((e) => topOf(s, add(h, e))).filter((t) => t !== void 0);
        if (!mine || tops.every((t) => t.owner === seat)) out.set(key(h), h);
      }
    }
    return [...out.values()];
  }
  var queenIn = (table, seat) => table.objects({ proto: `${seat}-queen`, zone: "board" }).length > 0;
  var queenDue = (table, state, seat) => !queenIn(table, seat) && state.turns[seat] >= 3;
  function targets(table, state, seat, object) {
    if (object.owner !== seat || !object.proto) return [];
    const board = table.grid("board");
    const s = stacksOf(table);
    const at = board.cellOf(object.location);
    let found;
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
  function canAct(table, state, seat) {
    const tried = /* @__PURE__ */ new Set();
    for (const o of [...table.pile(reserve(seat)).objects, ...table.objects({ owner: seat, zone: "board" })]) {
      const inReserve = !table.grid("board").cellOf(o.location);
      if (inReserve && tried.has(o.proto)) continue;
      if (inReserve) tried.add(o.proto);
      if (targets(table, state, seat, o).length) return true;
    }
    return false;
  }
  function surrounded(table) {
    const s = stacksOf(table);
    const board = table.grid("board");
    const out = [];
    for (const seat of ["white", "black"]) {
      const queen = table.objects({ proto: `${seat}-queen`, zone: "board" })[0];
      const at = queen && board.cellOf(queen.location);
      if (at && DIRS.every((d) => height(s, add(toHex(at), d)) > 0)) out.push(seat);
    }
    return out;
  }
  function recentre(table) {
    const board = table.grid("board");
    const stacks = /* @__PURE__ */ new Map();
    for (const o of table.objects({ zone: "board" })) {
      const cell = board.cellOf(o.location);
      stacks.set(`${cell.col},${cell.row}`, { cell, ids: board.at(cell).map((t) => t.id) });
    }
    const cells = [...stacks.values()].map((s) => s.cell);
    if (!cells.length) return;
    const cols = cells.map((c) => c.col);
    const rows = cells.map((c) => c.row);
    const [left, right, near, far] = [Math.min(...cols), Math.max(...cols), Math.min(...rows), Math.max(...rows)];
    const EDGE = 2;
    if (left >= EDGE && right < COLS - EDGE && near >= EDGE && far < ROWS - EDGE) return;
    const dr = Math.round(((ROWS - 1) / 2 - (near + far) / 2) / 2) * 2;
    const dc = Math.round((COLS - 1) / 2 - (left + right) / 2);
    if (!dr && !dc) return;
    for (const { cell, ids } of stacks.values()) {
      for (const id of ids) table.move(id, { zone: "board", cell: { col: cell.col + dc, row: cell.row + dr } });
    }
  }
  function why(table, state, seat, object, placing) {
    const bug = bugOf(object.proto);
    const s = stacksOf(table);
    if (placing) {
      if (queenDue(table, state, seat) && bug !== "queen") return "Your queen must come in by your fourth turn.";
      if (s.size === 0) return "The first bug goes in the middle.";
      if (s.size === 1) return "The second bug goes next to the first.";
      return "A new bug must touch your own bugs, and none of your opponent's.";
    }
    if (!queenIn(table, seat)) return "Bring in your queen before moving any bugs.";
    const at = toHex(table.grid("board").cellOf(object.location));
    if (topOf(s, at)?.id !== object.id) return "That bug is stuck under a beetle.";
    if (height(s, at) === 1 && !connected(lift(s, at))) return "Moving that bug would split the hive in two.";
    return `Not there. The ${bug}: ${MOVES[bug].toLowerCase()}`;
  }
  var game_default = defineGame(manifest, {
    setup({ table, setActive }) {
      for (const seat of ["white", "black"]) {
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
        placing ? `${NAME[seat]} brings in ${A[bug]}` : `${NAME[seat]} moves ${A[bug]}${climbed ? " onto the hive" : ""}`
      );
      state.turns[seat] += 1;
      recentre(table);
      const lost = surrounded(table);
      if (lost.length === 2) {
        ctx.end({ winners: [], reason: "Both queens are surrounded." });
        return;
      }
      if (lost.length === 1) {
        const winner = other(lost[0]);
        ctx.end({ winners: [winner], reason: `${NAME[lost[0]]}'s queen is surrounded.`, points: { [winner]: 1 } });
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
      return targets(table, state, seat, o).map((cell) => ({ zone: "board", cell }));
    },
    status(seat, { table, state, result }) {
      if (result) return result.winners.length ? `${NAME[result.winners[0]]} wins` : "Draw";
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
            { kind: "table", rows: BUGS.map((bug) => [`${bug[0].toUpperCase()}${bug.slice(1)} ×${COUNT[bug]}`, MOVES[bug]]) },
            text("Bugs slide around the hive and can't squeeze through gaps; only the grasshopper jumps. The hive must never come apart.", "muted"),
            text("New bugs touch only your own. Your queen must be in by your fourth turn, and nothing moves until she is.", "muted"),
            text("Surround the other queen on all six sides to win.", "strong"),
            text(manifest.about, "muted")
          ]
        }
      ];
    }
  });
  return __toCommonJS(game_exports);
})();
