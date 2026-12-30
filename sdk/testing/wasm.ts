// A pack written in Rust, as if it were written in TypeScript: the harness can play
// it, and so can all that uses the harness, like the replays and the covers.
//
// This is the host's side of what crates/script/src/wasm.rs describes. There the
// engine answers a pack's calls, here the harness's contexts do.

import type { BotCtx, Game, HandleCtx, JsonObject, Location, Manifest, ViewCtx } from "../src/index.ts";

/** What the pack may call depends on the hook, as in TypeScript. What isn't there throws. */
type Ctx = HandleCtx<JsonObject> & BotCtx<JsonObject>;

/** Rust writes what it leaves out as null. */
const given = (options: object) => Object.fromEntries(Object.entries(options).filter(([, value]) => value !== null));

/** Every call there is: those of `Shared::op` in crates/script/src/host.rs. */
const CALLS: Record<string, (ctx: Ctx, ...args: any[]) => unknown> = {
  object: ({ table }, id) => table.object(id),
  // A null owner or state is one to look for; they're missing when any will do.
  objects: ({ table }, { proto, zone, ...rest }) => table.objects({ ...given({ proto: proto ?? null, zone: zone ?? null }), ...rest }),
  grid: ({ table }, zone) => ({ cols: table.grid(zone).cols, rows: table.grid(zone).rows }),
  usable: ({ table }, zone, cell) => table.grid(zone).usable(cell),
  gridAt: ({ table }, zone, cell) => table.grid(zone).at(cell),
  gridTop: ({ table }, zone, cell) => table.grid(zone).top(cell),
  cells: ({ table }, zone) => table.grid(zone).cells(),
  pile: ({ table }, zone) => table.pile(zone).objects,
  spawn: ({ table }, proto, at, options) => table.spawn(proto, at, given(options)),
  move: ({ table }, id, to) => table.move(id, to),
  remove: ({ table }, id) => table.remove(id),
  setState: ({ table }, id, state) => table.setState(id, state),
  setOwner: ({ table }, id, owner) => table.setOwner(id, owner),
  setValue: ({ table }, id, value) => table.setValue(id, value),
  flip: ({ table }, id, faceUp) => table.flip(id, faceUp ?? undefined),
  shuffle: ({ table }, zone) => table.shuffle(zone),
  roll: ({ table }, dice) => table.roll(dice),
  int: ({ random }, min, max) => random.int(min, max),
  setActive: (ctx, seats) => ctx.setActive(seats),
  active: (ctx) => ctx.active,
  result: (ctx) => ctx.result,
  perform: (ctx) => ctx.perform(),
  provisional: (ctx) => ctx.provisional(),
  log: (ctx, text, to) => ctx.log(text, to ? { to } : {}),
  end: (ctx, result) => ctx.end(result),
  timer: (ctx, id, ms) => ctx.timer(id, ms),
  debug: (ctx, values) => ctx.debug(...values),
};

/** Node has it, but its types don't. */
const { Module, Instance } = (globalThis as any).WebAssembly;

interface Exports {
  memory: { buffer: ArrayBuffer };
  ot_alloc(length: number): number;
  ot_init(): bigint;
  ot_run(hook: number, hookLength: number, payload: number, payloadLength: number): bigint;
}

/** What every hook is told, whatever else its context can do. */
type Info = Pick<Ctx, "seats" | "players" | "options" | "match" | "now">;

/** Set in what `call` returns when the answer is an error message. */
const FAILED = 1n << 32n;

/** The pack in a compiled module. */
export function wasmGame(bytes: Uint8Array<ArrayBuffer>): Game<Manifest, JsonObject> {
  const module = new Module(bytes);
  /** Null after a fault, which may have left its memory in any state. */
  let pack: Exports | null = null;
  let ctx: Ctx | null = null;
  let answer: Uint8Array = new Uint8Array();
  let fault: string | null = null;

  const memory = (at: number, length: number) => new Uint8Array(pack!.memory.buffer, at, length);
  const text = (at: number, length: number) => new TextDecoder().decode(memory(at, length));
  /** The text at an address and with a length, which come as one number. */
  const packed = (both: bigint) => text(Number(both >> 32n), Number(both & 0xffff_ffffn));
  const write = (what: string): [at: number, length: number] => {
    const written = new TextEncoder().encode(what);
    const at = pack!.ot_alloc(written.length);
    memory(at, written.length).set(written);
    return [at, written.length];
  };

  const opentabletop = {
    call(op: number, opLength: number, args: number, argsLength: number): bigint {
      let failed = 0n;
      let said: string;
      try {
        const name = text(op, opLength);
        const call = CALLS[name];
        if (!call) throw new Error(`no such host call: ${name}`);
        said = JSON.stringify(call(ctx!, ...(JSON.parse(text(args, argsLength)) ?? [])) ?? null);
      } catch (e) {
        failed = FAILED;
        said = (e as Error).message;
      }
      answer = new TextEncoder().encode(said);
      return BigInt(answer.length) | failed;
    },
    take: (to: number) => memory(to, answer.length).set(answer),
    fault: (message: number, length: number) => void (fault = text(message, length)),
  };

  /** Asks the pack something, starting it if it isn't running. */
  function ask(question: (pack: Exports) => bigint): string {
    pack ??= new Instance(module, { opentabletop }).exports as Exports;
    try {
      return packed(question(pack));
    } catch (e) {
      const why = fault;
      [pack, fault] = [null, null];
      throw why === null ? e : new Error(why);
    }
  }

  /** Runs a hook. `also` is what it's given beside what every hook is. */
  function run(hook: string, given: Info, also: object = {}): any {
    const { seats, players, options, match, now } = given;
    const payload = JSON.stringify({ info: { seats, players, options, match, now }, ...also });
    ctx = given as unknown as Ctx;
    const out = JSON.parse(ask((pack) => pack.ot_run(...write(hook), ...write(payload))));
    if ("reject" in out) return ctx.reject(out.reject);
    return out.ok;
  }

  const view = (hook: string, seat: string | null, ctx: ViewCtx<JsonObject>, object: string | null = null) =>
    run(hook, ctx, { seat, object, state: ctx.state, active: ctx.active, result: ctx.result });

  const { manifest, hooks } = JSON.parse(ask((pack) => pack.ot_init())) as { manifest: Manifest; hooks: { bot: boolean } };
  return {
    manifest,
    rules: {
      setup: (ctx) => run("setup", ctx),
      handle: (intent, ctx) => {
        ctx.state = run("handle", ctx, { intent, state: ctx.state });
      },
      hints: (seat, object, ctx) => view("hints", seat, ctx, object) as Location[],
      status: (seat, ctx) => view("status", seat, ctx),
      ui: (seat, ctx) => view("ui", seat, ctx),
      ...(hooks.bot ? { bot: (seat, ctx) => view("bot", seat, ctx) } : {}),
    },
  };
}
