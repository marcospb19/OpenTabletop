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
  function nextSeat(seats, seat) {
    return seats[(seats.indexOf(seat) + 1) % seats.length];
  }

  // games/five-dice/game.ts
  var TRAY = { at: [0, 0], size: [21.6, 19.6] };
  var COLUMNS = 5;
  var SLOT = 3.2;
  var manifest = defineManifest({
    id: "org.tabletop.five-dice",
    name: "Five Dice",
    about: "Plays like Yahtzee: three rolls a turn and thirteen boxes to fill.",
    version: "0.2.0",
    sdk: 0,
    seats: [
      { id: "p1", name: "Player 1", color: "#2a6", side: 0, focus: TRAY },
      { id: "p2", name: "Player 2", color: "#26a", side: 0, focus: TRAY },
      { id: "p3", name: "Player 3", color: "#a62", side: 0, focus: TRAY },
      { id: "p4", name: "Player 4", color: "#a26", side: 0, focus: TRAY }
    ],
    minPlayers: 1,
    assets: {
      cover: { kind: "image", path: "cover.webp" },
      felt: { kind: "image", path: "felt.svg" },
      tray: { kind: "model", path: "tray.glb" }
    },
    prototypes: {
      die: { appearance: { shape: "die", sides: 6, size: 2.4, color: "#fff" }, quick: true },
      felt: { appearance: { shape: "board", size: [19.4, 17.4], thickness: 0.1, image: "felt" }, fixed: true },
      frame: { appearance: { shape: "model", model: "tray" }, fixed: true }
    },
    zones: {
      /** Where dice are while they roll. */
      tray: { kind: "area", at: [0, 2], size: [18, 12], unmarked: true },
      /** Where they line up once they've landed. */
      row: { kind: "grid", at: [0, 2], cols: COLUMNS, rows: 1, cell: SLOT, unmarked: true },
      kept: { kind: "grid", at: [0, -6.4], cols: COLUMNS, rows: 1, cell: SLOT, unmarked: true }
    },
    objects: [
      { proto: "felt", at: { free: [0, 0, 0] } },
      { proto: "frame", at: { free: [0, 0, 0] } }
    ]
  });
  var CATEGORIES = [
    ["ones", "Ones", "", "The sum of your ones"],
    ["twos", "Twos", "", "The sum of your twos"],
    ["threes", "Threes", "", "The sum of your threes"],
    ["fours", "Fours", "", "The sum of your fours"],
    ["fives", "Fives", "", "The sum of your fives"],
    ["sixes", "Sixes", "", "The sum of your sixes"],
    ["threeKind", "Three of a kind", "3 of a kind", "Three alike: the sum of all five"],
    ["fourKind", "Four of a kind", "4 of a kind", "Four alike: the sum of all five"],
    ["fullHouse", "Full house", "Full house", "Three alike and two alike"],
    ["smallStraight", "Small straight", "Sm. straight", "Four numbers in a row"],
    ["largeStraight", "Large straight", "Lg. straight", "Five numbers in a row"],
    ["fiveKind", "Five of a kind", "5 of a kind", "All five alike"],
    ["chance", "Chance", "Chance", "Any dice: the sum of all five"]
  ];
  var UPPER = ["ones", "twos", "threes", "fours", "fives", "sixes"];
  var ROUNDS = CATEGORIES.length;
  var boxOf = (cat) => {
    const [, label, , takes] = CATEGORIES.find(([c]) => c === cat);
    return { label, takes };
  };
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
  function made(cat, points) {
    if (cat === "chance") return false;
    const upper = UPPER.indexOf(cat);
    return upper < 0 ? points > 0 : points >= 3 * (upper + 1);
  }
  var canScore = (table, s) => s.rolls > 0 && !rolling(table, s);
  var columnOf = (at) => "cell" in at ? at.cell.col : null;
  var isAt = (at, zone) => "zone" in at && at.zone === zone;
  var inColumn = (zone, col) => ({ zone, cell: { col, row: 0 } });
  function across(at) {
    const col = columnOf(at);
    return col === null ? null : inColumn(isAt(at, "row") ? "kept" : "row", col);
  }
  var name = (seat) => manifest.seats.find((s) => s.id === seat).name;
  var game_default = defineGame(manifest, {
    setup({ table, seats, setActive }) {
      for (let i = 0; i < COLUMNS; i++) table.spawn("die", inColumn("row", i));
      setActive([seats[0]]);
      return {
        turn: seats[0],
        round: 1,
        rolls: 0,
        sheets: Object.fromEntries(seats.map((s) => [s, {}])),
        bonuses: Object.fromEntries(seats.map((s) => [s, 0])),
        picked: null
      };
    },
    handle(intent, ctx) {
      const { table, state } = ctx;
      if (intent.kind === "settled") {
        const taken = table.objects({ zone: "kept" }).map((d) => columnOf(d.location));
        const free = Array.from({ length: COLUMNS }, (_, col) => col).filter((col) => !taken.includes(col));
        const landed = [...table.objects({ zone: "tray" })].sort((a, b) => a.value - b.value);
        landed.forEach((d, i) => table.move(d.id, inColumn("row", free[i])));
        ctx.log(`${name(intent.seat)} rolled ${dice(table).join(" ")}`);
        return;
      }
      if (intent.kind === "timeout") return;
      if (intent.seat !== state.turn) return ctx.reject("It isn't your turn.");
      const loose = table.objects({ zone: "row" }).map((d) => d.id);
      switch (intent.kind) {
        case "roll":
          if (state.rolls >= 3) return ctx.reject("That was your third roll: pick a box to score.");
          if (intent.dice.length !== loose.length || !intent.dice.every((d) => loose.includes(d)))
            return ctx.reject("Roll every die in the tray, and only those.");
          return toss();
        case "move": {
          if (state.rolls === 0) return ctx.reject("Roll first.");
          if (rolling(table, state)) return ctx.reject("Wait for the dice to land.");
          const to = across(intent.from);
          if (!to || !isAt(intent.to, to.zone) || columnOf(intent.to) !== to.cell.col)
            return ctx.reject("A die goes to the slot above it, or back down.");
          return;
        }
        case "flip":
          return ctx.reject("Dice can't be flipped by hand.");
        case "button": {
          if (intent.button === "roll") {
            toss();
            table.roll(loose);
            return;
          }
          const [does, cat] = intent.button.split(":");
          if (does === "pick") state.picked = cat;
          else score(cat);
          return;
        }
      }
      function toss() {
        for (const d of loose) table.move(d, { zone: "tray" });
        state.rolls++;
        state.picked = null;
      }
      function score(cat) {
        const seat = state.turn;
        const values = dice(table);
        const sheet = state.sheets[seat];
        if (isFiveKind(values) && sheet.fiveKind === 50) state.bonuses[seat]++;
        const points = options(sheet, values).get(cat);
        sheet[cat] = points;
        ctx.log(`${name(seat)} scored ${points} in ${boxOf(cat).label}`);
        for (const d of table.objects({ zone: "kept" })) table.move(d.id, across(d.location));
        state.rolls = 0;
        state.picked = null;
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
      if (seat !== state.turn || !canScore(table, state)) return [];
      const at = table.object(object)?.location;
      const to = at && across(at);
      return to ? [to] : [];
    },
    status(seat, { table, state, result }) {
      if (result) return result.winners.length > 1 ? `Tie, ${result.reason}` : `${name(result.winners[0])} wins with ${result.reason}`;
      if (seat !== state.turn) return `${name(state.turn)} is playing (round ${state.round} of ${ROUNDS})`;
      if (rolling(table, state)) return "Rolling…";
      if (state.rolls === 0) return "Roll the dice";
      if (state.picked) return boxOf(state.picked).takes;
      return state.rolls < 3 ? "Keep dice, or pick a box" : "Pick a box to score";
    },
    ui(seat, { table, state, seats, result }) {
      const mine = !result && seat === state.turn && canScore(table, state);
      const choices = mine ? options(state.sheets[seat], dice(table)) : /* @__PURE__ */ new Map();
      const cell = (s, cat) => {
        const v = state.sheets[s][cat];
        if (v !== void 0) return cat === "fiveKind" ? v + 100 * state.bonuses[s] : v;
        const points = s === seat ? choices.get(cat) : void 0;
        if (points === void 0) return "";
        const chosen = state.picked === cat;
        return button(`${chosen ? "score" : "pick"}:${cat}`, `${points}`, { quiet: true, primary: made(cat, points), chosen });
      };
      const lines = (cats) => cats.map(([cat, label, short]) => {
        const upper = UPPER.indexOf(cat);
        const named = text(label, void 0, short);
        return [upper < 0 ? named : row(die(upper + 1), named), ...seats.map((s) => cell(s, cat))];
      });
      const t = seats.map((s) => totals(state.sheets[s], state.bonuses[s]));
      const round = Math.min(state.round, ROUNDS);
      const head = [text(`Round ${round} of ${ROUNDS}`, "muted", `${round}/${ROUNDS}`), ...seats.map((s, i) => player(s, t[i].total))];
      const panels = [
        {
          id: "scoresheet",
          place: "right",
          pinned: true,
          body: [
            {
              kind: "table",
              head,
              rows: [
                ...lines(CATEGORIES.slice(0, UPPER.length)),
                [text("35 for 63+", "muted"), ...t.map((x) => x.upperBonus ? "+35" : text(`${x.upper}`, "muted"))]
              ]
            },
            { kind: "table", head: ["", ...head.slice(1)], rows: lines(CATEGORIES.slice(UPPER.length)) }
          ]
        }
      ];
      if (!result && seat === state.turn) {
        const left = 3 - state.rolls;
        const points = state.picked ? choices.get(state.picked) : void 0;
        const roll = button("roll", left === 3 ? "Roll" : `Roll again (${left} left)`, {
          disabled: rolling(table, state) || !table.objects({ zone: "row" }).length,
          primary: points === void 0
        });
        const score = points === void 0 ? [] : [button(`score:${state.picked}`, `Score ${points}`, { primary: true })];
        const next = [...score, ...left ? [roll] : []];
        if (next.length) panels.push({ id: "roll", place: "bottom", body: [row(...next)] });
      }
      return panels;
    }
  });
  return __toCommonJS(game_exports);
})();
