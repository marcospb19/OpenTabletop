// Fireworks: plays like Hanabi, a cooperative card game for 2–5 players by Antoine
// Bauza. Rules of play aren't anyone's to own, but a game's name and art are, so
// this pack's are its own.
//
// Each player holds their cards facing outward so everyone else can see them,
// but they cannot see their own. On your turn, do one of three things:
//
// - Give a clue: spend 1 clue token and point out every card of one colour or
//   one rank in another player's hand (at least one card must match).
// - Discard a card: place one card from your hand onto the discard pile to
//   regain 1 clue token (not allowed when all 8 clue tokens are available).
// - Play a card: place one card onto the play pile. If it is the next card in
//   its colour's sequence (1 through 5), it joins the fireworks (finishing a 5
//   restores 1 clue token, up to 8). Otherwise it misfires: it is discarded and
//   1 fuse token is lost.
//
// The game ends immediately on the third misfire (score 0) or when all five
// firework piles reach 5 (score 25). When the last card is drawn from the deck,
// every player (including the one who drew it) takes one final turn, then the
// team scores the sum of the five firework piles.
//
// This pack exercises outward-facing hands (`visibility: "others"`),
// cooperative endings, and per-card clue memory across hand reordering.

import {
  button,
  defineGame,
  defineManifest,
  row,
  text,
  type DeepReadonly,
  type HandleCtx,
  type HandZone,
  type NamesOf,
  type Panel,
  type Prototype,
  type SeenObject,
  type SeenTable,
  type UiNode,
  zoneOf,
} from "../../sdk/src/index.ts";

const COLORS = ["R", "Y", "G", "B", "W"] as const;
const RANKS = [1, 2, 3, 4, 5] as const;
type Color = (typeof COLORS)[number];
type Rank = (typeof RANKS)[number];
type Card = `${Color}${Rank}`;

const COLOR_NAME: Record<Color, string> = {
  R: "Red",
  Y: "Yellow",
  G: "Green",
  B: "Blue",
  W: "White",
};

const COLOR_ZONE: Record<Color, FireworkZone> = {
  R: "red",
  Y: "yellow",
  G: "green",
  B: "blue",
  W: "white",
};

const FIREWORK_ZONES = ["red", "yellow", "green", "blue", "white"] as const;
type FireworkZone = (typeof FIREWORK_ZONES)[number];

/** Standard 10 cards per suit: three 1s, two each of 2/3/4, one 5. */
const SUIT_COUNTS: readonly Rank[] = [1, 1, 1, 2, 2, 3, 3, 4, 4, 5];
const MAX_CLUES = 8;
const MAX_FUSES = 3;
const CARD_SIZE = [5.8, 8.2] as const;

const SEATS = ["p1", "p2", "p3", "p4", "p5"] as const;

const manifest = defineManifest({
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
    { id: "p5", name: "Player 5", color: "#8b4fa8", side: 288 },
  ],
  minPlayers: 2,
  together: true,
  assets: {
    faces: { kind: "cardSheet", path: "cards.svg", cols: 5, rows: 5, back: "back" },
    back: { kind: "image", path: "back.svg" },
    cover: { kind: "image", path: "cover.webp" },
    clue: { kind: "image", path: "clue.svg" },
    fuse: { kind: "image", path: "fuse.svg" },
  },
  prototypes: {
    ...(Object.fromEntries(
      COLORS.flatMap((c, rowIdx) =>
        RANKS.map((r, colIdx) => [
          `${c}${r}`,
          { appearance: { shape: "card", size: CARD_SIZE, sheet: "faces", index: rowIdx * 5 + colIdx } },
        ]),
      ),
    ) as Record<Card, Prototype>),
    "clue-token": {
      appearance: { shape: "token", diameter: 1.7, height: 0.35, color: "#225ea8", image: "clue" },
      fixed: true,
    },
    "fuse-token": {
      appearance: { shape: "token", diameter: 1.9, height: 0.35, color: "#b8322a", image: "fuse" },
      fixed: true,
    },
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
    clues: { kind: "area", at: [14, 4.5], size: [8.5, 5.0] },
    fuses: { kind: "area", at: [14, 10.5], size: [8.5, 3.0] },
    ...(Object.fromEntries(
      SEATS.map((s) => [`hand-${s}`, { kind: "hand", owner: s, visibility: "others" }]),
    ) as Record<`hand-${(typeof SEATS)[number]}`, HandZone>),
  },
});

type N = NamesOf<typeof manifest>;
type Seat = N["seat"];
type CardKnown = {
  color: Color | null;
  rank: Rank | null;
  notColors: Color[];
  notRanks: Rank[];
};

type State = {
  turn: Seat;
  clues: number;
  fuses: number;
  /** Remaining turns after the deck runs out; null while cards remain in the deck. */
  finalTurns: number | null;
  /** Selected teammate in 3–5 player games before choosing a clue value. */
  clueTarget: Seat | null;
  /** Clue information accumulated per card currently in a player's hand, keyed by object id. */
  known: Record<string, CardKnown>;
};

// ---------------------------------------------------------------- helpers

const colorOf = (c: Card) => c[0] as Color;
const rankOf = (c: Card) => Number(c[1]) as Rank;
const cardLabel = (c: Card) => `${COLOR_NAME[colorOf(c)]} ${rankOf(c)}`;
const hand = (seat: Seat) => `hand-${seat}` as const;
const seatDef = (seat: Seat) => manifest.seats.find((s) => s.id === seat)!;
const name = (seat: Seat) => seatDef(seat).name;

const isCardProto = (proto: N["proto"] | null): proto is Card =>
  proto !== null && proto !== "clue-token" && proto !== "fuse-token";

const isFireworkZone = (zone: string | null): zone is FireworkZone =>
  zone !== null && (FIREWORK_ZONES as readonly string[]).includes(zone);

/** Seated players in clockwise order around the table. */
const turnOrder = (seats: readonly Seat[]): Seat[] =>
  [...seats].sort((a, b) => seatDef(a).side - seatDef(b).side);

const nextTurnSeat = (seats: readonly Seat[], seat: Seat): Seat => {
  const order = turnOrder(seats);
  return order[(order.indexOf(seat) + 1) % order.length]!;
};

const emptyKnown = (): CardKnown => ({ color: null, rank: null, notColors: [], notRanks: [] });

function describeKnown(k: DeepReadonly<CardKnown> | undefined): string {
  if (!k) return "?";
  const main = !k.color && !k.rank ? "?" : `${k.color ? COLOR_NAME[k.color] : "?"} ${k.rank ?? "?"}`;
  if (k.color && k.rank) return main;
  const parts: string[] = [];
  if (!k.color && k.notColors.length) parts.push(k.notColors.join(","));
  if (!k.rank && k.notRanks.length) parts.push(k.notRanks.join(","));
  return parts.length ? `${main} (not ${parts.join(" / ")})` : main;
}

function fireworkScore(table: SeenTable<N>): number {
  let total = 0;
  for (const z of FIREWORK_ZONES) total += table.pile(z).objects.length;
  return total;
}

function ratingFor(score: number): string {
  if (score <= 5) return "Oh dear! The crowd boos.";
  if (score <= 10) return "Mediocre — barely a few sparks.";
  if (score <= 15) return "Honourable, but will not be remembered.";
  if (score <= 20) return "Excellent! The crowd is delighted.";
  if (score <= 24) return "Extraordinary! Will not be forgotten soon.";
  return "Legendary! Everyone is left speechless.";
}

function joinList(items: readonly string[]): string {
  if (items.length <= 1) return items[0] ?? "";
  return `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}

function discardLines(table: SeenTable<N>): string[] {
  const grouped: Record<Color, Rank[]> = { R: [], Y: [], G: [], B: [], W: [] };
  for (const obj of table.pile("discard").objects) {
    if (!isCardProto(obj.proto)) continue;
    grouped[colorOf(obj.proto)].push(rankOf(obj.proto));
  }
  const out: string[] = [];
  for (const c of COLORS) {
    if (!grouped[c].length) continue;
    grouped[c].sort((a, b) => a - b);
    out.push(`${COLOR_NAME[c]}: ${grouped[c].join(", ")}`);
  }
  return out;
}

function addClueToken(ctx: HandleCtx<State, N>) {
  if (ctx.state.clues >= MAX_CLUES) return;
  ctx.state.clues++;
  ctx.table.spawn("clue-token", { zone: "clues" });
}

function spendClueToken(ctx: HandleCtx<State, N>) {
  ctx.state.clues--;
  const token = ctx.table.pile("clues").top();
  if (token) ctx.table.remove(token.id);
}

function burnFuseToken(ctx: HandleCtx<State, N>) {
  ctx.state.fuses--;
  const token = ctx.table.pile("fuses").top();
  if (token) ctx.table.remove(token.id);
}

function drawReplacement(ctx: HandleCtx<State, N>, seat: Seat) {
  const top = ctx.table.pile("deck").top();
  if (!top) return;
  ctx.table.move(top.id, { zone: hand(seat) });
  if (ctx.state.finalTurns === null && ctx.table.pile("deck").objects.length === 0) {
    ctx.state.finalTurns = ctx.seats.length;
    ctx.log("The deck is empty — everyone gets one final turn.");
  }
}

function finishTurn(ctx: HandleCtx<State, N>, wasFinal: boolean) {
  const { state, seats, table } = ctx;
  if (wasFinal && state.finalTurns !== null) {
    state.finalTurns--;
    if (state.finalTurns <= 0) {
      const score = fireworkScore(table);
      ctx.setActive([]);
      ctx.end({
        winners: score > 0 ? [...seats] : [],
        reason: `Score ${score} / 25 — ${ratingFor(score)}`,
        points: Object.fromEntries(seats.map((s) => [s, score])),
      });
      return;
    }
  }
  state.turn = nextTurnSeat(seats, state.turn);
  ctx.setActive([state.turn]);
}

// ---------------------------------------------------------------- the game

export default defineGame(manifest, {
  setup({ table, seats, setActive }): State {
    for (const color of COLORS) {
      for (const rank of SUIT_COUNTS) {
        table.spawn(`${color}${rank}`, { zone: "deck" });
      }
    }
    table.shuffle("deck");

    const deal = seats.length <= 3 ? 5 : 4;
    for (let i = 0; i < deal; i++) {
      for (const seat of seats) {
        table.move(table.pile("deck").top()!.id, { zone: hand(seat) });
      }
    }

    for (let i = 0; i < MAX_CLUES; i++) table.spawn("clue-token", { zone: "clues" });
    for (let i = 0; i < MAX_FUSES; i++) table.spawn("fuse-token", { zone: "fuses" });

    const turn = turnOrder(seats)[0]!;
    setActive([turn]);
    return {
      turn,
      clues: MAX_CLUES,
      fuses: MAX_FUSES,
      finalTurns: null,
      clueTarget: null,
      known: {},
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
        const target = intent.button.slice("target:".length) as Seat;
        if (!seats.includes(target) || target === seat) return ctx.reject("Choose another player to give a clue to.");
        state.clueTarget = target;
        return;
      }
      if (intent.button.startsWith("clue:")) {
        if (state.clues <= 0) return ctx.reject("There are no clue tokens left.");
        const [, rawTarget, kind, rawValue] = intent.button.split(":");
        const target = rawTarget as Seat;
        if (!seats.includes(target) || target === seat) return ctx.reject("Choose another player to give a clue to.");
        if (kind !== "color" && kind !== "rank") return ctx.reject("Unknown clue.");

        const cards = table.pile(hand(target)).objects.filter((o) => isCardProto(o.proto));
        let matching: number[] = [];
        let clueLabel = "";
        if (kind === "color") {
          const color = rawValue as Color;
          if (!COLORS.includes(color)) return ctx.reject("Unknown colour.");
          matching = cards.flatMap((c, i) => (colorOf(c.proto as Card) === color ? [i + 1] : []));
          clueLabel = COLOR_NAME[color];
        } else {
          const rank = Number(rawValue) as Rank;
          if (!RANKS.includes(rank)) return ctx.reject("Unknown rank.");
          matching = cards.flatMap((c, i) => (rankOf(c.proto as Card) === rank ? [i + 1] : []));
          clueLabel = String(rank);
        }
        if (!matching.length) return ctx.reject(`${name(target)} has no ${clueLabel} cards.`);

        for (const card of cards) {
          const proto = card.proto as Card;
          const k = state.known[card.id] ?? (state.known[card.id] = emptyKnown());
          if (kind === "color") {
            const color = rawValue as Color;
            if (colorOf(proto) === color) {
              k.color = color;
            } else if (!k.notColors.includes(color)) {
              k.notColors = [...k.notColors, color].sort((a, b) => COLORS.indexOf(a) - COLORS.indexOf(b));
            }
          } else {
            const rank = Number(rawValue) as Rank;
            if (rankOf(proto) === rank) {
              k.rank = rank;
            } else if (!k.notRanks.includes(rank)) {
              k.notRanks = [...k.notRanks, rank].sort((a, b) => a - b);
            }
          }
        }

        const wasFinal = state.finalTurns !== null;
        spendClueToken(ctx);
        state.clueTarget = null;
        const slots = joinList(matching.map((n) => `card ${n}`));
        const verb = matching.length === 1 ? "is" : "are";
        ctx.log(`${name(seat)} tells ${name(target)}: ${slots} ${verb} ${clueLabel}`);
        finishTurn(ctx, wasFinal);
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
          `${name(seat)} plays ${cardLabel(card.proto)}${bonus ? " (+1 clue)" : ""}`,
        );
        if (fireworkScore(table) === 25) {
          ctx.setActive([]);
          ctx.end({
            winners: [...seats],
            reason: `Score 25 / 25 — ${ratingFor(25)}`,
            points: Object.fromEntries(seats.map((s) => [s, 25])),
          });
          return;
        }
      } else {
        table.move(card.id, { zone: "discard" });
        burnFuseToken(ctx);
        ctx.log(
          `${name(seat)} plays ${cardLabel(card.proto)} — misfire! (${state.fuses} fuse${state.fuses === 1 ? "" : "s"} left)`,
        );
        if (state.fuses === 0) {
          ctx.setActive([]);
          ctx.end({
            winners: [],
            reason: "Three misfires — the fireworks fizzled out (0 / 25).",
            points: Object.fromEntries(seats.map((s) => [s, 0])),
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

  ui(seat, { table, state, seats, result }): Panel[] {
    const panels: Panel[] = [];
    const score = fireworkScore(table);
    const deckCount = table.pile("deck").objects.length;

    // Own hand clue sheet: never reads card faces (they are null in the owner's view anyway).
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
            rows: myCards.map((c, i) => [i + 1, describeKnown(state.known[c.id])]),
          },
        ],
      });
    }

    // Teammate overview and table summary.
    const summaryRows: (string | number)[][] = [
      ["Score", `${score} / 25`],
      ["Clues", `${state.clues} / ${MAX_CLUES}`],
      ["Fuses", `${state.fuses} / ${MAX_FUSES}`],
      ["Deck", deckCount],
    ];
    if (state.finalTurns !== null) {
      summaryRows.push(["Final round", `${state.finalTurns} left`]);
    }

    const teammateNodes: UiNode[] = [];
    for (const s of turnOrder(seats)) {
      if (s === seat) continue;
      const cards = table.pile(hand(s)).objects;
      // Numbered from its owner's left, and so from the right for everyone facing it.
      const desc = cards
        .map((c: SeenObject<N>, i: number) => {
          const face = isCardProto(c.proto) ? `${COLOR_NAME[colorOf(c.proto)][0]}${rankOf(c.proto)}` : "?";
          const k = state.known[c.id];
          const clueTag = k && (k.color || k.rank) ? ` [${k.color ?? "?"}${k.rank ?? "?"}]` : "";
          return `${i + 1}:${face}${clueTag}`;
        })
        .toReversed()
        .join("  ");
      teammateNodes.push(text(name(s), "strong"), text(desc || "—", "muted"));
    }

    const discards = discardLines(table);
    panels.push({
      id: "fireworks",
      title: "Fireworks",
      place: "right",
      body: [
        { kind: "table", rows: summaryRows },
        ...(teammateNodes.length ? [text("Other hands", "muted"), ...teammateNodes] : []),
        ...(discards.length ? [text("Discards", "muted"), ...discards.map((line) => text(line, "muted"))] : []),
      ],
    });

    // In one row where there's room, so that it stays clear of the player's own cards.
    if (!result && seat !== null && seat === state.turn && state.clues > 0) {
      const others = turnOrder(seats).filter((s) => s !== seat);
      const target = others.length === 1 ? others[0]! : state.clueTarget;
      if (!target || !others.includes(target)) {
        panels.push({
          id: "clue",
          place: "bottom",
          body: [row(text("Give a clue to", "strong"), ...others.map((s) => button(`target:${s}`, name(s))))],
        });
      } else {
        const cards = table.pile(hand(target)).objects.filter((o) => isCardProto(o.proto));
        const presentColors = COLORS.filter((c) => cards.some((o) => colorOf(o.proto as Card) === c));
        const presentRanks = RANKS.filter((r) => cards.some((o) => rankOf(o.proto as Card) === r));
        panels.push({
          id: "clue",
          place: "bottom",
          body: [
            row(
              text(`Clue ${name(target)}`, "strong"),
              ...presentColors.map((c) => button(`clue:${target}:color:${c}`, COLOR_NAME[c])),
              ...presentRanks.map((r) => button(`clue:${target}:rank:${r}`, String(r))),
              ...(others.length > 1 ? [button("clue-back", "Back")] : []),
            ),
          ],
        });
      }
    }

    return panels;
  },
});
