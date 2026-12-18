// Goofspiel (the Game of Pure Strategy) for 2–3 players, written against the
// draft SDK. A traditional game, in the public domain.
//
// Each player holds one suit, ace (1) to king (13); the diamonds are the prizes,
// shuffled face down. Each round a prize is turned up and everyone bids for it
// at once, with a card from their hand, face down. A bid can be changed until the
// last one is in. Then all bids are shown together: the single highest bid takes
// the prize, worth its rank. A tie for highest wins nothing: the prize is set
// aside, or with the "carry" option stays for the next round, which then plays
// for both. Bids are spent. After 13 rounds, the most points wins.
//
// This pack exercises simultaneous turns: everyone active at once, choices kept
// secret until all are in, changing a choice before the reveal, and a pause on
// a timer so everyone sees the reveal before the next round.

import {
  defineGame,
  defineManifest,
  text,
  type HandleCtx,
  type HandZone,
  type NamesOf,
  type Panel,
  type PileZone,
  type Prototype,
  type SeenTable,
  zoneOf,
} from "../../sdk/src/index.ts";

const SEATS = ["p1", "p2", "p3"] as const;
const RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"] as const;
const SUITS = ["S", "H", "D", "C"] as const;
type Seat = (typeof SEATS)[number];
type Rank = (typeof RANKS)[number];
type Suit = (typeof SUITS)[number];
type Card = `${Rank}${Suit}`;
const SUIT_NAME: Record<Suit, string> = { S: "♠", H: "♥", D: "♦", C: "♣" };
/** Each seat's suit; diamonds are the prizes. */
const SUIT_OF: Record<Seat, Suit> = { p1: "S", p2: "H", p3: "C" };

/** How long everyone sees the bids before the next prize, in ms. */
export const PAUSE = 2500;

const CARD_SIZE = [6.3, 8.8] as const;

/** Where each seat sits, in degrees (see SeatDef.side). */
const SIDE: Record<Seat, number> = { p1: 0, p2: 180, p3: 90 };

/**
 * A spot in front of a seat: `[x, z]` as the seat at side 0 (the +Z edge) would
 * have it, turned to this seat's side of the table.
 */
const before = (s: Seat, [x, z]: readonly [number, number]): [number, number] => {
  const a = (SIDE[s] * Math.PI) / 180;
  const round = (n: number) => Math.round(n * 100) / 100 + 0;
  return [round(x * Math.cos(a) - z * Math.sin(a)), round(x * Math.sin(a) + z * Math.cos(a))];
};

/** One zone per seat, named `${prefix}-${seat}`. */
const perSeat = <P extends string, Z>(prefix: P, zone: (s: Seat) => Z) =>
  Object.fromEntries(SEATS.map((s) => [`${prefix}-${s}`, zone(s)])) as Record<`${P}-${Seat}`, Z>;

const manifest = defineManifest({
  id: "org.tabletop.goofspiel",
  name: "Goofspiel",
  version: "0.1.0",
  sdk: 0,
  seats: [
    { id: "p1", name: "Spades", color: "#222", side: SIDE.p1 },
    { id: "p2", name: "Hearts", color: "#c22", side: SIDE.p2 },
    { id: "p3", name: "Clubs", color: "#2a6", side: SIDE.p3 },
  ],
  minPlayers: 2,
  assets: {
    faces: { kind: "cardSheet", path: "cards.png", cols: 13, rows: 4, back: "back" },
    back: { kind: "image", path: "back.png" },
  },
  prototypes: Object.fromEntries(
    SUITS.flatMap((suit, row) =>
      RANKS.map((rank, col) => [
        `${rank}${suit}`,
        { appearance: { shape: "card", size: CARD_SIZE, sheet: "faces", index: row * 13 + col } },
      ]),
    ),
  ) as Record<Card, Prototype>,
  zones: {
    prizes: { kind: "pile", at: [-8, 0], faces: "down" },
    /** The prize being played for: more than one after tied rounds, with "carry". */
    prize: { kind: "pile", at: [0, 0], faces: "up", fan: [1.5, 0] },
    /** Prizes no one won. */
    unclaimed: { kind: "pile", at: [14, 0], faces: "up" },
    ...perSeat("hand", (s): HandZone => ({ kind: "hand", owner: s })),
    /** This round's bid: face up, but only its owner sees the face until the reveal. */
    // In front of each player: the bid, with what they spent on their right and
    // what they won on their left.
    ...perSeat("bid", (s): PileZone => ({ kind: "pile", at: before(s, [0, 20]), rotation: SIDE[s], faces: "up", visibility: "owner", capacity: 1 })),
    /** Bids once shown, and every bid spent before them. */
    ...perSeat("spent", (s): PileZone => ({ kind: "pile", at: before(s, [7, 20]), rotation: SIDE[s], faces: "up", fan: [0.4, 0] })),
    ...perSeat("won", (s): PileZone => ({ kind: "pile", at: before(s, [-7, 20]), rotation: SIDE[s], faces: "up", fan: [-0.4, 0] })),
  },
  options: {
    ties: { label: "A tied prize", choices: ["is set aside", "carries over"], default: "is set aside" },
  },
});

type N = NamesOf<typeof manifest>;
type Table = SeenTable<N>;

export type State = {
  round: number;
  /** Bidding, or showing the bids until the pause is over. */
  phase: "bidding" | "showing";
  score: Partial<Record<Seat, number>>;
  /** What the last reveal said, shown during the pause. */
  outcome: string | null;
};

// ---------------------------------------------------------------- cards

const rankOf = (c: Card) => c.slice(0, -1) as Rank;
const suitOf = (c: Card) => c.slice(-1) as Suit;
const value = (c: Card) => RANKS.indexOf(rankOf(c)) + 1;
const label = (c: Card) => rankOf(c) + SUIT_NAME[suitOf(c)];
const hand = (s: Seat) => `hand-${s}` as const;
const bid = (s: Seat) => `bid-${s}` as const;
const name = (s: Seat) => manifest.seats.find((x) => x.id === s)!.name;
const list = (names: string[]) =>
  names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

const bidOf = (table: Table, s: Seat) => table.pile(bid(s)).top();
const waitingFor = (table: Table, seats: readonly Seat[]) => seats.filter((s) => !bidOf(table, s));
const pot = (table: Table) => table.pile("prize").objects;

// ---------------------------------------------------------------- the game

export default defineGame(manifest, {
  setup({ table, seats, setActive }): State {
    for (const seat of seats) {
      for (const rank of RANKS) table.spawn(`${rank}${SUIT_OF[seat]}`, { zone: hand(seat) }, { owner: seat });
    }
    for (const rank of RANKS) table.spawn(`${rank}D`, { zone: "prizes" });
    table.shuffle("prizes");
    table.move(table.pile("prizes").top()!.id, { zone: "prize" });
    setActive(seats);
    return { round: 1, phase: "bidding", score: Object.fromEntries(seats.map((s) => [s, 0])), outcome: null };
  },

  handle(intent, ctx) {
    const { table, state, seats } = ctx;

    if (intent.kind === "timeout") return nextRound(ctx);
    if (intent.kind !== "move") return ctx.reject("Bid by dragging a card from your hand to your bid.");
    if (state.phase !== "bidding") return ctx.reject("Wait for the next prize.");

    const seat = intent.seat;
    const card = table.object(intent.object)!;
    if (card.owner !== seat) return ctx.reject("That isn't your card.");
    const from = zoneOf(intent.from);
    const to = zoneOf(intent.to);

    if (from === hand(seat) && to === bid(seat)) {
      // A new bid replaces the old one, which goes back to the hand.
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
    if (state.phase === "showing") return state.outcome!;
    const prizes = pot(table).map((c) => label(c.proto as Card));
    const playingFor = `the ${list(prizes)}`;
    const waiting = waitingFor(table, seats);
    if (seat === null || !seats.includes(seat)) return `Bidding for ${playingFor}`;
    if (!waiting.includes(seat)) return `Waiting for ${list(waiting.map(name))}. You can still change your bid.`;
    return `Bid for ${playingFor}`;
  },

  ui(_seat, { table, state, seats }): Panel[] {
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
              state.phase === "bidding" ? (bidOf(table, s) ? "bid in" : "thinking") : "",
            ]),
          },
          ...(state.outcome ? [text(state.outcome, "muted")] : []),
        ],
      },
    ];
  },
});

type Ctx = HandleCtx<State, N>;

/** Everyone has bid: show all bids at once and award the prize. */
function reveal(ctx: Ctx) {
  const { table, state, seats } = ctx;
  const bids = seats.map((s) => ({ seat: s, card: table.move(bidOf(table, s)!.id, { zone: `spent-${s}` }).proto as Card }));
  const top = Math.max(...bids.map((b) => value(b.card)));
  const best = bids.filter((b) => value(b.card) === top);
  const prizes = pot(table);
  const worth = prizes.reduce((n, c) => n + value(c.proto as Card), 0);
  const shown = bids.map((b) => `${name(b.seat)} ${label(b.card)}`).join(", ");

  if (best.length === 1) {
    const winner = best[0]!.seat;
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

/** After the pause: the next prize, or the end. */
function nextRound(ctx: Ctx) {
  const { table, state, seats } = ctx;
  state.outcome = null;
  const next = table.pile("prizes").top();
  if (!next) {
    const best = Math.max(...seats.map((s) => state.score[s] ?? 0));
    const winners = seats.filter((s) => state.score[s] === best);
    const tally = seats.map((s) => `${name(s)} ${state.score[s]}`).join(", ");
    ctx.end({
      winners: winners.length === seats.length ? [] : winners,
      reason: winners.length === 1 ? `${name(winners[0]!)} wins: ${tally}.` : `A tie: ${tally}.`,
      points: Object.fromEntries(seats.map((s) => [s, state.score[s] ?? 0])),
    });
    return;
  }
  table.move(next.id, { zone: "prize" });
  state.round++;
  state.phase = "bidding";
  ctx.setActive(seats);
}
