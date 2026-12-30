// The table's light: a lamp hanging over it, off to a side, and a fainter one
// behind whoever is looking. The rest comes from the room (`surroundings`).

import * as THREE from "three";
import { type Layout, turn } from "../lib/layout";

/**
 * How much of the room's own light the table gets. The less it is, the more the
 * lamp's pool shows, and the darker shadows are.
 */
const ROOM = 0.55;

/** How wide the soft edge of a shadow is, in cm. Much wider than the shadow map's own pixels, it turns grainy. */
const SOFT = 0.28;
const GRAINY = 4;

/** Where the lamp hangs, in parts of the table's reach: to the right, up, and toward the viewer. */
const LAMP = { right: -1.15, up: 1.25, back: 0.7 };
/** How far from under it its pool goes, over how high it hangs. */
const POOL = 0.8;

export class Lamps {
  /**
   * The lamp. It lights a pool in the middle of the table that fades toward the
   * edges, and it alone casts shadows. It hangs far to the left of whoever is
   * looking: things have a bright and a dark side, and their shadows lie beside them,
   * where one sees them. And low, and well on this side of the table: higher or further
   * off, it mirrors in the tops of black pieces near the viewer, which then look grey.
   */
  readonly #lamp = new THREE.SpotLight("#ffefdb", 2.8);
  /**
   * Over the viewer's right shoulder, and low: it's for the cards they hold up, which
   * the lamp only grazes. What lies flat gets little of it.
   */
  readonly #shoulder = new THREE.DirectionalLight("#fff0dd", 1.7);
  readonly #reach: number;

  constructor(scene: THREE.Scene, layout: Layout) {
    this.#reach = layout.reach + layout.card[1] / 2 + 18;
    const lamp = this.#lamp;
    const r = this.#reach;
    // As bright near it as far from it, or a small table would be lit unlike a large one.
    lamp.decay = 0;
    lamp.angle = Math.atan(POOL);
    lamp.penumbra = 1;
    lamp.castShadow = true;
    lamp.shadow.mapSize.set(2048, 2048);
    // The pool reaches past the table; nothing there casts a shadow.
    lamp.shadow.focus = 0.95;
    lamp.shadow.camera.near = r * 0.3;
    lamp.shadow.camera.far = r * 4;
    const away = Math.hypot(LAMP.right, LAMP.up, LAMP.back) * r;
    const pixel = (2 * away * Math.tan(lamp.angle * lamp.shadow.focus)) / lamp.shadow.mapSize.x;
    lamp.shadow.radius = Math.min(SOFT / pixel, GRAINY);
    lamp.shadow.bias = -0.0004;
    lamp.shadow.normalBias = 0.04;
    scene.add(lamp, this.#shoulder);
    scene.environmentIntensity = ROOM;
  }

  /** Hangs them for the seat at `side`. Everyone's own table is drawn for them alone, so each has them so. */
  shineFor(side: number) {
    const r = this.#reach;
    const put = (light: THREE.Light, right: number, up: number, back: number) => {
      const [x, z] = turn([r * right, r * back], side);
      light.position.set(x, r * up, z);
    };
    put(this.#lamp, LAMP.right, LAMP.up, LAMP.back);
    put(this.#shoulder, 0.4, 0.3, 0.7);
  }

  /** Where the light on the viewer's own cards comes from. */
  get behind(): THREE.Vector3 {
    return this.#shoulder.position;
  }

  dispose() {
    for (const light of [this.#lamp, this.#shoulder]) {
      light.removeFromParent();
      light.dispose();
    }
  }
}
