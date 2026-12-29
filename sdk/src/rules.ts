// The scripted half of a game pack: hooks the server calls as things happen.
//
// The flow for every player action:
//
//   player drags/drops/flips/rolls/clicks
//     -> client sends the raw action
//     -> engine turns it into an Intent (snapping a drop to a cell, filling in where
//        the object really was) and applies its own rules: only the top of a pile
//        can be taken, dice in the air can't be touched, a button must be on screen
//        for that seat
//     -> actions that change nothing logical (reordering your own hand, nudging
//        something within an area) are done here, without the rules
//     -> rules.handle(intent, ctx)      one transaction, on the table as the player
//                                        found it; ctx.perform() carries out the
//                                        player's action, ctx.reject() undoes everything
//     -> engine invariants (grid and pile capacities)
//     -> engine sends each player their own view, status and panels
//
// A rejected intent changes nothing, and the client snaps the object back.
// With rule enforcement turned off for a table, `setup` still lays the table out,
// but no other hook runs: the pack plays as a sandbox, with the engine's own
// checks only, and every action can be taken back (until something is revealed).
//
// Hooks must be deterministic: no Math.random (use ctx.random), no Date (use
// ctx.now), no timers (use ctx.timer), no I/O, no console (use ctx.debug).

import type { Cell, Location, Names } from "./manifest.ts";
import type { ObjectId, SeenTable, Table } from "./table.ts";
import type { Panel } from "./ui.ts";

export type Json =
  | null
  | boolean
  | number
  | string
  | readonly Json[]
  | { readonly [key: string]: Json };
export type JsonObject = { [key: string]: Json };

export type DeepReadonly<T> = T extends (infer U)[]
  ? readonly DeepReadonly<U>[]
  : T extends object
    ? { readonly [K in keyof T]: DeepReadonly<T[K]> }
    : T;

// ---------------------------------------------------------------- intents

/** An object was picked up and dropped somewhere else. */
export interface MoveIntent<N extends Names = Names> {
  readonly kind: "move";
  readonly seat: N["seat"];
  readonly object: ObjectId;
  /** Where the object was. Filled in by the engine, never taken from the client. */
  readonly from: Location<N["zone"]>;
  readonly to: Location<N["zone"]>;
}

/**
 * Several things on one grid were moved together, each by as many columns and
 * rows. Only sent for a grid that's the player's to arrange (`arrangedBy`), and
 * only if they all stay on it. Whether their cells are free is checked after the hook.
 */
export interface ShiftIntent<N extends Names = Names> {
  readonly kind: "shift";
  readonly seat: N["seat"];
  readonly objects: readonly ObjectId[];
  readonly by: Cell;
}

export interface FlipIntent<N extends Names = Names> {
  readonly kind: "flip";
  readonly seat: N["seat"];
  readonly object: ObjectId;
}

/** A player threw dice by hand. A `settled` intent follows once they stop. */
export interface RollIntent<N extends Names = Names> {
  readonly kind: "roll";
  readonly seat: N["seat"];
  readonly dice: readonly ObjectId[];
}

/**
 * Dice have stopped. Sent by the engine in a transaction of its own, after the
 * roll's; `seat` is whoever rolled. It can't be rejected: a cocked die is
 * re-thrown by the engine before this is sent.
 */
export interface SettledIntent<N extends Names = Names> {
  readonly kind: "settled";
  readonly seat: N["seat"];
  readonly dice: readonly { readonly object: ObjectId; readonly value: number }[];
}

/** A player pressed a button from one of the `ui` hook's panels. */
export interface ButtonIntent<N extends Names = Names> {
  readonly kind: "button";
  readonly seat: N["seat"];
  readonly button: string;
}

/**
 * A player wrote something in a field from one of the `ui` hook's panels. The engine
 * has seen to it that `text` is one line, no longer than the field takes, with no
 * space at its ends and never empty.
 */
export interface WriteIntent<N extends Names = Names> {
  readonly kind: "write";
  readonly seat: N["seat"];
  readonly field: string;
  readonly text: string;
  /** One of the field's choices; there always is one if it has them, and never if it hasn't. */
  readonly choice?: string;
}

/** A timer set with `ctx.timer` ran out. Sent by the engine; it can't be rejected. */
export interface TimeoutIntent {
  readonly kind: "timeout";
  readonly timer: string;
}

export type Intent<N extends Names = Names> =
  | MoveIntent<N>
  | ShiftIntent<N>
  | FlipIntent<N>
  | RollIntent<N>
  | SettledIntent<N>
  | ButtonIntent<N>
  | WriteIntent<N>
  | TimeoutIntent;

/** The intents players send (the engine sends `settled` and `timeout`). */
export type PlayerIntent<N extends Names = Names> = Exclude<Intent<N>, SettledIntent<N> | TimeoutIntent>;

export type Verdict = { readonly ok: true } | { readonly ok: false; readonly reason: string };

// ---------------------------------------------------------------- games and matches

export interface Random {
  /** Integer in [min, max]. */
  int(min: number, max: number): number;
  pick<T>(items: readonly T[]): T;
  shuffle<T>(items: readonly T[]): T[];
}

export interface GameResult<N extends Names = Names> {
  /**
   * Empty for a draw. When this ends a match (a game ended without `next`, after
   * others), the match's winners: they may not have won this last game.
   */
  readonly winners: readonly N["seat"][];
  readonly reason: string;
  /** Points scored this game, per seat. The room keeps a running total for players to see. */
  readonly points?: Partial<Readonly<Record<N["seat"], number>>>;
  /**
   * The match goes on: the engine records this game, then starts another (a fresh
   * table and a new `setup`), passing `carry` on as `ctx.match.carry`.
   * `rotateSeats` moves every player one seat along first (a chess series
   * alternating colours), with the private log lines they've seen.
   */
  readonly next?: { readonly carry: Json; readonly rotateSeats?: boolean };
}

export interface GameRecord<N extends Names = Names> {
  readonly result: GameResult<N>;
  /** Who sat where in that game. */
  readonly players: Readonly<Record<N["seat"], string>>;
}

export interface MatchInfo<N extends Names = Names> {
  /** 1 for the first game of a match. */
  readonly game: number;
  /** What the previous game's `end({ next: { carry } })` passed on; null in the first game. */
  readonly carry: Json;
  readonly history: readonly GameRecord<N>[];
}

// ---------------------------------------------------------------- contexts

/** What every hook can read. */
export interface CtxBase<N extends Names = Names> {
  /** Seats with a player in them, in manifest order. Fixed for the game. */
  readonly seats: readonly N["seat"][];
  /**
   * An opaque, stable id for the player in each seat. Seats can change between the
   * games of a match; key anything carried over by player, not by seat.
   */
  readonly players: Readonly<Record<N["seat"], string>>;
  /** The table's options, chosen when it was created. */
  readonly options: N["options"];
  readonly match: MatchInfo<N>;
  /** Seats the rules said are to act (see `setActive`). */
  readonly active: readonly N["seat"][];
  /** Milliseconds since the game started, as of the intent being handled. */
  readonly now: number;
  /** Set once `end` has been called. */
  readonly result: GameResult<N> | null;
  /** Shows values to the pack's developer in dev mode; ignored in production. */
  debug(...values: Json[]): void;
}

export interface LogOptions<N extends Names> {
  /** Only these seats see the line. Default: everyone, spectators included. */
  readonly to?: readonly N["seat"][];
}

interface Commands<N extends Names> {
  readonly table: Table<N>;
  readonly random: Random;
  /**
   * Tells the engine whose move it is. It shows it, uses it to skip players who
   * have left, and times them out. Rules still decide what each seat may do.
   */
  setActive(seats: readonly N["seat"][]): void;
}

export interface SetupCtx<N extends Names = Names> extends CtxBase<N>, Commands<N> {}

export interface HandleCtx<S, N extends Names = Names> extends CtxBase<N>, Commands<N> {
  /** Mutate freely; it is saved when the hook returns. */
  state: S;
  /**
   * Carries out the player's own action: moves the dropped object, flips, throws.
   * Before this call the table is as the player found it; after it, as they left
   * it. If the hook doesn't call it, the engine does when the hook returns.
   * A no-op for buttons, `settled` and `timeout`.
   */
  perform(): void;
  /**
   * Refuses the intent: everything the hook did is undone and the player is told
   * `reason`. It throws, so it works from inside helpers; write `return ctx.reject(...)`.
   * Can't be used for `settled` or `timeout`.
   */
  reject(reason: string): never;
  /**
   * The acting player may take this action back (the engine shows them an Undo),
   * until someone else acts, an action that isn't provisional happens, the game
   * ends, or anything is revealed: a face becomes visible to anyone, dice settle,
   * a pile is shuffled, or ctx.random is used. So undo can never re-roll dice or
   * take back a look at a card.
   */
  provisional(): void;
  /** A line in the game log. */
  log(text: string, options?: LogOptions<N>): void;
  /**
   * Ends the game; the engine then refuses every intent. With `next`, the match
   * goes on with another game.
   */
  end(result: GameResult<N>): void;
  /** Starts (or, with null, cancels) a timer; a `timeout` intent follows when it runs out. */
  timer(id: string, ms: number | null): void;
}

/** For hooks that describe the game to one seat: read-only, and only what that seat can see. */
export interface ViewCtx<S, N extends Names = Names> extends CtxBase<N> {
  readonly table: SeenTable<N>;
  readonly state: DeepReadonly<S>;
}

/**
 * For `bot`: what the seat it plays for can see, and nothing more. (`state` comes
 * whole, as in every view hook: a pack that keeps a secret there must not look.)
 */
export interface BotCtx<S, N extends Names = Names> extends ViewCtx<S, N> {
  /** The computer players' own numbers: drawing them changes nothing in the game. */
  readonly random: Random;
}

/** What a computer player does: what a player would send, for its own seat. */
export type BotMove<N extends Names = Names> =
  | { readonly kind: "move"; readonly object: ObjectId; readonly to: Location<N["zone"]> }
  | { readonly kind: "flip"; readonly object: ObjectId }
  | { readonly kind: "roll"; readonly dice: readonly ObjectId[] }
  | { readonly kind: "button"; readonly button: string }
  | { readonly kind: "write"; readonly field: string; readonly text: string; readonly choice?: string };

/** Places worth highlighting while a player holds an object. */
export type Hint<N extends Names = Names> = Location<N["zone"]>;

// ---------------------------------------------------------------- the game

export interface Rules<S extends JsonObject, N extends Names = Names> {
  /** Lays out the table and returns the initial state. Runs at the start of every game. */
  setup(ctx: SetupCtx<N>): S;
  /** Every intent goes through here. Omitted: the engine performs everything. */
  handle?(intent: Intent<N>, ctx: HandleCtx<S, N>): void;
  /** Called when `seat` picks up `object`. */
  hints?(seat: N["seat"], object: ObjectId, ctx: ViewCtx<S, N>): Hint<N>[];
  /** One line for the top of the screen. `null` is a spectator. */
  status?(seat: N["seat"] | null, ctx: ViewCtx<S, N>): string;
  /** The panels `seat` sees. `null` is a spectator. */
  ui?(seat: N["seat"] | null, ctx: ViewCtx<S, N>): Panel[];
  /**
   * What a computer player in `seat` does next, or null to wait. With this hook, a
   * host can fill empty seats with computers. It's asked a moment after the seat
   * becomes active (see `setActive`), and again after each of its moves for as long
   * as it stays active; after null, once anything has changed. Never while dice are
   * in the air. Its move goes through `handle` like anyone's.
   *
   * Be quick: other games wait while it thinks, and it's stopped after 500 ms. If
   * it's stopped, throws or makes a move that's refused, a move picked at random
   * from `hints` is played instead, if there is one.
   */
  bot?(seat: N["seat"], ctx: BotCtx<S, N>): BotMove<N> | null;
}
