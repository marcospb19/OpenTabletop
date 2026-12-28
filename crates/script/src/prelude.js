// Runs once in every pack's runtime, before the pack. Builds the SDK's hook
// contexts on top of one host function, `__host(op, argsJson)`, which reads and
// changes the engine's table and returns JSON. Rust calls back in
// through `__run(hook, payloadJson)`, which never throws for the pack's own
// mistakes: it reports `{ok}`, `{reject}` or `{fault}`.
"use strict";
(() => {
  const host = globalThis.__host;
  delete globalThis.__host;

  const call = (op, ...args) => {
    return JSON.parse(host(op, JSON.stringify(args)));
  };
  const orUndefined = (x) => (x === null ? undefined : x);

  // ---- determinism: randomness and time only come from the context

  const refuse = (what, instead) => () => {
    throw new Error(`${what} can't be used in a pack: use ${instead}`);
  };
  Math.random = refuse("Math.random", "ctx.random");
  const RealDate = Date;
  globalThis.Date = new Proxy(RealDate, {
    construct(target, args) {
      if (args.length === 0) refuse("new Date()", "ctx.now")();
      return Reflect.construct(target, args);
    },
    apply: refuse("Date()", "ctx.now"),
    get(target, key) {
      return key === "now" ? refuse("Date.now", "ctx.now") : Reflect.get(target, key);
    },
  });

  // ---- the table

  const grid = (id) => {
    const { cols, rows } = call("grid", id);
    const usable = (cell) => call("usable", id, cell);
    return {
      id,
      cols,
      rows,
      usable,
      at: (cell) => call("gridAt", id, cell),
      top: (cell) => orUndefined(call("gridTop", id, cell)),
      cellOf: (loc) => ("cell" in loc && loc.zone === id && usable(loc.cell) ? loc.cell : undefined),
      cells: () => call("cells", id),
    };
  };
  const pile = (id) => {
    const objects = call("pile", id);
    return { id, objects, top: () => objects.at(-1) };
  };
  const reader = {
    object: (id) => orUndefined(call("object", id)),
    objects: (filter) => call("objects", filter ?? {}),
    grid,
    pile,
  };
  const table = {
    ...reader,
    spawn: (proto, at, options) => call("spawn", proto, at, options ?? {}),
    move: (id, to) => call("move", id, to),
    remove: (id) => void call("remove", id),
    setState: (id, state) => call("setState", id, state),
    setOwner: (id, owner) => call("setOwner", id, owner),
    setValue: (id, value) => call("setValue", id, value),
    flip: (id, faceUp) => call("flip", id, faceUp ?? null),
    shuffle: (zone) => void call("shuffle", zone),
    roll: (dice) => void call("roll", dice),
  };

  // The same algorithms as the harness, on the engine's generator.
  const int = (min, max) => call("int", min, max);
  const random = {
    int,
    pick: (items) => items[int(0, items.length - 1)],
    shuffle: (items) => {
      const out = [...items];
      for (let i = out.length - 1; i > 0; i--) {
        const j = int(0, i);
        [out[i], out[j]] = [out[j], out[i]];
      }
      return out;
    },
  };

  // ---- contexts

  class Rejection {
    constructor(reason) {
      this.reason = String(reason);
    }
  }

  const base = (p) => ({
    seats: p.info.seats,
    players: p.info.players,
    options: p.info.options,
    match: p.info.match,
    now: p.info.now,
    debug: (...values) => void call("debug", values),
  });
  const live = (p) => {
    const ctx = {
      ...base(p),
      table,
      random,
      setActive: (seats) => void call("setActive", [...seats]),
    };
    Object.defineProperty(ctx, "active", { get: () => call("active"), enumerable: true });
    Object.defineProperty(ctx, "result", { get: () => call("result"), enumerable: true });
    return ctx;
  };
  const view = (p) => ({ ...base(p), table: reader, state: p.state, active: p.active, result: p.result });

  let rules = null;
  const hooks = {
    setup: (p) => rules.setup(live(p)),
    handle: (p) => {
      const ctx = Object.assign(live(p), {
        state: p.state,
        perform: () => void call("perform"),
        reject: (reason) => {
          throw new Rejection(reason);
        },
        provisional: () => void call("provisional"),
        log: (text, options) => void call("log", String(text), options?.to ?? null),
        end: (result) => void call("end", result),
        timer: (id, ms) => void call("timer", id, ms),
      });
      rules.handle(p.intent, ctx);
      return ctx.state;
    },
    hints: (p) => rules.hints(p.seat, p.object, view(p)),
    status: (p) => rules.status(p.seat, view(p)),
    ui: (p) => rules.ui(p.seat, view(p)),
    bot: (p) => rules.bot(p.seat, { ...view(p), random }),
  };

  const describe = (e) => {
    if (e instanceof Error) {
      const stack = (e.stack ?? "").trimEnd();
      return stack ? `${e.name}: ${e.message}\n${stack}` : `${e.name}: ${e.message}`;
    }
    try {
      return `threw ${JSON.stringify(e)}`;
    } catch {
      return `threw ${String(e)}`;
    }
  };

  const fixed = (name, value) =>
    Object.defineProperty(globalThis, name, { value, writable: false, configurable: false, enumerable: false });

  // What the pack is: its manifest, and which hooks it has.
  fixed("__init", () => {
    const game = globalThis.pack?.default;
    if (!game || typeof game !== "object" || !game.manifest)
      throw new Error("the pack must default-export defineGame(manifest, rules)");
    rules = game.rules ?? null;
    if (rules !== null && typeof rules.setup !== "function") throw new Error("the rules have no setup");
    const has = (h) => rules !== null && typeof rules[h] === "function";
    return JSON.stringify({
      manifest: game.manifest,
      hooks: { rules: rules !== null, handle: has("handle"), hints: has("hints"), status: has("status"), ui: has("ui"), bot: has("bot") },
    });
  });

  fixed("__run", (hook, payload) => {
    try {
      const out = hooks[hook](JSON.parse(payload));
      return JSON.stringify({ ok: out === undefined ? null : out });
    } catch (e) {
      if (e instanceof Rejection) return JSON.stringify({ reject: e.reason });
      return JSON.stringify({ fault: describe(e) });
    }
  });
})();
