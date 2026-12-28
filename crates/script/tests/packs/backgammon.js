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

  // games/backgammon/game.ts
  var game_exports = {};
  __export(game_exports, {
    default: () => game_default,
    where: () => where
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
  var player = (seat, note) => note === void 0 ? { kind: "player", seat } : { kind: "player", seat, note };

  // sdk/src/index.ts
  function defineManifest(manifest2) {
    return manifest2;
  }
  function defineGame(manifest2, rules) {
    return rules ? { manifest: manifest2, rules } : { manifest: manifest2 };
  }
  function zoneOf(loc) {
    return "zone" in loc ? loc.zone : null;
  }

  // games/backgammon/game.ts
  var POINT = 4;
  var CASE = { at: [2.8, 0], size: [60.4, 43.8] };
  var [TO_WHITE, TO_BLACK] = [0, 180];
  var manifest = defineManifest({
    id: "org.tabletop.backgammon",
    name: "Backgammon",
    about: "Lucky rolls, risky moves, and a cube that doubles the stakes!",
    version: "0.2.0",
    sdk: 0,
    seats: [
      { id: "white", name: "White", color: "#eee", side: TO_WHITE, focus: CASE },
      { id: "black", name: "Black", color: "#222", side: TO_BLACK, focus: CASE }
    ],
    assets: {
      cover: { kind: "image", path: "cover.webp" },
      board: { kind: "image", path: "board.svg" },
      bar: { kind: "image", path: "bar.svg" },
      case: { kind: "model", path: "case.glb" },
      "cube-2": { kind: "image", path: "cube-2.svg" },
      "cube-4": { kind: "image", path: "cube-4.svg" },
      "cube-8": { kind: "image", path: "cube-8.svg" },
      "cube-16": { kind: "image", path: "cube-16.svg" },
      "cube-32": { kind: "image", path: "cube-32.svg" },
      "cube-64": { kind: "image", path: "cube-64.svg" }
    },
    prototypes: {
      board: { appearance: { shape: "board", size: [59, 42.4], thickness: 0.5, image: "board" }, fixed: true },
      bar: { appearance: { shape: "board", size: [3.7, 41.6], thickness: 1.1, image: "bar" }, fixed: true },
      case: { appearance: { shape: "model", model: "case" }, fixed: true },
      "white-checker": { appearance: { shape: "token", diameter: 3.5, height: 0.85, color: "#ece3d0" }, physics: false, quick: true },
      "black-checker": { appearance: { shape: "token", diameter: 3.5, height: 0.85, color: "#262321" }, physics: false, quick: true },
      die: { appearance: { shape: "die", sides: 6, size: 1.8, color: "#fbf8f0" }, quick: true },
      // Nobody has doubled yet: it lies with its 64 up, as the real one does.
      cube: {
        appearance: { shape: "board", size: [2.4, 2.4], thickness: 2.2, image: "cube-64", color: "#e6dcc6" },
        states: {
          x64: { image: "cube-64" },
          x2: { image: "cube-2" },
          x4: { image: "cube-4" },
          x8: { image: "cube-8" },
          x16: { image: "cube-16" },
          x32: { image: "cube-32" }
        },
        fixed: true
      }
    },
    zones: {
      // Row 0 is White's side: points 12..7, bar, 6..1 from left to right.
      // Row 1 is Black's side: points 13..18, bar, 19..24.
      points: {
        kind: "grid",
        shape: "wedge",
        at: [0, 0],
        cols: 13,
        rows: 2,
        cell: POINT,
        length: 17.5,
        gap: 5,
        capacity: 15,
        mask: ["xxxxxx.xxxxxx", "xxxxxx.xxxxxx"],
        unmarked: true
      },
      "bar-white": { kind: "area", at: [0, 7.3], rotation: TO_WHITE, size: [3.6, 8.9], unmarked: true },
      "bar-black": { kind: "area", at: [0, -7.3], rotation: TO_BLACK, size: [3.6, 8.9], unmarked: true },
      "off-white": { kind: "area", at: [29.3, 11.8], rotation: TO_WHITE, size: [4.6, 16.4], rack: true, unmarked: true },
      "off-black": { kind: "area", at: [29.3, -11.8], rotation: TO_BLACK, size: [4.6, 16.4], rack: true, unmarked: true },
      /** Where dice are thrown, and where they line up once they've landed. */
      "throw-white": { kind: "area", at: [14, 0], rotation: TO_WHITE, size: [22, 6.5], unmarked: true },
      "throw-black": { kind: "area", at: [-14, 0], rotation: TO_BLACK, size: [22, 6.5], unmarked: true },
      "row-white": { kind: "grid", at: [14, 0], rotation: TO_WHITE, cols: 4, rows: 1, cell: 2.5, unmarked: true },
      "row-black": { kind: "grid", at: [-14, 0], rotation: TO_BLACK, cols: 4, rows: 1, cell: 2.5, unmarked: true },
      /** Dice that aren't in play. */
      well: { kind: "area", at: [29.3, 0], size: [4.6, 6], unmarked: true },
      /** The cube: nobody's, and sideways so that it's upside down for neither, or its owner's. */
      cube: { kind: "area", at: [0, 0], rotation: 90, size: [3, 3], unmarked: true },
      "cube-white": { kind: "area", at: [0, 17.6], rotation: TO_WHITE, size: [3, 3], unmarked: true },
      "cube-black": { kind: "area", at: [0, -17.6], rotation: TO_BLACK, size: [3, 3], unmarked: true }
    },
    objects: [
      { proto: "board", at: { free: [2.8, 0, 0] } },
      { proto: "bar", at: { free: [0, 0, 0] } },
      { proto: "case", at: { free: [0, 0, 0] } }
    ],
    options: {
      matchLength: { label: "Match to", choices: [1, 3, 5, 7, 11], default: 1 }
    }
  });
  var other = (s) => s === "white" ? "black" : "white";
  var NAME = { white: "White", black: "Black" };
  function cellOfPoint(p) {
    const idx = p <= 12 ? 12 - p : p - 13;
    return { col: idx < 6 ? idx : idx + 1, row: p <= 12 ? 0 : 1 };
  }
  function pointOfCell(c) {
    const idx = c.col < 6 ? c.col : c.col - 1;
    return c.row === 0 ? 12 - idx : 13 + idx;
  }
  var own = (seat, p) => seat === "white" ? p : 25 - p;
  function indexOf(seat, loc) {
    if ("cell" in loc && loc.zone === "points") return own(seat, pointOfCell(loc.cell));
    if (zoneOf(loc) === `bar-${seat}`) return 25;
    if (zoneOf(loc) === `off-${seat}`) return 0;
    return null;
  }
  function locationOf(seat, i) {
    if (i <= 0) return { zone: `off-${seat}` };
    if (i >= 25) return { zone: `bar-${seat}` };
    return { zone: "points", cell: cellOfPoint(own(seat, i)) };
  }
  function position(table, seat) {
    const mine = Array(26).fill(0);
    const theirs = Array(26).fill(0);
    for (const c of table.objects({ proto: `${seat}-checker` })) mine[indexOf(seat, c.location)]++;
    for (const c of table.objects({ proto: `${other(seat)}-checker`, zone: "points" })) {
      theirs[own(seat, pointOfCell(c.location.cell))]++;
    }
    return { mine, theirs };
  }
  var sum = (xs, from, to) => xs.slice(from, to + 1).reduce((a, b) => a + b, 0);
  function stepsFor(pos, die2) {
    const { mine, theirs } = pos;
    const open = (to) => theirs[to] < 2;
    if (mine[25] > 0) return open(25 - die2) ? [{ from: 25, to: 25 - die2, die: die2 }] : [];
    const allHome = sum(mine, 7, 25) === 0;
    const out = [];
    for (let from = 24; from >= 1; from--) {
      if (!mine[from]) continue;
      const to = from - die2;
      if (to >= 1) {
        if (open(to)) out.push({ from, to, die: die2 });
      } else if (allHome && (to === 0 || sum(mine, from + 1, 6) === 0)) {
        out.push({ from, to: 0, die: die2 });
      }
    }
    return out;
  }
  function play(pos, s) {
    const mine = [...pos.mine];
    const theirs = [...pos.theirs];
    mine[s.from]--;
    mine[Math.max(s.to, 0)]++;
    if (s.to >= 1 && theirs[s.to] === 1) theirs[s.to] = 0;
    return { mine, theirs };
  }
  function legalSteps(pos, dice) {
    let best = 0;
    let firsts = [];
    const search = (p, left, depth, first) => {
      let moved = false;
      for (const die2 of new Set(left)) {
        for (const s of stepsFor(p, die2)) {
          moved = true;
          const rest = [...left];
          rest.splice(rest.indexOf(die2), 1);
          search(play(p, s), rest, depth + 1, first ?? s);
        }
      }
      if (!moved && first) {
        best = Math.max(best, depth);
        firsts.push({ step: first, length: depth });
      }
    };
    search(pos, dice, 0, null);
    firsts = firsts.filter((f) => f.length === best);
    if (best === 1 && dice.length === 2) {
      const top = Math.max(...firsts.map((f) => f.step.die));
      firsts = firsts.filter((f) => f.step.die === top);
    }
    const seen = /* @__PURE__ */ new Set();
    return firsts.map((f) => f.step).filter((s) => !seen.has(`${s.from}/${s.to}/${s.die}`) && seen.add(`${s.from}/${s.to}/${s.die}`));
  }
  function stepFor(table, state, from, to) {
    const f = indexOf(state.turn, from);
    const t = indexOf(state.turn, to);
    if (f === null || t === null) return void 0;
    const fits = legalSteps(position(table, state.turn), state.dice).filter((s) => s.from === f && Math.max(s.to, 0) === t);
    return fits.find((s) => s.die === f - t) ?? fits.sort((a, b) => a.die - b.die)[0];
  }
  var pips = (table, seat) => position(table, seat).mine.reduce((a, n, i) => a + n * i, 0);
  var matchOf = (ctx) => ctx.match.carry ?? { score: Object.fromEntries(ctx.seats.map((s) => [ctx.players[s], 0])), crawford: "before" };
  function finish(ctx, winner, points, how) {
    const length = ctx.options.matchLength;
    const reason = `${how}: ${points} point${points > 1 ? "s" : ""}.`;
    if (length === 1) return ctx.end({ winners: [winner], reason, points: { [winner]: points } });
    const before = matchOf(ctx);
    const score = { ...before.score, [ctx.players[winner]]: before.score[ctx.players[winner]] + points };
    const w = score[ctx.players.white];
    const b = score[ctx.players.black];
    const tally = `White ${w}, Black ${b} (to ${length})`;
    if (score[ctx.players[winner]] >= length) {
      return ctx.end({ winners: [winner], reason: `${reason} ${NAME[winner]} wins the match, ${tally}.`, points: { [winner]: points } });
    }
    const crawford = before.crawford === "now" ? "after" : before.crawford === "before" && Math.max(w, b) === length - 1 ? "now" : before.crawford;
    const next = { score, crawford };
    ctx.end({ winners: [winner], reason: `${reason} ${tally}.`, points: { [winner]: points }, next: { carry: next } });
  }
  var STUCK_MS = 2600;
  var allDice = (table) => table.objects({ proto: "die" });
  function layOut(ctx, seat, dice) {
    const first = dice.length > 2 ? 0 : 1;
    for (const { id, location } of allDice(ctx.table)) {
      const i = dice.indexOf(id);
      if (i >= 0) ctx.table.move(id, { zone: `row-${seat}`, cell: { col: first + i, row: 0 } });
      else if (zoneOf(location) !== "well") ctx.table.move(id, { zone: "well" });
    }
  }
  var toThrow = (table) => [...table.objects({ zone: "row-white" }), ...table.objects({ zone: "row-black" })].map((d) => d.id);
  function throwDice({ table, state }, clicked = []) {
    for (const id of toThrow(table)) {
      const side = zoneOf(table.object(id).location) === "row-white" ? "white" : "black";
      table.move(id, { zone: `throw-${side}` });
    }
    if (state.phase !== "opening") state.phase = "rolling";
    for (const side of ["white", "black"]) {
      const dice = table.objects({ zone: `throw-${side}` }).map((d) => d.id).filter((id) => !clicked.includes(id));
      if (dice.length) table.roll(dice);
    }
  }
  var thrown = (table) => [...table.objects({ zone: "throw-white" }), ...table.objects({ zone: "throw-black" })];
  function putAway(ctx, seat, value) {
    const die2 = ctx.table.objects({ zone: `row-${seat}` }).filter((d) => d.value === value).at(-1);
    if (die2) ctx.table.move(die2.id, { zone: "well" });
  }
  function giveCube({ table }, seat, value) {
    const cube = table.objects({ proto: "cube" })[0];
    if (!cube) return;
    table.move(cube.id, { zone: `cube-${seat}` });
    table.setState(cube.id, `x${value}`);
  }
  var inWords = ([a, b]) => a === b ? `double ${a}` : `${a} and ${b}`;
  var game_default = defineGame(manifest, {
    setup(ctx) {
      const { table } = ctx;
      const start = [[24, 2], [13, 5], [8, 3], [6, 5]];
      for (const seat of ["white", "black"])
        for (const [i, n] of start)
          for (let k = 0; k < n; k++) table.spawn(`${seat}-checker`, locationOf(seat, i), { owner: seat });
      for (const seat of ["white", "black"]) table.spawn("die", { zone: `row-${seat}`, cell: { col: 1, row: 0 } });
      for (let i = 0; i < 2; i++) table.spawn("die", { zone: "well" });
      ctx.setActive(["white", "black"]);
      const crawford = ctx.match.carry !== null && matchOf(ctx).crawford === "now";
      if (!crawford) table.spawn("cube", { zone: "cube" }, { state: "x64" });
      return { phase: "opening", turn: "white", dice: [], cube: 1, cubeOwner: null, crawford };
    },
    handle(intent, ctx) {
      const { table, state } = ctx;
      const startTurn = (seat) => {
        state.turn = seat;
        state.phase = "roll";
        state.dice = [];
        layOut(ctx, seat, allDice(table).slice(0, 2).map((d) => d.id));
        ctx.setActive([seat]);
      };
      const stuck = () => state.dice.length > 0 && legalSteps(position(table, state.turn), state.dice).length === 0;
      switch (intent.kind) {
        case "timeout":
          if (state.phase === "stuck") startTurn(other(state.turn));
          return;
        case "flip":
          return ctx.reject("Move checkers, or roll the dice.");
        case "roll": {
          const mine = state.phase === "opening" || state.phase === "roll" && intent.seat === state.turn;
          if (!mine) return ctx.reject(intent.seat === state.turn ? "You've rolled: move your checkers." : "It isn't your turn to roll.");
          const dice = toThrow(table);
          if (!intent.dice.every((d) => dice.includes(d))) return ctx.reject("Those dice aren't in play.");
          return throwDice(ctx, intent.dice);
        }
        case "button": {
          const seat = intent.seat;
          if (intent.button === "roll") {
            throwDice(ctx);
          } else if (intent.button === "done") {
            startTurn(other(seat));
          } else if (intent.button === "double") {
            state.phase = "doubled";
            giveCube(ctx, other(seat), state.cube * 2);
            ctx.setActive([other(seat)]);
            ctx.log(`${NAME[seat]} doubles to ${state.cube * 2}`);
          } else if (intent.button === "take") {
            state.cube *= 2;
            state.cubeOwner = seat;
            state.phase = "roll";
            ctx.setActive([state.turn]);
            ctx.log(`${NAME[seat]} takes`);
          } else if (intent.button === "drop") {
            finish(ctx, other(seat), state.cube, `${NAME[seat]} declined the double`);
          }
          return;
        }
        case "settled": {
          const dice = thrown(table);
          if (dice.some((d) => d.value === null)) return;
          const [a, b] = dice.map((d) => d.value);
          if (state.phase === "opening") {
            if (a === b) return throwDice(ctx);
            state.turn = a > b ? "white" : "black";
            ctx.setActive([state.turn]);
            ctx.log(`${NAME[state.turn]} starts with ${a} and ${b}`);
          } else {
            ctx.log(`${NAME[state.turn]} rolls ${inWords([a, b])}`);
          }
          state.dice = a === b ? [a, a, a, a] : [a, b];
          const shown = dice.map((d) => d.id);
          if (a === b) {
            for (const { id } of table.objects({ zone: "well" })) {
              table.setValue(id, a);
              shown.push(id);
            }
          }
          layOut(ctx, state.turn, shown);
          state.phase = "move";
          if (stuck()) {
            ctx.log(`${NAME[state.turn]} can't move ${inWords([a, b])}`);
            state.phase = "stuck";
            ctx.timer("pass", STUCK_MS);
          }
          return;
        }
        case "move": {
          const seat = state.turn;
          const object = table.object(intent.object);
          if (object?.proto === "die") return ctx.reject("Click the dice to roll them.");
          if (intent.seat !== seat || state.phase !== "move") return ctx.reject(intent.seat === seat && state.phase === "roll" ? "Roll the dice first." : "It isn't your move.");
          if (object?.proto !== `${seat}-checker`) return ctx.reject("That isn't your checker.");
          const step = stepFor(table, state, intent.from, intent.to);
          if (!step) {
            if (position(table, seat).mine[25] > 0) return ctx.reject("Enter your checkers from the bar first.");
            return ctx.reject(`That isn't a legal move with ${state.dice.join(" and ")}.`);
          }
          if (step.to >= 1) {
            for (const c of table.grid("points").at(cellOfPoint(own(seat, step.to))))
              if (c.owner === other(seat)) table.move(c.id, { zone: `bar-${other(seat)}` });
          }
          ctx.perform();
          ctx.provisional();
          state.dice.splice(state.dice.indexOf(step.die), 1);
          putAway(ctx, seat, step.die);
          ctx.log(`${NAME[seat]} ${step.from === 25 ? "bar" : step.from}/${step.to <= 0 ? "off" : step.to}`);
          if (table.pile(`off-${seat}`).objects.length === 15) {
            const loser = other(seat);
            const lp = position(table, loser);
            const gammon = table.pile(`off-${loser}`).objects.length === 0;
            const backgammon = gammon && (lp.mine[25] > 0 || sum(lp.mine, 19, 24) > 0);
            return finish(ctx, seat, state.cube * (backgammon ? 3 : gammon ? 2 : 1), backgammon ? "Backgammon" : gammon ? "Gammon" : "Single game");
          }
          if (stuck()) {
            ctx.log(`${NAME[seat]} can't use the ${state.dice.join(" and ")}`);
            state.dice = [];
          }
          if (!state.dice.length) state.phase = "confirm";
          return;
        }
      }
    },
    hints(seat, object, { table, state }) {
      const checker = table.object(object);
      if (!checker || checker.owner !== seat || seat !== state.turn || state.phase !== "move") return [];
      const from = indexOf(seat, checker.location);
      const to = legalSteps(position(table, seat), state.dice).filter((s) => s.from === from).map((s) => Math.max(s.to, 0));
      return [...new Set(to)].map((i) => locationOf(seat, i));
    },
    status(seat, { table, state, result }) {
      if (result) return `${NAME[result.winners[0]]} wins. ${result.reason}`;
      const mine = seat === state.turn;
      if (state.phase === "opening") return thrown(table).length ? "Rolling…" : "Roll to see who starts";
      if (state.phase === "rolling") return "Rolling…";
      if (state.phase === "stuck") return `${mine ? "You" : NAME[state.turn]} can't move with ${inWords(state.dice)}`;
      if (state.phase === "doubled") return seat === other(state.turn) ? `Take the double to ${state.cube * 2}, or drop?` : "Waiting for an answer to the double";
      if (!mine) return `${NAME[state.turn]} to play`;
      if (state.phase === "confirm") {
        const left = table.objects({ zone: `row-${state.turn}` }).map((d) => d.value);
        return left.length ? `You can't use the ${left.join(" and ")}. Done?` : "Done? (You can still take moves back)";
      }
      return state.phase === "roll" ? state.crawford ? "Roll (no doubling in the Crawford game)" : "Roll, or double" : `Move ${state.dice.join(", ")}`;
    },
    ui(seat, ctx) {
      const { table, state, result } = ctx;
      const length = ctx.options.matchLength;
      const m = matchOf(ctx);
      const line = (s) => [player(s), pips(table, s), ...length > 1 ? [m.score[ctx.players[s]] ?? 0] : []];
      const panels = [
        {
          id: "race",
          place: "right",
          pinned: true,
          body: [
            {
              kind: "table",
              head: [text(length > 1 ? `Match to ${length}` : "The race", "muted"), "Pips to go", ...length > 1 ? ["Points"] : []],
              rows: [line("white"), line("black")]
            },
            ...state.crawford ? [text("The Crawford game: no doubling", "muted")] : []
          ]
        },
        {
          id: "how",
          title: "How to play",
          place: "left",
          body: [
            text("Move your checkers round to your home, the quarter of the board nearest you and beside the rack, by the number on each die. A double counts four times."),
            text("Two or more checkers hold a point: nobody else can land there. Land on a single one to send it to the bar, where it has to come back in first."),
            text("With all your checkers home, take them off the board. The first to take all 15 off wins."),
            text("Before you roll, you can double what the game is worth. The other player takes the cube and plays on, or drops and loses.")
          ]
        }
      ];
      if (result || seat === null) return panels;
      const mine = seat === state.turn;
      if (state.phase === "opening" && !thrown(table).length || state.phase === "roll" && mine) {
        const canDouble = state.phase === "roll" && !state.crawford && (state.cubeOwner === null || state.cubeOwner === seat) && state.cube < 64;
        panels.push({
          id: "turn",
          place: "bottom",
          body: [button("roll", "Roll", { primary: true }), ...canDouble ? [button("double", `Double to ${state.cube * 2}`)] : []]
        });
      }
      if (state.phase === "confirm" && mine) {
        panels.push({ id: "turn", place: "bottom", body: [button("done", "Done", { primary: true })] });
      }
      if (state.phase === "doubled" && !mine) {
        panels.push({
          id: "answer-double",
          title: `${NAME[state.turn]} doubles to ${state.cube * 2}`,
          place: "modal",
          body: [button("take", "Take", { primary: true }), button("drop", `Drop (lose ${state.cube})`)]
        });
      }
      return panels;
    }
  });
  var where = locationOf;
  return __toCommonJS(game_exports);
})();
