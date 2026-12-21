// Dice in the air. The server throws them and sends each one's path, a pose
// per frame; this plays the paths back on this page's clock, picking each die
// up from where it was drawn rather than jumping it to the path's start.

import * as THREE from "three";
import type { Pose, Rolling } from "../lib/protocol";

/** How long a die takes to get from where it lay into its throw, in ms. */
const PICK_UP = 150;

/** A die on its way, as the server threw it. */
interface Flight {
  /** When it was thrown, on the room's clock: which throw this is. */
  start: number;
  path: Pose[];
  frameMs: number;
  /** When the path began, on this page's clock. */
  startedAt: number;
  /** Where the die was drawn when the throw came in: it's picked up from there. */
  from: { position: THREE.Vector3; quaternion: THREE.Quaternion } | null;
}

export class Flights {
  /** By die alias. */
  readonly #flights = new Map<string, Flight>();

  /**
   * Takes the throws the server says are under way, `now` being the room's
   * clock when it said so. A throw already being played goes on; dice no
   * longer rolling stop.
   */
  update(rolling: readonly Rolling[], now: number) {
    const still = new Set<string>();
    for (const throw_ of rolling) {
      throw_.dice.forEach((alias, i) => {
        still.add(alias);
        const path = throw_.paths[i];
        if (!path?.length || this.#flights.get(alias)?.start === throw_.start) return;
        this.#flights.set(alias, {
          start: throw_.start,
          path,
          frameMs: throw_.frameMs,
          startedAt: performance.now() - Math.max(0, now - throw_.start),
          from: null,
        });
      });
    }
    for (const alias of this.#flights.keys()) {
      if (!still.has(alias)) this.#flights.delete(alias);
    }
  }

  /** Puts a die where its path has it now, between two frames; false if it has none. */
  follow(alias: string, root: THREE.Object3D): boolean {
    const flight = this.#flights.get(alias);
    if (!flight) return false;
    const elapsed = performance.now() - flight.startedAt;
    flight.from ??= { position: root.position.clone(), quaternion: root.quaternion.clone() };
    const last = flight.path.length - 1;
    const at = Math.min(Math.max(elapsed / flight.frameMs, 0), last);
    const i = Math.min(Math.floor(at), Math.max(last - 1, 0));
    const a = flight.path[i]!;
    const b = flight.path[Math.min(i + 1, last)]!;
    const t = Math.min(at - i, 1);
    root.position.set(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t);
    root.quaternion.slerpQuaternions(new THREE.Quaternion(a[3], a[4], a[5], a[6]), new THREE.Quaternion(b[3], b[4], b[5], b[6]), t);
    // Picked up from where it lay, not teleported.
    const pick = Math.min(elapsed / PICK_UP, 1);
    if (pick < 1) {
      const ease = pick * pick * (3 - 2 * pick);
      root.position.lerpVectors(flight.from.position, root.position, ease);
      root.quaternion.slerpQuaternions(flight.from.quaternion, root.quaternion.clone(), ease);
    }
    return true;
  }
}
