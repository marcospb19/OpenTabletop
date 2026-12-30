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

  // games/fireworks/game.ts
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

  // games/fireworks/game.ts
  var COLORS = ["R", "Y", "G", "B", "W"];
  var RANKS = [1, 2, 3, 4, 5];
  var COLOR_NAME = {
    R: "Red",
    Y: "Yellow",
    G: "Green",
    B: "Blue",
    W: "White"
  };
  var COLOR_ZONE = {
    R: "red",
    Y: "yellow",
    G: "green",
    B: "blue",
    W: "white"
  };
  var FIREWORK_ZONES = ["red", "yellow", "green", "blue", "white"];
  var SUIT_COUNTS = [1, 1, 1, 2, 2, 3, 3, 4, 4, 5];
  var MAX_CLUES = 8;
  var MAX_FUSES = 3;
  var CARD_SIZE = [5.8, 8.2];
  var SEATS = ["p1", "p2", "p3", "p4", "p5"];
  var manifest = defineManifest({
    id: "org.tabletop.fireworks",
    name: "Fireworks",
    about: "Plays like Hanabi, a game by Antoine Bauza.",
    version: "0.1.0",
    sdk: 0,
    // Spaced at 72° so hands never overlap at any player count; order puts 2–3 players across.
    seats: [
      { id: "p1", name: "Player 1", color: "#c94238", side: 0 },
      { id: "p2", name: "Player 2", color: "#2b7ab8", side: 144 },
      { id: "p3", name: "Player 3", color: "#2d8a5b", side: 216 },
      { id: "p4", name: "Player 4", color: "#d49a24", side: 72 },
      { id: "p5", name: "Player 5", color: "#8b4fa8", side: 288 }
    ],
    minPlayers: 2,
    together: true,
    assets: {
      faces: { kind: "cardSheet", path: "cards.svg", cols: 5, rows: 5, back: "back" },
      back: { kind: "image", path: "back.svg" },
      cover: { kind: "image", path: "cover.webp" },
      clue: { kind: "image", path: "clue.svg" },
      fuse: { kind: "image", path: "fuse.svg" }
    },
    prototypes: {
      ...Object.fromEntries(
        COLORS.flatMap(
          (c, rowIdx) => RANKS.map((r, colIdx) => [
            `${c}${r}`,
            { appearance: { shape: "card", size: CARD_SIZE, sheet: "faces", index: rowIdx * 5 + colIdx } }
          ])
        )
      ),
      "clue-token": {
        appearance: { shape: "token", diameter: 1.7, height: 0.35, color: "#225ea8", image: "clue" },
        fixed: true
      },
      "fuse-token": {
        appearance: { shape: "token", diameter: 1.9, height: 0.35, color: "#b8322a", image: "fuse" },
        fixed: true
      }
    },
    zones: {
      red: { kind: "pile", at: [-14, -7.5], faces: "up", fan: [0, -0.25] },
      yellow: { kind: "pile", at: [-7, -7.5], faces: "up", fan: [0, -0.25] },
      green: { kind: "pile", at: [0, -7.5], faces: "up", fan: [0, -0.25] },
      blue: { kind: "pile", at: [7, -7.5], faces: "up", fan: [0, -0.25] },
      white: { kind: "pile", at: [14, -7.5], faces: "up", fan: [0, -0.25] },
      deck: { kind: "pile", at: [-14, 7], faces: "down" },
      play: { kind: "pile", at: [-5, 7], faces: "up" },
      discard: { kind: "pile", at: [4, 7], faces: "up", fan: [0.15, 0] },
      clues: { kind: "area", at: [14, 4.5], size: [8.5, 5] },
      fuses: { kind: "area", at: [14, 10.5], size: [8.5, 3] },
      ...Object.fromEntries(
        SEATS.map((s) => [`hand-${s}`, { kind: "hand", owner: s, visibility: "others" }])
      )
    }
  });
  var colorOf = (c) => c[0];
  var rankOf = (c) => Number(c[1]);
  var cardLabel = (c) => `${COLOR_NAME[colorOf(c)]} ${rankOf(c)}`;
  var hand = (seat) => `hand-${seat}`;
  var seatDef = (seat) => manifest.seats.find((s) => s.id === seat);
  var name = (seat) => seatDef(seat).name;
  var isCardProto = (proto) => proto !== null && proto !== "clue-token" && proto !== "fuse-token";
  var isFireworkZone = (zone) => zone !== null && FIREWORK_ZONES.includes(zone);
  var turnOrder = (seats) => [...seats].sort((a, b) => seatDef(a).side - seatDef(b).side);
  var nextTurnSeat = (seats, seat) => {
    const order = turnOrder(seats);
    return order[(order.indexOf(seat) + 1) % order.length];
  };
  var emptyKnown = () => ({ color: null, rank: null, notColors: [], notRanks: [] });
  function describeKnown(k) {
    if (!k) return "?";
    const main = !k.color && !k.rank ? "?" : `${k.color ? COLOR_NAME[k.color] : "?"} ${k.rank ?? "?"}`;
    if (k.color && k.rank) return main;
    const parts = [];
    if (!k.color && k.notColors.length) parts.push(k.notColors.join(","));
    if (!k.rank && k.notRanks.length) parts.push(k.notRanks.join(","));
    return parts.length ? `${main} (not ${parts.join(" / ")})` : main;
  }
  function fireworkScore(table) {
    let total = 0;
    for (const z of FIREWORK_ZONES) total += table.pile(z).objects.length;
    return total;
  }
  function ratingFor(score) {
    if (score <= 5) return "Oh dear! The crowd boos.";
    if (score <= 10) return "Mediocre — barely a few sparks.";
    if (score <= 15) return "Honourable, but will not be remembered.";
    if (score <= 20) return "Excellent! The crowd is delighted.";
    if (score <= 24) return "Extraordinary! Will not be forgotten soon.";
    return "Legendary! Everyone is left speechless.";
  }
  function joinList(items) {
    if (items.length <= 1) return items[0] ?? "";
    return `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
  }
  function discardLines(table) {
    const grouped = { R: [], Y: [], G: [], B: [], W: [] };
    for (const obj of table.pile("discard").objects) {
      if (!isCardProto(obj.proto)) continue;
      grouped[colorOf(obj.proto)].push(rankOf(obj.proto));
    }
    const out = [];
    for (const c of COLORS) {
      if (!grouped[c].length) continue;
      grouped[c].sort((a, b) => a - b);
      out.push(`${COLOR_NAME[c]}: ${grouped[c].join(", ")}`);
    }
    return out;
  }
  function addClueToken(ctx) {
    if (ctx.state.clues >= MAX_CLUES) return;
    ctx.state.clues++;
    ctx.table.spawn("clue-token", { zone: "clues" });
  }
  function spendClueToken(ctx) {
    ctx.state.clues--;
    const token = ctx.table.pile("clues").top();
    if (token) ctx.table.remove(token.id);
  }
  function burnFuseToken(ctx) {
    ctx.state.fuses--;
    const token = ctx.table.pile("fuses").top();
    if (token) ctx.table.remove(token.id);
  }
  function drawReplacement(ctx, seat) {
    const top = ctx.table.pile("deck").top();
    if (!top) return;
    ctx.table.move(top.id, { zone: hand(seat) });
    if (ctx.state.finalTurns === null && ctx.table.pile("deck").objects.length === 0) {
      ctx.state.finalTurns = ctx.seats.length;
      ctx.log("The deck is empty — everyone gets one final turn.");
    }
  }
  function finishTurn(ctx, wasFinal) {
    const { state, seats, table } = ctx;
    if (wasFinal && state.finalTurns !== null) {
      state.finalTurns--;
      if (state.finalTurns <= 0) {
        const score = fireworkScore(table);
        ctx.setActive([]);
        ctx.end({
          winners: score > 0 ? [...seats] : [],
          reason: `Score ${score} / 25 — ${ratingFor(score)}`,
          points: Object.fromEntries(seats.map((s) => [s, score]))
        });
        return;
      }
    }
    state.turn = nextTurnSeat(seats, state.turn);
    ctx.setActive([state.turn]);
  }
  var game_default = defineGame(manifest, {
    setup({ table, seats, setActive }) {
      for (const color of COLORS) {
        for (const rank of SUIT_COUNTS) {
          table.spawn(`${color}${rank}`, { zone: "deck" });
        }
      }
      table.shuffle("deck");
      const deal = seats.length <= 3 ? 5 : 4;
      for (let i = 0; i < deal; i++) {
        for (const seat of seats) {
          table.move(table.pile("deck").top().id, { zone: hand(seat) });
        }
      }
      for (let i = 0; i < MAX_CLUES; i++) table.spawn("clue-token", { zone: "clues" });
      for (let i = 0; i < MAX_FUSES; i++) table.spawn("fuse-token", { zone: "fuses" });
      const turn = turnOrder(seats)[0];
      setActive([turn]);
      return {
        turn,
        clues: MAX_CLUES,
        fuses: MAX_FUSES,
        finalTurns: null,
        clueTarget: null,
        known: {}
      };
    },
    handle(intent, ctx) {
      const { table, state, seats } = ctx;
      if (intent.kind === "timeout" || intent.kind === "settled") return;
      const seat = intent.seat;
      if (seat !== state.turn) return ctx.reject("It is not your turn.");
      if (intent.kind === "button") {
        if (intent.button === "clue-back") {
          state.clueTarget = null;
          return;
        }
        if (intent.button.startsWith("target:")) {
          if (state.clues <= 0) return ctx.reject("There are no clue tokens left.");
          const target = intent.button.slice("target:".length);
          if (!seats.includes(target) || target === seat) return ctx.reject("Choose another player to give a clue to.");
          state.clueTarget = target;
          return;
        }
        if (intent.button.startsWith("clue:")) {
          if (state.clues <= 0) return ctx.reject("There are no clue tokens left.");
          const [, rawTarget, kind, rawValue] = intent.button.split(":");
          const target = rawTarget;
          if (!seats.includes(target) || target === seat) return ctx.reject("Choose another player to give a clue to.");
          if (kind !== "color" && kind !== "rank") return ctx.reject("Unknown clue.");
          const cards = table.pile(hand(target)).objects.filter((o) => isCardProto(o.proto));
          let matching = [];
          let clueLabel = "";
          if (kind === "color") {
            const color = rawValue;
            if (!COLORS.includes(color)) return ctx.reject("Unknown colour.");
            matching = cards.flatMap((c, i) => colorOf(c.proto) === color ? [i + 1] : []);
            clueLabel = COLOR_NAME[color];
          } else {
            const rank = Number(rawValue);
            if (!RANKS.includes(rank)) return ctx.reject("Unknown rank.");
            matching = cards.flatMap((c, i) => rankOf(c.proto) === rank ? [i + 1] : []);
            clueLabel = String(rank);
          }
          if (!matching.length) return ctx.reject(`${name(target)} has no ${clueLabel} cards.`);
          for (const card2 of cards) {
            const proto = card2.proto;
            const k = state.known[card2.id] ?? (state.known[card2.id] = emptyKnown());
            if (kind === "color") {
              const color = rawValue;
              if (colorOf(proto) === color) {
                k.color = color;
              } else if (!k.notColors.includes(color)) {
                k.notColors = [...k.notColors, color].sort((a, b) => COLORS.indexOf(a) - COLORS.indexOf(b));
              }
            } else {
              const rank = Number(rawValue);
              if (rankOf(proto) === rank) {
                k.rank = rank;
              } else if (!k.notRanks.includes(rank)) {
                k.notRanks = [...k.notRanks, rank].sort((a, b) => a - b);
              }
            }
          }
          const wasFinal2 = state.finalTurns !== null;
          spendClueToken(ctx);
          state.clueTarget = null;
          const slots = joinList(matching.map((n) => `card ${n}`));
          const verb = matching.length === 1 ? "is" : "are";
          ctx.log(`${name(seat)} tells ${name(target)}: ${slots} ${verb} ${clueLabel}`);
          finishTurn(ctx, wasFinal2);
          return;
        }
        return ctx.reject("You can play a card, discard a card, or give a clue.");
      }
      if (intent.kind !== "move") return ctx.reject("Play or discard a card from your hand, or give a clue.");
      const card = table.object(intent.object);
      if (!card || !isCardProto(card.proto)) return ctx.reject("Move a card from your hand.");
      if (zoneOf(intent.from) !== hand(seat)) return ctx.reject("Move a card from your own hand.");
      const to = zoneOf(intent.to);
      const wasFinal = state.finalTurns !== null;
      if (to === "discard") {
        if (state.clues >= MAX_CLUES) {
          return ctx.reject("All 8 clue tokens are available — play a card or give a clue instead.");
        }
        state.clueTarget = null;
        delete state.known[card.id];
        ctx.perform();
        addClueToken(ctx);
        ctx.log(`${name(seat)} discards ${cardLabel(card.proto)}`);
        drawReplacement(ctx, seat);
        finishTurn(ctx, wasFinal);
        return;
      }
      if (to === "play" || isFireworkZone(to)) {
        const color = colorOf(card.proto);
        const rank = rankOf(card.proto);
        const targetPile = COLOR_ZONE[color];
        const expected = table.pile(targetPile).objects.length + 1;
        state.clueTarget = null;
        delete state.known[card.id];
        ctx.perform();
        if (rank === expected) {
          table.move(card.id, { zone: targetPile });
          const bonus = rank === 5 && state.clues < MAX_CLUES;
          if (bonus) addClueToken(ctx);
          ctx.log(
            `${name(seat)} plays ${cardLabel(card.proto)}${bonus ? " (+1 clue)" : ""}`
          );
          if (fireworkScore(table) === 25) {
            ctx.setActive([]);
            ctx.end({
              winners: [...seats],
              reason: `Score 25 / 25 — ${ratingFor(25)}`,
              points: Object.fromEntries(seats.map((s) => [s, 25]))
            });
            return;
          }
        } else {
          table.move(card.id, { zone: "discard" });
          burnFuseToken(ctx);
          ctx.log(
            `${name(seat)} plays ${cardLabel(card.proto)} — misfire! (${state.fuses} fuse${state.fuses === 1 ? "" : "s"} left)`
          );
          if (state.fuses === 0) {
            ctx.setActive([]);
            ctx.end({
              winners: [],
              reason: "Three misfires — the fireworks fizzled out (0 / 25).",
              points: Object.fromEntries(seats.map((s) => [s, 0]))
            });
            return;
          }
        }
        drawReplacement(ctx, seat);
        finishTurn(ctx, wasFinal);
        return;
      }
      return ctx.reject("Drag a card to Play or Discard.");
    },
    hints(seat, object, { table, state }) {
      if (seat !== state.turn) return [];
      const obj = table.object(object);
      if (!obj || zoneOf(obj.location) !== hand(seat)) return [];
      return state.clues < MAX_CLUES ? [{ zone: "play" }, { zone: "discard" }] : [{ zone: "play" }];
    },
    status(seat, { state, result }) {
      if (result) return result.reason;
      const round = state.finalTurns !== null ? " (final round)" : "";
      if (seat === state.turn) {
        if (state.clues === 0) return `Your turn — play or discard a card${round}`;
        if (state.clues === MAX_CLUES) return `Your turn — play a card or give a clue${round}`;
        return `Your turn — play, discard, or give a clue${round}`;
      }
      return `${name(state.turn)}'s turn${round}`;
    },
    ui(seat, { table, state, seats, result }) {
      const panels = [];
      const score = fireworkScore(table);
      const deckCount = table.pile("deck").objects.length;
      if (seat !== null && seats.includes(seat)) {
        const myCards = table.pile(hand(seat)).objects;
        panels.push({
          id: "own-hand",
          title: "Your hand",
          place: "left",
          body: [
            {
              kind: "table",
              head: ["#", "Clues"],
              rows: myCards.map((c, i) => [i + 1, describeKnown(state.known[c.id])])
            }
          ]
        });
      }
      const summaryRows = [
        ["Score", `${score} / 25`],
        ["Clues", `${state.clues} / ${MAX_CLUES}`],
        ["Fuses", `${state.fuses} / ${MAX_FUSES}`],
        ["Deck", deckCount]
      ];
      if (state.finalTurns !== null) {
        summaryRows.push(["Final round", `${state.finalTurns} left`]);
      }
      const teammateNodes = [];
      for (const s of turnOrder(seats)) {
        if (s === seat) continue;
        const cards = table.pile(hand(s)).objects;
        const desc = cards.map((c, i) => {
          const face = isCardProto(c.proto) ? `${COLOR_NAME[colorOf(c.proto)][0]}${rankOf(c.proto)}` : "?";
          const k = state.known[c.id];
          const clueTag = k && (k.color || k.rank) ? ` [${k.color ?? "?"}${k.rank ?? "?"}]` : "";
          return `${i + 1}:${face}${clueTag}`;
        }).toReversed().join("  ");
        teammateNodes.push(text(name(s), "strong"), text(desc || "—", "muted"));
      }
      const discards = discardLines(table);
      panels.push({
        id: "fireworks",
        title: "Fireworks",
        place: "right",
        body: [
          { kind: "table", rows: summaryRows },
          ...teammateNodes.length ? [text("Other hands", "muted"), ...teammateNodes] : [],
          ...discards.length ? [text("Discards", "muted"), ...discards.map((line) => text(line, "muted"))] : []
        ]
      });
      if (!result && seat !== null && seat === state.turn && state.clues > 0) {
        const others = turnOrder(seats).filter((s) => s !== seat);
        const target = others.length === 1 ? others[0] : state.clueTarget;
        if (!target || !others.includes(target)) {
          panels.push({
            id: "clue",
            place: "bottom",
            body: [row(text("Give a clue to", "strong"), ...others.map((s) => button(`target:${s}`, name(s))))]
          });
        } else {
          const cards = table.pile(hand(target)).objects.filter((o) => isCardProto(o.proto));
          const presentColors = COLORS.filter((c) => cards.some((o) => colorOf(o.proto) === c));
          const presentRanks = RANKS.filter((r) => cards.some((o) => rankOf(o.proto) === r));
          panels.push({
            id: "clue",
            place: "bottom",
            body: [
              row(
                text(`Clue ${name(target)}`, "strong"),
                ...presentColors.map((c) => button(`clue:${target}:color:${c}`, COLOR_NAME[c])),
                ...presentRanks.map((r) => button(`clue:${target}:rank:${r}`, String(r))),
                ...others.length > 1 ? [button("clue-back", "Back")] : []
              )
            ]
          });
        }
      }
      return panels;
    }
  });
  return __toCommonJS(game_exports);
})();
