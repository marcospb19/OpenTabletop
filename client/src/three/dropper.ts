// The player's next disc (or whatever falls into an upright grid), at hand on
// their turn: pointing at a column hangs it over the column and shows its
// shadow in the cell it would land in, and letting go there drops it. This
// keeps track of what's at hand and which column it's over; the scene says
// where the pointer is, holds the disc there, and sends the move.

import * as THREE from "three";
import { type Next, landing } from "../lib/drop";
import type { Location } from "../lib/protocol";

/** A faint copy of a material, lit the same everywhere: it shows in a grid's own shade. */
function faint(material: THREE.Material): THREE.Material {
  const { color, map } = material as THREE.MeshStandardMaterial;
  return new THREE.MeshBasicMaterial({ color, map, transparent: true, opacity: 0.55, depthWrite: false });
}

export class Dropper {
  readonly #hints: (alias: string) => Promise<Location[]>;
  /** What's at hand, and where it may land: null until the server says it may. */
  #ready: (Next & { hints: readonly Location[] }) | null = null;
  /** Counts the times something was offered, so only the latest answer counts. */
  #offers = 0;
  /** The cell it would land in, while it's over a column. */
  #over: Location | null = null;
  #shadow: THREE.Object3D | null = null;
  /** The pointer that's down on the grid, about to let it fall. */
  pointer: number | null = null;

  constructor(hints: (alias: string) => Promise<Location[]>) {
    this.#hints = hints;
  }

  get ready(): Next | null {
    return this.#ready;
  }

  get over(): Location | null {
    return this.#over;
  }

  /**
   * What the player has next, or null for nothing. It's at hand once the server
   * says it may go somewhere, which it says only on their turn; `then` is called
   * when that's known.
   */
  offer(next: Next | null, then: () => void) {
    const offer = ++this.#offers;
    if (!next) {
      this.#ready = null;
      return then();
    }
    // Until the answer comes, what was at hand stays so, unless it's gone.
    if (this.#ready?.alias !== next.alias) {
      this.#ready = null;
      then();
    }
    void this.#hints(next.alias).then((hints) => {
      if (offer !== this.#offers) return;
      this.#ready = hints.length ? { ...next, hints } : null;
      then();
    });
  }

  /** The pointer is over this cell of the grid (null: off it). Where that lands, if anywhere. */
  point(at: Location | null): Location | null {
    this.#over = at && this.#ready ? landing(this.#ready.hints, at) : null;
    return this.#over;
  }

  /** Lets it go: it isn't at hand any more. What falls and where, if it was over a column. */
  release(): { alias: string; to: Location } | null {
    const [ready, to] = [this.#ready, this.#over];
    if (!ready || !to) return null;
    this.#ready = null;
    this.#over = null;
    // A late answer mustn't put it back at hand.
    this.#offers++;
    return { alias: ready.alias, to };
  }

  /** Shows the shadow at a place in `scene`, made by `make` unless it's there already. */
  shade(scene: THREE.Scene, spot: { position: THREE.Vector3; quaternion: THREE.Quaternion }, make: () => THREE.Object3D) {
    if (!this.#shadow) {
      this.#shadow = make();
      this.#shadow.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        o.material = Array.isArray(o.material) ? o.material.map(faint) : faint(o.material);
        o.castShadow = false;
      });
      scene.add(this.#shadow);
    }
    this.#shadow.position.copy(spot.position);
    this.#shadow.quaternion.copy(spot.quaternion);
  }

  /** Takes the shadow away. */
  unshade() {
    this.#shadow?.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      for (const m of [o.material].flat()) (m as THREE.Material).dispose();
    });
    this.#shadow?.removeFromParent();
    this.#shadow = null;
  }
}
