// How the computer chooses its turn. It plays the next few turns out in its head,
// its own and the others', each taking the turn that's best for themselves. A turn
// is a move and the wall built after it: a move is only as good as its wall. There
// are far too many to follow them all, so it follows the few that look best at once.
//
// It judges where that leads by who is nearest to each square: everyone's pieces
// go a step at a time, all at once, and a square counts for whoever gets there
// first. It counts double if they're first by two steps or more, or if nobody else
// can get there at all. So land that's closed off is worth no more than land held
// from a distance: closing it early only takes a piece out of the game. But a turn
// that ends the game with the most land is the best there is.
//
// It's asked for the move and for the wall one at a time. Asked for the wall, it
// looks again from where its piece now is, and finds the one that goes with the move.
//
// Only numbers in and out, so it can be tried without a table.

import type { Random } from "../../sdk/src/index.ts";

export const SIZE = 7;
/** A square is `col + row * WIDE`: each row has a spare eighth square, which saves looking out for the edges. */
export const WIDE = 8;

/** A player is their place in the order of play, from 0. */
export interface Piece {
  owner: number;
  /** A ○, not a □. */
  round: boolean;
  at: number;
}

export interface Position {
  pieces: readonly Piece[];
  /** A wall is `2 * square` when it's to the right of that square, and one more when it's below it, a row on. */
  walls: readonly number[];
  /** How many walls each player may still break. */
  breaks: readonly number[];
}

/** How much of the turn is done: the square the piece has moved to, if it has, and the walls it must choose between to have broken. */
export interface Done {
  moved: number | null;
  /** The move has to go through a wall. */
  breaking: boolean;
  choices: readonly number[];
}

/** A whole turn: a move, the wall it breaks if any, and the wall built after it. */
export interface Turn {
  from: number;
  to: number;
  breaks: number | null;
  wall: number;
}

export type Level = "easy" | "medium" | "hard";

/**
 * `ahead`: how many turns each level plays out, its own and the others'. `wide`:
 * how many of the turns that look best it follows, at each of them. `positions`:
 * how many positions it may look at in all: a count and not a time, so that it
 * plays the same anywhere. `slips`: how often, in 100 turns, it takes any of its
 * better few without looking further.
 */
interface Thinking {
  ahead: number;
  wide: number;
  positions: number;
  slips: number;
}
const EASY: Thinking = { ahead: 1, wide: 0, positions: 0, slips: 30 };
const MEDIUM: Thinking = { ahead: 2, wide: Infinity, positions: 2_000, slips: 0 };
/**
 * For two players, and for three. With three there's more to work out in every
 * position, and less that can be left out, so it follows fewer turns.
 */
export const LEVELS: Record<Level, readonly [Thinking, Thinking]> = {
  easy: [EASY, EASY],
  medium: [MEDIUM, MEDIUM],
  hard: [
    { ahead: 4, wide: 12, positions: 8_000, slips: 0 },
    { ahead: 4, wide: 4, positions: 2_500, slips: 0 },
  ],
};
const thinkingOf = (level: Level | Thinking, position: Position) => (typeof level === "string" ? LEVELS[level][position.breaks.length - 2]! : level);

/** What a wall still to break is worth: as much as three squares held for sure. */
const KEEP = 6;
/** What winning is worth. */
const WON = 1_000;

// ---------------------------------------------------------------- the board

/**
 * `gaps` has a bit for every side without a wall: to the right of the squares of
 * rows 0 to 3, then of rows 4 to 6, then below the same. So a step from many
 * squares at once is a few shifts. `on` is the piece on each square, or -1.
 */
interface Board {
  gaps: number[];
  on: number[];
  pieces: Piece[];
  breaks: number[];
}

const STEPS = [1, WIDE, -1, -WIDE] as const;
const onBoard = (square: number) => square >= 0 && square < SIZE * WIDE && (square & 7) < SIZE;
/** The place for a wall on a side of a square. */
const side = (square: number, way: number) => (way < 2 ? 2 * square + way : 2 * (square + STEPS[way]!) + way - 2);
const gap = (b: Board, wall: number) => wall >= 0 && ((b.gaps[(wall & 1) * 2 + (wall >> 6)]! >>> ((wall >> 1) & 31)) & 1) === 1;
/** Builds a wall where there's none, or breaks the one there is. */
const toggle = (b: Board, wall: number) => (b.gaps[(wall & 1) * 2 + (wall >> 6)]! ^= 1 << ((wall >> 1) & 31));

function boardOf(position: Position): Board {
  // No gaps at the edges.
  const b: Board = { gaps: [0x3f3f3f3f, 0x3f3f3f, 0x7f7f7f7f, 0x7f7f], on: new Array<number>(SIZE * WIDE).fill(-1), pieces: [], breaks: [...position.breaks] };
  for (const piece of position.pieces) b.on[piece.at] = b.pieces.push({ ...piece }) - 1;
  for (const wall of position.walls) toggle(b, wall);
  return b;
}

const WHOLE: Done = { moved: null, breaking: false, choices: [] };

/** The turns `player` could take, or the ways to go on with one that's partly `done`. */
function turnsOf(b: Board, player: number, done: Done): Turn[] {
  const out: Turn[] = [];
  /** Any free side of where it ends up will do; the wall it broke is one. */
  const build = (from: number, to: number, breaks: number | null) => {
    for (let way = 0; way < 4; way++) {
      const wall = side(to, way);
      if (gap(b, wall) || wall === breaks) out.push({ from, to, breaks, wall });
    }
  };
  if (done.moved !== null) {
    if (done.choices.length) for (const wall of done.choices) build(done.moved, done.moved, wall);
    else build(done.moved, done.moved, null);
    return out;
  }
  /** The moves of every piece: those through no wall, or those through exactly one. */
  const moves = (breaking: boolean) => {
    for (const piece of b.pieces) {
      if (piece.owner !== player) continue;
      const seen: number[] = [];
      /** A step, and for the first one, the second: on for a □, round a corner for a ○. `through` is the wall it has broken. */
      const walk = (at: number, way: number, through: number | null, first: boolean) => {
        const to = at + STEPS[way]!;
        if (!onBoard(to) || b.on[to] !== -1) return;
        const wall = side(at, way);
        if (!gap(b, wall)) {
          if (!breaking || through !== null) return;
          through = wall;
        }
        if (!breaking || through !== null) {
          // A ○ gets round a corner two ways.
          const key = to * 128 + (through ?? 127);
          if (!seen.includes(key)) {
            seen.push(key);
            build(piece.at, to, through);
          }
        }
        if (!first) return;
        if (!piece.round) walk(to, way, through, false);
        else for (const turned of [(way + 1) & 3, (way + 3) & 3]) walk(to, turned, through, false);
      };
      for (let way = 0; way < 4; way++) walk(piece.at, way, null, true);
    }
  };
  if (!done.breaking) moves(false);
  if (done.breaking || b.breaks[player]! > 0) moves(true);
  return out;
}

function take(b: Board, turn: Turn) {
  const piece = b.on[turn.from]!;
  b.on[turn.from] = -1;
  b.on[turn.to] = piece;
  b.pieces[piece]!.at = turn.to;
  if (turn.breaks !== null) {
    toggle(b, turn.breaks);
    b.breaks[b.pieces[piece]!.owner]! -= 1;
  }
  toggle(b, turn.wall);
}

function undo(b: Board, turn: Turn) {
  const piece = b.on[turn.to]!;
  toggle(b, turn.wall);
  if (turn.breaks !== null) {
    toggle(b, turn.breaks);
    b.breaks[b.pieces[piece]!.owner]! += 1;
  }
  b.on[turn.to] = -1;
  b.on[turn.from] = piece;
  b.pieces[piece]!.at = turn.from;
}

// ---------------------------------------------------------------- judging

function bits(n: number): number {
  n -= (n >>> 1) & 0x55555555;
  n = (n & 0x33333333) + ((n >>> 2) & 0x33333333);
  return Math.imul((n + (n >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24;
}

/** What `spread` found in rows 4 to 6. */
let upper = 0;
/**
 * A set of squares (rows 0 to 3 in `lo`, 4 to 6 in `hi`), and every square a step
 * from one of them with no wall between. Nearly all the time goes here, and packs
 * run in an interpreter: hence the bits.
 */
function spread(b: Board, lo: number, hi: number): number {
  const right = b.gaps[0]!;
  const rightUp = b.gaps[1]!;
  const below = b.gaps[2]!;
  const belowUp = b.gaps[3]!;
  upper = hi | ((hi & rightUp) << 1) | ((hi >>> 1) & rightUp) | ((hi & belowUp) << 8) | ((hi >>> 8) & belowUp) | ((lo & below) >>> 24);
  return lo | ((lo & right) << 1) | ((lo >>> 1) & right) | ((lo & below) << 8) | (((lo >>> 8) | (hi << 24)) & below);
}

/** What `judge` found: what the position is worth to each player, and whether any land is still shared. If none is, the game is over. */
const worth: number[] = [];
let shared = false;

// A set of squares for each player, in two halves each.
const lo: number[] = [];
const hi: number[] = [];
const moreLo: number[] = [];
const moreHi: number[] = [];
const freeLo: number[] = [];
const freeHi: number[] = [];
const nearLo: number[] = [];
const nearHi: number[] = [];
const sureLo: number[] = [];
const sureHi: number[] = [];

/**
 * Everyone's pieces go a step at a time, all at once, with walls and the others'
 * pieces in the way. A square counts for whoever gets there first, and once more
 * if that's by two steps or more, or if nobody else gets there at all.
 */
function judge(b: Board) {
  const players = b.breaks.length;
  worth.length = players;
  let allLo = 0;
  let allHi = 0;
  for (let p = 0; p < players; p++) lo[p] = hi[p] = nearLo[p] = nearHi[p] = sureLo[p] = sureHi[p] = 0;
  for (let i = 0; i < b.pieces.length; i++) {
    const piece = b.pieces[i]!;
    if (piece.at < 32) lo[piece.owner]! |= 1 << piece.at;
    else hi[piece.owner]! |= 1 << (piece.at - 32);
  }
  for (let p = 0; p < players; p++) {
    allLo |= lo[p]!;
    allHi |= hi[p]!;
  }
  for (let p = 0; p < players; p++) {
    freeLo[p] = ~(allLo & ~lo[p]!);
    freeHi[p] = ~(allHi & ~hi[p]!);
  }
  const right = b.gaps[0]!;
  const rightUp = b.gaps[1]!;
  const below = b.gaps[2]!;
  const belowUp = b.gaps[3]!;
  for (let going = true; going; ) {
    going = false;
    // The squares someone has got to, and those two have, now and a step on.
    let anyLo = 0;
    let anyHi = 0;
    let bothLo = 0;
    let bothHi = 0;
    let anyNextLo = 0;
    let anyNextHi = 0;
    let bothNextLo = 0;
    let bothNextHi = 0;
    for (let p = 0; p < players; p++) {
      // As `spread` does it: nearly all the time goes here.
      const l = lo[p]!;
      const h = hi[p]!;
      const ml = (l | ((l & right) << 1) | ((l >>> 1) & right) | ((l & below) << 8) | (((l >>> 8) | (h << 24)) & below)) & freeLo[p]!;
      const mh = (h | ((h & rightUp) << 1) | ((h >>> 1) & rightUp) | ((h & belowUp) << 8) | ((h >>> 8) & belowUp) | ((l & below) >>> 24)) & freeHi[p]!;
      if (ml !== l || mh !== h) going = true;
      moreLo[p] = ml;
      moreHi[p] = mh;
      bothLo |= anyLo & l;
      bothHi |= anyHi & h;
      anyLo |= l;
      anyHi |= h;
      bothNextLo |= anyNextLo & ml;
      bothNextHi |= anyNextHi & mh;
      anyNextLo |= ml;
      anyNextHi |= mh;
    }
    for (let p = 0; p < players; p++) {
      nearLo[p]! |= lo[p]! & ~bothLo;
      nearHi[p]! |= hi[p]! & ~bothHi;
      sureLo[p]! |= lo[p]! & ~bothNextLo;
      sureHi[p]! |= hi[p]! & ~bothNextHi;
      lo[p] = moreLo[p]!;
      hi[p] = moreHi[p]!;
    }
  }
  for (let p = 0; p < players; p++) worth[p] = bits(nearLo[p]!) + bits(nearHi[p]!) + bits(sureLo[p]!) + bits(sureHi[p]!);
  shared = meet(players);
  if (!shared) {
    // Nobody can get to anyone else: but pieces may be all that's in the way, and
    // those don't close land off. So once more, with only the walls.
    for (let p = 0; p < players; p++) {
      for (;;) {
        const more = spread(b, lo[p]!, hi[p]!);
        if (more === lo[p] && upper === hi[p]) break;
        lo[p] = more;
        hi[p] = upper;
      }
    }
    shared = meet(players);
  }
  if (shared) {
    for (let p = 0; p < players; p++) worth[p]! += KEEP * b.breaks[p]!;
    return;
  }
  // The game is over, and each has two for every square of their land. Whoever has
  // the most has won, which beats any lead. (Level, the largest single area decides
  // it: that's left to luck.)
  let first = 0;
  let level = false;
  for (let p = 1; p < players; p++) {
    if (worth[p]! > worth[first]!) [first, level] = [p, false];
    else if (worth[p] === worth[first]) level = true;
  }
  if (!level) worth[first]! += WON;
}

/** Whether any square is in two players' sets. */
function meet(players: number): boolean {
  for (let p = 1; p < players; p++) {
    for (let q = 0; q < p; q++) if ((lo[p]! & lo[q]!) !== 0 || (hi[p]! & hi[q]!) !== 0) return true;
  }
  return false;
}

/** How far ahead of the best of the others `player` is, by what `judge` found (or by a copy of it). */
function lead(player: number, all: readonly number[] = worth): number {
  let best = -Infinity;
  for (let p = 0; p < all.length; p++) if (p !== player && all[p]! > best) best = all[p]!;
  return all[player]! - best;
}

// ---------------------------------------------------------------- choosing

/** A turn, and where it leads: what that's worth to everyone, how far ahead it leaves whoever took it, and whether the game is over. */
interface Found {
  turn: Turn;
  worth: number[];
  lead: number;
  over: boolean;
}

/** How many positions it may still look at, and how many turns it follows from each. */
let left = 0;
let wide = 0;
/** The best answer to the turn looked at last. */
let killer: Turn | null = null;

const same = (a: Turn, b: Turn) => a.wall === b.wall && a.to === b.to && a.from === b.from && a.breaks === b.breaks;

/** Where each of `turns` leaves `mover` at once, the best first. */
function tried(b: Board, mover: number, turns: readonly Turn[]): Found[] {
  const all = turns.map((turn) => {
    take(b, turn);
    judge(b);
    undo(b, turn);
    left--;
    return { turn, worth: worth.slice(), lead: lead(mover), over: !shared };
  });
  return all.sort((x, y) => y.lead - x.lead);
}

/**
 * The best of `turns` for `mover`, looking `ahead` turns in all: after this one,
 * the others take theirs in turn, each the best for themselves by the same reckoning.
 *
 * With two players, what's good for one is as bad for the other, which saves a lot
 * of looking: `low` is the lead `mover` is already sure of from a turn tried
 * before, and `high` the most the other one would let them have. It stops as
 * soon as it finds as much as `high`.
 */
function best(b: Board, mover: number, turns: Turn[], ahead: number, low: number, high: number): Found | null {
  const players = b.breaks.length;
  let top: Found | null = null;
  if (ahead <= 1) {
    // The answer that was best a moment ago is likely to be again: that one first.
    const likely = killer ? turns.findIndex((turn) => same(turn, killer!)) : -1;
    if (likely > 0) [turns[0], turns[likely]] = [turns[likely]!, turns[0]!];
    for (let i = 0; i < turns.length; i++) {
      const turn = turns[i]!;
      take(b, turn);
      judge(b);
      undo(b, turn);
      left--;
      const by = lead(mover);
      if (top && by <= top.lead) continue;
      top = { turn, worth: worth.slice(), lead: by, over: !shared };
      if (by >= high) break;
    }
    if (top) killer = top.turn;
    return top;
  }
  for (const found of tried(b, mover, turns).slice(0, wide)) {
    if (top && left <= 0) break;
    // Once nothing is shared the game is over, and nobody answers.
    if (!found.over) {
      take(b, found.turn);
      const sure = top ? Math.max(low, top.lead) : low;
      // Whoever can't move is passed over.
      for (let k = 1; k < players; k++) {
        const next = (mover + k) % players;
        const answer = best(b, next, turnsOf(b, next, WHOLE), ahead - 1, players === 2 ? -high : -Infinity, players === 2 ? -sure : Infinity);
        if (!answer) continue;
        found.worth = answer.worth;
        found.lead = lead(mover, answer.worth);
        break;
      }
      undo(b, found.turn);
      // Not looked at as closely as the ones before: it only seems better.
      if (top && left <= 0) break;
    }
    if (!top || found.lead > top.lead) top = found;
    if (top.lead >= high) break;
  }
  return top;
}

/** How many of its better turns a slip chooses between, at most; and never the worse half. */
const SLIP = 6;
const slipped = (count: number, random: Random) => random.int(0, Math.min(SLIP, Math.ceil(count / 2)) - 1);

/**
 * The turn the computer takes as `player`, or how it goes on with one that's partly
 * `done`. Null if there's none: only when the move has to go through a wall.
 */
export function choose(position: Position, player: number, done: Done, level: Level | Thinking, random: Random): Turn | null {
  const thinking = thinkingOf(level, position);
  const b = boardOf(position);
  const turns = random.shuffle(turnsOf(b, player, done));
  // Nothing to think about.
  if (turns.length < 2) return turns[0] ?? null;
  if (random.int(1, 100) <= thinking.slips) return tried(b, player, turns)[slipped(turns.length, random)]!.turn;
  left = thinking.positions;
  wide = thinking.wide;
  killer = null;
  return best(b, player, turns, thinking.ahead, -Infinity, Infinity)!.turn;
}

/** How far a square is from the edge. */
const inset = (square: number) => Math.min(square & 7, square >> 3, SIZE - 1 - (square & 7), SIZE - 1 - (square >> 3));

/** The square the computer puts a piece on, as `player`: where it's nearest to the most squares, and toward the middle. */
export function place(position: Position, player: number, level: Level | Thinking, random: Random): number {
  const b = boardOf(position);
  const piece = b.pieces.push({ owner: player, round: false, at: 0 }) - 1;
  const squares = random.shuffle(b.on.flatMap((on, square) => (on === -1 && onBoard(square) ? [square] : []))).map((square) => {
    b.pieces[piece]!.at = square;
    judge(b);
    return { square, worth: lead(player) * 4 + inset(square) };
  });
  squares.sort((x, y) => y.worth - x.worth);
  const slip = random.int(1, 100) <= thinkingOf(level, position).slips;
  return squares[slip ? slipped(squares.length, random) : 0]!.square;
}
