// When to draw. A table where nothing moves looks the same in every frame, so
// it's drawn only once something may have changed, and until all of it lies
// still again: a phone showing a table that waits for a move has nothing to do.

/** The longest one step may be, in seconds: after a hitch, things go on from where they were. */
const LONGEST = 0.1;

export class Frames {
  readonly #draw: (dt: number) => boolean;
  /** The next frame asked for; 0 while asleep. */
  #next = 0;
  #last = 0;
  #stopped = false;
  /** How many have been drawn. */
  drawn = 0;

  /** `draw` moves everything on by `dt` seconds and draws it; true if some of it is still on its way. */
  constructor(draw: (dt: number) => boolean) {
    this.#draw = draw;
  }

  /** Something may look different now: draws at the next chance. Costs nothing if that's coming anyway. */
  wake = () => {
    if (this.#next || this.#stopped) return;
    // Time asleep doesn't count, or whatever sets off now would start with a jump.
    this.#last = performance.now();
    this.#next = requestAnimationFrame(this.#tick);
  };

  /** Draws no more, whatever still asks for it. */
  stop() {
    this.#stopped = true;
    cancelAnimationFrame(this.#next);
    this.#next = 0;
  }

  #tick = () => {
    // Asked for before drawing, so one that fails isn't the last.
    this.#next = requestAnimationFrame(this.#tick);
    const now = performance.now();
    const dt = Math.min((now - this.#last) / 1000, LONGEST);
    this.#last = now;
    this.drawn++;
    if (this.#draw(dt)) return;
    cancelAnimationFrame(this.#next);
    this.#next = 0;
  };
}
