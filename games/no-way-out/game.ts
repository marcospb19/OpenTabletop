// No Way Out: plays like Bandido, a cooperative game for 1–4 players by Martin
// Nedergaard Andersen. Rules of play aren't anyone's to own, but a game's name and art
// are, so this pack's are its own.
//
// Rules: a raccoon is digging its way out, and everyone together has to close every
// tunnel. Its den lies in the middle, with five ways out of it, or six.
//
// - Everyone holds three cards. On your turn you lay one against those on the table, so
//   that it goes on with at least one tunnel. Every side that touches another card has
//   to match it: tunnel to tunnel, and earth to earth. Then you draw a card.
// - If none of yours fits, all three go under the pile, and you draw three others.
// - When the pile is empty, play goes on with what's in hand; who can't lay any of theirs
//   is passed over.
// - Close every tunnel and everyone wins. If one's still open with no cards left, the
//   raccoon's away. So it is as soon as a tunnel is left that no card can go on: nothing
//   laid later could help.
//
// A card goes down in two steps, as a slip could lose the game: it's put down where its
// player likes, before everyone, and lies there as they held it, whether it fits or not.
// There it can be turned, or moved, until it does; then a button leaves it there. (A click
// on the end of a tunnel puts it there some way it fits.)
//
// The pile isn't on the table, where the tunnels would run into it: it's in the state,
// as names. Nobody's view may show what's in it, only how many cards there are.

import {
  button,
  defineGame,
  defineManifest,
  row,
  text,
  type DeepReadonly,
  type HandleCtx,
  type HandZone,
  type Location,
  type NamesOf,
  type ObjectId,
  type Panel,
  type Prototype,
  type SeenTable,
  type UiNode,
  zoneOf,
} from "../../sdk/src/index.ts";
import { DEAD_ENDS, STARTS, TUNNELS, type TunnelCard } from "./cards.ts";
import { Dig, type Laid, REACH, type Square, squaresOf, type Turn } from "./tunnels.ts";

/** The deck's cards, each kind once. */
const DECK = { ...TUNNELS, ...DEAD_ENDS };
type Card = keyof typeof DECK;
type Start = keyof typeof STARTS;
/** Every card there is, in the order they're drawn on the sheet. */
export const CARDS: Readonly<Record<Card | Start, TunnelCard>> = { ...STARTS, ...DECK };
const NAMES = Object.keys(CARDS) as (Card | Start)[];
export const SHEET_COLS = 4;

/** The side of a square, half a card, and how thick a card is, in cm. */
const SQUARE = 4;
const THICK = 0.3;
const HAND = 3;

const SEATS = [
  // Listed so that two players sit across from each other.
  { id: "p1", name: "Player 1", color: "#c0392b", side: 0 },
  { id: "p2", name: "Player 2", color: "#2c6fbb", side: 180 },
  { id: "p3", name: "Player 3", color: "#2a9d5c", side: 90 },
  { id: "p4", name: "Player 4", color: "#c98a1a", side: 270 },
] as const;
type SeatId = (typeof SEATS)[number]["id"];

const hand = (seat: SeatId) => `hand-${seat}` as const;

const manifest = defineManifest({
  id: "org.tabletop.no-way-out",
  name: "No Way Out",
  about: "Plays like Bandido, a game by Martin Nedergaard Andersen.",
  version: "0.1.0",
  sdk: 0,
  seats: SEATS,
  minPlayers: 1,
  together: true,
  // As far as the tunnels may go; everyone sits closer until they do.
  table: { size: [2 * REACH * SQUARE, 2 * REACH * SQUARE], close: true },
  options: {
    exits: { label: "Ways out of the den", choices: [5, 6], default: 5 },
  },
  assets: {
    cover: { kind: "image", path: "cover.webp" },
    cards: { kind: "cardSheet", path: "cards.svg", cols: SHEET_COLS, rows: Math.ceil(NAMES.length / SHEET_COLS), count: NAMES.length, back: "back" },
    back: { kind: "image", path: "back.svg" },
  },
  prototypes: Object.fromEntries(
    NAMES.map((name, index): [string, Prototype] => [
      name,
      {
        appearance: { shape: "card", size: [2 * SQUARE, SQUARE], thickness: THICK, sheet: "cards", index },
        physics: false,
        freehand: 90,
        ...(name in STARTS ? { fixed: true } : {}),
      },
    ]),
  ) as Record<Card | Start, Prototype>,
  zones: Object.fromEntries(SEATS.map((s) => [hand(s.id), { kind: "hand", owner: s.id }])) as Record<`hand-${SeatId}`, HandZone>,
});

type N = NamesOf<typeof manifest>;
type Seat = N["seat"];
type Place = Location<N["zone"]>;

/** A card laid down but not yet left there. */
type Trial = {
  id: ObjectId;
  /** Where in its player's hand it was. */
  slot: number;
  /** Its middle when it was put down, in cm: what it's turned about. */
  about: [number, number];
};

type State = {
  /** Seated players in order of play: to the left, round the table. */
  order: Seat[];
  turn: Seat;
  /** The cards still to be drawn, the next one first. */
  pile: Card[];
  trial: Trial | null;
};

type Ctx = HandleCtx<State, N>;

const name = (seat: Seat) => manifest.seats.find((s) => s.id === seat)!.name;
const plural = (n: number, thing: string, things = `${thing}s`) => `${n} ${n === 1 ? thing : things}`;

// ---------------------------------------------------------------- the table

/** The middle of a square. The den's two lie either side of the table's middle. */
const middleOf = ({ col, row }: Square) => [(col - 0.5) * SQUARE, row * SQUARE] as const;

/** The middle of a card so laid, in cm. */
function centreOf(at: Laid): [number, number] {
  const [[ax, az], [bx, bz]] = squaresOf(at).map(middleOf) as [readonly [number, number], readonly [number, number]];
  return [(ax + bx) / 2, (az + bz) / 2];
}

/** Where a card so laid is. */
function placeOf(at: Laid): Place {
  const [x, z] = centreOf(at);
  return { free: [x, 0, z], turn: at.turn };
}

/** And back: how a card on the table lies, in squares. */
function laidAt(place: Place): Laid | null {
  if (!("free" in place)) return null;
  const turn = (place.turn ?? 0) as Turn;
  const across = turn % 180 === 0;
  const toLeft = turn === 0 || turn === 90 ? -0.5 : 0.5;
  const [x, , z] = place.free;
  return { col: Math.round(x / SQUARE + 0.5 + (across ? toLeft : 0)), row: Math.round(z / SQUARE + (across ? 0 : toLeft)), turn };
}

/** The tunnels as they are, without the card that's only being tried. */
function digOf(table: SeenTable<N>, state: DeepReadonly<State>): Dig {
  const dig = new Dig();
  for (const o of table.objects()) {
    const at = laidAt(o.location);
    if (at && o.proto && o.id !== state.trial?.id) dig.lay(CARDS[o.proto], at);
  }
  return dig;
}

const held = (table: SeenTable<N>, seat: Seat) => table.pile(hand(seat)).objects;

/** The ends a card can go on. */
const endsFor = (dig: Dig, card: Card) => dig.ends().filter((end) => dig.ways(DECK[card], end).length);

/** Whether any of a player's cards fits anywhere. Only they, and the rules, can tell. */
const canLay = (table: SeenTable<N>, dig: Dig, seat: Seat) => held(table, seat).some((o) => o.proto && dig.ends().some((end) => dig.ways(DECK[o.proto as Card], end).length));

/** The cards yet to be laid, in the pile and in hand: what isn't on the table, as everyone can tell. */
function cardsLeft(table: SeenTable<N>): TunnelCard[] {
  const laid = table.objects().filter((o) => "free" in o.location);
  return (Object.keys(DECK) as Card[]).flatMap((card) => Array<TunnelCard>(DECK[card].copies - laid.filter((o) => o.proto === card).length).fill(DECK[card]));
}

/** The card being tried: how it lies, and whether it can stay there. */
function trialOf(table: SeenTable<N>, state: DeepReadonly<State>, dig: Dig) {
  if (!state.trial) return null;
  const { proto, location } = table.object(state.trial.id as ObjectId)!;
  const card = DECK[proto as Card];
  const at = laidAt(location)!;
  return { card, at, goes: dig.goes(card, at) };
}

/**
 * How a card comes to lie when it's put down about here, turned so: on the nearest
 * squares that are free, beside another card; between two as near, or almost, on those
 * where it fits. Null if there are none near.
 */
function comesToLie(dig: Dig, card: TunnelCard, [x, z]: readonly [number, number], turn: Turn): Laid | null {
  const under = laidAt({ free: [x, 0, z], turn })!;
  let best: { at: Laid; far: number } | null = null;
  for (let col = under.col - 2; col <= under.col + 2; col++) {
    for (let row = under.row - 2; row <= under.row + 2; row++) {
      const at = { col, row, turn };
      if (!dig.beside(at)) continue;
      const [mx, mz] = centreOf(at);
      const away = Math.hypot(mx - x, mz - z);
      if (away > SQUARE * 1.5) continue;
      const far = away - (dig.goes(card, at) ? SQUARE / 4 : 0);
      if (!best || far < best.far) best = { at, far };
    }
  }
  return best?.at ?? null;
}

const placeId = ({ col, row, turn }: Laid) => `place:${col},${row},${turn}`;

// ---------------------------------------------------------------- a turn

/** Takes back the card that's being tried. */
function takeBack({ table, state }: Ctx) {
  if (!state.trial) return;
  table.move(state.trial.id, { zone: hand(state.turn), index: state.trial.slot });
  state.trial = null;
}

/** Draws cards for a player, as many as the pile has. */
function draw({ table, state }: Ctx, count: number) {
  for (const card of state.pile.splice(0, count)) table.spawn(card, { zone: hand(state.turn) }, { faceUp: true });
}

/** The next player's turn, if the game isn't over. */
function next(ctx: Ctx) {
  const { table, state, seats } = ctx;
  const dig = digOf(table, state);
  const left = cardsLeft(table);
  if (!dig.open().length) {
    ctx.setActive([]);
    return ctx.end({ winners: seats, reason: `Every tunnel is closed, with ${plural(left.length, "card")} to spare. The raccoon isn't going anywhere.` });
  }
  if (dig.hopeless(left)) {
    ctx.setActive([]);
    const why = left.length ? "There's a tunnel that none of the cards left can go on" : "The cards have run out";
    return ctx.end({ winners: [], reason: `${why}, with ${plural(dig.open().length, "way")} out still open. The raccoon got away!` });
  }
  // With the pile empty some may be unable to do anything; but every end has a card left for it, so not all.
  do {
    state.turn = state.order[(state.order.indexOf(state.turn) + 1) % state.order.length]!;
    if (state.pile.length || canLay(table, dig, state.turn)) break;
    if (held(table, state.turn).length) ctx.log(`${name(state.turn)} has no card that fits, and is passed over`);
  } while (true);
  ctx.setActive([state.turn]);
}

/** Puts a card down for everyone to see, where and as it was let go; or, clicked there, some way it fits. */
function tryOut(ctx: Ctx, id: ObjectId, { free: [x, , z], turn }: Extract<Place, { free: unknown }>) {
  const { table, state } = ctx;
  const dig = digOf(table, state);
  const card = DECK[table.object(id)!.proto as Card];
  let at: Laid | null | undefined;
  if (turn === undefined) {
    const end = dig.ends().find((e) => middleOf(e)[0] === x && middleOf(e)[1] === z);
    at = end && dig.ways(card, end)[0];
  } else at = comesToLie(dig, card, [x, z], ((Math.round(turn / 90) * 90) % 360) as Turn);
  if (!at) return ctx.reject("Put it beside the cards on the table.");
  // With another one that was being tried back between the rest.
  if (state.trial?.id !== id) takeBack(ctx);
  const slot = state.trial?.slot ?? held(table, state.turn).findIndex((o) => o.id === id);
  ctx.perform();
  table.move(id, placeOf(at));
  state.trial = { id, slot, about: centreOf(at) };
}

/** Turns the card that's being tried a quarter clockwise, about where it was put down; on past where there's no room. */
function turnTrial({ table, state }: Ctx, dig: Dig, { card, at }: { card: TunnelCard; at: Laid }) {
  for (const by of [90, 180, 270]) {
    const next = comesToLie(dig, card, state.trial!.about, ((at.turn + by) % 360) as Turn);
    if (next) return table.move(state.trial!.id, placeOf(next));
  }
}

// ---------------------------------------------------------------- the game

export default defineGame(manifest, {
  setup({ table, seats, options, random, setActive }): State {
    table.spawn(`start-${options.exits}`, placeOf({ col: 0, row: 0, turn: 0 }));
    const cards = (Object.keys(DECK) as Card[]).flatMap((card) => Array<Card>(DECK[card].copies).fill(card));
    const pile = random.shuffle(cards);
    for (const seat of seats) for (const card of pile.splice(0, HAND)) table.spawn(card, { zone: hand(seat) }, { faceUp: true });
    const side = (s: Seat) => SEATS.find((x) => x.id === s)!.side;
    const order = [...seats].sort((a, b) => side(a) - side(b));
    const turn = random.pick(order);
    setActive([turn]);
    return { order, turn, pile, trial: null };
  },

  handle(intent, ctx) {
    const { table, state } = ctx;
    if (intent.kind === "settled" || intent.kind === "timeout") return;
    if (intent.seat !== state.turn) return ctx.reject("It isn't your turn.");

    if (intent.kind === "button") {
      const dig = digOf(table, state);
      if (intent.button === "swap") {
        const mine = held(table, state.turn);
        state.pile.push(...mine.map((o) => o.proto as Card));
        for (const { id } of mine) table.remove(id);
        draw(ctx, HAND);
        ctx.log(`${name(state.turn)} has no card that fits, and swaps all three`);
        return next(ctx);
      }
      // The others are only there with a card being tried.
      if (intent.button === "back") return takeBack(ctx);
      if (intent.button === "turn") return turnTrial(ctx, dig, trialOf(table, state, dig)!);
      state.trial = null;
      ctx.log(`${name(state.turn)} lays a card`);
      draw(ctx, 1);
      return next(ctx);
    }
    if (intent.kind !== "move") return ctx.reject("Choose a card, and then a tunnel for it.");

    const trying = state.trial?.id === intent.object;
    if (zoneOf(intent.from) !== hand(state.turn) && !trying) {
      return ctx.reject(zoneOf(intent.from) === null ? "What's laid stays where it is." : "That's someone else's card.");
    }
    if ("free" in intent.to) return tryOut(ctx, intent.object, intent.to);
    if (zoneOf(intent.to) !== hand(state.turn)) return ctx.reject("That's someone else's hand.");
    // Back, or elsewhere among the others.
    ctx.perform();
    if (trying) state.trial = null;
  },

  hints(seat, object, { table, state, active }) {
    const o = table.object(object);
    if (!o?.proto || !active.includes(seat)) return [];
    const trying = state.trial?.id === object;
    if (!trying && zoneOf(o.location) !== hand(seat)) return [];
    const dig = digOf(table, state);
    const trial = trialOf(table, state, dig);
    const under = trial ? squaresOf(trial.at) : [];
    return endsFor(dig, o.proto as Card).flatMap((end): Place[] => {
      const covered = under.some((s) => s.col === end.col && s.row === end.row);
      if (covered && trying) return [];
      const [x, z] = middleOf(end);
      // On top of the card that's being tried, which it would take the place of.
      return [{ free: [x, covered ? THICK : 0, z] }];
    });
  },

  status(seat, { table, state, active, result }) {
    if (result) return result.winners.length ? "No way out!" : "The raccoon got away";
    const open = `${plural(digOf(table, state).open().length, "way")} out`;
    if (seat === null || !active.includes(seat)) return `${name(state.turn)}'s turn · ${open}`;
    const trial = trialOf(table, state, digOf(table, state));
    if (trial) return trial.goes ? "Turn it, move it, or confirm" : "It doesn't fit like this: turn it or move it";
    return canLay(table, digOf(table, state), seat) ? `Your turn: lay a card · ${open}` : "None of your cards fits";
  },

  ui(seat, { table, state, active, result }) {
    const dig = digOf(table, state);
    const panels: Panel[] = [];
    if (!result && seat !== null && active.includes(seat)) {
      const trial = trialOf(table, state, dig);
      const body: UiNode[] = [];
      if (trial) {
        const { card, at, goes } = trial;
        const after = digOf(table, state);
        after.lay(card, at);
        const bad = goes && after.hopeless(cardsLeft(table));
        body.push(
          !goes
            ? text("It doesn't fit like this. Turn it, or drag it elsewhere.", "bad")
            : bad
              ? text("Careful: this leaves a tunnel that no card left can go on. You'd lose.", "bad")
              : text(`${plural(dig.open().length, "way")} out now, ${after.open().length} with this card`, "muted"),
          row(
            button("turn", "Turn it"),
            // With how it lies in its name, so that it's never left another way than it was seen.
            button(placeId(at), "Confirm", { primary: !bad, disabled: !goes }),
            button("back", "Take it back"),
          ),
        );
      } else if (!canLay(table, dig, seat)) {
        body.push(text("None of your cards fits. They go under the pile, and you draw others."), button("swap", "Swap all my cards", { primary: true }));
      }
      if (body.length) panels.push({ id: "turn", place: "bottom", body });
    }
    panels.push(
      {
        id: "tunnels",
        title: "The dig",
        place: "left",
        body: [
          {
            kind: "table",
            rows: [
              ["Ways out", dig.open().length],
              ["Cards in the pile", state.pile.length],
            ],
          },
        ],
      },
      {
        id: "how",
        title: "How to play",
        place: "right",
        body: [
          text("Work together to close every tunnel before the cards run out."),
          text("Drag a card to where you want it. Turn it or drag it on until you like it, then confirm."),
          text("With a keyboard, Q and E turn a card while you hold it."),
          text("Every side that touches another card has to match: tunnel to tunnel, earth to earth."),
          text("Beware of gaps that no card fits: a tunnel that can't be closed loses the game."),
          text("If none of your cards fits, you swap them all."),
          text(manifest.about, "muted"),
        ],
      },
    );
    return panels;
  },
});
