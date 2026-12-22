// Things on their way down a column of an upright grid: from wherever they were
// to the column's mouth, then down it. How they fall is `lib/drop`; the server
// has already said where they land.

import * as THREE from "three";
import { fallHeight, fallTime } from "../lib/drop";

/** How long the way to the mouth takes, in ms: longer from farther, within reason. */
const MS_PER_CM = 11;
const LONGEST = 450;

interface Fall {
  startedAt: number;
  /** Where it was drawn when it set off. */
  from: { position: THREE.Vector3; quaternion: THREE.Quaternion };
  mouth: THREE.Vector3;
  /** How long it takes to get to the mouth, in ms. */
  toMouth: number;
  /** Where it lands, and how it's turned there. */
  end: { position: THREE.Vector3; quaternion: THREE.Quaternion };
}

export class Falls {
  /** By alias. */
  readonly #falls = new Map<string, Fall>();

  /** Sends something, drawn at `root` now, through `mouth` down to `end`. */
  start(alias: string, root: THREE.Object3D, mouth: THREE.Vector3, end: Fall["end"]) {
    const from = { position: root.position.clone(), quaternion: root.quaternion.clone() };
    const toMouth = Math.min(from.position.distanceTo(mouth) * MS_PER_CM, LONGEST);
    this.#falls.set(alias, { startedAt: performance.now(), from, mouth, toMouth, end });
  }

  /** It's somewhere else now: wherever it was falling to no longer matters. */
  stop(alias: string) {
    this.#falls.delete(alias);
  }

  /** Puts something where it is by now; false if it isn't falling. */
  follow(alias: string, root: THREE.Object3D): boolean {
    const fall = this.#falls.get(alias);
    if (!fall) return false;
    const { from, mouth, toMouth, end } = fall;
    const elapsed = performance.now() - fall.startedAt;
    if (elapsed < toMouth) {
      const k = elapsed / toMouth;
      const along = k * k * (3 - 2 * k);
      root.position.lerpVectors(from.position, mouth, along);
      // Up before across, so it comes in over the grid's edge, not through it.
      root.position.y = from.position.y + (mouth.y - from.position.y) * Math.sin((k * Math.PI) / 2);
      root.quaternion.slerpQuaternions(from.quaternion, end.quaternion, along);
      return true;
    }
    const t = (elapsed - toMouth) / 1000;
    const height = mouth.y - end.position.y;
    root.position.copy(end.position);
    root.position.y += fallHeight(t, height);
    root.quaternion.copy(end.quaternion);
    if (t >= fallTime(height)) this.#falls.delete(alias);
    return true;
  }
}
