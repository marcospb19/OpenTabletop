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

  // games/five-dice/game.ts
  var game_exports = {};
  __export(game_exports, {
    default: () => game_default
  });

  // sdk/src/ui.ts
  var text = (text2, tone) => tone === void 0 ? { kind: "text", text: text2 } : { kind: "text", text: text2, tone };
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
  function zoneOf(loc) {
    return "zone" in loc ? loc.zone : null;
  }
  function nextSeat(seats, seat) {
    return seats[(seats.indexOf(seat) + 1) % seats.length];
  }

  // games/five-dice/game.ts
  var manifest = defineManifest({
    id: "org.tabletop.five-dice",
    name: "Five Dice",
    version: "0.1.0",
    sdk: 0,
    seats: [
      { id: "p1", name: "Player 1", color: "#2a6", side: 0 },
      { id: "p2", name: "Player 2", color: "#26a", side: 90 },
      { id: "p3", name: "Player 3", color: "#a62", side: 180 },
      { id: "p4", name: "Player 4", color: "#a26", side: 270 }
    ],
    minPlayers: 1,
    assets: {},
    prototypes: {
      die: { appearance: { shape: "die", sides: 6, size: 2, color: "#fff" } }
    },
    zones: {
      tray: { kind: "area", at: [0, 0], size: [40, 30] },
      kept: { kind: "area", at: [0, 22], size: [30, 6] }
    }
  });
  var CATEGORIES = [
    ["ones", "Ones"],
    ["twos", "Twos"],
    ["threes", "Threes"],
    ["fours", "Fours"],
    ["fives", "Fives"],
    ["sixes", "Sixes"],
    ["threeKind", "Three of a kind"],
    ["fourKind", "Four of a kind"],
    ["fullHouse", "Full house"],
    ["smallStraight", "Small straight"],
    ["largeStraight", "Large straight"],
    ["fiveKind", "Five of a kind"],
    ["chance", "Chance"]
  ];
  var UPPER = ["ones", "twos", "threes", "fours", "fives", "sixes"];
  var ROUNDS = CATEGORIES.length;
  function dice(table) {
    return table.objects({ proto: "die" }).map((d) => d.value ?? 0);
  }
  var rolling = (table, s) => s.rolls > 0 && table.objects({ proto: "die" }).some((d) => d.value === null);
  function natural(cat, values) {
    const counts = [0, 0, 0, 0, 0, 0, 0];
    for (const v of values) counts[v]++;
    const sum = values.reduce((a, b) => a + b, 0);
    const most = Math.max(...counts);
    const has = (...run) => run.every((v) => counts[v] > 0);
    const upper = UPPER.indexOf(cat);
    if (upper >= 0) return (upper + 1) * counts[upper + 1];
    switch (cat) {
      case "threeKind":
        return most >= 3 ? sum : 0;
      case "fourKind":
        return most >= 4 ? sum : 0;
      case "fullHouse":
        return counts.includes(3) && counts.includes(2) ? 25 : 0;
      case "smallStraight":
        return has(1, 2, 3, 4) || has(2, 3, 4, 5) || has(3, 4, 5, 6) ? 30 : 0;
      case "largeStraight":
        return has(1, 2, 3, 4, 5) || has(2, 3, 4, 5, 6) ? 40 : 0;
      case "fiveKind":
        return most === 5 ? 50 : 0;
      default:
        return sum;
    }
  }
  var isFiveKind = (values) => values.every((v) => v === values[0]);
  function options(sheet, values) {
    const open = CATEGORIES.map(([c]) => c).filter((c) => sheet[c] === void 0);
    const out = /* @__PURE__ */ new Map();
    if (isFiveKind(values) && sheet.fiveKind !== void 0) {
      const own = UPPER[values[0] - 1];
      if (open.includes(own)) return out.set(own, natural(own, values));
      const lower = open.filter((c) => !UPPER.includes(c));
      const joker = { fullHouse: 25, smallStraight: 30, largeStraight: 40 };
      for (const c of lower.length ? lower : open) out.set(c, joker[c] ?? natural(c, values));
      return out;
    }
    for (const c of open) out.set(c, natural(c, values));
    return out;
  }
  function totals(sheet, bonuses) {
    const upper = UPPER.reduce((a, c) => a + (sheet[c] ?? 0), 0);
    const upperBonus = upper >= 63 ? 35 : 0;
    const all = CATEGORIES.reduce((a, [c]) => a + (sheet[c] ?? 0), 0);
    return { upper, upperBonus, fiveKindBonus: 100 * bonuses, total: all + upperBonus + 100 * bonuses };
  }
  var canScore = (table, s) => s.rolls > 0 && !rolling(table, s);
  var name = (seat) => manifest.seats.find((s) => s.id === seat).name;
  var game_default = defineGame(manifest, {
    setup({ table, seats, setActive }) {
      for (let i = 0; i < 5; i++) table.spawn("die", { zone: "tray" });
      setActive([seats[0]]);
      return {
        turn: seats[0],
        round: 1,
        rolls: 0,
        sheets: Object.fromEntries(seats.map((s) => [s, {}])),
        bonuses: Object.fromEntries(seats.map((s) => [s, 0]))
      };
    },
    handle(intent, ctx) {
      const { table, state } = ctx;
      if (intent.kind === "settled") {
        ctx.log(`${name(intent.seat)} rolled ${dice(table).join(" ")}`);
        return;
      }
      if (intent.kind === "timeout") return;
      if (intent.seat !== state.turn) return ctx.reject("It isn't your turn.");
      const tray = table.pile("tray").objects.map((d) => d.id);
      switch (intent.kind) {
        case "roll":
          if (state.rolls >= 3) return ctx.reject("That was your third roll: pick a box to score.");
          if (intent.dice.length !== tray.length || !intent.dice.every((d) => tray.includes(d)))
            return ctx.reject("Roll every die in the tray, and only those.");
          state.rolls++;
          return;
        case "move": {
          if (state.rolls === 0) return ctx.reject("Roll first.");
          const from = zoneOf(intent.from);
          const to = zoneOf(intent.to);
          if (from === "tray" && to === "kept" || from === "kept" && to === "tray") return;
          return ctx.reject("Move dice between the tray and the kept area.");
        }
        case "flip":
          return ctx.reject("Dice can't be flipped by hand.");
        case "button":
          if (intent.button === "roll") {
            table.roll(tray);
            state.rolls++;
          } else {
            score(intent.button.slice(6));
          }
          return;
      }
      function score(cat) {
        const seat = state.turn;
        const values = dice(table);
        const sheet = state.sheets[seat];
        if (isFiveKind(values) && sheet.fiveKind === 50) state.bonuses[seat]++;
        const points = options(sheet, values).get(cat);
        sheet[cat] = points;
        ctx.log(`${name(seat)} scored ${points} in ${CATEGORIES.find(([c]) => c === cat)[1]}`);
        for (const d of table.pile("kept").objects) table.move(d.id, { zone: "tray" });
        state.rolls = 0;
        if (seat === ctx.seats.at(-1)) state.round++;
        state.turn = nextSeat(ctx.seats, seat);
        ctx.setActive([state.turn]);
        if (state.round > ROUNDS) {
          const totalsBySeat = ctx.seats.map((s) => totals(state.sheets[s], state.bonuses[s]).total);
          const best = Math.max(...totalsBySeat);
          const winners = ctx.seats.filter((_, j) => totalsBySeat[j] === best);
          ctx.end({ winners, reason: `${best} points`, points: Object.fromEntries(ctx.seats.map((s, j) => [s, totalsBySeat[j]])) });
        }
      }
    },
    hints(seat, object, { table, state }) {
      if (seat !== state.turn || state.rolls === 0) return [];
      const where = table.object(object)?.location;
      if (!where || !zoneOf(where)) return [];
      return [{ zone: zoneOf(where) === "tray" ? "kept" : "tray" }];
    },
    status(seat, { table, state, result }) {
      if (result) return result.winners.length > 1 ? `Tie, ${result.reason}` : `${name(result.winners[0])} wins with ${result.reason}`;
      if (seat !== state.turn) return `${name(state.turn)} is playing (round ${state.round} of ${ROUNDS})`;
      if (rolling(table, state)) return "Rolling…";
      if (state.rolls === 0) return "Roll the dice";
      if (state.rolls < 3) return "Keep dice and roll again, or score";
      return "Choose a box to score";
    },
    ui(seat, { table, state, seats, result }) {
      const mine = !result && seat === state.turn && canScore(table, state);
      const choices = mine ? options(state.sheets[seat], dice(table)) : /* @__PURE__ */ new Map();
      const cell = (s, cat) => {
        const v = state.sheets[s][cat];
        if (v !== void 0) return v;
        const pts = s === seat ? choices.get(cat) : void 0;
        return pts === void 0 ? "" : button(`score:${cat}`, `+${pts}`, { primary: pts > 0 });
      };
      const t = seats.map((s) => totals(state.sheets[s], state.bonuses[s]));
      const panels = [
        {
          id: "scoresheet",
          title: `Round ${Math.min(state.round, ROUNDS)} of ${ROUNDS}`,
          place: "right",
          body: [
            {
              kind: "table",
              head: ["", ...seats.map(name)],
              rows: [
                ...CATEGORIES.slice(0, 6).map(([c, label]) => [label, ...seats.map((s) => cell(s, c))]),
                ["Bonus (63+)", ...t.map((x) => x.upperBonus ? 35 : `${x.upper}/63`)],
                ...CATEGORIES.slice(6).map(([c, label]) => [label, ...seats.map((s) => cell(s, c))]),
                ["Five of a kind bonus", ...t.map((x) => x.fiveKindBonus)],
                ["Total", ...t.map((x) => x.total)]
              ]
            }
          ]
        }
      ];
      if (!result && seat === state.turn) {
        const left = 3 - state.rolls;
        panels.push({
          id: "roll",
          place: "bottom",
          body: [
            button("roll", left === 3 ? "Roll" : `Roll again (${left} left)`, {
              disabled: left === 0 || rolling(table, state) || table.pile("tray").objects.length === 0,
              primary: true
            }),
            text(state.rolls ? "Drag dice to the kept area to hold them." : "", "muted")
          ]
        });
      }
      return panels;
    }
  });
  return __toCommonJS(game_exports);
})();
