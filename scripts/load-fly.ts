// What a server on Fly does under load: many rooms, a person against the computer
// in each, over the public address and at a person's pace. How busy its machine
// is comes from the machine itself, so `fly` must be signed in.
//
//   node scripts/load-fly.ts <app> <pack's id> <options> <person's seat> \
//     <computer's seat> <zones> <steps>
//
// `options` is JSON. `zones`, separated by commas, are where the people take what
// they move from: anything in the first that can go somewhere, or else what's on
// top of the next. `steps`, as `100x360,50x180`, is how many rooms for how many
// seconds, opening ten a second. The app's limits for one address must be raised first.

import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";

const [app = "", pack = "", options = "{}", me = "", computer = "", zones = "", steps = ""] = process.argv.slice(2);
if (!steps) throw new Error("see the top of this file for what to give it");
const host = `${app}.fly.dev`;
/** `fly` hangs now and then. */
const run = (program: string, args: string[]) => promisify(execFile)(program, args, { timeout: 30_000 });

/** How long a person looks before moving, and the server waits to move the computer, in ms. */
const THINKS = [2000, 4000] as const;
const COMPUTER_WAITS = 1000;
/** Between looks at the machine, in ms. */
const LOOK_EVERY = 15_000;
/** A person who waits longer than this for anything gives up, in ms. */
const PATIENCE = 120_000;

interface Obj {
  id: string;
  location: { zone?: string; index?: number };
}
interface UiPart {
  kind: string;
  id?: string;
  primary?: boolean;
  children?: UiPart[];
  body?: UiPart[];
}
interface Update {
  game: number;
  active: string[];
  result: unknown;
  objects?: Obj[];
  changed?: { gone: string[]; now: Obj[] };
  panels?: UiPart[];
}
interface Message extends Update {
  type: string;
  id: number;
  stage: string;
  to: unknown[];
}

/** What happened since the last look. */
let moves: number[] = [];
let late: number[] = [];
let lost: string[] = [];

/** Sometimes more than one may act: then this waits for the computer. */
const turnOf = (game: Update, seat: string) => game.active.length === 1 && game.active[0] === seat;
const buttonsIn = (parts: UiPart[]): UiPart[] =>
  parts.flatMap((p) => (p.kind === "button" ? [p] : buttonsIn(p.children ?? p.body ?? [])));
const pick = <T>(from: T[]): T | undefined => from[Math.floor(Math.random() * from.length)];
const shuffled = <T>(list: T[]) =>
  list
    .map((item) => [Math.random(), item] as const)
    .sort((a, b) => a[0] - b[0])
    .map(([, item]) => item);

async function person(stop: AbortSignal) {
  const response = await fetch(`https://${host}/api/rooms`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ pack, nickname: "Ana" }),
  });
  const joined = (await response.json()) as { code: string; token: string };
  if (!response.ok) throw new Error(`no room: ${JSON.stringify(joined)}`);
  const socket = new WebSocket(`wss://${host}/ws`);
  const answers = new Map<number, (m: Message) => void>();
  let id = 0;
  let stage = "";
  let game: Update | undefined;
  let theirsSince = 0;
  let closed = "";
  let changed = () => {};
  await new Promise((ok, no) => {
    socket.onopen = ok;
    socket.onerror = no;
  });
  socket.onclose = (e) => {
    closed = `closed: ${e.code}`;
    changed();
  };
  socket.onmessage = ({ data }) => {
    const m: Message = JSON.parse(data);
    if (m.type === "room") stage = m.stage;
    else if (m.type === "update") {
      const old = game?.game === m.game ? game : undefined;
      let objects = m.objects ?? old?.objects ?? [];
      if (m.changed) {
        const by = new Map(objects.map((o) => [o.id, o]));
        for (const o of m.changed.gone) by.delete(o);
        for (const o of m.changed.now) by.set(o.id, o);
        objects = [...by.values()];
      }
      if (theirsSince) late.push(performance.now() - theirsSince - COMPUTER_WAITS);
      theirsSince = turnOf(m, computer) && !m.result ? performance.now() : 0;
      game = { ...m, objects, panels: m.panels ?? old?.panels ?? [] };
    } else answers.get(m.id)?.(m);
    changed();
  };
  const until = async (done: () => boolean) => {
    const end = performance.now() + PATIENCE;
    while (!done()) {
      if (closed) throw new Error(closed);
      if (performance.now() > end) throw new Error("waited too long");
      await new Promise<void>((ok) => {
        const timer = setTimeout(ok, 5000);
        changed = () => {
          clearTimeout(timer);
          ok();
        };
      });
    }
  };
  const ask = async (message: object): Promise<Message> => {
    const asked = ++id;
    let answer: Message | undefined;
    answers.set(asked, (m) => (answer = m));
    socket.send(JSON.stringify({ ...message, id: asked }));
    await until(() => answer !== undefined);
    answers.delete(asked);
    if (answer!.type === "refused") throw new Error(`refused: ${JSON.stringify([message, answer])}`);
    return answer!;
  };
  const act = async (action: object) => {
    const since = performance.now();
    await ask({ type: "act", game: game!.game, action });
    moves.push(performance.now() - since);
  };
  /** The button that stands out, if there's one, or else something to move, or any button. */
  const move = async () => {
    const { objects = [], panels = [] } = game!;
    const buttons = buttonsIn(panels);
    const main = pick(buttons.filter((b) => b.primary));
    if (main) return act({ kind: "button", button: main.id });
    for (const [i, zone] of zones.split(",").entries()) {
      const there = objects.filter((o) => o.location.zone === zone);
      const top = there.toSorted((a, b) => (b.location.index ?? 0) - (a.location.index ?? 0));
      for (const { id: object } of i === 0 ? shuffled(there) : top.slice(0, 1)) {
        const { to } = await ask({ type: "hints", game: game!.game, object });
        if (to.length) return act({ kind: "move", object, to: pick(to) });
      }
    }
    if (!buttons[0]) throw new Error("nothing to do");
    return act({ kind: "button", button: buttons[0].id });
  };

  try {
    socket.send(JSON.stringify({ type: "hello", code: joined.code, token: joined.token }));
    await until(() => stage !== "");
    await ask({ type: "sit", seat: me });
    await ask({ type: "set_computer", seat: computer, plays: true });
    await ask({ type: "set_options", options: JSON.parse(options) });
    await ask({ type: "start" });
    while (!stop.aborted) {
      await until(() => stop.aborted || (game !== undefined && (game.result != null || turnOf(game, me))));
      await sleep(THINKS[0] + Math.random() * (THINKS[1] - THINKS[0]));
      if (stop.aborted) break;
      if (game!.result == null) await move();
      else {
        await until(() => stage === "finished");
        const last = game!.game;
        await ask({ type: "start" });
        await until(() => game!.game > last);
      }
    }
  } finally {
    socket.close();
  }
}

/** The machine's processor time so far, in ticks, and the server's memory in MB. */
async function look(machine: string, folder: string, n: number) {
  const file = join(folder, `${n}`);
  const [, ps] = await Promise.all([
    run("fly", ["sftp", "get", "/proc/stat", file, "-a", app]),
    run("fly", ["machine", "ps", machine, "-a", app, "--json"]),
  ]);
  const ticks = (await readFile(file, "utf8")).split("\n")[0]!.split(/\s+/).slice(1, 9).map(Number);
  const [user = 0, nice = 0, system = 0, idle = 0, io = 0, irq = 0, soft = 0, steal = 0] = ticks;
  const server = JSON.parse(ps.stdout).find((p: { command: string }) => p.command.includes("opentabletop-server"));
  const used = user + nice + system + irq + soft;
  return { used, steal, all: used + steal + idle + io, memory: server.rss / 2 ** 20 };
}

/** How long someone else waits for the simplest answer. */
async function health() {
  const since = performance.now();
  try {
    const signal = AbortSignal.timeout(LOOK_EVERY - 1000);
    const { ok } = await fetch(`https://${host}/api/health`, { signal });
    return ok ? performance.now() - since : Infinity;
  } catch {
    return Infinity;
  }
}

const at = (times: number[], share: number) =>
  times.toSorted((a, b) => a - b)[Math.floor((times.length - 1) * share)] ?? NaN;
const line = (...cells: (string | number)[]) =>
  console.log(cells.map((c) => (typeof c === "number" ? c.toFixed(c < 100 && c % 1 ? 1 : 0) : c).padStart(9)).join(""));

const machines = JSON.parse((await run("fly", ["machine", "list", "-a", app, "--json"])).stdout);
const machine: string = machines[0].id;
const folder = await mkdtemp(join(tmpdir(), "load-"));
const people = new Set<AbortController>();
const began = performance.now();
let looks = 0;
line("seconds", "rooms", "busy %", "stolen %", "ms/move", "MB", "moves", "late", "late 95%", "answer", "ans. 95%", "health");
let before = await look(machine, folder, looks++);

async function report() {
  const [now, answered] = await Promise.all([look(machine, folder, looks++).catch(() => undefined), health()]);
  const seen = { moves, late, lost };
  [moves, late, lost] = [[], [], []];
  // A machine that has started again counts from nothing.
  if (now && now.all > before.all) {
    const share = (key: "used" | "steal") => (100 * (now[key] - before[key])) / (now.all - before.all);
    const each = (10 * (now.used - before.used)) / seen.late.length;
    line((performance.now() - began) / 1000, people.size, share("used"), share("steal"), each, now.memory, seen.late.length,
      at(seen.late, 0.5), at(seen.late, 0.95), at(seen.moves, 0.5), at(seen.moves, 0.95), answered);
  } else console.log(now ? "the machine started again" : "the machine didn't answer");
  before = now ?? before;
  for (const why of new Set(seen.lost)) console.log(`${seen.lost.filter((l) => l === why).length} lost: ${why}`);
}

let playing = true;
const reporting = (async () => {
  while (playing) {
    await sleep(LOOK_EVERY);
    await report();
  }
})();
for (const step of steps.split(",")) {
  const [rooms = 0, seconds = 0] = step.split("x").map(Number);
  const end = performance.now() + seconds * 1000;
  for (const stop of [...people].slice(rooms)) {
    stop.abort();
    people.delete(stop);
  }
  // Those lost aren't replaced: how many are left says how it goes.
  for (let more = rooms - people.size; more > 0; more--) {
    const stop = new AbortController();
    people.add(stop);
    person(stop.signal).catch((error: unknown) => {
      people.delete(stop);
      lost.push(String(error).slice(0, 200));
    });
    await sleep(100);
  }
  await sleep(end - performance.now());
}
playing = false;
await reporting;
for (const stop of people) stop.abort();
await rm(folder, { recursive: true });
process.exit();
