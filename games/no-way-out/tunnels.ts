// Where cards lie, what fits beside them, and which tunnels are still open. Everything
// is counted in squares: a card is two, and a tunnel comes out in the middle of a
// square's side, so any card lines up with any other.

import { SIDES, type Side, type TunnelCard } from "./cards.ts";

export interface Square {
  readonly col: number;
  /** Counted toward the seat at side 0. */
  readonly row: number;
}

/** Degrees clockwise seen from above, as a card turned so has its right end that way from its left. */
export const TURNS = [0, 90, 180, 270] as const;
export type Turn = (typeof TURNS)[number];

/** A card on the table: where its left square is, and which way it's turned. */
export interface Laid extends Square {
  readonly turn: Turn;
}

/** Up, right, down and left, as steps from a square to the next. */
const STEPS = [[0, -1], [1, 0], [0, 1], [-1, 0]] as const;
/** Which of a card's two squares each side belongs to, and which way it faces while the card isn't turned. */
const FACING: Record<Side, readonly [square: 0 | 1, step: number]> = {
  topLeft: [0, 0],
  topRight: [1, 0],
  right: [1, 1],
  bottomRight: [1, 2],
  bottomLeft: [0, 2],
  left: [0, 3],
};

/** How many squares the table goes from its middle to each side, between the den's own two. */
export const REACH = 25;
/** Whether a square is on the table. */
const onTable = ({ col, row }: Square) => col > -REACH && col <= REACH && Math.abs(row) < REACH;

const key = (s: Square) => `${s.col},${s.row}`;
const beside = (s: Square, step: number): Square => ({ col: s.col + STEPS[step]![0], row: s.row + STEPS[step]![1] });

/** The two squares a card lies on, its left one first. */
export const squaresOf = (at: Laid): [Square, Square] => [{ col: at.col, row: at.row }, beside(at, (at.turn / 90 + 1) % 4)];

/** A card's six sides where it lies: the square each is on, which way it faces and whether a tunnel comes out. */
function sidesOf(card: TunnelCard, at: Laid) {
  const squares = squaresOf(at);
  return SIDES.map((side) => {
    const [square, step] = FACING[side];
    return { on: squares[square], step: (step + at.turn / 90) % 4, open: card.tunnels.some((ends) => ends.includes(side)) };
  });
}

/** All the cards on the table, by the squares they lie on. */
export class Dig {
  /** For each square that's taken, whether each way out of it is open; none between a card's own two. */
  readonly #taken = new Map<string, (boolean | null)[]>();

  constructor(cards: Iterable<readonly [TunnelCard, Laid]> = []) {
    for (const [card, at] of cards) this.lay(card, at);
  }

  lay(card: TunnelCard, at: Laid) {
    for (const square of squaresOf(at)) this.#taken.set(key(square), [null, null, null, null]);
    for (const { on, step, open } of sidesOf(card, at)) this.#taken.get(key(on))![step] = open;
  }

  /** Every opening that nothing has been laid against: the empty square it leads to. */
  open(): Square[] {
    const out: Square[] = [];
    for (const [at, ways] of this.#taken) {
      const [col, row] = at.split(",").map(Number) as [number, number];
      ways.forEach((open, step) => {
        const next = beside({ col, row }, step);
        if (open && !this.#taken.has(key(next))) out.push(next);
      });
    }
    return out;
  }

  /** The empty squares that open tunnels lead to, each once. */
  ends(): Square[] {
    return [...new Map(this.open().map((s) => [key(s), s])).values()];
  }

  /** Whether a card can lie there: on empty squares of the table, every side that touches a card's the same as that one's. */
  fits(card: TunnelCard, at: Laid): boolean {
    if (squaresOf(at).some((s) => this.#taken.has(key(s)) || !onTable(s))) return false;
    return sidesOf(card, at).every(({ on, step, open }) => {
      const next = this.#taken.get(key(beside(on, step)));
      return !next || next[(step + 2) % 4] === open;
    });
  }

  /** Whether a card can be laid there: it fits, and at least one tunnel goes on in it. */
  goes(card: TunnelCard, at: Laid): boolean {
    const squares = squaresOf(at).map(key);
    return this.fits(card, at) && this.open().some((end) => squares.includes(key(end)));
  }

  /** Whether a card would lie on empty squares there, right beside another, whether it fits or not. */
  beside(at: Laid): boolean {
    const squares = squaresOf(at);
    return squares.every((s) => onTable(s) && !this.#taken.has(key(s))) && squares.some((s) => STEPS.some((_, step) => this.#taken.has(key(beside(s, step)))));
  }

  /** The ways a card can go on the end of a tunnel, going round clockwise. */
  ways(card: TunnelCard, end: Square): Laid[] {
    const seen = new Set<string>();
    return TURNS.flatMap((turn) => {
      const back = beside(end, (turn / 90 + 3) % 4);
      return [{ ...end, turn }, { ...back, turn }];
    }).filter((at) => {
      if (!this.fits(card, at)) return false;
      // Turned right round, some cards are no different.
      const looks = sidesOf(card, at).map(({ on, step, open }) => `${key(on)} ${step} ${open}`).sort().join();
      if (seen.has(looks)) return false;
      seen.add(looks);
      return true;
    });
  }

  /** The end of a tunnel that none of these cards can go on, if there is one: whatever's laid later, none ever will. */
  hopeless(cards: readonly TunnelCard[]): Square | undefined {
    return this.ends().find((end) => !cards.some((card) => this.ways(card, end).length));
  }
}
