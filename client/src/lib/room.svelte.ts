// Everything this page knows about its room. The server decides; this listens,
// and sends requests.

import { change } from "./change.ts";
import type { Draft } from "./drafts";
import type {
  ClientAction,
  ClientMessage,
  ClientObject,
  GameRecord,
  Joined,
  Location,
  Manifest,
  Member,
  OptionValue,
  Panel,
  Pose,
  Refusal,
  Rolling,
  ServerMessage,
  Stage,
  Update,
} from "./protocol";
import { CLOSE, fieldsIn } from "./protocol";
import { forgetSeat, keepSeat } from "./seats";

/** An update with every part filled in from the ones before. */
export type View = Omit<Update, "rolling" | "poses" | "objects" | "changed" | "panels" | "log" | "players" | "history"> & {
  rolling: Rolling[];
  poses: Record<string, Pose>;
  objects: ClientObject[];
  panels: Panel[];
  players: Record<string, string>;
  history: GameRecord[];
};

/** Why the page is no longer in the room. */
export type Ending = "left" | "replaced" | "no_entry" | "closed";

export type Answer = { ok: true; message: ServerMessage } | { ok: false; reason: Refusal | "offline" };

const ENDINGS: Partial<Record<number, Ending>> = {
  [CLOSE.left]: "left",
  [CLOSE.replaced]: "replaced",
  [CLOSE.noEntry]: "no_entry",
  [CLOSE.closed]: "closed",
};

export function refusalText(reason: Refusal | "offline"): string {
  if (reason === "offline") return "Not connected.";
  switch (reason.kind) {
    case "rules":
      return reason.reason;
    case "broken":
      return `The game failed: ${reason.reason}`;
    case "bad_options":
      return reason.reason;
    case "malformed":
      return "The server didn't understand that.";
    case "too_fast":
      return "Slow down a little.";
    case "not_host":
      return "Only the host can do that.";
    case "not_now":
      return "Not now.";
    case "not_seated":
      return "Choose a side to play.";
    case "no_such_seat":
      return "There's no such seat.";
    case "seat_taken":
      return "Someone plays that side.";
    case "no_such_pack":
      return "This server doesn't have that game.";
    case "not_enough_players":
      return "Not enough players yet.";
    case "stale_game":
      return "That game is over.";
    case "no_such_object":
      return "That isn't there any more.";
  }
}

export class Room {
  joined = $state.raw<Joined | null>(null);
  online = $state(false);
  ending = $state<Ending | null>(null);
  /** The game the room is set up for; `null` while the host chooses. */
  manifest = $state.raw<Manifest | null>(null);
  /** Where the pack's art is, by asset name: what the server has of it. */
  assets = $state.raw<Record<string, string>>({});
  /** Whether the computer can play the game. */
  computers = $state(false);
  host = $state(0);
  members = $state.raw<Member[]>([]);
  stage = $state<Stage | null>(null);
  options = $state.raw<Record<string, OptionValue>>({});
  /** Whether the pack's rules are on; off, the table is a sandbox. */
  rules = $state(true);
  view = $state.raw<View | null>(null);
  log = $state.raw<string[]>([]);
  /** What's half written in the game's fields: see drafts.ts. */
  drafts = $state<Record<string, Draft>>({});
  /** A short message, e.g. why a move was refused. */
  notice = $state.raw<{ text: string; at: number } | null>(null);

  #socket: WebSocket | null = null;
  #nextId = 1;
  #waiting = new Map<number, (answer: Answer) => void>();
  #retry = 0;
  #timer: ReturnType<typeof setTimeout> | undefined;

  get you(): number {
    return this.joined?.you ?? 0;
  }

  get me(): Member | undefined {
    return this.members.find((m) => m.id === this.you);
  }

  /** What the room is short of to start a game; `null` if nothing. */
  get lacks(): string | null {
    if (!this.manifest) return "Choose a game first.";
    const players = this.members.filter((m) => m.seat);
    const missing = (this.manifest.minPlayers ?? this.manifest.seats.length) - players.length;
    if (missing > 0) return `Waiting for ${missing} more ${missing === 1 ? "player" : "players"}.`;
    const empty = this.manifest.seats.find((s) => s.needed && !players.some((m) => m.seat === s.id));
    if (empty) return `Someone has to play as ${empty.name}.`;
    return players.some((m) => !m.computer) ? null : "At least one person has to play.";
  }

  get isHost(): boolean {
    return this.host === this.you;
  }

  /** The seat this member plays in the game on the table, if any. */
  get seat(): string | null {
    return this.view?.seat ?? null;
  }

  connect(joined: Joined) {
    this.joined = joined;
    this.ending = null;
    keepSeat(joined);
    this.#open();
  }

  #open() {
    const joined = this.joined;
    if (!joined) return;
    const scheme = location.protocol === "https:" ? "wss" : "ws";
    const socket = new WebSocket(`${scheme}://${location.host}/ws`);
    this.#socket = socket;
    socket.onopen = () => {
      this.#send({ type: "hello", code: joined.code, token: joined.token });
    };
    socket.onmessage = (event) => {
      if (this.#socket !== socket) return;
      this.#receive(JSON.parse(event.data as string) as ServerMessage);
    };
    socket.onclose = (event) => {
      if (this.#socket !== socket) return;
      this.#socket = null;
      this.online = false;
      for (const answer of this.#waiting.values()) answer({ ok: false, reason: "offline" });
      this.#waiting.clear();
      const ending = ENDINGS[event.code];
      if (ending) {
        this.ending = ending;
        if (ending !== "replaced") forgetSeat(joined.code);
        return;
      }
      // Anything else may pass: the server restarting, the network.
      const wait = Math.min(10_000, 500 * 2 ** this.#retry++);
      this.#timer = setTimeout(() => this.#open(), wait);
    };
  }

  /** Takes the seat back from another tab. */
  reclaim() {
    if (this.joined) this.connect(this.joined);
  }

  close() {
    clearTimeout(this.#timer);
    const socket = this.#socket;
    this.#socket = null;
    socket?.close();
  }

  #send(message: ClientMessage) {
    this.#socket?.send(JSON.stringify(message));
  }

  #receive(message: ServerMessage) {
    switch (message.type) {
      case "welcome":
        this.online = true;
        this.#retry = 0;
        break;
      case "game":
        // The game the room is set up for, or another: it all comes again.
        this.manifest = message.manifest;
        this.assets = message.assets;
        this.computers = message.computers;
        this.view = null;
        this.log = [];
        break;
      case "room":
        this.host = message.host;
        this.members = message.members;
        this.stage = message.stage;
        if (this.stage !== "playing") this.drafts = {};
        this.options = message.options;
        this.rules = message.rules;
        break;
      case "update":
        this.#update(message);
        break;
      case "accepted":
      case "hints":
      case "pong":
        this.#answer(message.id, { ok: true, message });
        break;
      case "refused":
        if (message.id === null) this.say(refusalText(message.reason));
        else this.#answer(message.id, { ok: false, reason: message.reason });
        break;
    }
  }

  #update(update: Update) {
    const old = this.view;
    const { rolling, poses, objects, changed, panels, log, players, history, ...rest } = update;
    if (panels) {
      // A field that's gone took what was written, even if the connection dropped before saying so.
      const shown = fieldsIn(panels);
      for (const id of Object.keys(this.drafts)) if (!shown.some((f) => f.id === id)) delete this.drafts[id];
    }
    if (log) this.log = [...this.log.slice(0, log.keep), ...log.add];
    this.view = {
      ...rest,
      rolling: rolling ?? old?.rolling ?? [],
      poses: poses ?? old?.poses ?? {},
      objects: objects ?? (changed ? change(old?.objects ?? [], changed) : old?.objects) ?? [],
      panels: panels ?? old?.panels ?? [],
      players: players ?? old?.players ?? {},
      history: history ?? old?.history ?? [],
    };
  }

  #answer(id: number, answer: Answer) {
    this.#waiting.get(id)?.(answer);
    this.#waiting.delete(id);
  }

  say(text: string) {
    this.notice = { text, at: Date.now() };
  }

  /** Sends a request, and gives its answer. */
  request(make: (id: number) => ClientMessage): Promise<Answer> {
    if (!this.online) return Promise.resolve({ ok: false, reason: "offline" });
    const id = this.#nextId++;
    return new Promise((resolve) => {
      this.#waiting.set(id, resolve);
      this.#send(make(id));
    });
  }

  /** A request whose refusal is shown. Whether it was done. */
  async #do(make: (id: number) => ClientMessage): Promise<boolean> {
    const answer = await this.request(make);
    if (!answer.ok) this.say(refusalText(answer.reason));
    return answer.ok;
  }

  get game(): number {
    return this.view?.game ?? 0;
  }

  sit = (seat: string | null) => this.#do((id) => ({ type: "sit", id, seat }));
  /** Puts a computer player in a free seat, or takes it away: host only. */
  setComputer = (seat: string, plays: boolean) => this.#do((id) => ({ type: "set_computer", id, seat, plays }));
  setOptions = (options: Record<string, OptionValue>) => this.#do((id) => ({ type: "set_options", id, options }));
  setRules = (rules: boolean) => this.#do((id) => ({ type: "set_rules", id, rules }));
  start = () => this.#do((id) => ({ type: "start", id }));
  /** Sets the room up for another game, or none: host only. */
  chooseGame = (pack: string | null) => this.#do((id) => ({ type: "choose_game", id, pack }));
  /** Takes everyone back to the room from the game: host only. */
  endGame = () => this.#do((id) => ({ type: "end_game", id }));
  act = (action: ClientAction) => this.#do((id) => ({ type: "act", id, game: this.game, action }));
  undo = () => this.#do((id) => ({ type: "undo", id, game: this.game }));

  /** Where an object may go, or nothing if it may not move. */
  async hints(object: string): Promise<Location[]> {
    const answer = await this.request((id) => ({ type: "hints", id, game: this.game, object }));
    return answer.ok && answer.message.type === "hints" ? answer.message.to : [];
  }

  leave() {
    this.#send({ type: "leave" });
  }
}
