// What a press on the table means, apart from where it is: whether it's a
// tap, a drag or the second half of a double tap, and which pointer counts.
// The scene finds what's under the pointer and asks; this keeps track.
// Positions are in CSS pixels, times in ms.

/** One pointer event, as far as gestures care. */
export interface PointerInput {
  /** Which pointer: the mouse, or one finger. */
  id: number;
  touch: boolean;
  x: number;
  y: number;
  /** When, in ms. */
  at: number;
}

/** How far around a tap to look for something, in CSS pixels: fingers are wide. */
export const FINGER = 14;
/** Two taps this close together are a double tap. */
export const DOUBLE_TAP_MS = 350;
/** A double click this soon after a finger left is the browser echoing a double tap. */
const ECHO_MS = 1000;
/** How far a press moves before it's a drag: a finger wobbles more than a mouse. */
const STILL_MOUSE = 5;
const STILL_TOUCH = 10;
/** How near where it was picked up something let go counts as put back. */
const BACK = 12;
/** How far Q and E turn what's held, in degrees. */
export const TURN_STEP = 15;

/** Where to look for something under a pointer: right under it, then around a finger. */
export const around = (touch: boolean): readonly (readonly [number, number])[] =>
  touch
    ? [
        [0, 0],
        [0, -FINGER],
        [0, FINGER],
        [-FINGER, 0],
        [FINGER, 0],
      ]
    : [[0, 0]];

/** What letting go meant. */
export type Release =
  /** Chooses it: the markers show where it may go. */
  | { kind: "tap"; alias: string }
  /** Flips or throws it, as a double click does. */
  | { kind: "double"; alias: string }
  /** Puts it down where the pointer is: `back` if that's about where it was picked up. */
  | { kind: "drop"; alias: string; back: boolean };

interface Press {
  alias: string;
  id: number;
  touch: boolean;
  x: number;
  y: number;
  dragging: boolean;
}

/** Whether a press that went from one point to the other has moved far enough to be a drag. */
export const dragged = (from: PointerInput, to: PointerInput) =>
  Math.hypot(to.x - from.x, to.y - from.y) >= (from.touch ? STILL_TOUCH : STILL_MOUSE);

export class Gestures {
  #press: Press | null = null;
  /** The last tap on something, for double taps. */
  #lastTap: { alias: string; at: number } | null = null;
  /** When a finger last left the table. */
  #touchedAt = -Infinity;

  /** What's pressed on, if anything. */
  get pressed(): string | null {
    return this.#press?.alias ?? null;
  }

  /** Whether what's pressed on is being carried. */
  get dragging(): boolean {
    return !!this.#press?.dragging;
  }

  /**
   * Whether a pointer going down may press: the left button or the first
   * finger, with nothing pressed already. A second finger is for the camera.
   */
  canPress(button: number, primary: boolean): boolean {
    return button === 0 && primary && !this.#press;
  }

  /** A pointer went down on something that can be picked up. */
  press(alias: string, p: PointerInput) {
    this.#press = { alias, id: p.id, touch: p.touch, x: p.x, y: p.y, dragging: false };
  }

  /**
   * A pointer moved: "hover" for a mouse with nothing pressed, "drag" while
   * the press is a drag (once it has moved far enough), else nothing.
   */
  move(p: PointerInput): "hover" | "drag" | null {
    const press = this.#press;
    if (!press) return p.touch ? null : "hover";
    if (press.id !== p.id) return null;
    const still = press.touch ? STILL_TOUCH : STILL_MOUSE;
    if (!press.dragging && Math.hypot(p.x - press.x, p.y - press.y) < still) return null;
    press.dragging = true;
    return "drag";
  }

  /** A pointer came up: what that meant, if it was the one pressing. */
  release(p: PointerInput): Release | null {
    const press = this.#press;
    if (!press || press.id !== p.id) return null;
    this.#press = null;
    if (press.touch) this.#touchedAt = p.at;
    if (press.dragging) return { kind: "drop", alias: press.alias, back: Math.hypot(p.x - press.x, p.y - press.y) < BACK };
    if (press.touch) {
      const last = this.#lastTap;
      if (last?.alias === press.alias && p.at - last.at < DOUBLE_TAP_MS) {
        this.#lastTap = null;
        return { kind: "double", alias: press.alias };
      }
      this.#lastTap = { alias: press.alias, at: p.at };
    }
    return { kind: "tap", alias: press.alias };
  }

  /** The browser took the pointer away: what was pressed on, to put back. */
  cancel(id: number): string | null {
    const press = this.#press;
    if (!press || press.id !== id) return null;
    this.#press = null;
    return press.alias;
  }

  /** Whether a double click is the player's, not one a browser sends after a double tap. */
  doubleClick(at: number): boolean {
    return at - this.#touchedAt >= ECHO_MS;
  }
}

/** Q and E turn what's carried a step either way; other keys, null. */
export function turned(turn: number, key: string, by = TURN_STEP): number | null {
  const k = key.toLowerCase();
  if (k !== "q" && k !== "e") return null;
  const step = k === "e" ? by : -by;
  return (((turn + step) % 360) + 360) % 360;
}
