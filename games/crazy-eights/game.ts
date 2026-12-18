// Crazy Eights for 2–4 players, written against the draft SDK.
//
// Deal 7 cards each (5 with 3–4 players) and turn one card up to start the discard
// pile. On your turn, play a card matching the top card's suit or rank. Eights are
// wild: play one any time and name the next suit. If you can't play, draw from the
// stock until you can; when the stock runs out, the discard pile (except its top) is
// shuffled into a new stock. If neither has cards, pass. First to empty their hand
// wins.
//
// This pack exercises decks, shuffling, hands, face-down cards, per-seat views,
// and a modal prompt.

import {
  button,
  defineGame,
  defineManifest,
  nextSeat,
  text,
  type DeepReadonly,
  type HandZone,
  type NamesOf,
  type Panel,
  type Prototype,
  type SeenTable,
  zoneOf,
} from "../../sdk/src/index.ts";

const SEATS = ["p1", "p2", "p3", "p4"] as const;
const RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"] as const;
const SUITS = ["S", "H", "D", "C"] as const;
type Rank = (typeof RANKS)[number];
type Suit = (typeof SUITS)[number];
type Card = `${Rank}${Suit}`;
const SUIT_NAME: Record<Suit, string> = { S: "♠", H: "♥", D: "♦", C: "♣" };

const CARD_SIZE = [6.3, 8.8] as const;

const manifest = defineManifest({
  id: "org.tabletop.crazy-eights",
  name: "Crazy Eights",
  version: "0.1.0",
  sdk: 0,
  seats: [
    { id: "p1", name: "Player 1", color: "#2a6", side: 0 },
    { id: "p2", name: "Player 2", color: "#26a", side: 180 },
    { id: "p3", name: "Player 3", color: "#a62", side: 90 },
    { id: "p4", name: "Player 4", color: "#a26", side: 270 },
  ],
  minPlayers: 2,
  assets: {
    faces: { kind: "cardSheet", path: "cards.png", cols: 13, rows: 4, back: "back" },
    back: { kind: "image", path: "back.png" },
  },
  // One prototype per card: the face is the sheet cell, row by suit, column by rank.
  prototypes: Object.fromEntries(
    SUITS.flatMap((suit, row) =>
      RANKS.map((rank, col) => [
        `${rank}${suit}`,
        { appearance: { shape: "card", size: CARD_SIZE, sheet: "faces", index: row * 13 + col } },
      ]),
    ),
  ) as Record<Card, Prototype>,
  zones: {
    stock: { kind: "pile", at: [-5, 0], faces: "down" },
    discard: { kind: "pile", at: [5, 0], faces: "up" },
    ...(Object.fromEntries(SEATS.map((s) => [`hand-${s}`, { kind: "hand", owner: s }])) as Record<`hand-${(typeof SEATS)[number]}`, HandZone>),
  },
});

type N = NamesOf<typeof manifest>;
type Seat = N["seat"];

type State = {
  turn: Seat;
  /** The suit named with the last eight, until the next card is played. */
  suit: Suit | null;
  /** The current player played an eight and must name a suit. */
  choosing: boolean;
};

// ---------------------------------------------------------------- cards

const rankOf = (c: Card) => c.slice(0, -1) as Rank;
const suitOf = (c: Card) => c.slice(-1) as Suit;
const label = (c: Card) => rankOf(c) + SUIT_NAME[suitOf(c)];
const hand = (seat: Seat) => `hand-${seat}` as const;
const name = (seat: Seat) => manifest.seats.find((s) => s.id === seat)!.name;

// Helpers take a SeenTable so the view hooks can use them too. A card whose face
// the reader can't see has no proto, and is never playable as far as they know.

function playable(table: SeenTable<N>, state: DeepReadonly<State>, card: Card | null): boolean {
  const top = table.pile("discard").top()?.proto;
  if (!card || !top) return false;
  return rankOf(card) === "8" || suitOf(card) === (state.suit ?? suitOf(top)) || rankOf(card) === rankOf(top);
}

const canPlay = (table: SeenTable<N>, state: DeepReadonly<State>, seat: Seat) =>
  table.pile(hand(seat)).objects.some((c) => playable(table, state, c.proto));

const canPass = (table: SeenTable<N>, state: DeepReadonly<State>, seat: Seat) =>
  !state.choosing && seat === state.turn && !canPlay(table, state, seat) && table.pile("stock").objects.length === 0;


// ---------------------------------------------------------------- the game

export default defineGame(manifest, {
  setup({ table, seats, random, setActive }): State {
    for (const s of SUITS) for (const r of RANKS) table.spawn(`${r}${s}`, { zone: "stock" });
    table.shuffle("stock");

    const deal = seats.length === 2 ? 7 : 5;
    for (let i = 0; i < deal; i++)
      for (const seat of seats) table.move(table.pile("stock").top()!.id, { zone: hand(seat) });

    // Turn up the starter; an eight goes back into the stock at random.
    let starter = table.move(table.pile("stock").top()!.id, { zone: "discard" });
    while (rankOf(starter.proto) === "8") {
      table.move(starter.id, { zone: "stock", index: random.int(0, table.pile("stock").objects.length) });
      starter = table.move(table.pile("stock").top()!.id, { zone: "discard" });
    }
    setActive([seats[0]!]);
    return { turn: seats[0]!, suit: null, choosing: false };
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
      // Only the buttons the ui hook shows can be pressed: suit choices while
      // choosing, and pass when there is nothing else to do.
      if (intent.button === "pass") {
        ctx.log(`${name(seat)} can't play and passes`);
      } else {
        state.suit = intent.button.slice(5) as Suit;
        state.choosing = false;
        ctx.log(`${name(seat)} names ${SUIT_NAME[state.suit]}`);
      }
      return next();
    }
    if (intent.kind !== "move") return ctx.reject("Play a card or draw one.");
    if (state.choosing) return ctx.reject("Name a suit for your eight first.");

    const card = table.object(intent.object)!.proto;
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
      // The public log never says which card; the drawer gets a line of their own.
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
    if (result) return `${name(result.winners[0]!)} wins`;
    const suit = state.suit ? ` (suit: ${SUIT_NAME[state.suit]})` : "";
    if (seat !== state.turn) return `${name(state.turn)} to play${suit}`;
    if (state.choosing) return "Name a suit";
    if (canPlay(table, state, seat)) return `Your turn: play a card${suit}`;
    if (table.pile("stock").objects.length) return `You can't play: draw a card${suit}`;
    return "You can't play or draw: pass";
  },

  ui(seat, { table, state, seats, result }) {
    const panels: Panel[] = [
      {
        id: "players",
        place: "left",
        body: seats.map((s) =>
          text(`${name(s)}: ${table.pile(hand(s)).objects.length} cards`, s === state.turn && !result ? "strong" : "normal"),
        ),
      },
    ];
    if (result || seat !== state.turn) return panels;
    if (state.choosing) {
      panels.push({
        id: "choose-suit",
        title: "Name the next suit",
        place: "modal",
        body: SUITS.map((s) => button(`suit:${s}`, SUIT_NAME[s], { primary: true })),
      });
    }
    if (canPass(table, state, seat)) {
      panels.push({ id: "pass", place: "bottom", body: [button("pass", "Pass", { primary: true })] });
    }
    return panels;
  },
});
