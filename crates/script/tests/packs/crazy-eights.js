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

  // games/crazy-eights/game.ts
  var game_exports = {};
  __export(game_exports, {
    default: () => game_default
  });

  // sdk/src/ui.ts
  var text = (text2, tone) => tone === void 0 ? { kind: "text", text: text2 } : { kind: "text", text: text2, tone };
  var button = (id, label2, opts = {}) => ({
    kind: "button",
    id,
    label: label2,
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

  // games/crazy-eights/game.ts
  var SEATS = ["p1", "p2", "p3", "p4"];
  var RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
  var SUITS = ["S", "H", "D", "C"];
  var SUIT_NAME = { S: "♠", H: "♥", D: "♦", C: "♣" };
  var CARD_SIZE = [6.3, 8.8];
  var manifest = defineManifest({
    id: "org.tabletop.crazy-eights",
    name: "Crazy Eights",
    version: "0.1.0",
    sdk: 0,
    seats: [
      { id: "p1", name: "Player 1", color: "#2a6", side: 0 },
      { id: "p2", name: "Player 2", color: "#26a", side: 180 },
      { id: "p3", name: "Player 3", color: "#a62", side: 90 },
      { id: "p4", name: "Player 4", color: "#a26", side: 270 }
    ],
    minPlayers: 2,
    assets: {
      faces: { kind: "cardSheet", path: "cards.svg", cols: 13, rows: 4, back: "back" },
      back: { kind: "image", path: "back.svg" }
    },
    // One prototype per card: the face is the sheet cell, row by suit, column by rank.
    prototypes: Object.fromEntries(
      SUITS.flatMap(
        (suit, row2) => RANKS.map((rank, col) => [
          `${rank}${suit}`,
          { appearance: { shape: "card", size: CARD_SIZE, sheet: "faces", index: row2 * 13 + col } }
        ])
      )
    ),
    zones: {
      stock: { kind: "pile", at: [-5, 0], faces: "down" },
      discard: { kind: "pile", at: [5, 0], faces: "up" },
      ...Object.fromEntries(SEATS.map((s) => [`hand-${s}`, { kind: "hand", owner: s }]))
    }
  });
  var rankOf = (c) => c.slice(0, -1);
  var suitOf = (c) => c.slice(-1);
  var label = (c) => rankOf(c) + SUIT_NAME[suitOf(c)];
  var hand = (seat) => `hand-${seat}`;
  var name = (seat) => manifest.seats.find((s) => s.id === seat).name;
  function playable(table, state, card) {
    const top = table.pile("discard").top()?.proto;
    if (!card || !top) return false;
    return rankOf(card) === "8" || suitOf(card) === (state.suit ?? suitOf(top)) || rankOf(card) === rankOf(top);
  }
  var canPlay = (table, state, seat) => table.pile(hand(seat)).objects.some((c) => playable(table, state, c.proto));
  var canPass = (table, state, seat) => !state.choosing && seat === state.turn && !canPlay(table, state, seat) && table.pile("stock").objects.length === 0;
  var game_default = defineGame(manifest, {
    setup({ table, seats, random, setActive }) {
      for (const s of SUITS) for (const r of RANKS) table.spawn(`${r}${s}`, { zone: "stock" });
      table.shuffle("stock");
      const deal = seats.length === 2 ? 7 : 5;
      for (let i = 0; i < deal; i++)
        for (const seat of seats) table.move(table.pile("stock").top().id, { zone: hand(seat) });
      let starter = table.move(table.pile("stock").top().id, { zone: "discard" });
      while (rankOf(starter.proto) === "8") {
        table.move(starter.id, { zone: "stock", index: random.int(0, table.pile("stock").objects.length) });
        starter = table.move(table.pile("stock").top().id, { zone: "discard" });
      }
      setActive([seats[0]]);
      return { turn: seats[0], suit: null, choosing: false };
    },
    handle(intent, ctx) {
      const { table, state } = ctx;
      if (intent.kind === "settled" || intent.kind === "timeout") return;
      const seat = state.turn;
      if (intent.seat !== seat) return ctx.reject("It isn't your turn.");
      const next = () => {
        state.turn = nextSeat(ctx.seats, seat);
        ctx.setActive([state.turn]);
      };
      if (intent.kind === "button") {
        if (intent.button === "pass") {
          ctx.log(`${name(seat)} can't play and passes`);
        } else {
          state.suit = intent.button.slice(5);
          state.choosing = false;
          ctx.log(`${name(seat)} names ${SUIT_NAME[state.suit]}`);
        }
        return next();
      }
      if (intent.kind !== "move") return ctx.reject("Play a card or draw one.");
      if (state.choosing) return ctx.reject("Name a suit for your eight first.");
      const card = table.object(intent.object).proto;
      const from = zoneOf(intent.from);
      const to = zoneOf(intent.to);
      if (from === hand(seat) && to === "discard") {
        if (!playable(table, state, card)) return ctx.reject("Play a card of the same suit or rank, or an eight.");
        ctx.perform();
        ctx.log(`${name(seat)} plays ${label(card)}`);
        state.suit = null;
        if (table.pile(hand(seat)).objects.length === 0) {
          return ctx.end({ winners: [seat], reason: `${name(seat)} played their last card.`, points: { [seat]: 1 } });
        }
        if (rankOf(card) === "8") state.choosing = true;
        else next();
        return;
      }
      if (from === "stock" && to === hand(seat)) {
        if (canPlay(table, state, seat)) return ctx.reject("You have a card you can play.");
        ctx.perform();
        ctx.log(`${name(seat)} draws a card`);
        ctx.log(`You drew ${label(card)}`, { to: [seat] });
        if (table.pile("stock").objects.length === 0) {
          const old = table.pile("discard").objects.slice(0, -1);
          if (old.length) {
            for (const c of old) table.move(c.id, { zone: "stock" });
            table.shuffle("stock");
            ctx.log("The discard pile is shuffled into a new stock");
          }
        }
        return;
      }
      return ctx.reject("Play a card from your hand onto the discard pile, or draw from the stock.");
    },
    hints(seat, object, { table, state }) {
      const card = table.object(object);
      if (!card || seat !== state.turn || state.choosing) return [];
      if (zoneOf(card.location) === "stock") {
        const top = table.pile("stock").top()?.id === card.id;
        return top && !canPlay(table, state, seat) ? [{ zone: hand(seat) }] : [];
      }
      if (zoneOf(card.location) === hand(seat) && playable(table, state, card.proto)) return [{ zone: "discard" }];
      return [];
    },
    status(seat, { table, state, result }) {
      if (result) return `${name(result.winners[0])} wins`;
      const suit = state.suit ? ` (suit: ${SUIT_NAME[state.suit]})` : "";
      if (seat !== state.turn) return `${name(state.turn)} to play${suit}`;
      if (state.choosing) return "Name a suit";
      if (canPlay(table, state, seat)) return `Your turn: play a card${suit}`;
      if (table.pile("stock").objects.length) return `You can't play: draw a card${suit}`;
      return "You can't play or draw: pass";
    },
    ui(seat, { table, state, seats, result }) {
      const panels = [
        {
          id: "players",
          place: "left",
          body: seats.map(
            (s) => text(`${name(s)}: ${table.pile(hand(s)).objects.length} cards`, s === state.turn && !result ? "strong" : "normal")
          )
        }
      ];
      if (result || seat !== state.turn) return panels;
      if (state.choosing) {
        panels.push({
          id: "choose-suit",
          title: "Name the next suit",
          place: "modal",
          body: SUITS.map((s) => button(`suit:${s}`, SUIT_NAME[s], { primary: true }))
        });
      }
      if (canPass(table, state, seat)) {
        panels.push({ id: "pass", place: "bottom", body: [button("pass", "Pass", { primary: true })] });
      }
      return panels;
    }
  });
  return __toCommonJS(game_exports);
})();
