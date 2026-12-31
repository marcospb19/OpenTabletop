// A headless stand-in for the engine and script host, for testing packs.
//
// It implements the engine's side of the contract in rules.ts: intents and the
// engine's own checks, `handle` as one transaction with `perform`/`reject`,
// capacity invariants, dice in flight, take-backs and what seals them, per-seat
// views and object ids, private log lines, timers, options and matches.
// It is deliberately simple (arrays and maps, no physics) and is the executable
// spec of what the Rust engine must do: harness.test.ts is the conformance suite.

import type {
  Cell,
  Game,
  GameRecord,
  GameResult,
  GridView,
  HandleCtx,
  Intent,
  Json,
  JsonObject,
  Location,
  Manifest,
  Names,
  NamesOf,
  ObjectFilter,
  ObjectId,
  Panel,
  PileView,
  PlayerIntent,
  BotMove,
  Random,
  ReadonlyTable,
  SeenObject,
  SpawnOptions,
  Table,
  TableObject,
  Verdict,
  Vec3,
  ViewCtx,
  Zone,
} from "../src/index.ts";
import { laidFor } from "../src/seating.ts";
import { buttonsIn, fieldsIn } from "../src/ui.ts";

// ---------------------------------------------------------------- randomness

export interface SeededRandom extends Random {
  /** The generator's position, for snapshots. */
  save(): number;
  load(position: number): void;
  /** Set whenever a number is drawn; the harness clears it. */
  used: boolean;
}

/** What random numbers are for: each has a stream of its own. The engine has all but the physics'. */
export const STREAM = { game: 0, aliases: 1, physics: 2, bots: 3 } as const;

/**
 * ChaCha20, number for number the same as the engine's, so a seed plays the same
 * game in both. The engine needs a cryptographic generator, because players see
 * what comes out of it (ids, cards) and mustn't be able to work out the rest. Its
 * seeds are 256 secret bits; here a small number is enough.
 */
export function seededRandom(seed: number, stream: number = STREAM.game): SeededRandom {
  /** How many numbers were drawn. Sixteen come from each block. */
  let drawn = 0;
  let block: Uint32Array = new Uint32Array(0);
  let blockAt = -1;
  const next = () => {
    r.used = true;
    const at = Math.floor(drawn / 16);
    if (at !== blockAt) {
      block = chacha20(seed >>> 0, at, stream);
      blockAt = at;
    }
    return block[drawn++ % 16]! / 4294967296;
  };
  const int = (min: number, max: number) => min + Math.floor(next() * (max - min + 1));
  const r: SeededRandom = {
    used: false,
    save: () => drawn,
    load: (p) => {
      drawn = p;
    },
    int,
    pick: (items) => items[int(0, items.length - 1)]!,
    shuffle: (items) => {
      const out = [...items];
      for (let i = out.length - 1; i > 0; i--) {
        const j = int(0, i);
        [out[i], out[j]] = [out[j]!, out[i]!];
      }
      return out;
    },
  };
  return r;
}

/** One block of ChaCha20 (RFC 8439's rounds, with a 64-bit counter and a 64-bit stream). */
function chacha20(seed: number, counter: number, stream: number): Uint32Array {
  const start = Uint32Array.of(
    ...[0x61707865, 0x3320646e, 0x79622d32, 0x6b206574], // "expand 32-byte k"
    ...[seed, 0, 0, 0, 0, 0, 0, 0],
    ...[counter >>> 0, Math.floor(counter / 4294967296), stream, 0],
  );
  const x = start.slice();
  const mix = (a: number, b: number, c: number, d: number) => {
    const step = (a: number, b: number, d: number, bits: number) => {
      x[a]! += x[b]!;
      const v = x[d]! ^ x[a]!;
      x[d] = (v << bits) | (v >>> (32 - bits));
    };
    step(a, b, d, 16);
    step(c, d, b, 12);
    step(a, b, d, 8);
    step(c, d, b, 7);
  };
  for (let i = 0; i < 10; i++) {
    for (const c of [0, 1, 2, 3]) mix(c, c + 4, c + 8, c + 12);
    for (const c of [0, 1, 2, 3]) mix(c, ((c + 1) % 4) + 4, ((c + 2) % 4) + 8, ((c + 3) % 4) + 12);
  }
  return x.map((v, i) => v + start[i]!);
}

// ---------------------------------------------------------------- the table

type Where =
  | { kind: "cell"; zone: string; cell: Cell; seq: number }
  | { kind: "list"; zone: string } // pile, hand, area: order lives in `lists`
  | { kind: "free"; at: Vec3; turn?: number };

interface Obj {
  id: ObjectId;
  proto: string;
  owner: string | null;
  state: string | null;
  faceUp: boolean;
  value: number | null;
  text?: string;
  where: Where;
}

/** A mistake in the pack's code (as opposed to a player's move being refused). */
export class EngineError extends Error {}
class Rejection extends Error {}

class Store implements Table<Names> {
  objs = new Map<ObjectId, Obj>();
  lists = new Map<string, ObjectId[]>();
  nextId = 0;
  seq = 0;
  /** Dice thrown and not yet settled, a batch per throw, with who threw them. */
  rolling: { seat: string; dice: ObjectId[] }[] = [];
  /** Who is acting, for `roll`. */
  actor = "";
  /** Whether dice were thrown since the harness last cleared this: a reveal. */
  rolled = false;
  /** Objects shuffled since views were last refreshed. */
  shuffled: ObjectId[] = [];

  readonly manifest: Manifest;
  readonly random: Random;

  constructor(manifest: Manifest, random: Random) {
    this.manifest = manifest;
    this.random = random;
    for (const [id, zone] of Object.entries(manifest.zones)) {
      if (zone.kind !== "grid") this.lists.set(id, []);
    }
  }

  zone(id: string): Zone {
    const z = this.manifest.zones[id];
    if (!z) throw new EngineError(`no zone "${id}"`);
    return z;
  }

  checkpoint() {
    return structuredClone({ objs: this.objs, lists: this.lists, nextId: this.nextId, seq: this.seq, rolling: this.rolling, shuffled: this.shuffled });
  }
  restore(c: ReturnType<Store["checkpoint"]>) {
    Object.assign(this, structuredClone(c));
  }

  get(id: ObjectId): Obj {
    const o = this.objs.get(id);
    if (!o) throw new EngineError(`no object ${id}`);
    return o;
  }

  inFlight(id: ObjectId): boolean {
    return this.rolling.some((batch) => batch.dice.includes(id));
  }

  isDie(id: ObjectId): boolean {
    return this.manifest.prototypes[this.get(id).proto]?.appearance.shape === "die";
  }

  location(o: Obj): Location {
    if (o.where.kind === "cell") return { zone: o.where.zone, cell: o.where.cell };
    if (o.where.kind === "free") return o.where.turn === undefined ? { free: o.where.at } : { free: o.where.at, turn: o.where.turn };
    if (this.zone(o.where.zone).kind === "area") return { zone: o.where.zone };
    return { zone: o.where.zone, index: this.lists.get(o.where.zone)!.indexOf(o.id) };
  }

  snapshot(o: Obj): TableObject {
    return { id: o.id, proto: o.proto, owner: o.owner, state: o.state, faceUp: o.faceUp, value: o.value, ...(o.text === undefined ? {} : { text: o.text }), location: this.location(o) };
  }

  /** Whether `seat` (null: a spectator) can see `o`'s face. */
  visibleTo(o: Obj, seat: string | null): boolean {
    if (!o.faceUp) return false;
    if (o.where.kind === "free") return true;
    const z = this.zone(o.where.zone);
    if (z.kind === "hand") return (z.visibility ?? "owner") === "others" ? seat !== z.owner : seat === z.owner;
    const visibility = z.visibility ?? "public";
    if (typeof visibility !== "string") return seat !== null && visibility.includes(seat);
    return visibility === "public" || (seat !== null && o.owner === seat);
  }

  usable(id: string, c: Cell): boolean {
    const z = this.zone(id);
    if (z.kind !== "grid") return false;
    return c.col >= 0 && c.row >= 0 && c.col < z.cols && c.row < z.rows && (z.mask?.[c.row]?.[c.col] ?? "x") === "x";
  }

  inCell(id: string, c: Cell): Obj[] {
    return [...this.objs.values()]
      .filter((o) => o.where.kind === "cell" && o.where.zone === id && o.where.cell.col === c.col && o.where.cell.row === c.row)
      .sort((a, b) => (a.where as { seq: number }).seq - (b.where as { seq: number }).seq);
  }

  /** The table read through `show`: everything, or what one seat can see. */
  reader<O>(show: (o: Obj) => O, hidden: (o: Obj) => boolean): ReadonlyTable<Names, O> {
    const grid = (id: string): GridView<Names, O> => {
      const z = this.zone(id);
      if (z.kind !== "grid") throw new EngineError(`zone "${id}" is not a grid`);
      const at = (c: Cell) => this.inCell(id, c).map(show);
      return {
        id,
        cols: z.cols,
        rows: z.rows,
        usable: (c) => this.usable(id, c),
        at,
        top: (c) => at(c).at(-1),
        cellOf: (l) => ("cell" in l && l.zone === id && this.usable(id, l.cell) ? l.cell : undefined),
        cells: () => {
          const out: Cell[] = [];
          for (let row = 0; row < z.rows; row++)
            for (let col = 0; col < z.cols; col++) if (this.usable(id, { col, row })) out.push({ col, row });
          return out;
        },
      };
    };
    const pile = (id: string): PileView<Names, O> => {
      const list = this.lists.get(id);
      if (!list) throw new EngineError(`zone "${id}" is not a pile, hand or area`);
      const objects = list.map((i) => show(this.get(i)));
      return { id, objects, top: () => objects.at(-1) };
    };
    return {
      object: (id) => {
        const o = this.objs.get(id);
        return o && show(o);
      },
      objects: (f: ObjectFilter = {}) =>
        [...this.objs.values()]
          .filter(
            (o) =>
              (f.proto === undefined || (!hidden(o) && o.proto === f.proto)) &&
              (f.owner === undefined || o.owner === f.owner) &&
              (f.state === undefined || (!hidden(o) && o.state === f.state)) &&
              (f.zone === undefined || ("zone" in o.where && o.where.zone === f.zone)),
          )
          .map(show),
      grid,
      pile,
    };
  }

  full() {
    return this.reader((o) => this.snapshot(o), () => false);
  }

  seenBy(seat: string | null): ReadonlyTable<Names, SeenObject> {
    const hidden = (o: Obj) => !this.visibleTo(o, seat);
    return this.reader((o): SeenObject => {
      let s = this.snapshot(o);
      // A hand's order is its owner's business: anyone else sees only that an
      // object is in the hand, not where. Otherwise sorting your hand, or the
      // place you took a card from, could give it away.
      if (o.where.kind === "list") {
        const z = this.zone(o.where.zone);
        if (z.kind === "hand" && (z.visibility ?? "owner") === "owner" && z.owner !== seat) s = { ...s, location: { zone: o.where.zone } };
      }
      if (!hidden(o)) return s;
      const { text: _, ...shown } = s;
      return { ...shown, proto: null, state: null, value: null };
    }, hidden);
  }

  // ---- ReadonlyTable

  object(id: ObjectId) {
    return this.full().object(id);
  }
  objects(f?: ObjectFilter) {
    return this.full().objects(f);
  }
  grid(id: string) {
    return this.full().grid(id);
  }
  pile(id: string) {
    return this.full().pile(id);
  }

  // ---- placing

  /** Takes `o` out of wherever it is and puts it at `to`, with zone face rules. */
  place(o: Obj, to: Location) {
    if (o.where.kind === "list") {
      const list = this.lists.get(o.where.zone)!;
      list.splice(list.indexOf(o.id), 1);
    }
    if ("free" in to) {
      // Turned as the engine keeps it: 0 up to 360.
      o.where = to.turn === undefined ? { kind: "free", at: to.free } : { kind: "free", at: to.free, turn: ((to.turn % 360) + 360) % 360 };
      return;
    }
    const z = this.zone(to.zone);
    if (z.kind === "grid") {
      if (!("cell" in to)) throw new EngineError(`a move into grid "${to.zone}" needs a cell`);
      if (!this.usable(to.zone, to.cell)) throw new EngineError(`(${to.cell.col}, ${to.cell.row}) is not a usable cell of grid "${to.zone}"`);
      o.where = { kind: "cell", zone: to.zone, cell: to.cell, seq: this.seq++ };
      return;
    }
    const list = this.lists.get(to.zone)!;
    const index = "index" in to ? Math.max(0, Math.min(to.index, list.length)) : list.length;
    list.splice(index, 0, o.id);
    o.where = { kind: "list", zone: to.zone };
    if (z.kind === "hand") o.faceUp = true;
    if (z.kind === "pile" && z.faces) o.faceUp = z.faces === "up";
  }

  // ---- commands

  spawn(proto: string, at: Location, opts: SpawnOptions = {}) {
    const p = this.manifest.prototypes[proto];
    if (!p) throw new EngineError(`no prototype "${proto}"`);
    const id = `o${this.nextId++}` as ObjectId;
    const o: Obj = {
      id,
      proto,
      owner: opts.owner ?? null,
      state: opts.state ?? (p.states ? Object.keys(p.states)[0]! : null),
      faceUp: opts.faceUp ?? true,
      value: null,
      ...(opts.text === undefined ? {} : { text: opts.text }),
      where: { kind: "free", at: [0, 0, 0] },
    };
    this.objs.set(id, o);
    this.place(o, at);
    return this.snapshot(o);
  }
  move(id: ObjectId, to: Location) {
    if (this.inFlight(id)) throw new EngineError(`${id} is still rolling`);
    const o = this.get(id);
    this.place(o, to);
    return this.snapshot(o);
  }
  remove(id: ObjectId) {
    const o = this.get(id);
    if (o.where.kind === "list") {
      const list = this.lists.get(o.where.zone)!;
      list.splice(list.indexOf(id), 1);
    }
    this.objs.delete(id);
  }
  setState(id: ObjectId, state: string) {
    const o = this.get(id);
    if (!this.manifest.prototypes[o.proto]?.states?.[state]) throw new EngineError(`${o.proto} has no state "${state}"`);
    o.state = state;
    return this.snapshot(o);
  }
  setOwner(id: ObjectId, owner: string | null) {
    const o = this.get(id);
    o.owner = owner;
    return this.snapshot(o);
  }
  setValue(id: ObjectId, value: number) {
    if (!this.isDie(id)) throw new EngineError(`${id} is not a die`);
    if (this.inFlight(id)) throw new EngineError(`${id} is still rolling`);
    const o = this.get(id);
    const { appearance } = this.manifest.prototypes[o.proto]!;
    if (appearance.shape !== "die" || !Number.isInteger(value) || value < 1 || value > appearance.sides) throw new EngineError(`${id} has no face ${value}`);
    o.value = value;
    return this.snapshot(o);
  }
  flip(id: ObjectId, faceUp?: boolean) {
    const o = this.get(id);
    o.faceUp = faceUp ?? !o.faceUp;
    return this.snapshot(o);
  }
  shuffle(pile: string) {
    const list = this.lists.get(pile);
    if (!list) throw new EngineError(`zone "${pile}" is not a pile`);
    this.lists.set(pile, this.random.shuffle(list));
    this.shuffled.push(...list);
  }
  roll(dice: readonly ObjectId[]) {
    for (const id of dice) {
      if (!this.isDie(id)) throw new EngineError(`${id} is not a die`);
      if (this.inFlight(id)) throw new EngineError(`${id} is already rolling`);
      this.get(id).value = null;
    }
    if (dice.length) {
      this.rolling.push({ seat: this.actor, dice: [...dice] });
      this.rolled = true;
    }
  }
}

// ---------------------------------------------------------------- the harness

export interface HarnessOptions<N extends Names> {
  /** Seated seats. Default: every seat in the manifest. */
  seats?: N["seat"][];
  /** The players in those seats, in the same order. Default: the seat ids. */
  players?: string[];
  seed?: number;
  /** The table's options. Missing ones take their default. */
  options?: Partial<N["options"]>;
  /**
   * "auto" (the default): thrown dice settle as soon as the action that threw them
   * is done (in a transaction of their own). "manual": they stay in the air until
   * `settle()`, to test what happens meanwhile.
   */
  dice?: "auto" | "manual";
  /**
   * false plays the pack as a sandbox: `setup` still lays out the table, but
   * nothing else of the rules runs, and anything can be taken back.
   */
  enforce?: boolean;
}

/** What one seat's client is sent about one object: the protocol's type. */
import type { ClientObject } from "../client/protocol.ts";
export type { ClientObject };

const deepFreeze = <T>(x: T): T => {
  if (x && typeof x === "object") {
    Object.values(x).forEach(deepFreeze);
    Object.freeze(x);
  }
  return x;
};

export function harness<const M extends Manifest, S extends JsonObject>(game: Game<M, S>, opts: HarnessOptions<NamesOf<M>> = {}) {
  type N = NamesOf<M>;
  type Seat = N["seat"];
  /** The hooks that run during play; none in a sandbox. */
  const rules = opts.enforce === false ? undefined : game.rules;
  const seats: Seat[] = opts.seats ?? game.manifest.seats.map((s) => s.id);
  /** The table as it's laid for these seats, as the engine lays it. */
  const manifest = laidFor(game.manifest, seats);
  const random = seededRandom(opts.seed ?? 1);
  // Where dice land when nothing is rigged. On the server, physics decides; it
  // never draws from the game's generator, so neither does this.
  const physics = seededRandom(opts.seed ?? 1, STREAM.physics);
  const botRandom = seededRandom(opts.seed ?? 1, STREAM.bots);
  const autoDice = (opts.dice ?? "auto") === "auto";

  // The table's options, checked against their choices.
  const options: Record<string, unknown> = {};
  for (const [name, def] of Object.entries(manifest.options ?? {})) {
    const value = (opts.options as Record<string, unknown> | undefined)?.[name] ?? def.default;
    if (!def.choices.includes(value as never)) throw new EngineError(`option ${name}: ${String(value)} is not one of ${def.choices.join(", ")}`);
    options[name] = value;
  }
  deepFreeze(options);

  let players = Object.fromEntries(seats.map((s, i) => [s, opts.players?.[i] ?? s])) as Record<Seat, string>;
  const log: { text: string; to: readonly Seat[] | null }[] = [];
  const debugLines: Json[][] = [];
  const rigged: number[] = [];
  let matchCarry: Json = null;
  const history: GameRecord<N>[] = [];

  // ---- one game's worth of state; replaced when a match moves on

  let store!: Store;
  let table!: Table<N>;
  let state!: S;
  let result: GameResult<N> | null = null;
  let active: Seat[] = [];
  let now = 0;
  let timers = new Map<string, number>();
  type Snapshot = {
    table: ReturnType<Store["checkpoint"]>;
    state: S;
    result: GameResult<N> | null;
    active: Seat[];
    timers: Map<string, number>;
    log: number;
    rng: number;
  };
  let undoStack: (Snapshot & { seat: Seat })[] = [];

  const snap = (): Snapshot => ({
    table: store.checkpoint(),
    state,
    result,
    active,
    timers: new Map(timers),
    log: log.length,
    rng: random.save(),
  });
  const restore = (s: Snapshot) => {
    store.restore(s.table);
    state = s.state;
    result = s.result;
    active = s.active;
    timers = new Map(s.timers);
    log.length = s.log;
    random.load(s.rng);
  };

  const base = () => ({
    seats,
    players: { ...players },
    options: options as N["options"],
    match: { game: history.length + 1, carry: matchCarry, history: [...history] },
    get active() {
      return active;
    },
    now,
    get result() {
      return result;
    },
    debug: (...values: Json[]) => {
      debugLines.push(values);
    },
  });
  const commands = () => ({
    table,
    random,
    setActive: (s: readonly Seat[]) => {
      const stranger = s.find((x) => !seats.includes(x));
      if (stranger !== undefined) throw new EngineError(`setActive: "${stranger}" isn't seated`);
      active = [...s];
    },
  });

  function startGame() {
    store = new Store(manifest, random);
    table = store as unknown as Table<N>;
    result = null;
    active = [];
    now = 0;
    timers = new Map();
    undoStack = [];
    resetAliases();
    for (const s of manifest.objects ?? []) store.spawn(s.proto, s.at, s);
    state = (game.rules ? game.rules.setup({ ...base(), ...commands() }) : {}) as S;
    if (typeof state !== "object" || state === null || Array.isArray(state)) throw new EngineError("setup: the state must be a JSON object");
    refreshAliases();
  }

  const viewCtx = (seat: Seat | null): ViewCtx<S, N> => ({
    ...base(),
    table: store.seenBy(seat) as never,
    state: deepFreeze(structuredClone(state)) as never,
  });

  // ---- per-seat object ids
  //
  // Clients never see engine ids. Each seat gets its own alias for each object, and
  // an object gets a new alias for a seat whenever its face stops being visible to
  // that seat, or it is shuffled. Otherwise a player could follow a card they once
  // saw into the stock, or through a shuffle, by its id.
  //
  // Aliases are opaque, from a stream of their own (aliasing never changes the
  // game's random numbers), never a counter: a counter handed out in engine-id order
  // would let a client match a reshuffled deck's new aliases to the order the cards
  // were spawned in, which packs usually know. Views are listed in alias order for
  // the same reason.

  const viewers: (Seat | null)[] = [...seats, null];
  const aliasRandom = seededRandom(opts.seed ?? 1, STREAM.aliases);
  let aliases = new Map<Seat | null, Map<ObjectId, string>>();
  let wasVisible = new Map<Seat | null, Set<ObjectId>>();
  let wasInHands = new Map<Seat | null, Map<ObjectId, string>>();

  function resetAliases() {
    aliases = new Map(viewers.map((v) => [v, new Map()]));
    wasVisible = new Map(viewers.map((v) => [v, new Set()]));
    wasInHands = new Map(viewers.map((v) => [v, new Map()]));
  }

  function aliasOf(viewer: Seat | null, id: ObjectId): string {
    return aliases.get(viewer)!.get(id)!;
  }

  /** Brings aliases up to date. Returns whether anything was revealed or shuffled. */
  function refreshAliases(): boolean {
    const shuffled = store.shuffled.splice(0);
    let revealed = shuffled.length > 0;
    for (const v of viewers) {
      const m = aliases.get(v)!;
      const before = wasVisible.get(v)!;
      const now = new Set([...store.objs.values()].filter((o) => store.visibleTo(o, v)).map((o) => o.id));
      for (const id of before) if (!now.has(id)) m.delete(id);
      for (const id of now) if (!before.has(id)) revealed = true;
      for (const id of shuffled) m.delete(id);
      for (const id of [...m.keys()]) if (!store.objs.has(id)) m.delete(id);
      // To anyone but its owner, a hand is a bag: whenever an object enters it,
      // every object in it gets a new alias for them. Otherwise they could tell a
      // card that went back into a hand from the rest, and see when it comes out.
      const inHands = new Map<ObjectId, string>();
      for (const o of store.objs.values()) {
        if (o.where.kind !== "list") continue;
        const z = store.zone(o.where.zone);
        if (z.kind === "hand" && (z.visibility ?? "owner") === "owner" && z.owner !== v) inHands.set(o.id, o.where.zone);
      }
      const was = wasInHands.get(v)!;
      const entered = new Set([...inHands].filter(([id, zone]) => was.get(id) !== zone).map(([, zone]) => zone));
      for (const [id, zone] of inHands) if (entered.has(zone)) m.delete(id);
      wasInHands.set(v, inHands);
      const taken = new Set(m.values());
      for (const id of store.objs.keys()) {
        if (m.has(id)) continue;
        let alias: string;
        do alias = aliasRandom.int(0, 0xffffffff).toString(16).padStart(8, "0");
        while (taken.has(alias));
        taken.add(alias);
        m.set(id, alias);
      }
      wasVisible.set(v, now);
    }
    return revealed;
  }

  // ---- the engine's own rules

  /**
   * Capacities are checked on the result: a capture may drop a piece onto an
   * occupied square as long as the rules clear the victim away.
   */
  function overCapacity(): string | null {
    const counts = new Map<string, number>();
    for (const o of store.objs.values()) {
      if (o.where.kind !== "cell") continue;
      const key = `${o.where.zone}:${o.where.cell.col},${o.where.cell.row}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    for (const [key, n] of counts) {
      const z = store.zone(key.split(":")[0]!);
      if (z.kind === "grid" && n > (z.capacity ?? 1)) return "That square is full.";
    }
    for (const [id, list] of store.lists) {
      const z = store.zone(id);
      if (z.kind === "pile" && z.capacity !== undefined && list.length > z.capacity) return "That pile is full.";
    }
    return null;
  }

  function engineCheck(intent: PlayerIntent<N>): string | null {
    if (!seats.includes(intent.seat)) return "You aren't seated at this table.";
    if (result) return "The game is over.";
    if (intent.kind === "move" || intent.kind === "flip") {
      const o = store.objs.get(intent.object);
      if (!o) return "No such object.";
      if (manifest.prototypes[o.proto]?.fixed) return "That can't be picked up.";
      if (store.inFlight(o.id)) return "Those dice are still rolling.";
    }
    if (intent.kind === "shift") {
      const spots = intent.objects.map((id) => store.objs.get(id)?.where);
      if (!spots.length || spots.some((w) => w?.kind !== "cell")) return "Only things on a grid can be moved together.";
      if (intent.objects.some((id) => manifest.prototypes[store.get(id).proto]?.fixed)) return "That can't be picked up.";
      const cells = spots.flatMap((w) => (w?.kind === "cell" ? [w] : []));
      const id = cells[0]!.zone;
      if (cells.some((w) => w.zone !== id) || new Set(intent.objects).size !== intent.objects.length) return "Only things on one grid can be moved together.";
      const z = store.zone(id);
      if (z.kind !== "grid" || z.arrangedBy !== intent.seat) return "Those aren't yours to arrange.";
      const { by } = intent;
      if (!cells.every(({ cell }) => store.usable(id, { col: cell.col + by.col, row: cell.row + by.row }))) return "There's no room for them there.";
    }
    if (intent.kind === "roll") {
      if (!intent.dice.length || !intent.dice.every((d) => store.objs.has(d) && store.isDie(d))) return "Only dice can be rolled.";
      if (intent.dice.some((d) => store.inFlight(d))) return "Those dice are still rolling.";
      if (new Set(intent.dice).size !== intent.dice.length) return "Each die can only be thrown once.";
    }
    if (intent.kind === "move" || intent.kind === "flip") {
      // Turning something over is touching it, just like taking it.
      const o = store.get(intent.object);
      if (o.where.kind === "list") {
        const z = store.zone(o.where.zone);
        if (z.kind === "pile" && store.lists.get(o.where.zone)!.at(-1) !== o.id) return "Only the top of a pile can be taken.";
        if (z.kind === "hand" && (z.takeBy ?? "owner") === "owner" && z.owner !== intent.seat) return "That's someone else's hand.";
      }
    }
    if (intent.kind === "move" && "zone" in intent.to) {
      const to = intent.to;
      const z = manifest.zones[to.zone];
      if (!z) return "There's no such place.";
      const fits = z.kind === "grid" ? "cell" in to && store.usable(to.zone, to.cell) : !("cell" in to);
      if (!fits) return "That isn't a square of the grid.";
    }
    if (intent.kind === "button") {
      const shown = buttonsIn(rules?.ui?.(intent.seat, viewCtx(intent.seat)) ?? []).find((b) => b.id === intent.button);
      if (!shown || shown.disabled) return `There is no "${intent.button}" button for you.`;
    }
    if (intent.kind === "write") {
      const shown = fieldsIn(rules?.ui?.(intent.seat, viewCtx(intent.seat)) ?? []).find((f) => f.id === intent.field);
      if (!shown || shown.disabled) return `There is no "${intent.field}" field for you.`;
      if (!intent.text) return "Write something first.";
      if ([...intent.text].length > shown.max) return `That's too long: ${shown.max} characters at most.`;
      if (intent.choice === undefined ? shown.choice : !shown.choice?.from.includes(intent.choice)) {
        return shown.choice ? `Choose one of these first: ${shown.choice.label}.` : `There's nothing to choose in "${intent.field}".`;
      }
    }
    return null;
  }

  /** Moving within your own hand, or within one area, changes nothing the rules care about. */
  function cosmetic(intent: PlayerIntent<N>): boolean {
    if (intent.kind !== "move") return false;
    const o = store.get(intent.object);
    if (o.where.kind !== "list" || !("zone" in intent.to) || intent.to.zone !== o.where.zone) return false;
    const z = store.zone(o.where.zone);
    return z.kind === "area" || (z.kind === "hand" && z.owner === intent.seat);
  }

  // ---- transactions

  /**
   * Runs one intent through `handle` as a transaction. `prepare` runs first, inside
   * it (settled dice get their faces); `act` is the intent's own effect, done by
   * `ctx.perform()` or after the hook.
   */
  function transaction(intent: Intent<N>, prepare: () => void, act: () => void): Verdict & { provisional?: boolean; revealed?: boolean } {
    const before = snap();
    random.used = false;
    store.rolled = false;
    let provisional = !rules?.handle; // a sandbox can take back anything
    let performed = false;
    const perform = () => {
      if (!performed) {
        performed = true;
        act();
      }
    };
    const fromEngine = intent.kind === "settled" || intent.kind === "timeout";
    store.actor = "seat" in intent ? intent.seat : (active[0] ?? seats[0]!);
    try {
      prepare();
      if (rules?.handle) {
        const draft = structuredClone(state);
        const ctx: HandleCtx<S, N> = {
          ...base(),
          ...commands(),
          state: draft,
          perform,
          reject: (reason) => {
            throw new Rejection(reason);
          },
          provisional: () => {
            provisional = true;
          },
          log: (text, o) => {
            log.push({ text, to: o?.to ? [...o.to] : null });
          },
          end: (r) => {
            if (result) throw new EngineError("the game has already ended");
            const stranger = [...r.winners, ...Object.keys(r.points ?? {})].find((s) => !seats.includes(s as Seat));
            if (stranger !== undefined) throw new EngineError(`end: "${stranger}" isn't seated`);
            result = r;
          },
          timer: (id, ms) => {
            if (ms === null) timers.delete(id);
            else timers.set(id, now + ms);
          },
        };
        rules.handle(intent, ctx);
        state = ctx.state;
      }
      perform();
      const full = overCapacity();
      if (full) throw new Rejection(full);
    } catch (e) {
      restore(before);
      if (e instanceof Rejection) {
        if (fromEngine) throw new EngineError(`${intent.kind} intents can't be rejected (${e.message})`);
        return { ok: false, reason: e.message };
      }
      throw e;
    }
    const revealed = refreshAliases() || random.used || store.rolled || fromEngine;

    // Take-backs: only a provisional action, with nothing revealed and the game
    // still on, can be taken back; anything else makes everything before it final.
    // Another seat acting makes everything before it final, too.
    const seat = store.actor as Seat;
    if (!fromEngine && provisional && !revealed && !result) {
      if (undoStack.at(-1)?.seat !== seat) undoStack = [];
      undoStack.push({ ...before, seat });
    } else undoStack = [];
    return { ok: true };
  }

  function afterCommit() {
    if (autoDice) settle();
    else nextGame();
  }

  /** A game that ended with `next` makes way for the match's next game. */
  function nextGame() {
    if (result?.next) {
      history.push({ result, players: { ...players } });
      matchCarry = result.next.carry;
      if (result.next.rotateSeats) {
        const order = seats.map((s) => players[s]);
        players = Object.fromEntries(seats.map((s, i) => [s, order[(i + seats.length - 1) % seats.length]!])) as Record<Seat, string>;
        // What a player was told in private goes with them.
        for (const line of log) line.to = line.to && line.to.map((s) => seats[(seats.indexOf(s) + 1) % seats.length]!);
      }
      startGame();
    }
  }

  /** Dice in the air land, each throw in a transaction of its own. */
  function settle() {
    while (store.rolling.length) {
      const { seat, dice } = store.rolling[0]!;
      const values = dice.map((id) => {
        const a = manifest.prototypes[store.get(id).proto]!.appearance;
        return { object: id, value: rigged.length ? rigged.shift()! : physics.int(1, a.shape === "die" ? a.sides : 6) };
      });
      transaction(
        { kind: "settled", seat: seat as Seat, dice: values },
        () => {
          store.rolling.shift();
          for (const v of values) store.get(v.object).value = v.value;
        },
        () => {},
      );
    }
    nextGame();
  }
  /** Everything a player action goes through. */
  function act(intent: PlayerIntent<N>): Verdict {
    // One line, with no space to spare.
    if (intent.kind === "write") intent = { ...intent, text: intent.text.replace(/[\s\p{Cc}]+/gu, " ").trim() };
    const problem = engineCheck(intent);
    if (problem) return { ok: false, reason: problem };
    // Where the object really is; whatever the client said is ignored.
    if (intent.kind === "move") intent = { ...intent, from: store.object(intent.object)!.location as Location<N["zone"]> };

    if (cosmetic(intent)) {
      store.move((intent as { object: ObjectId }).object, (intent as { to: Location }).to);
      refreshAliases();
      return { ok: true };
    }

    const i = intent;
    const verdict = transaction(intent, () => {}, () => {
      if (i.kind === "move") store.move(i.object, i.to);
      if (i.kind === "shift") {
        for (const id of i.objects) {
          const { where } = store.get(id);
          if (where.kind === "cell") store.move(id, { zone: where.zone, cell: { col: where.cell.col + i.by.col, row: where.cell.row + i.by.row } });
        }
      }
      if (i.kind === "flip") store.flip(i.object);
      if (i.kind === "roll") store.roll(i.dice);
    });
    if (!verdict.ok) return { ok: false, reason: verdict.reason };
    afterCommit();
    return { ok: true };
  }

  function undo(seat: Seat): Verdict {
    const top = undoStack.at(-1);
    if (!top || top.seat !== seat) return { ok: false, reason: "There is nothing for you to take back." };
    undoStack.pop();
    restore(top);
    refreshAliases();
    return { ok: true };
  }

  /** Moves the clock on, firing timers as they run out. */
  function clock(ms: number) {
    const until = now + ms;
    for (;;) {
      const due = [...timers].filter(([, at]) => at <= until).sort((a, b) => a[1] - b[1] || (a[0] < b[0] ? -1 : 1))[0];
      if (!due || result) break;
      now = due[1];
      timers.delete(due[0]);
      transaction({ kind: "timeout", timer: due[0] }, () => {}, () => {});
      afterCommit();
    }
    now = until;
  }

  startGame();
  const logFor = (seat: Seat | null) => log.filter((l) => l.to === null || (seat !== null && l.to.includes(seat))).map((l) => l.text);

  return {
    get table(): Table<N> {
      return table;
    },
    /** The manifest as the table is laid for the seats in play (see `laidFor`). */
    manifest,
    /** The public game log. */
    get log(): string[] {
      return logFor(null);
    },
    /** The log as one seat sees it, private lines included. */
    logFor,
    get state(): S {
      return state;
    },
    get result() {
      return result;
    },
    get active(): readonly Seat[] {
      return active;
    },
    get players(): Readonly<Record<Seat, string>> {
      return players;
    },
    get match() {
      return { game: history.length + 1, carry: matchCarry, history: [...history] };
    },
    get now() {
      return now;
    },
    /** Throws still in the air, oldest first. */
    get inFlight(): readonly { seat: Seat; dice: readonly ObjectId[] }[] {
      return store.rolling.map((t) => ({ seat: t.seat as Seat, dice: [...t.dice] }));
    },
    debugLines,
    /** Change the state directly, to set up a position in a test. */
    edit(change: (state: S) => void) {
      change(state);
    },
    /** Queue die faces for the next settles, to script a game. */
    rig(...values: number[]) {
      rigged.push(...values);
    },
    act,
    undo,
    canUndo: (seat: Seat) => undoStack.at(-1)?.seat === seat,
    settle,
    clock,
    /** Drag `object` to `to`, as `seat`. */
    move(seat: Seat, object: ObjectId, to: Location<N["zone"]>) {
      return act({ kind: "move", seat, object, from: { free: [0, 0, 0] }, to });
    },
    press(seat: Seat, button: string) {
      return act({ kind: "button", seat, button });
    },
    write(seat: Seat, field: string, text: string, choice?: string) {
      return act({ kind: "write", seat, field, text, ...(choice === undefined ? {} : { choice }) });
    },
    status(seat: Seat | null) {
      return rules?.status?.(seat, viewCtx(seat)) ?? "";
    },
    ui(seat: Seat | null): Panel[] {
      return rules?.ui?.(seat, viewCtx(seat)) ?? [];
    },
    hints(seat: Seat, object: ObjectId) {
      return rules?.hints?.(seat, object, viewCtx(seat)) ?? [];
    },
    /** What a computer player in `seat` would do now; null if it waits, isn't active or the pack has none. */
    bot(seat: Seat): BotMove<N> | null {
      if (result || !active.includes(seat)) return null;
      return rules?.bot?.(seat, { ...viewCtx(seat), random: botRandom }) ?? null;
    },
    /** The id `seat` knows `object` by right now. */
    aliasOf(seat: Seat | null, object: ObjectId) {
      return aliasOf(seat, object);
    },
    /**
     * What `seat`'s client would be sent: aliases, no face details it can't see, in
     * alias order; except that a stack on a cell comes bottom first, in the places
     * its aliases gave it (which is on top is there for all to see).
     */
    view(seat: Seat | null): ClientObject[] {
      const seen = store.seenBy(seat);
      const out = [...store.objs.values()]
        .map((o) => ({ ...seen.object(o.id)!, id: aliasOf(seat, o.id) }))
        .sort((a, b) => (a.id < b.id ? -1 : 1));
      const stacks = new Map<string, number[]>();
      out.forEach((o, i) => {
        if (!("cell" in o.location)) return;
        const key = `${o.location.zone} ${o.location.cell.col} ${o.location.cell.row}`;
        stacks.set(key, [...(stacks.get(key) ?? []), i]);
      });
      for (const slots of stacks.values()) {
        if (slots.length < 2) continue;
        const o = out[slots[0]!]!;
        const loc = o.location as { zone: string; cell: Cell };
        const bottomUp = store.inCell(loc.zone, loc.cell).map((x) => aliasOf(seat, x.id));
        const stack = slots.map((i) => out[i]!).sort((a, b) => bottomUp.indexOf(a.id) - bottomUp.indexOf(b.id));
        slots.forEach((slot, k) => (out[slot] = stack[k]!));
      }
      return out;
    },
  };
}
