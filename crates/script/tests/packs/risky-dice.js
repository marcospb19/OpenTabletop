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

  // games/risky-dice/game.ts
  var game_exports = {};
  __export(game_exports, {
    default: () => game_default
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
  var die = (value) => ({ kind: "die", value });
  var player = (seat, note) => note === void 0 ? { kind: "player", seat } : { kind: "player", seat, note };
  var row = (...children) => ({ kind: "row", children });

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
  function nextSeat(seats, seat) {
    return seats[(seats.indexOf(seat) + 1) % seats.length];
  }

  // games/risky-dice/score.ts
  var STRAIGHTS = [
    [[1, 2, 3, 4, 5, 6], 1500],
    [[1, 2, 3, 4, 5], 500],
    [[2, 3, 4, 5, 6], 750]
  ];
  var triple = (face) => face === 1 ? 1e3 : 100 * face;
  function best(counts) {
    const f = counts.findIndex((n, i) => i > 0 && n > 0);
    if (f < 0) return 0;
    let top2 = null;
    const take = (faces2, points) => {
      const rest = [...counts];
      for (const x of faces2) rest[x]--;
      const r = best(rest);
      if (r !== null && (top2 === null || points + r > top2)) top2 = points + r;
    };
    if (f === 1) take([1], 100);
    if (f === 5) take([5], 50);
    for (let n = 3; n <= counts[f]; n++) take(Array(n).fill(f), triple(f) * 2 ** (n - 3));
    for (const [run, points] of STRAIGHTS) if (run[0] === f && run.every((x) => counts[x] > 0)) take(run, points);
    return top2;
  }
  var countsOf = (values) => {
    const counts = [0, 0, 0, 0, 0, 0, 0];
    for (const v of values) counts[v]++;
    return counts;
  };
  function score(values) {
    return values.length ? best(countsOf(values)) : null;
  }
  function most(values) {
    let top2 = 0;
    for (let mask = 1; mask < 1 << values.length; mask++) top2 = Math.max(top2, score(values.filter((_, i) => mask & 1 << i)) ?? 0);
    return top2;
  }
  function scores(values) {
    const counts = countsOf(values);
    return counts[1] > 0 || counts[5] > 0 || counts.some((n) => n >= 3);
  }
  function usable(values, face) {
    const counts = countsOf(values);
    return face === 1 || face === 5 || counts[face] >= 3 || STRAIGHTS.some(([run]) => run.includes(face) && run.every((x) => counts[x] > 0));
  }

  // games/risky-dice/think.ts
  function picks(values) {
    const sorted = [...values].sort((a, b) => a - b);
    const out = [];
    for (let mask = 1; mask < 1 << sorted.length; mask++) {
      const take = sorted.filter((_, i) => mask & 1 << i);
      const points = score(take);
      if (points !== null) out.push({ take, points, left: sorted.length - take.length || 6 });
    }
    return out;
  }
  var top = (from, worth) => from.reduce((a, b) => worth(b) > worth(a) ? b : a);
  var EASY_STOPS = 200;
  function stops(total, left) {
    if (left <= 2) return total >= 300;
    if (left <= 4) return total >= 500;
    return total >= 1500;
  }
  function byThumb(level, { values, turnPoints, need }) {
    const all = picks(values);
    const most2 = top(all, (p) => p.points);
    const total = turnPoints + most2.points;
    if (total >= need) return { take: most2.take, bank: true };
    if (level === "easy") return { take: most2.take, bank: total >= EASY_STOPS };
    const pick = top(all, (p) => p.points + 60 * p.left);
    if (!stops(turnPoints + pick.points, pick.left)) return { take: pick.take, bank: false };
    return { take: most2.take, bank: stops(total, most2.left) };
  }
  var UNIT = 50;
  var NEEDS = [1, 2, 3, 4, 5, 6, 7, 8, 10, 12, 14, 17, 20, 25, 30, 40, 50, 60, 80, 100, 130, 160];
  var WINS = [
    [970, 970, 971, 971, 972, 973, 975, 977, 981, 983, 985, 988, 990, 993, 995, 997, 999, 999, 1e3, 1e3, 1e3, 1e3],
    [967, 967, 967, 968, 969, 970, 972, 975, 979, 982, 983, 987, 988, 993, 994, 997, 998, 999, 1e3, 1e3, 1e3, 1e3],
    [955, 955, 955, 956, 958, 960, 963, 966, 971, 975, 977, 982, 984, 990, 992, 996, 998, 999, 1e3, 1e3, 1e3, 1e3],
    [940, 941, 941, 942, 944, 947, 951, 955, 962, 967, 970, 976, 979, 987, 990, 994, 997, 998, 1e3, 1e3, 1e3, 1e3],
    [907, 907, 908, 909, 913, 916, 922, 928, 940, 947, 952, 962, 966, 978, 983, 991, 995, 997, 999, 1e3, 1e3, 1e3],
    [864, 864, 866, 867, 872, 877, 885, 894, 911, 921, 929, 943, 949, 967, 974, 986, 993, 996, 999, 1e3, 1e3, 1e3],
    [799, 800, 802, 804, 810, 818, 829, 841, 865, 880, 891, 913, 922, 949, 960, 978, 988, 994, 998, 999, 1e3, 1e3],
    [734, 734, 737, 740, 747, 756, 771, 786, 816, 835, 850, 879, 890, 928, 943, 968, 983, 991, 997, 999, 1e3, 1e3],
    [610, 611, 614, 618, 627, 638, 656, 676, 716, 742, 763, 804, 822, 880, 905, 945, 971, 984, 995, 999, 1e3, 1e3],
    [536, 537, 540, 544, 553, 565, 585, 606, 650, 679, 704, 752, 774, 847, 878, 930, 963, 980, 994, 998, 1e3, 1e3],
    [479, 479, 483, 487, 496, 508, 528, 550, 596, 628, 654, 707, 731, 815, 852, 914, 953, 974, 992, 998, 1e3, 1e3],
    [376, 377, 380, 384, 393, 405, 424, 446, 492, 526, 556, 621, 652, 755, 802, 881, 933, 962, 987, 996, 999, 1e3],
    [336, 337, 339, 343, 351, 363, 381, 402, 448, 482, 513, 577, 610, 714, 766, 854, 914, 950, 983, 994, 999, 1e3],
    [213, 214, 216, 219, 225, 234, 248, 265, 307, 341, 378, 454, 493, 607, 671, 786, 868, 919, 970, 990, 998, 1e3],
    [166, 166, 168, 170, 176, 183, 195, 209, 243, 277, 311, 380, 418, 524, 593, 722, 818, 883, 954, 983, 996, 999],
    [91, 91, 92, 94, 97, 101, 109, 118, 145, 171, 196, 245, 278, 366, 437, 580, 700, 792, 907, 961, 991, 998],
    [46, 47, 47, 48, 50, 52, 56, 61, 80, 98, 115, 150, 177, 246, 308, 443, 572, 683, 840, 926, 979, 995],
    [24, 25, 25, 25, 26, 27, 30, 32, 46, 57, 68, 91, 111, 161, 210, 325, 448, 566, 755, 875, 960, 989],
    [8, 8, 8, 8, 8, 8, 9, 10, 15, 19, 23, 33, 41, 64, 91, 161, 249, 350, 557, 730, 890, 961],
    [2, 2, 2, 2, 2, 2, 3, 3, 5, 6, 7, 11, 15, 24, 36, 72, 125, 194, 366, 551, 775, 904],
    [0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 3, 5, 8, 19, 39, 68, 164, 303, 545, 750],
    [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 2, 5, 11, 21, 62, 140, 323, 541]
  ];
  function between(need) {
    const n = Math.min(need, NEEDS.at(-1));
    let i = 0;
    while (i < NEEDS.length - 2 && NEEDS[i + 1] <= n) i++;
    return [i, (n - NEEDS[i]) / (NEEDS[i + 1] - NEEDS[i])];
  }
  function chance(mine, theirs) {
    const [i, x] = between(mine);
    const [j, y] = between(theirs);
    const along = (row2) => row2[j] * (1 - y) + row2[j + 1] * y;
    return (along(WINS[i]) * (1 - x) + along(WINS[i + 1]) * x) / 1e3;
  }
  var rolls = null;
  function everyRoll() {
    const known = /* @__PURE__ */ new Map();
    const worth = (counts) => {
      const key = counts.join("");
      let w = known.get(key);
      if (w === void 0) known.set(key, w = score(counts.flatMap((n, f) => Array(n).fill(f))));
      return w;
    };
    const factorial = [1, 1, 2, 6, 24, 120, 720];
    return Array.from({ length: 7 }, (_, dice) => {
      const alike = /* @__PURE__ */ new Map();
      const each = (counts, face, more) => {
        if (face < 6) {
          for (let n = 0; n <= more; n++) each([...counts, n], face + 1, more - n);
          return;
        }
        const roll2 = [...counts, more];
        const most2 = [0, 0, 0, 0, 0, 0, 0];
        const take = (taken, face2, left) => {
          if (face2 <= 6) {
            for (let n = 0; n <= roll2[face2]; n++) take([...taken, n], face2 + 1, left - n);
            return;
          }
          const points = worth(taken);
          if (points !== null) most2[left || 6] = Math.max(most2[left || 6], points / UNIT);
        };
        take([0], 1, dice);
        const key = most2.join();
        const same = alike.get(key) ?? { odds: 0, choices: most2.flatMap((units, left) => units ? [left, units] : []) };
        same.odds += roll2.reduce((w, n) => w / factorial[n], factorial[dice]) / 6 ** dice;
        alike.set(key, same);
      };
      if (dice) each([0], 1, dice);
      return [...alike.values()];
    });
  }
  var AHEAD = 80;
  function byOdds({ values, turnPoints, need, others }) {
    const all = picks(values);
    const most2 = top(all, (p) => p.points);
    if (turnPoints + most2.points >= need) return { take: most2.take, bank: true };
    const units = Math.ceil(need / UNIT);
    const start = turnPoints / UNIT;
    const ended = (more) => others.reduce((p, theirs) => p * (1 - chance(theirs / UNIT, units - more)), 1);
    const bust = ended(0);
    const banked = [];
    for (let t = start; t < units; t++) banked[t] = ended(t);
    rolls ??= everyRoll();
    const rolling = new Array(units * 7).fill(0);
    for (let t = Math.min(units - 1, start + AHEAD); t > start; t--) {
      for (let n = 1; n <= 6; n++) {
        const list = rolls[n];
        let sum = 0;
        for (let i = 0; i < list.length; i++) {
          const { odds, choices: choices2 } = list[i];
          let best2 = choices2.length ? 0 : bust;
          for (let k = 0; k < choices2.length; k += 2) {
            const then = t + choices2[k + 1];
            if (then >= units) {
              best2 = 1;
              break;
            }
            const stop2 = banked[then];
            const on2 = rolling[then * 7 + choices2[k]];
            if (stop2 > best2) best2 = stop2;
            if (on2 > best2) best2 = on2;
          }
          sum += odds * best2;
        }
        rolling[t * 7 + n] = sum;
      }
    }
    const stop = (p) => banked[start + p.points / UNIT];
    const on = (p) => rolling[(start + p.points / UNIT) * 7 + p.left];
    const pick = top(all, (p) => Math.max(stop(p), on(p)));
    return { take: pick.take, bank: stop(pick) >= on(pick) };
  }
  function decide(level, position) {
    return level === "hard" ? byOdds(position) : byThumb(level, position);
  }

  // games/risky-dice/game.ts
  var PLAY = { at: [0, -2.4], size: [24.4, 30] };
  var WALNUT = "#5e3a22";
  var OUTER = 1.2;
  var INNER = 0.8;
  var manifest = defineManifest({
    id: "org.tabletop.risky-dice",
    name: "Risky Dice",
    about: "Plays like Farkle, a traditional push-your-luck dice game.",
    version: "0.1.0",
    sdk: 0,
    seats: [
      { id: "p1", name: "Player 1", color: "#2a6", side: 0, focus: PLAY },
      { id: "p2", name: "Player 2", color: "#26a", side: 0, focus: PLAY },
      { id: "p3", name: "Player 3", color: "#a62", side: 0, focus: PLAY },
      { id: "p4", name: "Player 4", color: "#a26", side: 0, focus: PLAY }
    ],
    minPlayers: 2,
    assets: {
      cover: { kind: "image", path: "cover.webp" },
      felt: { kind: "image", path: "felt.svg" },
      "rail-far": { kind: "image", path: "rail-far.svg" },
      "rail-near": { kind: "image", path: "rail-near.svg" },
      "rail-side": { kind: "image", path: "rail-side.svg" },
      "rail-middle": { kind: "image", path: "rail-middle.svg" },
      "rail-between": { kind: "image", path: "rail-between.svg" }
    },
    prototypes: {
      die: { appearance: { shape: "die", sides: 6, size: 2.4, color: "#fff8e8" }, quick: true },
      felt: { appearance: { shape: "board", size: [22.4, 23.9], thickness: 0.1, image: "felt" }, fixed: true },
      "rail-far": { appearance: { shape: "board", size: [24, 1], thickness: OUTER, image: "rail-far", color: WALNUT }, fixed: true },
      // Wide enough for the names of the areas behind it, which are written on it.
      "rail-near": { appearance: { shape: "board", size: [24, 2.4], thickness: OUTER, image: "rail-near", color: WALNUT }, fixed: true },
      "rail-side": { appearance: { shape: "board", size: [1, 23.5], thickness: OUTER, image: "rail-side", color: WALNUT }, fixed: true },
      "rail-middle": { appearance: { shape: "board", size: [22, 1], thickness: INNER, image: "rail-middle", color: WALNUT }, fixed: true },
      "rail-between": { appearance: { shape: "board", size: [1, 6.5], thickness: INNER, image: "rail-between", color: WALNUT }, fixed: true }
    },
    zones: {
      tray: { kind: "area", at: [0, -5.5], size: [22, 16], unmarked: true },
      selected: { kind: "area", at: [-5.75, 6.75], size: [10.3, 6.3] },
      "set-aside": { kind: "area", at: [5.75, 6.75], size: [10.3, 6.3] }
    },
    // The rails stand round the areas: just outside the tray, where thrown dice bounce.
    objects: [
      { proto: "felt", at: { free: [0, 0, -1.75] } },
      { proto: "rail-far", at: { free: [0, 0, -14] } },
      { proto: "rail-near", at: { free: [0, 0, 11.2] } },
      { proto: "rail-side", at: { free: [-11.5, 0, -1.75] } },
      { proto: "rail-side", at: { free: [11.5, 0, -1.75] } },
      { proto: "rail-middle", at: { free: [0, 0, 3] } },
      { proto: "rail-between", at: { free: [0, 0, 6.75] } }
    ],
    options: {
      target: { label: "Points to win", choices: [2e3, 4e3, 8e3], default: 2e3 },
      level: { label: "How well the computer plays", choices: ["easy", "medium", "hard"], default: "medium" }
    }
  });
  var name = (seat) => manifest.seats.find((s) => s.id === seat).name;
  var diceIn = (table, zone) => table.pile(zone).objects;
  var valuesIn = (table, zone) => diceIn(table, zone).map((d) => d.value ?? 0);
  var faces = (...values) => row(...values.map(die));
  var selection = (table) => score(valuesIn(table, "selected"));
  var canSelect = (table, value) => value !== null && usable([...valuesIn(table, "tray"), ...valuesIn(table, "selected")], value);
  function choices(table, s) {
    const sel = s.phase === "choose" ? selection(table) : null;
    return {
      sel,
      canRoll: s.phase === "roll" || sel !== null,
      canBank: sel !== null,
      total: s.turnPoints + (sel ?? 0),
      /** How many dice a roll would throw. */
      throws: s.phase === "choose" && diceIn(table, "tray").length > 0 ? diceIn(table, "tray").length : 6
    };
  }
  function gather({ table }) {
    for (const zone of ["selected", "set-aside"]) for (const d of table.pile(zone).objects) table.move(d.id, { zone: "tray" });
  }
  function roll(ctx, byHand = false) {
    const { table, state } = ctx;
    const who = name(state.turn);
    if (state.phase === "choose") {
      const values = valuesIn(table, "selected");
      const sel = score(values);
      state.turnPoints += sel;
      ctx.log(`${who} sets aside ${values.join(" ")} for ${sel}`);
      for (const d of diceIn(table, "selected")) table.move(d.id, { zone: "set-aside" });
      if (!diceIn(table, "tray").length) {
        ctx.log(`${who} rolls all six again`);
        gather(ctx);
      }
    } else {
      state.last = null;
      gather(ctx);
    }
    state.phase = "rolling";
    if (byHand) ctx.perform();
    else table.roll(diceIn(table, "tray").map((d) => d.id));
  }
  function passOn(ctx) {
    const { state } = ctx;
    state.turnPoints = 0;
    state.phase = "roll";
    state.turn = nextSeat(ctx.seats, state.turn);
    ctx.setActive([state.turn]);
  }
  function bank(ctx) {
    const { table, state, options } = ctx;
    const seat = state.turn;
    const points = state.turnPoints + selection(table);
    const total = state.banked[seat] += points;
    ctx.log(`${name(seat)} banks ${points}, now at ${total}`);
    if (total >= options.target) {
      ctx.end({ winners: [seat], reason: `${total} points`, points: { ...state.banked } });
      return;
    }
    state.last = { seat, bust: false, points };
    gather(ctx);
    passOn(ctx);
  }
  var game_default = defineGame(manifest, {
    setup({ table, seats, setActive }) {
      for (let i = 0; i < 6; i++) table.spawn("die", { zone: "tray" });
      setActive([seats[0]]);
      return { turn: seats[0], phase: "roll", banked: Object.fromEntries(seats.map((s) => [s, 0])), turnPoints: 0, last: null };
    },
    handle(intent, ctx) {
      const { table, state } = ctx;
      if (intent.kind === "timeout") return;
      if (intent.kind === "settled") {
        const values = intent.dice.map((d) => d.value);
        const who = name(state.turn);
        ctx.log(`${who} rolled ${values.join(" ")}`);
        if (scores(values)) {
          state.phase = "choose";
          return;
        }
        const lost = state.turnPoints;
        ctx.log(lost ? `${who} goes bust and loses ${lost}` : `${who} goes bust`);
        state.last = { seat: state.turn, bust: true, points: lost };
        return passOn(ctx);
      }
      if (intent.seat !== state.turn) return ctx.reject("It isn't your turn.");
      switch (intent.kind) {
        case "move": {
          if (state.phase !== "choose") return ctx.reject(state.phase === "rolling" ? "Wait for the dice." : "Roll first.");
          const from = zoneOf(intent.from);
          const to = zoneOf(intent.to);
          if (from === "tray" && to === "selected") {
            const value = table.object(intent.object)?.value ?? null;
            return canSelect(table, value) ? void 0 : ctx.reject(`A ${value} scores nothing in this roll.`);
          }
          if (from === "selected" && to === "tray") return;
          if (from === "set-aside") return ctx.reject("Dice set aside earlier stay there until the turn ends.");
          return ctx.reject("Move dice between the tray and the selected area.");
        }
        case "flip":
          return ctx.reject("Dice can't be turned by hand.");
        case "roll": {
          const tray = diceIn(table, "tray").map((d) => d.id);
          if (state.phase === "choose")
            return ctx.reject(
              intent.dice.some((d) => tray.includes(d)) ? "That die scores nothing in this roll." : "Dice set aside earlier stay there until the turn ends."
            );
          if (tray.length !== 6) return ctx.reject("Press Roll.");
          if (intent.dice.length !== tray.length || !intent.dice.every((d) => tray.includes(d)))
            return ctx.reject("Roll every die in the tray, and only those.");
          return roll(ctx, true);
        }
        case "button":
          return intent.button === "roll" ? roll(ctx) : bank(ctx);
      }
    },
    hints(seat, object, { table, state, result }) {
      if (result || seat !== state.turn || state.phase !== "choose") return [];
      const thing = table.object(object);
      const zone = thing && zoneOf(thing.location);
      if (zone === "tray" && canSelect(table, thing.value)) return [{ zone: "selected" }];
      if (zone === "selected") return [{ zone: "tray" }];
      return [];
    },
    bot(seat, { table, state, seats, options }) {
      if (state.phase === "roll") return { kind: "button", button: "roll" };
      if (state.phase !== "choose") return null;
      const dice = [...diceIn(table, "selected"), ...diceIn(table, "tray")];
      const needs = (s) => options.target - state.banked[s];
      const { take, bank: bank2 } = decide(options.level, {
        values: dice.map((d) => d.value ?? 0),
        turnPoints: state.turnPoints,
        need: needs(seat),
        others: seats.filter((s) => s !== seat).map(needs)
      });
      const chosen = /* @__PURE__ */ new Set();
      for (const v of take) chosen.add(dice.find((d) => d.value === v && !chosen.has(d.id)).id);
      const out = diceIn(table, "selected").find((d) => !chosen.has(d.id));
      if (out) return { kind: "move", object: out.id, to: { zone: "tray" } };
      const add = diceIn(table, "tray").find((d) => chosen.has(d.id));
      if (add) return { kind: "move", object: add.id, to: { zone: "selected" } };
      return { kind: "button", button: bank2 ? "bank" : "roll" };
    },
    status(seat, { table, state, options, result }) {
      if (result) return `${name(result.winners[0])} wins with ${result.reason}`;
      const mine = seat === state.turn;
      const who = name(state.turn);
      switch (state.phase) {
        case "roll": {
          const { last } = state;
          const did = last && (last.bust ? `went bust${last.points ? ` and lost ${last.points}` : ""}` : `banked ${last.points}`);
          const before = last ? `${last.seat === seat ? "You" : name(last.seat)} ${did}. ` : "";
          return `${before}${mine ? "Your turn: roll the dice" : `${who} to roll`}`;
        }
        case "rolling":
          return "Rolling…";
        case "choose": {
          if (!mine) return `${who} is choosing dice`;
          const { sel, total, throws } = choices(table, state);
          if (sel === null) return diceIn(table, "selected").length ? "These don't all score: add dice, or put some back" : "Pick dice that score";
          if (state.banked[state.turn] + total >= options.target) return `Bank ${total} to win`;
          if (throws === 6) return `All six score! Roll them again, or bank ${total}`;
          const could = state.turnPoints + most([...valuesIn(table, "selected"), ...valuesIn(table, "tray")]);
          return `Roll on, or bank ${total}${could > total ? ` (${could} if you take more)` : ""}`;
        }
      }
    },
    ui(seat, { table, state, seats, options, result }) {
      const { sel, canRoll, canBank, total, throws } = choices(table, state);
      const atStake = (s) => {
        if (result) return "";
        if (state.last?.seat === s) return state.last.bust ? text("Bust", "bad") : text(`+${state.last.points}`, "good");
        return s === state.turn && state.phase !== "roll" ? total : "";
      };
      const panels = [
        {
          id: "scores",
          place: "right",
          pinned: true,
          body: [
            {
              kind: "table",
              head: [text(`First to ${options.target}`, "muted", `To ${options.target}`), ...seats.map((s) => player(s, state.banked[s]))],
              rows: [["This turn", ...seats.map(atStake)]]
            }
          ]
        },
        {
          id: "scoring",
          title: "Scoring",
          place: "right",
          body: [
            {
              kind: "table",
              rows: [
                [die(1), 100],
                [die(5), 50],
                [faces(1, 1, 1), 1e3],
                [faces(4, 4, 4), 400],
                [faces(4, 4, 4, 4), 800],
                [faces(1, 2, 3, 4, 5), 500],
                [faces(2, 3, 4, 5, 6), 750],
                [faces(1, 2, 3, 4, 5, 6), 1500]
              ]
            },
            text("Three of a kind score 100 × their number, but three 1s score 1000. Each extra matching die doubles the score: four 4s are 800, five are 1600.", "muted")
          ]
        },
        {
          id: "rules",
          title: "How to play",
          // Folded there, but in sight: the right side is full.
          place: "left",
          body: [
            text(`The first to bank ${options.target} points wins.`, "strong"),
            text("On your turn, roll all six dice and click the ones you want to score. Click one again to put it back."),
            text("Then bank your points and end your turn, or roll the dice that are left to add more."),
            text("If nothing in a roll scores, you go bust: you lose this turn's points, but not what you've banked."),
            text("You must take at least one die that scores, but needn't take them all. The fewer you roll, the likelier a bust: about 1 in 6 with four dice, 2 in 3 with one."),
            text("Once you've taken all six, you can roll them all again and keep adding."),
            text("Three alike, or a run like 1 2 3 4 5, must come from one roll. Dice set aside earlier don't count."),
            text(manifest.about, "muted")
          ]
        }
      ];
      if (!result && seat === state.turn) {
        const wins = canBank && state.banked[seat] + total >= options.target;
        const rollLabel = sel === null ? "Roll" : throws === 6 ? "Roll all six" : `Roll ${throws} ${throws === 1 ? "die" : "dice"}`;
        panels.push({
          id: "turn",
          place: "bottom",
          body: [
            row(
              button("roll", rollLabel, { disabled: !canRoll, primary: !wins }),
              button("bank", wins ? `Bank ${total} and win` : canBank ? `Bank ${total}` : "Bank", { disabled: !canBank, primary: wins })
            )
          ]
        });
      }
      return panels;
    }
  });
  return __toCommonJS(game_exports);
})();
