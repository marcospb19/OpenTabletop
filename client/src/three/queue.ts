// Squares of table top drawn one at a time, away from the page when they can be
// (in a worker), and kept: first the one the player waits for, then one they may
// pick next. Asked for more meanwhile, only the latest of each waits; those it
// replaces are dropped, not drawn. What's being drawn is never stopped, only kept.

/** Draws one square away from the page. If it fails once, it isn't asked again. */
export type Away<T> = (key: string) => Promise<T>;

interface Job<T> {
  key: string;
  /** The square, or null if it was dropped. */
  done: Promise<T | null>;
  settle(square: T | null): void;
}

function job<T>(key: string): Job<T> {
  let settle!: (square: T | null) => void;
  const done = new Promise<T | null>((resolve) => (settle = resolve));
  return { key, done, settle };
}

export class Queue<T> {
  readonly #here: (key: string) => T;
  readonly #makeAway: () => Away<T>;
  readonly #soon: () => Promise<void>;
  readonly #drawn = new Map<string, T>();
  /** Being drawn, and whether it's still the player's latest choice. */
  #drawing: (Job<T> & { wanted: boolean }) | null = null;
  /** The player's latest choice, waiting its turn. */
  #wanted: Job<T> | null = null;
  /** What the player may pick next: drawn only when nothing they chose is. */
  #ahead: string | null = null;
  /** Made when first needed, and null once it fails: it's never made again. */
  #away: Away<T> | null | undefined = undefined;
  readonly #heard = new Set<(key: string | null) => void>();

  /**
   * `here` draws on the page; `away` makes what draws elsewhere, and may throw; `soon`
   * waits until the page has shown a choice, before it stops to draw it here.
   */
  constructor(here: (key: string) => T, away: () => Away<T>, soon: () => Promise<void>) {
    this.#here = here;
    this.#makeAway = away;
    this.#soon = soon;
  }

  /** A square drawn already, if it is. */
  drawn(key: string): T | undefined {
    return this.#drawn.get(key);
  }

  /** A square drawn here and now, unless it already is: for when there's no waiting. */
  now(key: string): T {
    let square = this.#drawn.get(key);
    if (square === undefined) this.#drawn.set(key, (square = this.#here(key)));
    return square;
  }

  /**
   * The player chose this square, and not whatever they chose before. Null if it's drawn
   * already; else the square once it is, or null if they choose another before it's begun.
   */
  want(key: string): Promise<T | null> | null {
    if (this.#wanted?.key === key) return this.#wanted.done;
    this.#wanted?.settle(null);
    this.#wanted = null;
    if (this.#ahead === key) this.#ahead = null;
    const drawn = this.#drawn.has(key);
    if (this.#drawing) this.#drawing.wanted = this.#drawing.key === key && !drawn;
    let done: Promise<T | null> | null = null;
    if (!drawn && this.#drawing?.key === key) done = this.#drawing.done;
    else if (!drawn) {
      this.#wanted = job(key);
      done = this.#wanted.done;
      this.#next();
    }
    this.#tell();
    return done;
  }

  /** The player may pick this square next: it's drawn when nothing they chose is. Null: nothing is. */
  ahead(key: string | null) {
    const needed = key !== null && !this.#drawn.has(key) && this.#drawing?.key !== key && this.#wanted?.key !== key;
    this.#ahead = needed ? key : null;
    this.#next();
  }

  /** The square the player chose last, if it's being drawn or waits to be. */
  wanted(): string | null {
    return this.#wanted?.key ?? (this.#drawing?.wanted ? this.#drawing.key : null);
  }

  /** Has `heard` told which square the player waits for, now and whenever that may change. Returns how to stop. */
  listen(heard: (key: string | null) => void): () => void {
    this.#heard.add(heard);
    heard(this.wanted());
    return () => this.#heard.delete(heard);
  }

  #tell() {
    const key = this.wanted();
    for (const heard of this.#heard) heard(key);
  }

  /** Starts on what's next, unless something is being drawn. */
  #next() {
    if (this.#drawing) return;
    const wanted = this.#wanted;
    // Ahead of time only away from the page: here, it'd stop it for what may never be picked.
    const next = wanted ?? (this.#ahead !== null && this.#away !== null ? job<T>(this.#ahead) : null);
    if (!next) return;
    if (wanted) this.#wanted = null;
    else this.#ahead = null;
    const drawing = (this.#drawing = { ...next, wanted: !!wanted });
    void this.#draw(drawing).then((square) => {
      // One drawn here meanwhile stays: a table may be covered with it already.
      if (square !== null) this.#drawn.set(drawing.key, (square = this.#drawn.get(drawing.key) ?? square));
      this.#drawing = null;
      drawing.settle(square);
      this.#next();
      this.#tell();
    });
  }

  /** The square, drawn away if it can be, else here; null if it was dropped meanwhile. */
  async #draw(drawing: { key: string; wanted: boolean }): Promise<T | null> {
    if (this.#away === undefined) {
      try {
        this.#away = this.#makeAway();
      } catch {
        this.#away = null;
      }
    }
    if (this.#away) {
      try {
        return await this.#away(drawing.key);
      } catch {
        this.#away = null;
      }
    }
    // Here, only the player's latest choice, and once the page shows it chosen.
    if (!drawing.wanted) return null;
    await this.#soon();
    if (!drawing.wanted) return null;
    try {
      return this.#here(drawing.key);
    } catch (why) {
      console.error(why);
      return null;
    }
  }
}
