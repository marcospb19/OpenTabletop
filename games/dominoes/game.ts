// Dominoes: the Draw Game, with a double-six set, for 2–4 players.
//
// Rules: the 28 tiles are shuffled face down into the boneyard. Each player
// draws 7 (5 with three or four players). In the first round, whoever holds
// the highest double leads with it (with no doubles out, the heaviest tile);
// after that, the last round's winner leads with any tile. Play goes to the
// left. On your turn, play a tile from your hand on either end of the line,
// its matching half against the end. If you can't, draw from the boneyard
// until you can; when the boneyard is empty, pass.
//
// The round ends when someone plays their last tile: they score the pips left
// in everyone else's hands. If nobody can play and the boneyard is empty, the
// game is blocked: the lightest hand wins and scores the same way (a tie
// scores nothing). Hands are then laid face up for all to see. Rounds go on
// until someone reaches the target score.
//
// The tiles are card-like (dealt, held and hidden as cards are) but thick. The
// line of play is laid out by this pack: loose on the table, each tile placed
// and turned as it should lie. Doubles go crosswise, and each end of the line
// turns a corner when it runs out of room, spiralling in. At the end of a
// round, each hand is laid out loose too, face up, in front of its player.

import {
  button,
  defineGame,
  defineManifest,
  text,
  type DeepReadonly,
  type HandleCtx,
  type HandZone,
  type Location,
  type NamesOf,
  type Panel,
  type Prototype,
  type SeenTable,
  zoneOf,
} from "../../sdk/src/index.ts";

/** Pips on a tile's two halves; the higher first. */
const TILES: [number, number][] = [];
for (let hi = 6; hi >= 0; hi--) for (let lo = hi; lo >= 0; lo--) TILES.push([hi, lo]);
type Tile = `${number}-${number}`;
const tileName = ([hi, lo]: readonly [number, number]) => `${hi}-${lo}` as Tile;

/** A tile's short side, long side and thickness, in cm. */
const W = 3;
const L = 2 * W;
const THICK = 1;
/** Space between neighbours in the line. */
const GAP = 0.15;

/**
 * Half the play area the line keeps to: 60 × 40 cm in the middle of the table.
 * Each end of the line goes straight on until it can't (the edge, or the line
 * itself, is in the way), and then turns a corner to its left: so each end
 * runs out toward the edge, round, back across, and spirals in.
 */
const HALF: readonly [x: number, z: number] = [30, 20];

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
  id: "org.tabletop.dominoes",
  name: "Dominoes",
  about: "A traditional game: the Draw Game, played with a double-six set.",
  version: "0.1.0",
  sdk: 0,
  seats: SEATS,
  minPlayers: 2,
  options: {
    target: { label: "Play to", choices: [50, 100, 150], default: 100 },
  },
  assets: {
    cover: { kind: "image", path: "cover.svg" },
    faces: { kind: "cardSheet", path: "tiles.svg", cols: 7, rows: 4, back: "back" },
    back: { kind: "image", path: "back.svg" },
  },
  // Face up and unturned, a tile's higher half is toward -Z.
  prototypes: Object.fromEntries(
    TILES.map((t, i) => [
      tileName(t),
      { appearance: { shape: "card", size: [W, L], thickness: THICK, sheet: "faces", index: i }, physics: false },
    ]),
  ) as Record<Tile, Prototype>,
  zones: {
    // Face down in a corner of the table, clear of the line, the hands and
    // the hands laid out at the end of a round.
    boneyard: { kind: "area", at: [-34, 33], size: [20, 15] },
    ...(Object.fromEntries(SEATS.map((s) => [hand(s.id), { kind: "hand", owner: s.id }])) as Record<`hand-${SeatId}`, HandZone>),
  },
});

type N = NamesOf<typeof manifest>;
type Seat = N["seat"];

/** One open end of the line: the middle of its edge, which way it grows, and the pips it shows. */
type End = {
  x: number;
  z: number;
  dx: number;
  dz: number;
  pip: number;
};

/** A finished round, shown until someone starts the next. */
type Round = {
  winner: Seat | null;
  reason: string;
  points: number;
  /** The pips each player had left. */
  left: Partial<Record<Seat, number>>;
};

type State = {
  /** Seated players in order of play: to the left, round the table. */
  order: Seat[];
  turn: Seat;
  /** The tile the round must open with, if one must. */
  lead: Tile | null;
  /** Empty before the first tile; then [left, right]. */
  ends: End[];
  over: Round | null;
};

/** What's carried from round to round, by player. */
type Carry = { score: Record<string, number>; leader: string | null };

// ---------------------------------------------------------------- tiles

const halves = (tile: Tile) => tile.split("-").map(Number) as [number, number];
const pips = (tile: Tile) => halves(tile)[0] + halves(tile)[1];
const isDouble = (tile: Tile) => halves(tile)[0] === halves(tile)[1];
const label = (tile: Tile) => halves(tile).join("|");
const name = (seat: Seat) => manifest.seats.find((s) => s.id === seat)!.name;

/** Degrees clockwise seen from above that turn a tile's top (its higher half) toward (vx, vz). */
const turnToward = (vx: number, vz: number) => (((Math.round((Math.atan2(vx, -vz) * 180) / Math.PI) % 360) + 360) % 360);
const round2 = (n: number) => Math.round(n * 100) / 100 || 0;

/** Where a tile lies on the table, as a box seen from above. */
type Box = { x0: number; x1: number; z0: number; z1: number };

/** A tile's box, at (x, z) and turned so: long across the table at 0 and 180. */
function box(x: number, z: number, turn: number): Box {
  const [w, d] = turn % 180 === 0 ? [W, L] : [L, W];
  return { x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2 };
}

/** The tiles in the line: everything loose on the table. */
function lineBoxes(table: SeenTable<N>): Box[] {
  return table.objects().flatMap((o) => ("free" in o.location ? [box(o.location.free[0], o.location.free[2], o.location.turn ?? 0)] : []));
}

/** Inside the play area, and clear of every tile already down. */
function clear(b: Box, line: readonly Box[]): boolean {
  const inside = b.x0 >= -HALF[0] && b.x1 <= HALF[0] && b.z0 >= -HALF[1] && b.z1 <= HALF[1];
  const apart = (o: Box) => Math.min(b.x1, o.x1) - Math.max(b.x0, o.x0) <= 0.05 || Math.min(b.z1, o.z1) - Math.max(b.z0, o.z0) <= 0.05;
  return inside && line.every(apart);
}

/** A tile laid at an end: where it lies, and the end it leaves open. */
type Laid = { x: number; z: number; turn: number; next: End };

/**
 * The ways a tile can go on an end, matching `end.pip`. A double goes crosswise
 * if it can, and any tile straight on; otherwise round a corner, to the end's
 * left (or, if it must, its right), its matching half against the end and the
 * rest going the new way.
 */
function ways(end: DeepReadonly<End>, tile: Tile): { straight: Laid[]; corner: Laid; right: Laid } {
  const [hi, lo] = halves(tile);
  const other = hi === end.pip ? lo : hi;
  const { x, z, dx, dz } = end;
  // The higher half goes away from the end, unless it's the half that matches.
  // A double reads the same either way round.
  const top = (vx: number, vz: number) =>
    hi === lo ? turnToward(vx, vz) % 180 : hi === end.pip ? turnToward(-vx, -vz) : turnToward(vx, vz);
  const ahead = (by: number) => ({ x: x + dx * by, z: z + dz * by });
  const straight: Laid[] = [];
  if (hi === lo) {
    straight.push({ ...ahead(GAP + W / 2), turn: (turnToward(dx, dz) + 90) % 180, next: { ...end, ...ahead(GAP + W) } });
  }
  straight.push({ ...ahead(GAP + L / 2), turn: top(dx, dz), next: { ...end, ...ahead(GAP + L), pip: other } });
  const round = (nx: number, nz: number): Laid => {
    const cx = x + dx * (GAP + W / 2) + nx * (W / 2);
    const cz = z + dz * (GAP + W / 2) + nz * (W / 2);
    return { x: cx, z: cz, turn: top(nx, nz), next: { x: cx + nx * (L / 2), z: cz + nz * (L / 2), dx: nx, dz: nz, pip: other } };
  };
  return { straight, corner: round(dz, -dx), right: round(-dz, dx) };
}

/**
 * Where a tile goes on an end: straight on if that's clear and leaves room to
 * turn a corner after it and go on, else round the corner. Boxed in, the
 * first of these that's clear: straight on with no room to turn, round to the
 * right, and straight on regardless. That last happens about once in 5,000
 * rounds, with nearly every tile in the line: then two tiles overlap.
 */
function place(end: DeepReadonly<End>, tile: Tile, line: readonly Box[]): { at: Location<N["zone"]>; next: End } {
  const { straight, corner, right } = ways(end, tile);
  const fits = (l: Laid) => clear(box(l.x, l.z, l.turn), line);
  // Room after it to turn a corner, and go on from there: else, the end could
  // come round into a gap it can't get out of.
  const any = (e: End) => `${e.pip}-${e.pip === 0 ? 1 : 0}` as Tile;
  const turnable = (l: Laid) => {
    const c = ways(l.next, any(l.next)).corner;
    return fits(c) && fits(ways(c.next, any(c.next)).straight.at(-1)!);
  };
  const laid =
    straight.find((l) => fits(l) && turnable(l)) ?? [corner, ...straight, right].find(fits) ?? straight.at(-1)!;
  const r = (l: Laid) => ({ x: round2(l.x), z: round2(l.z) });
  return {
    at: { free: [r(laid).x, 0, r(laid).z], turn: laid.turn },
    next: { ...laid.next, x: round2(laid.next.x), z: round2(laid.next.z) },
  };
}

/** The first tile, in the middle: a double crosswise, any other along the line, its higher half to the left. */
function opening(tile: Tile): { at: Location<N["zone"]>; ends: End[] } {
  const [hi, lo] = halves(tile);
  const half = (isDouble(tile) ? W : L) / 2;
  return {
    at: { free: [0, 0, 0], turn: isDouble(tile) ? 0 : 270 },
    ends: [
      { x: -half, z: 0, dx: -1, dz: 0, pip: hi },
      { x: half, z: 0, dx: 1, dz: 0, pip: lo },
    ],
  };
}

/** Where this tile could go now: each end it matches (or the middle, to open). */
function spots(table: SeenTable<N>, state: DeepReadonly<State>, tile: Tile): { at: Location<N["zone"]>; next: End | null; end: number }[] {
  if (state.ends.length === 0) return state.lead === null || state.lead === tile ? [{ at: opening(tile).at, next: null, end: -1 }] : [];
  const [hi, lo] = halves(tile);
  const line = lineBoxes(table);
  return state.ends.flatMap((e, i) => (e.pip === hi || e.pip === lo ? [{ ...place(e, tile, line), end: i }] : []));
}

// Helpers take a SeenTable so the view hooks can use them too: a tile the
// reader can't see has no proto, and is never playable as far as they know.

const held = (table: SeenTable<N>, seat: Seat) => table.pile(hand(seat)).objects;
const canPlay = (table: SeenTable<N>, state: DeepReadonly<State>, seat: Seat) =>
  held(table, seat).some((t) => t.proto !== null && matches(state, t.proto));
/** Whether a tile can go anywhere now (without working out where). */
const matches = (state: DeepReadonly<State>, tile: Tile) =>
  state.ends.length === 0 ? state.lead === null || state.lead === tile : state.ends.some((e) => halves(tile).includes(e.pip));
const boneyardEmpty = (table: SeenTable<N>) => table.pile("boneyard").objects.length === 0;
const handPips = (table: SeenTable<N>, seat: Seat) => held(table, seat).reduce((n, t) => n + (t.proto ? pips(t.proto) : 0), 0);

const nextSeat = (state: DeepReadonly<State>, seat: Seat) => state.order[(state.order.indexOf(seat) + 1) % state.order.length]!;

const carryOf = (ctx: { match: { carry: unknown }; seats: readonly Seat[]; players: Readonly<Record<Seat, string>> }): Carry =>
  (ctx.match.carry as Carry | null) ?? { score: Object.fromEntries(ctx.seats.map((s) => [ctx.players[s], 0])), leader: null };

// ---------------------------------------------------------------- rounds

/** How far from the middle a hand is laid out at the end of a round: past the play area. */
const LAID_OUT = { across: HALF[1] + 4, beside: HALF[0] + 4 };

/**
 * Lays a hand out face up in front of its player, a row (two if it must) between
 * the play area and the edge, turned to read the right way up from their seat.
 */
function layOut(table: HandleCtx<State, N>["table"], seat: Seat) {
  const side = manifest.seats.find((s) => s.id === seat)!.side;
  const tiles = [...held(table, seat)];
  const perRow = 10;
  const rad = (side * Math.PI) / 180;
  // The seat's own frame: +x to its right, +z toward it.
  const [rx, rz] = [Math.cos(rad), -Math.sin(rad)];
  const [tx, tz] = [Math.sin(rad), Math.cos(rad)];
  const distance = side % 180 === 0 ? LAID_OUT.across : LAID_OUT.beside;
  tiles.forEach((t, i) => {
    const row = Math.floor(i / perRow);
    const inRow = Math.min(perRow, tiles.length - row * perRow);
    const along = ((i % perRow) - (inRow - 1) / 2) * (W + 0.4);
    const out = distance + row * (L + 0.4);
    const x = round2(rx * along + tx * out);
    const z = round2(rz * along + tz * out);
    table.flip(t.id, true);
    table.move(t.id, { free: [x, 0, z], turn: side });
  });
}

/** The round is over: hands go face up in front of their players, and the winner scores. */
function finish(ctx: HandleCtx<State, N>, winner: Seat | null, how: string) {
  const { table, state } = ctx;
  const left = Object.fromEntries(state.order.map((s) => [s, handPips(table, s)])) as Record<Seat, number>;
  const points = winner ? state.order.filter((s) => s !== winner).reduce((n, s) => n + left[s], 0) : 0;
  for (const seat of state.order) layOut(table, seat);
  const reason = winner ? `${how} ${name(winner)} scores ${points}.` : `${how} Nobody scores.`;
  ctx.log(reason);
  const carry = carryOf(ctx);
  const score = { ...carry.score };
  if (winner) score[ctx.players[winner]] = (score[ctx.players[winner]] ?? 0) + points;
  const target = ctx.options.target;
  const best = Math.max(...ctx.seats.map((s) => score[ctx.players[s]] ?? 0));
  if (best >= target) {
    // The match is over: the table stays as it is, hands showing.
    const winners = ctx.seats.filter((s) => (score[ctx.players[s]] ?? 0) === best);
    const tally = ctx.seats.map((s) => `${name(s)} ${score[ctx.players[s]] ?? 0}`).join(", ");
    return ctx.end({
      winners,
      reason: `${reason} ${winners.map(name).join(" and ")} ${winners.length > 1 ? "reach" : "reaches"} ${target}: ${tally}.`,
      points: winner ? { [winner]: points } : {},
    });
  }
  state.over = { winner, reason, points, left };
  ctx.setActive(state.order);
}

/** After a tile or a pass: the next player, unless nobody can go on. */
function advance(ctx: HandleCtx<State, N>, seat: Seat) {
  const { table, state } = ctx;
  if (boneyardEmpty(table) && !state.order.some((s) => canPlay(table, state, s))) {
    const counts = state.order.map((s) => handPips(table, s));
    const least = Math.min(...counts);
    const lightest = state.order.filter((_, i) => counts[i] === least);
    const winner = lightest.length === 1 ? lightest[0]! : null;
    const how = `The game is blocked; ${winner ? `${name(winner)} has the lightest hand.` : "the lightest hands tie."}`;
    return finish(ctx, winner, how);
  }
  state.turn = nextSeat(state, seat);
  ctx.setActive([state.turn]);
}

// ---------------------------------------------------------------- the game

export default defineGame(manifest, {
  setup({ table, seats, players, match, setActive }): State {
    for (const t of TILES) table.spawn(tileName(t), { zone: "boneyard" }, { faceUp: false });
    table.shuffle("boneyard");
    const deal = seats.length === 2 ? 7 : 5;
    for (let i = 0; i < deal; i++)
      for (const seat of seats) table.move(table.pile("boneyard").top()!.id, { zone: hand(seat) });

    // Round the table to the left: by side, clockwise seen from above.
    const side = (s: Seat) => manifest.seats.find((x) => x.id === s)!.side;
    const order = [...seats].sort((a, b) => side(a) - side(b));

    // Last round's winner leads with anything; otherwise the highest double
    // (or, with none out, the heaviest tile) opens.
    const leader = (match.carry as Carry | null)?.leader ?? null;
    const winner = seats.find((s) => players[s] === leader);
    if (winner) {
      setActive([winner]);
      return { order, turn: winner, lead: null, ends: [], over: null };
    }
    const dealt = seats.flatMap((s) => table.pile(hand(s)).objects.map((t) => ({ seat: s, tile: t.proto as Tile })));
    const weight = (t: Tile) => (isDouble(t) ? 100 : 0) + pips(t) * 10 + halves(t)[0];
    const first = dealt.reduce((a, b) => (weight(b.tile) > weight(a.tile) ? b : a));
    setActive([first.seat]);
    return { order, turn: first.seat, lead: first.tile, ends: [], over: null };
  },

  handle(intent, ctx) {
    const { table, state } = ctx;
    if (intent.kind === "settled" || intent.kind === "timeout") return;

    if (state.over) {
      if (intent.kind === "button" && intent.button === "next") {
        const carry = carryOf(ctx);
        const { winner, reason, points } = state.over;
        const score = { ...carry.score };
        if (winner) score[ctx.players[winner]] = (score[ctx.players[winner]] ?? 0) + points;
        return ctx.end({
          winners: winner ? [winner] : [],
          reason,
          points: winner ? { [winner]: points } : {},
          next: { carry: { score, leader: winner ? ctx.players[winner] : null } },
        });
      }
      return ctx.reject("The round is over.");
    }

    const seat = state.turn;
    if (intent.kind === "flip") return ctx.reject("Tiles aren't turned over.");
    if (intent.seat !== seat) return ctx.reject("It isn't your turn.");

    if (intent.kind === "button") {
      // Shown only when there's nothing else to do.
      ctx.log(`${name(seat)} can't play and passes`);
      return advance(ctx, seat);
    }
    if (intent.kind !== "move") return ctx.reject("Play a tile, or draw one.");

    const tile = table.object(intent.object)!.proto;
    const from = zoneOf(intent.from);
    const to = zoneOf(intent.to);

    if (from === "boneyard") {
      if (to !== hand(seat)) return ctx.reject("Draw tiles into your hand.");
      if (canPlay(table, state, seat)) return ctx.reject("You have a tile you can play.");
      ctx.perform();
      ctx.log(`${name(seat)} draws a tile`);
      ctx.log(`You drew ${label(tile)}`, { to: [seat] });
      return;
    }
    if (from !== hand(seat)) return ctx.reject(from === null ? "The line stays as it is." : "Play a tile from your hand.");
    if (!("free" in intent.to)) return ctx.reject("Play it on the line.");

    // Worked out on the table as the player found it, the tile still in their hand.
    const options = spots(table, state, tile);
    if (options.length === 0) {
      if (state.ends.length === 0) return ctx.reject(`Open with the ${label(state.lead!)}.`);
      return ctx.reject(`The ${label(tile)} doesn't match either end.`);
    }
    // Matching both ends, it goes on the nearer.
    const [px, , pz] = intent.to.free;
    const distance = (at: Location<N["zone"]>) => ("free" in at ? Math.hypot(at.free[0] - px, at.free[2] - pz) : Infinity);
    const choice = options.reduce((a, b) => (distance(b.at) < distance(a.at) ? b : a));
    ctx.perform();
    table.move(intent.object, choice.at);
    if (choice.next === null) {
      state.ends = opening(tile).ends;
      state.lead = null;
    } else {
      state.ends[choice.end] = choice.next;
    }
    ctx.log(`${name(seat)} plays ${label(tile)}`);
    if (held(table, seat).length === 0) return finish(ctx, seat, `${name(seat)} plays their last tile.`);
    advance(ctx, seat);
  },

  hints(seat, object, { table, state }) {
    const tile = table.object(object);
    if (!tile || state.over || seat !== state.turn) return [];
    const zone = zoneOf(tile.location);
    if (zone === "boneyard") return canPlay(table, state, seat) ? [] : [{ zone: hand(seat) }];
    if (zone === hand(seat) && tile.proto) return spots(table, state, tile.proto).map((s) => s.at);
    return [];
  },

  status(seat, { table, state, result }) {
    if (result) return result.winners.length ? `${result.winners.map(name).join(" and ")} ${result.winners.length > 1 ? "win" : "wins"}` : "Draw";
    if (state.over) return state.over.winner ? `${name(state.over.winner)} wins the round` : "Nobody wins the round";
    if (seat !== state.turn) return `${name(state.turn)} to play`;
    if (state.lead) return `Open with the ${label(state.lead)}`;
    if (state.ends.length === 0) return "Your lead: play any tile";
    if (canPlay(table, state, seat)) return "Your turn: play a tile";
    if (!boneyardEmpty(table)) return "You can't play: draw from the boneyard";
    return "You can't play or draw: pass";
  },

  ui(seat, ctx) {
    const { table, state, players, result } = ctx;
    const carry = carryOf(ctx);
    // With the round over, its points count already.
    const score = (s: Seat) => (carry.score[players[s]] ?? 0) + (state.over?.winner === s ? state.over.points : 0);
    const panels: Panel[] = [
      {
        id: "score",
        title: `Play to ${ctx.options.target}`,
        place: "left",
        body: [
          {
            kind: "table",
            head: ["", "Tiles", "Score"],
            rows: state.order.map((s) => [
              { kind: "text", text: name(s), tone: s === state.turn && !state.over && !result ? "strong" : "normal" },
              table.pile(hand(s)).objects.length,
              score(s),
            ]),
          },
        ],
      },
      {
        id: "how",
        title: "How to play",
        place: "right",
        body: [
          text("Play a tile from your hand on either end of the line: its matching half goes against the end. Doubles go crosswise."),
          text("Can't play? Draw from the boneyard until you can. When it's empty, pass."),
          text("Play your last tile to score the pips left in everyone else's hands. If nobody can play, the lightest hand scores."),
          text(manifest.about, "muted"),
        ],
      },
    ];
    if (result) return panels;
    if (state.over && seat !== null) {
      const left = state.order.map((s) => `${name(s)}: ${state.over!.left[s] ?? 0} left`).join(", ");
      panels.push({
        id: "round",
        title: "Round over",
        place: "bottom",
        body: [text(state.over.reason, "strong"), text(left, "muted"), button("next", "Next round", { primary: true })],
      });
    } else if (
      seat === state.turn &&
      !state.over &&
      state.ends.length > 0 &&
      !canPlay(table, state, seat) &&
      boneyardEmpty(table)
    ) {
      panels.push({ id: "pass", place: "bottom", body: [button("pass", "Pass", { primary: true })] });
    }
    return panels;
  },
});
