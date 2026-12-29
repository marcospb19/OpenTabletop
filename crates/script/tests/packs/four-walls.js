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

  // games/four-walls/game.ts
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
  function sameCell(a, b) {
    return a.col === b.col && a.row === b.row;
  }

  // games/four-walls/think.ts
  var SIZE = 7;
  var WIDE = 8;
  var EASY = { ahead: 1, wide: 0, positions: 0, slips: 30 };
  var MEDIUM = { ahead: 2, wide: Infinity, positions: 2e3, slips: 0 };
  var LEVELS = {
    easy: [EASY, EASY],
    medium: [MEDIUM, MEDIUM],
    hard: [
      { ahead: 4, wide: 12, positions: 8e3, slips: 0 },
      { ahead: 4, wide: 4, positions: 2500, slips: 0 }
    ]
  };
  var thinkingOf = (level, position) => typeof level === "string" ? LEVELS[level][position.breaks.length - 2] : level;
  var KEEP = 6;
  var WON = 1e3;
  var STEPS = [1, WIDE, -1, -WIDE];
  var onBoard = (square) => square >= 0 && square < SIZE * WIDE && (square & 7) < SIZE;
  var side = (square, way) => way < 2 ? 2 * square + way : 2 * (square + STEPS[way]) + way - 2;
  var gap = (b, wall) => wall >= 0 && (b.gaps[(wall & 1) * 2 + (wall >> 6)] >>> (wall >> 1 & 31) & 1) === 1;
  var toggle = (b, wall) => b.gaps[(wall & 1) * 2 + (wall >> 6)] ^= 1 << (wall >> 1 & 31);
  function boardOf(position) {
    const b = { gaps: [1061109567, 4144959, 2139062143, 32639], on: new Array(SIZE * WIDE).fill(-1), pieces: [], breaks: [...position.breaks] };
    for (const piece of position.pieces) b.on[piece.at] = b.pieces.push({ ...piece }) - 1;
    for (const wall of position.walls) toggle(b, wall);
    return b;
  }
  var WHOLE = { moved: null, breaking: false, choices: [] };
  function turnsOf(b, player2, done) {
    const out = [];
    const build = (from, to, breaks) => {
      for (let way = 0; way < 4; way++) {
        const wall = side(to, way);
        if (gap(b, wall) || wall === breaks) out.push({ from, to, breaks, wall });
      }
    };
    if (done.moved !== null) {
      if (done.choices.length) for (const wall of done.choices) build(done.moved, done.moved, wall);
      else build(done.moved, done.moved, null);
      return out;
    }
    const moves = (breaking) => {
      for (const piece of b.pieces) {
        if (piece.owner !== player2) continue;
        const seen = [];
        const walk = (at, way, through, first) => {
          const to = at + STEPS[way];
          if (!onBoard(to) || b.on[to] !== -1) return;
          const wall = side(at, way);
          if (!gap(b, wall)) {
            if (!breaking || through !== null) return;
            through = wall;
          }
          if (!breaking || through !== null) {
            const key2 = to * 128 + (through ?? 127);
            if (!seen.includes(key2)) {
              seen.push(key2);
              build(piece.at, to, through);
            }
          }
          if (!first) return;
          if (!piece.round) walk(to, way, through, false);
          else for (const turned of [way + 1 & 3, way + 3 & 3]) walk(to, turned, through, false);
        };
        for (let way = 0; way < 4; way++) walk(piece.at, way, null, true);
      }
    };
    if (!done.breaking) moves(false);
    if (done.breaking || b.breaks[player2] > 0) moves(true);
    return out;
  }
  function take(b, turn) {
    const piece = b.on[turn.from];
    b.on[turn.from] = -1;
    b.on[turn.to] = piece;
    b.pieces[piece].at = turn.to;
    if (turn.breaks !== null) {
      toggle(b, turn.breaks);
      b.breaks[b.pieces[piece].owner] -= 1;
    }
    toggle(b, turn.wall);
  }
  function undo(b, turn) {
    const piece = b.on[turn.to];
    toggle(b, turn.wall);
    if (turn.breaks !== null) {
      toggle(b, turn.breaks);
      b.breaks[b.pieces[piece].owner] += 1;
    }
    b.on[turn.to] = -1;
    b.on[turn.from] = piece;
    b.pieces[piece].at = turn.from;
  }
  function bits(n) {
    n -= n >>> 1 & 1431655765;
    n = (n & 858993459) + (n >>> 2 & 858993459);
    return Math.imul(n + (n >>> 4) & 252645135, 16843009) >>> 24;
  }
  var upper = 0;
  function spread(b, lo2, hi2) {
    const right = b.gaps[0];
    const rightUp = b.gaps[1];
    const below = b.gaps[2];
    const belowUp = b.gaps[3];
    upper = hi2 | (hi2 & rightUp) << 1 | hi2 >>> 1 & rightUp | (hi2 & belowUp) << 8 | hi2 >>> 8 & belowUp | (lo2 & below) >>> 24;
    return lo2 | (lo2 & right) << 1 | lo2 >>> 1 & right | (lo2 & below) << 8 | (lo2 >>> 8 | hi2 << 24) & below;
  }
  var worth = [];
  var shared = false;
  var lo = [];
  var hi = [];
  var moreLo = [];
  var moreHi = [];
  var freeLo = [];
  var freeHi = [];
  var nearLo = [];
  var nearHi = [];
  var sureLo = [];
  var sureHi = [];
  function judge(b) {
    const players = b.breaks.length;
    worth.length = players;
    let allLo = 0;
    let allHi = 0;
    for (let p = 0; p < players; p++) lo[p] = hi[p] = nearLo[p] = nearHi[p] = sureLo[p] = sureHi[p] = 0;
    for (let i = 0; i < b.pieces.length; i++) {
      const piece = b.pieces[i];
      if (piece.at < 32) lo[piece.owner] |= 1 << piece.at;
      else hi[piece.owner] |= 1 << piece.at - 32;
    }
    for (let p = 0; p < players; p++) {
      allLo |= lo[p];
      allHi |= hi[p];
    }
    for (let p = 0; p < players; p++) {
      freeLo[p] = ~(allLo & ~lo[p]);
      freeHi[p] = ~(allHi & ~hi[p]);
    }
    const right = b.gaps[0];
    const rightUp = b.gaps[1];
    const below = b.gaps[2];
    const belowUp = b.gaps[3];
    for (let going = true; going; ) {
      going = false;
      let anyLo = 0;
      let anyHi = 0;
      let bothLo = 0;
      let bothHi = 0;
      let anyNextLo = 0;
      let anyNextHi = 0;
      let bothNextLo = 0;
      let bothNextHi = 0;
      for (let p = 0; p < players; p++) {
        const l = lo[p];
        const h = hi[p];
        const ml = (l | (l & right) << 1 | l >>> 1 & right | (l & below) << 8 | (l >>> 8 | h << 24) & below) & freeLo[p];
        const mh = (h | (h & rightUp) << 1 | h >>> 1 & rightUp | (h & belowUp) << 8 | h >>> 8 & belowUp | (l & below) >>> 24) & freeHi[p];
        if (ml !== l || mh !== h) going = true;
        moreLo[p] = ml;
        moreHi[p] = mh;
        bothLo |= anyLo & l;
        bothHi |= anyHi & h;
        anyLo |= l;
        anyHi |= h;
        bothNextLo |= anyNextLo & ml;
        bothNextHi |= anyNextHi & mh;
        anyNextLo |= ml;
        anyNextHi |= mh;
      }
      for (let p = 0; p < players; p++) {
        nearLo[p] |= lo[p] & ~bothLo;
        nearHi[p] |= hi[p] & ~bothHi;
        sureLo[p] |= lo[p] & ~bothNextLo;
        sureHi[p] |= hi[p] & ~bothNextHi;
        lo[p] = moreLo[p];
        hi[p] = moreHi[p];
      }
    }
    for (let p = 0; p < players; p++) worth[p] = bits(nearLo[p]) + bits(nearHi[p]) + bits(sureLo[p]) + bits(sureHi[p]);
    shared = meet(players);
    if (!shared) {
      for (let p = 0; p < players; p++) {
        for (; ; ) {
          const more = spread(b, lo[p], hi[p]);
          if (more === lo[p] && upper === hi[p]) break;
          lo[p] = more;
          hi[p] = upper;
        }
      }
      shared = meet(players);
    }
    if (shared) {
      for (let p = 0; p < players; p++) worth[p] += KEEP * b.breaks[p];
      return;
    }
    let first = 0;
    let level = false;
    for (let p = 1; p < players; p++) {
      if (worth[p] > worth[first]) [first, level] = [p, false];
      else if (worth[p] === worth[first]) level = true;
    }
    if (!level) worth[first] += WON;
  }
  function meet(players) {
    for (let p = 1; p < players; p++) {
      for (let q = 0; q < p; q++) if ((lo[p] & lo[q]) !== 0 || (hi[p] & hi[q]) !== 0) return true;
    }
    return false;
  }
  function lead(player2, all = worth) {
    let best2 = -Infinity;
    for (let p = 0; p < all.length; p++) if (p !== player2 && all[p] > best2) best2 = all[p];
    return all[player2] - best2;
  }
  var left = 0;
  var wide = 0;
  var killer = null;
  var same = (a, b) => a.wall === b.wall && a.to === b.to && a.from === b.from && a.breaks === b.breaks;
  function tried(b, mover, turns) {
    const all = turns.map((turn) => {
      take(b, turn);
      judge(b);
      undo(b, turn);
      left--;
      return { turn, worth: worth.slice(), lead: lead(mover), over: !shared };
    });
    return all.sort((x, y) => y.lead - x.lead);
  }
  function best(b, mover, turns, ahead, low, high) {
    const players = b.breaks.length;
    let top = null;
    if (ahead <= 1) {
      const likely = killer ? turns.findIndex((turn) => same(turn, killer)) : -1;
      if (likely > 0) [turns[0], turns[likely]] = [turns[likely], turns[0]];
      for (let i = 0; i < turns.length; i++) {
        const turn = turns[i];
        take(b, turn);
        judge(b);
        undo(b, turn);
        left--;
        const by = lead(mover);
        if (top && by <= top.lead) continue;
        top = { turn, worth: worth.slice(), lead: by, over: !shared };
        if (by >= high) break;
      }
      if (top) killer = top.turn;
      return top;
    }
    for (const found of tried(b, mover, turns).slice(0, wide)) {
      if (top && left <= 0) break;
      if (!found.over) {
        take(b, found.turn);
        const sure = top ? Math.max(low, top.lead) : low;
        for (let k = 1; k < players; k++) {
          const next = (mover + k) % players;
          const answer = best(b, next, turnsOf(b, next, WHOLE), ahead - 1, players === 2 ? -high : -Infinity, players === 2 ? -sure : Infinity);
          if (!answer) continue;
          found.worth = answer.worth;
          found.lead = lead(mover, answer.worth);
          break;
        }
        undo(b, found.turn);
        if (top && left <= 0) break;
      }
      if (!top || found.lead > top.lead) top = found;
      if (top.lead >= high) break;
    }
    return top;
  }
  var SLIP = 6;
  var slipped = (count, random) => random.int(0, Math.min(SLIP, Math.ceil(count / 2)) - 1);
  function choose(position, player2, done, level, random) {
    const thinking = thinkingOf(level, position);
    const b = boardOf(position);
    const turns = random.shuffle(turnsOf(b, player2, done));
    if (turns.length < 2) return turns[0] ?? null;
    if (random.int(1, 100) <= thinking.slips) return tried(b, player2, turns)[slipped(turns.length, random)].turn;
    left = thinking.positions;
    wide = thinking.wide;
    killer = null;
    return best(b, player2, turns, thinking.ahead, -Infinity, Infinity).turn;
  }
  var inset = (square) => Math.min(square & 7, square >> 3, SIZE - 1 - (square & 7), SIZE - 1 - (square >> 3));
  function place(position, player2, level, random) {
    const b = boardOf(position);
    const piece = b.pieces.push({ owner: player2, round: false, at: 0 }) - 1;
    const squares = random.shuffle(b.on.flatMap((on, square) => on === -1 && onBoard(square) ? [square] : [])).map((square) => {
      b.pieces[piece].at = square;
      judge(b);
      return { square, worth: lead(player2) * 4 + inset(square) };
    });
    squares.sort((x, y) => y.worth - x.worth);
    const slip = random.int(1, 100) <= thinkingOf(level, position).slips;
    return squares[slip ? slipped(squares.length, random) : 0].square;
  }

  // games/four-walls/game.ts
  var SEATS = ["red", "blue", "yellow"];
  var CELL = 6;
  var COLOR = { red: "#d23a32", blue: "#2f6fd0", yellow: "#e8b923" };
  var NAME = { red: "Red", blue: "Blue", yellow: "Yellow" };
  var SIDE = { red: 0, blue: 180, yellow: 90 };
  var image = (path) => ({ kind: "image", path });
  var perSeat = (suffix, make) => Object.fromEntries(SEATS.map((s) => [`${s}-${suffix}`, make(s)]));
  var tray = (seat) => {
    const FAR = 29;
    const at = { red: [0, FAR], blue: [0, -FAR], yellow: [-FAR, 0] };
    return { kind: "area", at: at[seat], size: [24, 6], rotation: SIDE[seat] };
  };
  var manifest = defineManifest({
    id: "org.tabletop.four-walls",
    name: "Four Walls",
    about: "Plays like Wall Go II, from The Devil's Plan.",
    version: "0.1.0",
    sdk: 0,
    seats: [
      { id: "red", name: NAME.red, color: COLOR.red, side: SIDE.red },
      { id: "blue", name: NAME.blue, color: COLOR.blue, side: SIDE.blue },
      { id: "yellow", name: NAME.yellow, color: COLOR.yellow, side: SIDE.yellow }
    ],
    minPlayers: 2,
    assets: {
      cover: image("cover.webp"),
      board: image("board.svg"),
      ...perSeat("square", (s) => image(`${s}-square.svg`)),
      ...perSeat("round", (s) => image(`${s}-round.svg`)),
      ...perSeat("wall", (s) => image(`${s}-wall.svg`))
    },
    prototypes: {
      // The squares and a 2 cm border, with their names on it.
      board: { appearance: { shape: "board", size: [SIZE * CELL + 4, SIZE * CELL + 4], thickness: 1, image: "board" }, fixed: true },
      // A block: a tile with four sides would stand on its corner.
      ...perSeat("square", (s) => ({
        appearance: { shape: "board", size: [3.8, 3.8], thickness: 1.5, image: `${s}-square`, color: COLOR[s] },
        physics: false
      })),
      ...perSeat("round", (s) => ({
        appearance: { shape: "token", diameter: 4.1, height: 1.5, image: `${s}-round`, color: COLOR[s] },
        physics: false
      })),
      ...perSeat("wall", (s) => ({
        appearance: { shape: "board", size: [5.6, 2.4], thickness: 0.7, image: `${s}-wall`, color: COLOR[s], upright: true },
        // Having moved, you click where you want it.
        ready: true,
        physics: false
      }))
    },
    zones: {
      // Before the walls' grids, which lie over it: a loose drop means a square.
      board: { kind: "grid", at: [0, 0], cols: SIZE, rows: SIZE, cell: CELL },
      /** Walls between rows: (col, row) is between rows `row` and `row + 1`. */
      "walls-across": { kind: "grid", at: [0, 0], cols: SIZE, rows: SIZE - 1, cell: CELL },
      /**
       * Walls between columns: the same, turned a quarter, and the walls in it with
       * it. (col, row) is between the board's columns `row` and `row + 1`, on its row
       * `SIZE - 1 - col`.
       */
      "walls-along": { kind: "grid", at: [0, 0], cols: SIZE, rows: SIZE - 1, cell: CELL, rotation: 90 },
      /** Pieces to place; then, for whoever has moved, the wall to build. */
      ...perSeat("tray", tray)
    },
    objects: [{ proto: "board", at: { free: [0, 0, 0] } }],
    options: {
      turnTime: { label: "Seconds a turn", choices: [60, 90, 120, "none"], default: 90 },
      level: { label: "How well the computer plays", choices: ["easy", "medium", "hard"], default: "medium" }
    }
  });
  var SIGN = { square: "□", round: "○" };
  var key = (c) => `${c.col},${c.row}`;
  var wallKey = (w) => `${w.zone}:${key(w.cell)}`;
  var squareName = (c) => `${String.fromCharCode(65 + c.col)}${SIZE - c.row}`;
  var STEPS2 = [[1, 0], [0, 1], [-1, 0], [0, -1]];
  var onBoard2 = (c) => c.col >= 0 && c.row >= 0 && c.col < SIZE && c.row < SIZE;
  var step = (c, [dc, dr]) => ({ col: c.col + dc, row: c.row + dr });
  function wallBetween(a, b) {
    return a.col === b.col ? { zone: "walls-across", cell: { col: a.col, row: Math.min(a.row, b.row) } } : { zone: "walls-along", cell: { col: SIZE - 1 - a.row, row: Math.min(a.col, b.col) } };
  }
  function sidesOf({ zone, cell }) {
    if (zone === "walls-across") return [cell, step(cell, [0, 1])];
    const a = { col: cell.row, row: SIZE - 1 - cell.col };
    return [a, step(a, [1, 0])];
  }
  var squaresBeside = (w) => sidesOf(w).map(squareName).join(" and ");
  var kindOf = (proto) => proto.slice(proto.indexOf("-") + 1);
  function positionOf(table) {
    const pieces = /* @__PURE__ */ new Map();
    for (const o of table.objects({ zone: "board" })) {
      const at = table.grid("board").cellOf(o.location);
      pieces.set(key(at), { owner: o.owner, kind: kindOf(o.proto), at });
    }
    const walls = /* @__PURE__ */ new Set();
    for (const zone of ["walls-across", "walls-along"]) {
      for (const o of table.objects({ zone })) walls.add(wallKey({ zone, cell: table.grid(zone).cellOf(o.location) }));
    }
    return { pieces, walls };
  }
  var freeSides = (p, at) => STEPS2.map((s) => step(at, s)).filter(onBoard2).map((next) => wallBetween(at, next)).filter((w) => !p.walls.has(wallKey(w)));
  function movesFrom(p, from, breaking) {
    const { kind } = p.pieces.get(key(from));
    const out = /* @__PURE__ */ new Map();
    const walk = (at, by, through, first) => {
      const to = step(at, by);
      if (!onBoard2(to) || p.pieces.has(key(to))) return;
      const side2 = wallBetween(at, to);
      if (p.walls.has(wallKey(side2))) {
        if (!breaking || through) return;
        through = side2;
      }
      if (!breaking || through) out.set(`${key(to)} ${through ? wallKey(through) : ""}`, { from, to, breaks: through });
      if (!first) return;
      const [dc, dr] = by;
      if (kind === "square") walk(to, by, through, false);
      else for (const turned of [[dr, dc], [-dr, -dc]]) walk(to, turned, through, false);
    };
    for (const by of STEPS2) walk(from, by, null, true);
    return [...out.values()];
  }
  var movesOf = (p, seat, breaking) => [...p.pieces.values()].filter((o) => o.owner === seat).flatMap((o) => movesFrom(p, o.at, breaking));
  function areasOf(p) {
    const seen = /* @__PURE__ */ new Set();
    const out = [];
    for (let col = 0; col < SIZE; col++) {
      for (let row2 = 0; row2 < SIZE; row2++) {
        if (seen.has(key({ col, row: row2 }))) continue;
        seen.add(key({ col, row: row2 }));
        const squares = [{ col, row: row2 }];
        const owners = /* @__PURE__ */ new Set();
        const pieces = [];
        for (const at of squares) {
          const piece = p.pieces.get(key(at));
          if (piece) {
            owners.add(piece.owner);
            pieces.push(at);
          }
          for (const s of STEPS2) {
            const next = step(at, s);
            if (!onBoard2(next) || seen.has(key(next)) || p.walls.has(wallKey(wallBetween(at, next)))) continue;
            seen.add(key(next));
            squares.push(next);
          }
        }
        out.push({ size: squares.length, owners: [...owners], pieces });
      }
    }
    return out;
  }
  function landOf(areas, seat) {
    const sizes = areas.filter((a) => a.owners.length === 1 && a.owners[0] === seat).map((a) => a.size);
    return { total: sizes.reduce((a, b) => a + b, 0), largest: Math.max(0, ...sizes) };
  }
  var trayOf = (seat) => `${seat}-tray`;
  var inTray = (o, seat) => "zone" in o.location && o.location.zone === trayOf(seat);
  var emptySquares = (table) => table.grid("board").cells().filter((c) => !table.grid("board").top(c));
  function startClock(ctx) {
    const { state, options, now } = ctx;
    const seconds = options.turnTime;
    state.deadline = seconds === "none" ? null : now + seconds * 1e3;
    ctx.timer("tick", state.deadline === null ? null : 1e3);
  }
  function stopClock(ctx) {
    ctx.state.deadline = null;
    ctx.timer("tick", null);
  }
  function placed(ctx) {
    const { state } = ctx;
    const next = state.toPlace.shift();
    if (next === void 0) return begin(ctx, state.order);
    state.turn = next;
    ctx.setActive([next]);
    startClock(ctx);
  }
  function begin(ctx, seats) {
    const { table, state } = ctx;
    const position = positionOf(table);
    const passed = [];
    for (const seat of seats) {
      const free = movesOf(position, seat, false).length > 0;
      if (free || state.breaks[seat] > 0 && movesOf(position, seat, true).length > 0) {
        for (const s of passed) ctx.log(`${NAME[s]} can't move, and is passed over`);
        state.turn = seat;
        state.phase = "move";
        state.breaking = !free;
        ctx.setActive([seat]);
        startClock(ctx);
        return;
      }
      passed.push(seat);
    }
    finish(ctx, "Nobody can move.");
  }
  function moved(ctx, breaks) {
    const { table, state } = ctx;
    const seat = state.turn;
    if (breaks) {
      table.remove(table.grid(breaks.zone).top(breaks.cell).id);
      state.breaks[seat] -= 1;
      const [a, b] = sidesOf(breaks);
      ctx.log(`${NAME[seat]} breaks the wall between ${squareName(a)} and ${squareName(b)}`);
    }
    state.breaking = false;
    state.choices = [];
    state.phase = "build";
    table.spawn(`${seat}-wall`, { zone: trayOf(seat) }, { owner: seat });
  }
  function whyOver({ table, state }) {
    const position = positionOf(table);
    const shared2 = areasOf(position).filter((a) => a.owners.length > 1);
    if (!shared2.length) return "Everyone is walled off.";
    const stuck = shared2.every((a) => a.pieces.every((at) => !movesFrom(position, at, false).length));
    return stuck && state.order.every((s) => !state.breaks[s]) ? "Everyone is walled off or stuck." : null;
  }
  function after(order, seat) {
    const at = order.indexOf(seat) + 1;
    return [...order.slice(at), ...order.slice(0, at)];
  }
  function built(ctx) {
    const { state } = ctx;
    state.moved = null;
    const over = whyOver(ctx);
    if (over) return finish(ctx, over);
    begin(ctx, after(state.order, state.turn));
  }
  function resign(ctx, seat) {
    const { table, state } = ctx;
    const next = after(state.order, seat).filter((s) => s !== seat);
    state.order = state.order.filter((s) => s !== seat);
    state.resigned.push(seat);
    if (next.length === 1) {
      stopClock(ctx);
      return ctx.end({ winners: next, reason: `${NAME[seat]} resigned.`, points: { [next[0]]: 1 } });
    }
    ctx.log(`${NAME[seat]} resigns`);
    for (const zone of ["board", trayOf(seat)]) {
      for (const o of table.objects({ zone })) if (o.owner === seat) table.remove(o.id);
    }
    if (state.phase === "place") {
      state.toPlace = state.toPlace.filter((s) => s !== seat);
      if (state.turn === seat) placed(ctx);
      return;
    }
    const theirs = state.turn === seat;
    if (!theirs && state.phase !== "move") return;
    const over = whyOver(ctx);
    if (over) return finish(ctx, over);
    if (!theirs) return;
    state.moved = null;
    state.choices = [];
    begin(ctx, next);
  }
  function finish(ctx, why) {
    stopClock(ctx);
    const areas = areasOf(positionOf(ctx.table));
    const land = ctx.state.order.map((seat) => ({ seat, ...landOf(areas, seat) })).sort((a, b) => b.total - a.total || b.largest - a.largest);
    const best2 = land[0];
    const tally = land.map((l) => `${NAME[l.seat]} ${l.total}`).join(", ");
    if (best2.total === 0) return ctx.end({ winners: [], reason: `${why} Nobody has any land.` });
    const winners = land.filter((l) => l.total === best2.total && l.largest === best2.largest).map((l) => l.seat);
    const byLargest = land[winners.length]?.total === best2.total;
    ctx.end({
      winners,
      reason: `${why} ${tally}.${byLargest ? ` The largest single area, of ${best2.largest}, decides it.` : ""}`,
      points: Object.fromEntries(winners.map((s) => [s, 1]))
    });
  }
  function playForThem(ctx) {
    const { table, state, random } = ctx;
    const seat = state.turn;
    ctx.log(`${NAME[seat]} ran out of time`);
    if (state.phase === "place") {
      const piece = random.pick(table.pile(trayOf(seat)).objects);
      const cell = random.pick(emptySquares(table));
      table.move(piece.id, { zone: "board", cell });
      ctx.log(`${NAME[seat]} places ${SIGN[kindOf(piece.proto)]} on ${squareName(cell)}`);
      return placed(ctx);
    }
    if (state.phase === "move") {
      const position = positionOf(table);
      const free = movesOf(position, seat, false);
      const move = random.pick(free.length ? free : movesOf(position, seat, true));
      const piece = table.grid("board").top(move.from);
      table.move(piece.id, { zone: "board", cell: move.to });
      state.moved = move.to;
      ctx.log(`${NAME[seat]} moves ${SIGN[kindOf(piece.proto)]} to ${squareName(move.to)}`);
      moved(ctx, move.breaks);
    } else if (state.phase === "choose") {
      moved(ctx, random.pick(state.choices));
    }
    const wall = table.pile(trayOf(seat)).objects[0];
    const side2 = random.pick(freeSides(positionOf(table), state.moved));
    table.move(wall.id, side2);
    ctx.log(`${NAME[seat]} builds a wall between ${squaresBeside(side2)}`);
    built(ctx);
  }
  var squareOf = (c) => c.col + c.row * WIDE;
  var cellOf = (square) => ({ col: square % WIDE, row: Math.floor(square / WIDE) });
  var wallNumber = (w) => {
    const [a, b] = sidesOf(w);
    return 2 * squareOf(a) + (a.row === b.row ? 0 : 1);
  };
  var wallOf = (n) => {
    const a = cellOf(n >> 1);
    return wallBetween(a, step(a, n & 1 ? [0, 1] : [1, 0]));
  };
  function seenBy(table, state) {
    const board = table.grid("board");
    return {
      pieces: table.objects({ zone: "board" }).map((o) => ({
        owner: state.order.indexOf(o.owner),
        round: kindOf(o.proto) === "round",
        at: squareOf(board.cellOf(o.location))
      })),
      walls: ["walls-across", "walls-along"].flatMap(
        (zone) => table.objects({ zone }).map((o) => wallNumber({ zone, cell: table.grid(zone).cellOf(o.location) }))
      ),
      breaks: state.order.map((s) => state.breaks[s])
    };
  }
  var game_default = defineGame(manifest, {
    setup({ table, seats, random, setActive }) {
      const first = random.int(0, seats.length - 1);
      const order = [...seats.slice(first), ...seats.slice(0, first)];
      const duel = seats.length < 3;
      const fixed = [
        [{ col: 1, row: 5 }, { col: 5, row: 1 }],
        [{ col: 5, row: 5 }, { col: 1, row: 1 }]
      ];
      order.forEach((seat, i) => {
        for (const kind of duel ? ["square", "square"] : ["square", "round"]) {
          table.spawn(`${seat}-${kind}`, { zone: trayOf(seat) }, { owner: seat });
        }
        if (duel) for (const cell of fixed[i]) table.spawn(`${seat}-round`, { zone: "board", cell }, { owner: seat });
      });
      setActive([order[0]]);
      return {
        order,
        resigned: [],
        turn: order[0],
        phase: "place",
        toPlace: [...order.slice(1), ...order.toReversed()],
        moved: null,
        choices: [],
        breaks: Object.fromEntries(order.map((s) => [s, duel ? 0 : 1])),
        breaking: false,
        deadline: null
      };
    },
    handle(intent, ctx) {
      const { table, state } = ctx;
      if (intent.kind === "timeout") {
        if (state.deadline === null) return;
        if (ctx.now >= state.deadline) playForThem(ctx);
        else ctx.timer("tick", Math.min(1e3, state.deadline - ctx.now));
        return;
      }
      if (intent.kind === "button" && intent.button === "resign") return resign(ctx, intent.seat);
      const seat = state.turn;
      if (intent.seat !== seat) return ctx.reject("It isn't your turn.");
      if (intent.kind === "button") {
        if (intent.button === "break") state.breaking = !state.breaking;
        else moved(ctx, state.choices.find((w) => `break:${wallKey(w)}` === intent.button));
        return;
      }
      if (intent.kind !== "move") return ctx.reject("Move your pieces, and build walls.");
      const object = table.object(intent.object);
      if (object.owner !== seat) return ctx.reject("That isn't yours.");
      const kind = kindOf(object.proto);
      const board = table.grid("board");
      const from = board.cellOf(intent.from);
      const to = board.cellOf(intent.to);
      if (state.phase === "choose") return ctx.reject("First choose which wall to break.");
      if (state.phase === "build") {
        if (kind !== "wall") return ctx.reject("You have moved: now build a wall.");
        if (!inTray(object, seat)) return ctx.reject("A wall stays where it was built.");
        const target = intent.to;
        const free = freeSides(positionOf(table), state.moved);
        if (!("cell" in target) || !free.some((w) => w.zone === target.zone && sameCell(w.cell, target.cell))) {
          return ctx.reject("Build on a free side of the piece you moved.");
        }
        ctx.perform();
        ctx.log(`${NAME[seat]} builds a wall between ${squaresBeside(target)}`);
        return built(ctx);
      }
      if (kind === "wall") return ctx.reject("A wall stays where it was built.");
      if (state.phase === "place") {
        if (from) return ctx.reject("First everyone places their pieces.");
        if (!to || board.top(to)) return ctx.reject("Place it on an empty square.");
        ctx.perform();
        ctx.log(`${NAME[seat]} places ${SIGN[kind]} on ${squareName(to)}`);
        return placed(ctx);
      }
      const moves = to ? movesFrom(positionOf(table), from, state.breaking).filter((m) => sameCell(m.to, to)) : [];
      if (!to || !moves.length) {
        if (state.breaking) return ctx.reject("This move has to go through exactly one wall.");
        return ctx.reject(
          kind === "square" ? "□ moves one or two squares in a straight line, with nothing in its way." : "○ moves one square, and one more at a right angle if you like, with nothing in its way."
        );
      }
      ctx.perform();
      ctx.log(`${NAME[seat]} moves ${SIGN[kind]} to ${squareName(to)}`);
      state.moved = to;
      if (moves.length > 1) {
        state.phase = "choose";
        state.choices = moves.map((m) => m.breaks);
        return;
      }
      moved(ctx, moves[0].breaks);
    },
    hints(seat, object, { table, state, result }) {
      const o = table.object(object);
      if (result || seat !== state.turn || !o || o.owner !== seat) return [];
      const at = table.grid("board").cellOf(o.location);
      const squares = (cells) => cells.map((cell) => ({ zone: "board", cell }));
      switch (state.phase) {
        case "place":
          return inTray(o, seat) ? squares(emptySquares(table)) : [];
        case "move": {
          if (!at) return [];
          const to = new Map(movesFrom(positionOf(table), at, state.breaking).map((m) => [key(m.to), m.to]));
          return squares([...to.values()]);
        }
        case "choose":
          return [];
        case "build":
          return inTray(o, seat) ? freeSides(positionOf(table), state.moved) : [];
      }
    },
    bot(seat, { table, state, options, random }) {
      const seen = seenBy(table, state);
      const me = state.order.indexOf(seat);
      if (state.phase === "place") {
        const cell = cellOf(place(seen, me, options.level, random));
        return { kind: "move", object: table.pile(trayOf(seat)).objects[0].id, to: { zone: "board", cell } };
      }
      const done = { moved: state.moved && squareOf(state.moved), breaking: state.breaking, choices: state.choices.map(wallNumber) };
      const turn = choose(seen, me, done, options.level, random);
      if (state.phase === "build") return { kind: "move", object: table.pile(trayOf(seat)).objects[0].id, to: wallOf(turn.wall) };
      if (state.phase === "choose") return { kind: "button", button: `break:${wallKey(wallOf(turn.breaks))}` };
      if (!turn || turn.breaks !== null !== state.breaking) return { kind: "button", button: "break" };
      return { kind: "move", object: table.grid("board").top(cellOf(turn.from)).id, to: { zone: "board", cell: cellOf(turn.to) } };
    },
    status(seat, { state, result, now }) {
      if (result) return result.winners.length ? `${result.winners.map((s) => NAME[s]).join(" and ")} ${result.winners.length > 1 ? "win" : "wins"}` : "Draw";
      const left2 = state.deadline === null ? "" : ` · ${Math.max(0, Math.ceil((state.deadline - now) / 1e3))} s`;
      if (seat !== state.turn) {
        const doing = { place: "to place a piece", move: "to move", choose: "to break a wall", build: "to build a wall" };
        return `${NAME[state.turn]} ${doing[state.phase]}${left2}`;
      }
      const todo = {
        place: "Place a piece",
        move: state.breaking ? "Move through a wall" : "Move a piece",
        choose: "Choose a wall to break",
        build: "Build a wall beside it"
      };
      return `${todo[state.phase]}${left2}`;
    },
    ui(seat, { table, state, result }) {
      const panels = [];
      const three = state.order.length + state.resigned.length > 2;
      const position = positionOf(table);
      const areas = areasOf(position);
      if (!result && seat !== null && state.order.includes(seat)) {
        panels.push({ id: "resign", place: "top", body: [button("resign", "Resign", { confirm: "Yes, resign", icon: "flag" })] });
      }
      panels.push({
        id: "land",
        title: "Land",
        place: "left",
        body: [
          {
            kind: "table",
            head: three ? ["", "Squares", "Wallbreak"] : ["", "Squares"],
            // While pieces are still going down, the whole board would be the first one's.
            rows: state.order.map((s) => [NAME[s], state.phase === "place" ? 0 : landOf(areas, s).total, ...three ? [state.breaks[s] ? "ready" : "used"] : []])
          },
          ...state.resigned.map((s) => text(`${NAME[s]} resigned.`, "muted"))
        ]
      });
      if (!result && seat !== null && seat === state.turn) {
        const actions = [];
        if (state.phase === "choose") {
          actions.push(text("Which wall do you break?", "strong"));
          for (const w of state.choices) actions.push(button(`break:${wallKey(w)}`, `Between ${squaresBeside(w)}`));
        } else if (state.phase === "move" && state.breaks[seat]) {
          if (!movesOf(position, seat, false).length) actions.push(text("You're walled in: move through a wall to break it."));
          else if (state.breaking) actions.push(text("Move through any one wall."), button("break", "Don't break a wall"));
          else actions.push(button("break", "Break a wall", { disabled: !movesOf(position, seat, true).length }));
        }
        if (actions.length) panels.push({ id: "actions", place: "bottom", body: actions });
      }
      panels.push({
        id: "rules",
        title: "How to play",
        place: "right",
        body: [
          text("Move a piece, then click a side of it to build a wall."),
          text("□ goes 1–2 squares straight. ○ goes 1, then 1 more round a corner if you like."),
          ...three ? [text("Once a game, break a wall by moving through it.")] : [],
          text("Once everyone is walled off, the most land wins. Shared land is nobody's."),
          text(manifest.about, "muted")
        ]
      });
      return panels;
    }
  });
  var internals = { wallBetween, sidesOf, areasOf, landOf };
  return __toCommonJS(game_exports);
})();
