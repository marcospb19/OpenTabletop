// Replays: games played against the harness by a seeded random player, with
// everything a player would be shown after every step. The script host's tests
// play the same steps with the real engine running the bundled pack in QuickJS,
// and must see the same things. So a replay checks the engine, the script host
// and the harness against each other, on the real packs.

import type { BotMove, Cell, Location, ObjectId, Panel, Random, Verdict } from "../sdk/src/index.ts";
import { buttonsIn, fieldsIn } from "../sdk/src/index.ts";
import { harness, seededRandom } from "../sdk/testing/harness.ts";
import { packs, type PackName } from "./packs.ts";

export interface Scenario {
  name: string;
  pack: PackName;
  seed: number;
  seats?: string[];
  options?: Record<string, unknown>;
  enforce?: boolean;
  steps: number;
  /**
   * What a player does where the hints don't say, as on a grid of one's own: a
   * seat's next action, or null to leave it to the random player.
   */
  player?: (table: AnyTable, seat: string, random: Random) => Record<string, unknown> | null;
}

type AnyTable = ReturnType<typeof harness>["table"];

/**
 * Joins tiles into one crossword of nonsense, each beside another. Now and then it
 * moves some of them together, puts one where another is, or throws one back. The
 * first seat is the quickest.
 */
const letters: Scenario["player"] = (table, seat, random) => {
  const zone = `tiles-${seat}`;
  const grid = table.grid(zone);
  const mine = table.objects({ zone }).flatMap((o) => ("cell" in o.location ? [{ id: o.id, cell: o.location.cell }] : []));
  const round = ({ col, row }: Cell): Cell[] => [{ col: col - 1, row }, { col: col + 1, row }, { col, row: row - 1 }, { col, row: row + 1 }].filter((c) => grid.usable(c));
  const joined = mine.filter((t) => round(t.cell).some((c) => grid.top(c)));
  const loose = mine.filter((t) => !joined.includes(t));
  const chance = random.int(0, 99);
  if (chance < 4) return { kind: "move", object: random.pick(mine).id, to: { zone: "heap" } };
  if (chance < 8 && joined.length) return { kind: "move", object: random.pick(joined).id, to: { zone, cell: random.pick(joined).cell } };
  if (chance < 16 && joined.length) {
    return { kind: "shift", objects: joined.map((t) => t.id), by: { col: random.int(-1, 1), row: random.int(-1, 1) } };
  }
  if (!loose.length || (seat !== "p1" && chance < 70)) return null;
  const free = (joined.length ? joined : loose.slice(1)).flatMap((t) => round(t.cell)).filter((c) => !grid.top(c));
  return { kind: "move", object: loose[0]!.id, to: { zone, cell: random.pick(free) } };
};

/** What the random player writes in fields. */
const LINES = ["river", "  Sky\t ", "very", "two words", "nothing", " ", "24/7", "much too long for a line like this, whatever it's for"];

/** Each seed is one whose random player gets round to most of what the game has. */
export const scenarios: Scenario[] = [
  { name: "backgammon-match", pack: "backgammon", seed: 3, options: { matchLength: 3 }, steps: 250 },
  { name: "risky-dice", pack: "risky-dice", seed: 8, seats: ["p1", "p2"], steps: 400 },
  { name: "risky-dice-three", pack: "risky-dice", seed: 9, seats: ["p1", "p2", "p3"], options: { target: 8000, level: "hard" }, steps: 400 },
  { name: "checkers", pack: "checkers", seed: 7, steps: 200 },
  { name: "checkers-sandbox", pack: "checkers", seed: 7, enforce: false, steps: 60 },
  { name: "chess-clock-series", pack: "chess", seed: 1, options: { clock: "3+2", series: 2 }, steps: 200 },
  { name: "chess", pack: "chess", seed: 5, steps: 100 },
  { name: "crazy-eights", pack: "crazy-eights", seed: 10, steps: 200 },
  { name: "crazy-eights-three", pack: "crazy-eights", seed: 1, seats: ["p1", "p2", "p3"], steps: 150 },
  { name: "five-dice", pack: "five-dice", seed: 14, seats: ["p1", "p2"], steps: 200 },
  { name: "goofspiel", pack: "goofspiel", seed: 21, seats: ["p1", "p2"], steps: 200 },
  { name: "goofspiel-three-carry", pack: "goofspiel", seed: 17, options: { ties: "carries over" }, steps: 250 },
  { name: "hex", pack: "hex", seed: 1, steps: 200 },
  { name: "hex-no-swap", pack: "hex", seed: 2, options: { swap: "off", level: "hard" }, steps: 100 },
  { name: "hexbugs", pack: "hexbugs", seed: 3, steps: 200 },
  { name: "hexbugs-sandbox", pack: "hexbugs", seed: 7, enforce: false, steps: 40 },
  { name: "four-in-a-row", pack: "four-in-a-row", seed: 9, steps: 120 },
  { name: "four-walls", pack: "four-walls", seed: 1, seats: ["red", "yellow"], steps: 200 },
  { name: "four-walls-three", pack: "four-walls", seed: 8, steps: 250 },
  { name: "dominoes", pack: "dominoes", seed: 3, steps: 150 },
  { name: "loose-letters", pack: "loose-letters", seed: 4, steps: 300, player: letters },
  { name: "ludo", pack: "ludo", seed: 12, seats: ["red", "yellow"], options: { pieces: 2 }, steps: 500 },
  { name: "ludo-house-rules", pack: "ludo", seed: 8, options: { pieces: 3, enter: "1 or 6", blocks: "on", until: "only one is left" }, steps: 300 },
  { name: "arcana", pack: "arcana", seed: 5, seats: ["p1", "p2"], steps: 200 },
  { name: "arcana-stacking", pack: "arcana", seed: 11, seats: ["p1", "p2", "p3"], options: { stacking: "on", level: "hard" }, steps: 200 },
  { name: "borrowed-words", pack: "borrowed-words", seed: 8, seats: ["p1", "p2", "p3", "p4"], steps: 300 },
  { name: "borrowed-words-two", pack: "borrowed-words", seed: 2, seats: ["p1", "p2"], steps: 300 },
  { name: "double-meaning", pack: "double-meaning", seed: 1, steps: 200 },
  { name: "double-meaning-four", pack: "double-meaning", seed: 2, seats: ["red-clue", "blue-clue", "red-1", "blue-1"], steps: 150 },
  { name: "fireworks", pack: "fireworks", seed: 4, seats: ["p1", "p2"], steps: 200 },
  { name: "no-way-out", pack: "no-way-out", seed: 3, seats: ["p1"], steps: 200 },
  { name: "no-way-out-four", pack: "no-way-out", seed: 5, options: { exits: 6 }, steps: 250 },
  { name: "fireworks-four", pack: "fireworks", seed: 9, seats: ["p1", "p2", "p3", "p4"], steps: 200 },
];

/** What a step does. Actions are as a client sends them: no `from`. */
export type Do =
  | { act: { seat: string; action: Record<string, unknown> } }
  | { settle: number[][] }
  | { clock: number }
  | { undo: string };

/** What every viewer is shown. `""` is a spectator. */
export interface Seen {
  state: unknown;
  active: readonly string[];
  result: unknown;
  game: number;
  players: Record<string, string>;
  canUndo: Record<string, boolean>;
  status: Record<string, string>;
  ui: Record<string, Panel[]>;
}

export interface Replay {
  pack: PackName;
  seed: number;
  seats: string[];
  options: Record<string, unknown>;
  enforce: boolean;
  start: Seen;
  /**
   * After each step: its verdict, for a move the hints its seat was shown for
   * the object first, what a computer player in that seat would have done instead
   * (for a pack that has one), and whatever is seen that changed since the step before
   * (per viewer, for the maps). What isn't there is as it was.
   */
  steps: { do: Do; verdict?: Verdict; hints?: Location[]; bot?: BotMove; seen: Partial<Seen> }[];
  /** At the end: each viewer's objects (aliases and all) and log. */
  views: Record<string, unknown[]>;
  logs: Record<string, string[]>;
}

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x ?? null)) as T;

/** Plays a scenario; `game` is the pack's own, unless it's another version of it. */
export function record(s: Scenario, game = packs[s.pack] as unknown as Parameters<typeof harness>[0]): Replay {
  const seats = s.seats ?? game.manifest.seats.map((x) => x.id);
  const h = harness(game, { seed: s.seed, seats, options: (s.options ?? {}) as never, enforce: s.enforce ?? true, dice: "manual" });
  const viewers: (string | null)[] = [...seats, null];
  const key = (v: string | null) => v ?? "";
  // The random player: apart from the game's own generator.
  const rnd = seededRandom(s.seed * 7919 + 17);
  const chance = (p: number) => rnd.int(0, 999) < p * 1000;

  const seen = (): Seen => ({
    state: clone(h.state),
    active: [...h.active],
    result: clone(h.result),
    game: h.match.game,
    players: { ...h.players },
    canUndo: Object.fromEntries(seats.map((x) => [x, h.canUndo(x as never)])),
    status: Object.fromEntries(viewers.map((v) => [key(v), h.status(v as never)])),
    ui: Object.fromEntries(viewers.map((v) => [key(v), clone(h.ui(v as never))])),
  });

  const start = seen();
  let last = clone(start);
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  /** What changed since the last step. */
  const changed = (): Partial<Seen> => {
    const now = seen();
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(now) as (keyof Seen)[]) {
      const [a, b] = [now[k], last[k]];
      if (same(a, b)) continue;
      if (k === "canUndo" || k === "status" || k === "ui") {
        const m = a as Record<string, unknown>;
        out[k] = Object.fromEntries(Object.keys(m).filter((v) => !same(m[v], (b as Record<string, unknown>)[v])).map((v) => [v, m[v]]));
      } else out[k] = a;
    }
    last = now;
    return out as Partial<Seen>;
  };
  const steps: Replay["steps"] = [];
  const zones = Object.keys(game.manifest.zones);
  const objects = () => h.table.objects().map((o) => o.id);

  const act = (seat: string, action: Record<string, unknown>, hints?: Location[]) => {
    const intent = action.kind === "move" ? { ...action, seat, from: { free: [0, 0, 0] } } : { ...action, seat };
    const bot = h.bot(seat as never) as BotMove | null;
    const verdict = h.act(intent as never);
    steps.push({ do: { act: { seat, action } }, verdict, ...(hints ? { hints: clone(hints) } : {}), ...(bot ? { bot: clone(bot) } : {}), seen: changed() });
  };

  for (let n = 0; n < s.steps; n++) {
    if (h.result && !h.result.next) break;

    // Dice in the air land first, now and then after someone tries to grab one.
    if (h.inFlight.length) {
      if (chance(0.2)) {
        const die = h.inFlight[0]!.dice[0]!;
        act(rnd.pick(seats), { kind: "move", object: die, to: { zone: rnd.pick(zones) } });
        continue;
      }
      const faces = h.inFlight.map((t) => t.dice.map(() => rnd.int(1, 6)));
      h.rig(...faces.flat());
      h.settle();
      steps.push({ do: { settle: faces }, seen: changed() });
      continue;
    }

    const movers = h.active.length ? [...h.active] : seats;
    const seat = rnd.pick(movers);
    const roll = rnd.int(0, 99);

    if (roll < 4 && seats.some((x) => h.canUndo(x as never))) {
      const who = seats.find((x) => h.canUndo(x as never))!;
      const verdict = h.undo(who as never);
      steps.push({ do: { undo: who }, verdict, seen: changed() });
      continue;
    }
    if (roll < 8) {
      const ms = rnd.pick([500, 5_000, 60_000, 200_000]);
      h.clock(ms);
      steps.push({ do: { clock: ms }, seen: changed() });
      continue;
    }
    const own = roll < 80 ? s.player?.(h.table, seat, rnd) : null;
    if (own) {
      act(seat, own);
      continue;
    }
    if (roll < 14) {
      // Junk: mostly refused, by the engine or the rules.
      const object = rnd.pick(objects());
      const r = rnd.int(0, 3);
      if (r === 0) act(seat, { kind: "flip", object });
      else if (r === 1) act(seat, { kind: "roll", dice: [object] });
      else if (r === 2) act(seat, { kind: "button", button: rnd.pick(["nope", "done", "roll"]) });
      else {
        const zone = rnd.pick(zones);
        const z = game.manifest.zones[zone]!;
        const to = z.kind === "grid" ? { zone, cell: { col: rnd.int(-1, z.cols), row: rnd.int(0, z.rows - 1) } } : { zone };
        act(seat, { kind: "move", object, to });
      }
      continue;
    }

    // Something sensible: a line in a field, an enabled button, or a drop on a hinted place.
    const fields = fieldsIn(h.ui(seat as never)).filter((f) => !f.disabled);
    if (fields.length && chance(0.7)) {
      const { id, choice } = rnd.pick(fields);
      const chosen = choice && !chance(0.1) ? { choice: rnd.pick([...choice.from, "none of them"]) } : {};
      act(seat, { kind: "write", field: id, text: rnd.pick(LINES), ...chosen });
      continue;
    }
    const buttons = buttonsIn(h.ui(seat as never)).filter((b) => !b.disabled);
    const moves: { object: ObjectId; to: Location; hints: Location[] }[] = [];
    for (const id of objects()) {
      const hints = h.hints(seat as never, id) as Location[];
      for (const to of hints) moves.push({ object: id, to, hints });
    }
    // Giving up ends a replay early: rarely.
    const quit = (id: string) => /resign|draw/.test(id);
    const plain = buttons.filter((b) => !quit(b.id));
    if (plain.length && (!moves.length || chance(0.3))) {
      act(seat, { kind: "button", button: rnd.pick(plain).id });
    } else if (buttons.length && (!moves.length || chance(0.02))) {
      act(seat, { kind: "button", button: rnd.pick(buttons).id });
    } else if (moves.length) {
      const m = rnd.pick(moves);
      act(seat, { kind: "move", object: m.object, to: m.to }, m.hints);
    } else if (chance(0.5)) {
      // Nothing to do: perhaps the game is waiting on a timer.
      const ms = rnd.pick([500, 5_000, 60_000]);
      h.clock(ms);
      steps.push({ do: { clock: ms }, seen: changed() });
    } else {
      // Nothing hinted: drag something of the seat's own somewhere.
      const mine = h.table.objects().filter((o) => o.owner === seat || ("zone" in o.location && o.location.zone.includes(seat)));
      if (!mine.length) continue;
      act(seat, { kind: "move", object: rnd.pick(mine).id, to: { zone: rnd.pick(zones) } });
    }
  }

  return {
    pack: s.pack,
    seed: s.seed,
    seats,
    options: Object.fromEntries(Object.entries(game.manifest.options ?? {}).map(([k, d]) => [k, s.options?.[k] ?? d.default])),
    enforce: s.enforce ?? true,
    start,
    steps,
    views: Object.fromEntries(viewers.map((v) => [key(v), clone(h.view(v as never))])),
    logs: Object.fromEntries(viewers.map((v) => [key(v), h.logFor(v as never)])),
  };
}

export const replayJson = (...of: Parameters<typeof record>) => JSON.stringify(record(...of)) + "\n";

/** Where the script host's tests read the replays from. */
export const replays = new URL("../crates/script/tests/replays/", import.meta.url);
