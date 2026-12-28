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

  // games/ludo/game.ts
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

  // games/ludo/game.ts
  var CLOCKWISE = ["red", "green", "yellow", "blue"];
  var SIZE = 15;
  var CELL = 4;
  var YARD = 4.5 * CELL;
  var NAME = { red: "Red", green: "Green", yellow: "Yellow", blue: "Blue" };
  var COLOR = { red: "#d0342c", green: "#2e9150", yellow: "#e9b320", blue: "#2a66c4" };
  var SIDE = { red: 0, green: 90, yellow: 180, blue: 270 };
  var quarter = ({ col, row: row2 }) => ({ col: row2, row: SIZE - 1 - col });
  function redWay() {
    const way = [{ col: 6, row: 1 }];
    const go = (dc, dr, n) => {
      for (let i = 0; i < n; i++) {
        const { col, row: row2 } = way.at(-1);
        way.push({ col: col + dc, row: row2 + dr });
      }
    };
    go(0, 1, 4);
    go(-1, 1, 1);
    go(-1, 0, 5);
    go(0, 1, 2);
    go(1, 0, 5);
    go(1, 1, 1);
    go(0, 1, 5);
    go(1, 0, 2);
    go(0, -1, 5);
    go(1, -1, 1);
    go(1, 0, 5);
    go(0, -1, 2);
    go(-1, 0, 5);
    go(-1, -1, 1);
    go(0, -1, 5);
    go(-1, 0, 1);
    go(0, 1, 6);
    return way;
  }
  var bySeat = (make) => Object.fromEntries(CLOCKWISE.map((s, i) => [s, make(s, i)]));
  var WAY = bySeat((_, quarters) => {
    let way = redWay();
    for (let i = 0; i < quarters; i++) way = way.map(quarter);
    return way;
  });
  var IN_YARD = -1;
  var LAST_SHARED = 50;
  var HOME = 56;
  var SAFE_STEPS = [0, 8, 13, 21, 26, 34, 39, 47];
  var key = (c) => `${c.col},${c.row}`;
  var SAFE = new Set(SAFE_STEPS.map((i) => key(WAY.red[i])));
  var MASK = Array.from(
    { length: SIZE },
    (_, row2) => Array.from({ length: SIZE }, (_2, col) => CLOCKWISE.some((s) => WAY[s].some((c) => sameCell(c, { col, row: row2 }))) ? "x" : ".").join("")
  );
  var image = (path) => ({ kind: "image", path });
  var model = (path) => ({ kind: "model", path });
  var perSeat = (suffix, make) => Object.fromEntries(CLOCKWISE.map((s) => [`${s}-${suffix}`, make(s)]));
  var yardAt = bySeat((_, quarters) => [[-YARD, YARD], [-YARD, -YARD], [YARD, -YARD], [YARD, YARD]][quarters]);
  var manifest = defineManifest({
    id: "org.tabletop.ludo",
    name: "Ludo",
    about: "Roll a six to get out, then race home before you're caught.",
    version: "0.1.0",
    sdk: 0,
    // In this order, so that two players taking the first free seats sit across from each other.
    seats: ["red", "yellow", "green", "blue"].map((s) => ({ id: s, name: NAME[s], color: COLOR[s], side: SIDE[s] })),
    minPlayers: 2,
    // Room round the board, for the camera to show all of it on a phone and between the panels.
    table: { size: [82, 82] },
    assets: {
      cover: image("cover.webp"),
      board: image("board.svg"),
      ...perSeat("pawn", (s) => model(`${s}-pawn.glb`)),
      ...perSeat("pawn-lit", (s) => model(`${s}-pawn-lit.glb`))
    },
    prototypes: {
      // The squares, and a 2 cm border.
      board: { appearance: { shape: "board", size: [SIZE * CELL + 4, SIZE * CELL + 4], thickness: 1.2, image: "board", color: "#5b3a21" }, fixed: true },
      ...perSeat("piece", (s) => ({
        appearance: { shape: "model", model: `${s}-pawn`, scale: 0.68 },
        // Lit: it can move.
        states: { still: {}, lit: { model: `${s}-pawn-lit` } },
        quick: true,
        physics: false
      })),
      die: { appearance: { shape: "die", sides: 6, size: 1.9 }, quick: true }
    },
    zones: {
      board: { kind: "grid", at: [0, 0], cols: SIZE, rows: SIZE, cell: CELL, mask: MASK, capacity: 16, share: true, routes: CLOCKWISE.map((s) => WAY[s]) },
      // Its four corners are where the pieces wait, round the tray for the die.
      ...perSeat("yard", (s) => ({ kind: "grid", at: yardAt[s], cols: 2, rows: 2, cell: 3 * CELL, rotation: SIDE[s] })),
      ...perSeat("tray", (s) => ({ kind: "area", at: yardAt[s], size: [8, 8], rotation: SIDE[s], unmarked: true }))
    },
    objects: [{ proto: "board", at: { free: [0, 0, 0] } }],
    options: {
      pieces: { label: "Pieces each", choices: [4, 3, 2], default: 4 },
      enter: { label: "A piece comes out on", choices: ["6", "1 or 6"], default: "6" },
      bonus: { label: "Roll again for a capture or a piece home", choices: ["on", "off"], default: "on" },
      blocks: { label: "Two pieces together block the way", choices: ["off", "on"], default: "off" },
      until: { label: "Play until", choices: ["the first is home", "only one is left"], default: "the first is home" },
      turnTime: { label: "Seconds to act", choices: [30, 60, 120, "none"], default: 60 }
    }
  });
  var FORCED_MS = 700;
  var PASS_MS = 1500;
  var yardOf = (seat) => `${seat}-yard`;
  var trayOf = (seat) => `${seat}-tray`;
  var pieceOf = (seat) => `${seat}-piece`;
  function stepOf(seat, at) {
    if (!("cell" in at) || at.zone !== "board") return IN_YARD;
    return WAY[seat].findIndex((c) => sameCell(c, at.cell));
  }
  var stepsOf = (table, seat) => table.objects({ proto: pieceOf(seat) }).map((o) => stepOf(seat, o.location));
  var homeCount = (table, seat) => stepsOf(table, seat).filter((s) => s === HOME).length;
  var toGo = (table, seat) => stepsOf(table, seat).reduce((sum, s) => sum + HOME - s, 0);
  var boardAt = (cell) => ({ zone: "board", cell });
  function blocked(table, seat, step) {
    const cell = WAY[seat][step];
    if (step > LAST_SHARED || SAFE.has(key(cell))) return false;
    const owners = table.grid("board").at(cell).map((o) => o.owner).filter((o) => o !== seat);
    return owners.some((o, i) => owners.indexOf(o) !== i);
  }
  function movesFor(table, seat, roll2, options) {
    const out = [];
    for (const o of table.objects({ proto: pieceOf(seat) })) {
      const from = stepOf(seat, o.location);
      if (from === IN_YARD) {
        if (roll2 === 6 || roll2 === 1 && options.enter === "1 or 6") out.push({ piece: o.id, from, to: 0 });
        continue;
      }
      const to = from + roll2;
      if (to > HOME) continue;
      if (options.blocks === "on" && Array.from({ length: roll2 }, (_, i) => from + 1 + i).some((s) => blocked(table, seat, s))) continue;
      out.push({ piece: o.id, from, to });
    }
    return out;
  }
  function victims(table, seat, step) {
    const cell = WAY[seat][step];
    if (step > LAST_SHARED || SAFE.has(key(cell))) return [];
    return table.grid("board").at(cell).filter((o) => o.owner !== seat);
  }
  function bestOf(table, seat, moves) {
    const worth = (m) => (victims(table, seat, m.to).length ? 1e3 : 0) + (m.to === HOME ? 500 : 0) + (m.from === IN_YARD ? 400 : 0) + (m.to > LAST_SHARED || SAFE.has(key(WAY[seat][m.to])) ? 200 : 0) + m.from;
    return moves.reduce((best, m) => worth(m) > worth(best) ? m : best);
  }
  function startClock({ state, options, now, timer }) {
    const seconds = options.turnTime;
    state.deadline = seconds === "none" ? null : now + seconds * 1e3;
    timer("tick", state.deadline === null ? null : 1e3);
  }
  function stopClock({ state, timer }) {
    state.deadline = null;
    timer("tick", null);
  }
  function toRoll(ctx) {
    ctx.state.phase = "roll";
    startClock(ctx);
  }
  var theDie = (table) => table.objects({ proto: "die" })[0];
  function roll(ctx, byHand = false) {
    stopClock(ctx);
    ctx.state.phase = "rolling";
    if (byHand) ctx.perform();
    else ctx.table.roll([theDie(ctx.table).id]);
  }
  function passOn(ctx) {
    const { state, table } = ctx;
    const { order } = state;
    let next = state.turn;
    do
      next = order[(order.indexOf(next) + 1) % order.length];
    while (state.home.includes(next));
    state.turn = next;
    state.sixes = 0;
    table.move(theDie(table).id, { zone: trayOf(next) });
    ctx.setActive([next]);
    toRoll(ctx);
  }
  function light({ table, state }, moves) {
    for (const o of table.objects({ proto: pieceOf(state.turn) })) {
      const look = moves.some((m) => m.piece === o.id) ? "lit" : "still";
      if (o.state !== look) table.setState(o.id, look);
    }
  }
  function rolled(ctx, value) {
    const { state, table, options } = ctx;
    const seat = state.turn;
    state.rolled = value;
    state.sixes = value === 6 ? state.sixes + 1 : 0;
    const pass = (why) => {
      ctx.log(`${NAME[seat]} rolls ${value}${why}`);
      state.phase = "pass";
      ctx.timer("pass", PASS_MS);
    };
    if (state.sixes === 3) return pass(", the third in a row, and loses the turn");
    const moves = movesFor(table, seat, value, options);
    if (!moves.length) return pass(" and can't move");
    ctx.log(`${NAME[seat]} rolls ${value}`);
    state.phase = "move";
    light(ctx, moves);
    startClock(ctx);
    if (new Set(moves.map((m) => m.from)).size === 1) ctx.timer("forced", FORCED_MS);
  }
  function play(ctx, move) {
    const { state, table, options } = ctx;
    const seat = state.turn;
    ctx.timer("forced", null);
    stopClock(ctx);
    light(ctx, []);
    const caught = victims(table, seat, move.to);
    for (const o of caught) {
      const owner = o.owner;
      const yard = table.grid(yardOf(owner));
      table.move(o.id, { zone: yardOf(owner), cell: yard.cells().find((c) => !yard.top(c)) });
    }
    table.move(move.piece, boardAt(WAY[seat][move.to]));
    if (move.from === IN_YARD) ctx.log(`${NAME[seat]} brings a piece out`);
    for (const owner of new Set(caught.map((o) => o.owner))) {
      const n = caught.filter((o) => o.owner === owner).length;
      ctx.log(`${NAME[seat]} sends ${n > 1 ? `${n} of ${NAME[owner]}'s pieces` : `a piece of ${NAME[owner]}'s`} back to the yard`);
    }
    if (move.to === HOME) {
      const n = homeCount(table, seat);
      ctx.log(`${NAME[seat]} gets a piece home (${n} of ${options.pieces})`);
      if (n === options.pieces) {
        state.home.push(seat);
        const left = state.order.filter((s) => !state.home.includes(s));
        if (options.until === "the first is home" || left.length === 1) return finish(ctx, left);
        ctx.log(`${NAME[seat]} is number ${state.home.length}`);
        return passOn(ctx);
      }
    }
    if (state.rolled === 6 || options.bonus === "on" && (caught.length || move.to === HOME)) return toRoll(ctx);
    passOn(ctx);
  }
  function finish(ctx, left) {
    const { state, options } = ctx;
    const winner = state.home[0];
    const places = [...state.home, ...left].map((s, i) => `${i + 1}. ${NAME[s]}`).join(", ");
    const all = { 2: "both", 3: "all three", 4: "all four" }[options.pieces];
    ctx.end({
      winners: [winner],
      reason: options.until === "only one is left" && state.order.length > 2 ? `${places}.` : `${NAME[winner]} has ${all} pieces home.`,
      points: { [winner]: 1 }
    });
  }
  var secondsLeft = (state, now) => {
    if (state.deadline === null) return "";
    const left = Math.max(0, Math.ceil((state.deadline - now) / 1e3));
    return left <= 15 ? ` · ${left} s` : "";
  };
  var game_default = defineGame(manifest, {
    setup({ table, seats, options, random, setActive }) {
      const order = CLOCKWISE.filter((s) => seats.includes(s));
      for (const seat of order) {
        const spots = table.grid(yardOf(seat)).cells();
        const used = options.pieces === 2 ? [spots[0], spots[3]] : spots.slice(0, options.pieces);
        for (const cell of used) table.spawn(pieceOf(seat), { zone: yardOf(seat), cell }, { owner: seat });
      }
      const turn = random.pick(order);
      table.spawn("die", { zone: trayOf(turn) });
      setActive([turn]);
      return { order, home: [], turn, phase: "roll", rolled: 0, sixes: 0, deadline: null };
    },
    handle(intent, ctx) {
      const { table, state, options } = ctx;
      const seat = state.turn;
      if (intent.kind === "timeout") {
        if (intent.timer === "pass") {
          if (state.rolled === 6 && state.sixes < 3) toRoll(ctx);
          else passOn(ctx);
        } else if (intent.timer === "forced") {
          play(ctx, movesFor(table, seat, state.rolled, options)[0]);
        } else if (state.deadline !== null && ctx.now >= state.deadline) {
          ctx.log(`${NAME[seat]} ran out of time`);
          if (state.phase === "roll") roll(ctx);
          else play(ctx, bestOf(table, seat, movesFor(table, seat, state.rolled, options)));
        } else if (state.deadline !== null) {
          ctx.timer("tick", Math.min(1e3, state.deadline - ctx.now));
        }
        return;
      }
      if (intent.kind === "settled") return rolled(ctx, intent.dice[0].value);
      if (intent.seat !== seat) return ctx.reject(`It's ${NAME[seat]}'s turn.`);
      if (intent.kind === "button" || intent.kind === "roll") {
        if (state.phase !== "roll") return ctx.reject(state.phase === "move" ? "Move a piece first." : "You have rolled.");
        return roll(ctx, intent.kind === "roll");
      }
      if (intent.kind !== "move") return ctx.reject("Roll the die, then move a piece.");
      const object = table.object(intent.object);
      if (object.proto === "die") return ctx.reject("Click the die to roll it.");
      if (object.owner !== seat) return ctx.reject("That isn't your piece.");
      if (state.phase !== "move") return ctx.reject(state.phase === "roll" ? "Roll the die first." : "Wait for the die.");
      const move = movesFor(table, seat, state.rolled, options).find((m) => m.piece === object.id);
      if (!move) {
        const from = stepOf(seat, object.location);
        if (from === IN_YARD) return ctx.reject(`A piece comes out on a ${options.enter === "6" ? "6" : "1 or a 6"}.`);
        if (from === HOME) return ctx.reject("That piece is home.");
        return ctx.reject(from + state.rolled > HOME ? `It needs exactly ${HOME - from} to get home.` : "Two pieces together block its way.");
      }
      const { to } = intent;
      if (!("cell" in to) || to.zone !== "board" || !sameCell(to.cell, WAY[seat][move.to])) {
        return ctx.reject(move.from === IN_YARD ? "It comes out on your start square." : `It moves ${state.rolled}, to the marked square.`);
      }
      play(ctx, move);
    },
    hints(seat, object, { table, state, options, result }) {
      if (result || seat !== state.turn || state.phase !== "move") return [];
      const move = movesFor(table, seat, state.rolled, options).find((m) => m.piece === object);
      return move ? [boardAt(WAY[seat][move.to])] : [];
    },
    status(seat, { state, result, now }) {
      if (result) return `${NAME[result.winners[0]]} wins`;
      const mine = seat === state.turn;
      const who = NAME[state.turn];
      const left = secondsLeft(state, now);
      switch (state.phase) {
        case "roll":
          if (mine) return `${state.sixes ? "A six! Roll again" : "Your turn: roll the die"}${left}`;
          return `${who} to roll${left}`;
        case "rolling":
          return "Rolling…";
        case "move":
          return mine ? `You rolled ${state.rolled}: move a piece${left}` : `${who} rolled ${state.rolled}${left}`;
        case "pass": {
          const why = state.sixes === 3 ? "a third 6, so the turn is over" : `${state.rolled}, and can't move`;
          return `${mine ? "You" : who} rolled ${why}`;
        }
      }
    },
    ui(seat, { table, state, options, result }) {
      const panels = [
        {
          id: "race",
          title: "The race",
          place: "left",
          body: [
            {
              kind: "table",
              head: ["", "Home", "Steps to go"],
              rows: state.order.map((s) => [NAME[s], `${homeCount(table, s)} of ${options.pieces}`, toGo(table, s)])
            }
          ]
        }
      ];
      if (!result && seat === state.turn && state.phase === "roll") {
        panels.push({ id: "turn", place: "bottom", body: [button("roll", "Roll", { primary: true })] });
      }
      panels.push({
        id: "rules",
        title: "How to play",
        place: "right",
        body: [
          text(`A ${options.enter} brings a piece out. Race it clockwise, then up your colour to the middle by an exact roll.`),
          text("Land on others to send them back, except on a star or a start square."),
          text(`A 6${options.bonus === "on" ? ", a capture or a piece home" : ""} rolls again. A third 6 in a row ends your turn.`),
          ...options.blocks === "on" ? [text("Two of a colour together can't be passed, except on a star or a start square.")] : [],
          text(manifest.about, "muted")
        ]
      });
      return panels;
    }
  });
  var internals = { WAY, SAFE_STEPS, HOME, LAST_SHARED, CLOCKWISE, stepOf };
  return __toCommonJS(game_exports);
})();
