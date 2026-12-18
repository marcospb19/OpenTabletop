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

  // games/goofspiel/game.ts
  var game_exports = {};
  __export(game_exports, {
    PAUSE: () => PAUSE,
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
  function zoneOf(loc) {
    return "zone" in loc ? loc.zone : null;
  }

  // games/goofspiel/game.ts
  var SEATS = ["p1", "p2", "p3"];
  var RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
  var SUITS = ["S", "H", "D", "C"];
  var SUIT_NAME = { S: "♠", H: "♥", D: "♦", C: "♣" };
  var SUIT_OF = { p1: "S", p2: "H", p3: "C" };
  var PAUSE = 2500;
  var CARD_SIZE = [6.3, 8.8];
  var SIDE = { p1: 0, p2: 180, p3: 90 };
  var before = (s, [x, z]) => {
    const a = SIDE[s] * Math.PI / 180;
    const round = (n) => Math.round(n * 100) / 100 + 0;
    return [round(x * Math.cos(a) - z * Math.sin(a)), round(x * Math.sin(a) + z * Math.cos(a))];
  };
  var perSeat = (prefix, zone) => Object.fromEntries(SEATS.map((s) => [`${prefix}-${s}`, zone(s)]));
  var manifest = defineManifest({
    id: "org.tabletop.goofspiel",
    name: "Goofspiel",
    version: "0.1.0",
    sdk: 0,
    seats: [
      { id: "p1", name: "Spades", color: "#222", side: SIDE.p1 },
      { id: "p2", name: "Hearts", color: "#c22", side: SIDE.p2 },
      { id: "p3", name: "Clubs", color: "#2a6", side: SIDE.p3 }
    ],
    minPlayers: 2,
    assets: {
      faces: { kind: "cardSheet", path: "cards.svg", cols: 13, rows: 4, back: "back" },
      back: { kind: "image", path: "back.svg" }
    },
    prototypes: Object.fromEntries(
      SUITS.flatMap(
        (suit, row2) => RANKS.map((rank, col) => [
          `${rank}${suit}`,
          { appearance: { shape: "card", size: CARD_SIZE, sheet: "faces", index: row2 * 13 + col } }
        ])
      )
    ),
    zones: {
      prizes: { kind: "pile", at: [-8, 0], faces: "down" },
      /** The prize being played for: more than one after tied rounds, with "carry". */
      prize: { kind: "pile", at: [0, 0], faces: "up", fan: [1.5, 0] },
      /** Prizes no one won. */
      unclaimed: { kind: "pile", at: [14, 0], faces: "up" },
      ...perSeat("hand", (s) => ({ kind: "hand", owner: s })),
      /** This round's bid: face up, but only its owner sees the face until the reveal. */
      // In front of each player: the bid, with what they spent on their right and
      // what they won on their left.
      ...perSeat("bid", (s) => ({ kind: "pile", at: before(s, [0, 20]), rotation: SIDE[s], faces: "up", visibility: "owner", capacity: 1 })),
      /** Bids once shown, and every bid spent before them. */
      ...perSeat("spent", (s) => ({ kind: "pile", at: before(s, [7, 20]), rotation: SIDE[s], faces: "up", fan: [0.4, 0] })),
      ...perSeat("won", (s) => ({ kind: "pile", at: before(s, [-7, 20]), rotation: SIDE[s], faces: "up", fan: [-0.4, 0] }))
    },
    options: {
      ties: { label: "A tied prize", choices: ["is set aside", "carries over"], default: "is set aside" }
    }
  });
  var rankOf = (c) => c.slice(0, -1);
  var suitOf = (c) => c.slice(-1);
  var value = (c) => RANKS.indexOf(rankOf(c)) + 1;
  var label = (c) => rankOf(c) + SUIT_NAME[suitOf(c)];
  var hand = (s) => `hand-${s}`;
  var bid = (s) => `bid-${s}`;
  var name = (s) => manifest.seats.find((x) => x.id === s).name;
  var list = (names) => names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
  var bidOf = (table, s) => table.pile(bid(s)).top();
  var waitingFor = (table, seats) => seats.filter((s) => !bidOf(table, s));
  var pot = (table) => table.pile("prize").objects;
  var game_default = defineGame(manifest, {
    setup({ table, seats, setActive }) {
      for (const seat of seats) {
        for (const rank of RANKS) table.spawn(`${rank}${SUIT_OF[seat]}`, { zone: hand(seat) }, { owner: seat });
      }
      for (const rank of RANKS) table.spawn(`${rank}D`, { zone: "prizes" });
      table.shuffle("prizes");
      table.move(table.pile("prizes").top().id, { zone: "prize" });
      setActive(seats);
      return { round: 1, phase: "bidding", score: Object.fromEntries(seats.map((s) => [s, 0])), outcome: null };
    },
    handle(intent, ctx) {
      const { table, state, seats } = ctx;
      if (intent.kind === "timeout") return nextRound(ctx);
      if (intent.kind !== "move") return ctx.reject("Bid by dragging a card from your hand to your bid.");
      if (state.phase !== "bidding") return ctx.reject("Wait for the next prize.");
      const seat = intent.seat;
      const card = table.object(intent.object);
      if (card.owner !== seat) return ctx.reject("That isn't your card.");
      const from = zoneOf(intent.from);
      const to = zoneOf(intent.to);
      if (from === hand(seat) && to === bid(seat)) {
        const old = table.pile(bid(seat)).top();
        if (old) table.move(old.id, { zone: hand(seat) });
        ctx.perform();
        ctx.log(old ? `${name(seat)} changes their bid` : `${name(seat)} bids`);
      } else if (from === bid(seat) && to === hand(seat)) {
        ctx.perform();
        ctx.log(`${name(seat)} takes their bid back`);
      } else {
        return ctx.reject("Bid by dragging a card from your hand to your bid.");
      }
      const waiting = waitingFor(table, seats);
      if (waiting.length) return ctx.setActive(waiting);
      reveal(ctx);
    },
    hints(seat, object, { table, state, seats }) {
      if (state.phase !== "bidding" || !seats.includes(seat)) return [];
      const where = zoneOf(table.object(object)?.location ?? { free: [0, 0, 0] });
      if (where === hand(seat)) return [{ zone: bid(seat) }];
      if (where === bid(seat)) return [{ zone: hand(seat) }];
      return [];
    },
    status(seat, { table, state, seats, result }) {
      if (result) return result.reason;
      if (state.phase === "showing") return state.outcome;
      const prizes = pot(table).map((c) => label(c.proto));
      const playingFor = `the ${list(prizes)}`;
      const waiting = waitingFor(table, seats);
      if (seat === null || !seats.includes(seat)) return `Bidding for ${playingFor}`;
      if (!waiting.includes(seat)) return `Waiting for ${list(waiting.map(name))}. You can still change your bid.`;
      return `Bid for ${playingFor}`;
    },
    ui(_seat, { table, state, seats }) {
      return [
        {
          id: "score",
          title: `Round ${Math.min(state.round, 13)} of 13`,
          place: "right",
          body: [
            {
              kind: "table",
              rows: seats.map((s) => [
                name(s),
                state.score[s] ?? 0,
                state.phase === "bidding" ? bidOf(table, s) ? "bid in" : "thinking" : ""
              ])
            },
            ...state.outcome ? [text(state.outcome, "muted")] : []
          ]
        }
      ];
    }
  });
  function reveal(ctx) {
    const { table, state, seats } = ctx;
    const bids = seats.map((s) => ({ seat: s, card: table.move(bidOf(table, s).id, { zone: `spent-${s}` }).proto }));
    const top = Math.max(...bids.map((b) => value(b.card)));
    const best = bids.filter((b) => value(b.card) === top);
    const prizes = pot(table);
    const worth = prizes.reduce((n, c) => n + value(c.proto), 0);
    const shown = bids.map((b) => `${name(b.seat)} ${label(b.card)}`).join(", ");
    if (best.length === 1) {
      const winner = best[0].seat;
      for (const p of prizes) table.move(p.id, { zone: `won-${winner}` });
      state.score[winner] = (state.score[winner] ?? 0) + worth;
      state.outcome = `${shown}: ${name(winner)} takes ${worth} point${worth === 1 ? "" : "s"}.`;
    } else {
      const carry = ctx.options.ties === "carries over";
      if (!carry) for (const p of prizes) table.move(p.id, { zone: "unclaimed" });
      state.outcome = `${shown}: a tie, ${carry ? "the prize carries over" : "no one takes the prize"}.`;
    }
    ctx.log(state.outcome);
    state.phase = "showing";
    ctx.setActive([]);
    ctx.timer("next", PAUSE);
  }
  function nextRound(ctx) {
    const { table, state, seats } = ctx;
    state.outcome = null;
    const next = table.pile("prizes").top();
    if (!next) {
      const best = Math.max(...seats.map((s) => state.score[s] ?? 0));
      const winners = seats.filter((s) => state.score[s] === best);
      const tally = seats.map((s) => `${name(s)} ${state.score[s]}`).join(", ");
      ctx.end({
        winners: winners.length === seats.length ? [] : winners,
        reason: winners.length === 1 ? `${name(winners[0])} wins: ${tally}.` : `A tie: ${tally}.`,
        points: Object.fromEntries(seats.map((s) => [s, state.score[s] ?? 0]))
      });
      return;
    }
    table.move(next.id, { zone: "prize" });
    state.round++;
    state.phase = "bidding";
    ctx.setActive(seats);
  }
  return __toCommonJS(game_exports);
})();
