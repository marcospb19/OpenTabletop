// The dark, soft edge round whatever lies or stands on something: the little
// light that would get in there is blocked from most sides. The lamp's shadow
// goes one way; this goes all round, and it's what keeps things from seeming to
// float. It's drawn on the board or the cloth under each, all of it at once.

import * as THREE from "three";
import type { Appearance } from "../lib/protocol";

/** How dark it is right at the edge: 1 is black. */
const DARKEST = 0.5;
/** How far out it goes, for each centimetre of height, and at most, in cm. */
const PER_CM = 0.6;
const FARTHEST = 1.8;
/** This high over what's under it, a thing no longer darkens it, in cm. */
const CLEAR = 1.6;
/** Above the cells and the marks on the cloth, under the faces of cards lying there. */
const ABOVE = 0.035;

/** The block of space something fills, in its own frame. */
export interface Footprint {
  middle: THREE.Vector3;
  half: THREE.Vector3;
  /** How round its corners are seen from above: 0 is square, 1 is a disc. */
  round: number;
}

/** What `object`, built from `look` and not yet moved, stands on. */
export function footprint(object: THREE.Object3D, look: Appearance): Footprint {
  const box = new THREE.Box3().setFromObject(object);
  const half = box.getSize(new THREE.Vector3()).multiplyScalar(0.5);
  // A model about as wide as it's deep, and not flat, is taken to have a round foot.
  const figure = look.shape === "model" && half.y > half.x * 0.6 && Math.abs(half.x - half.z) < half.x * 0.3;
  const round = look.shape === "token" || figure ? 1 : look.shape === "die" ? 0.24 : 0.05;
  return { middle: box.getCenter(new THREE.Vector3()), half, round };
}

/** One darkened patch. */
interface Patch {
  x: number;
  y: number;
  z: number;
  yaw: number;
  half: [number, number];
  round: number;
  bottom: number;
  top: number;
}

const VERTEX = /* glsl */ `
  attribute vec4 foot; // half its width and depth, the radius of its corners, how far out
  attribute float dark;
  varying vec2 at;
  varying vec4 vFoot;
  varying float vDark;
  void main() {
    at = position.xz * (foot.xy + foot.w);
    vFoot = foot;
    vDark = dark;
    gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(at.x, 0.0, at.y, 1.0);
  }`;

const FRAGMENT = /* glsl */ `
  varying vec2 at;
  varying vec4 vFoot;
  varying float vDark;
  void main() {
    // How far from the edge, outside it or inside: under a frame, one sees in.
    vec2 q = abs(at) - vFoot.xy + vFoot.z;
    float far = abs(length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - vFoot.z);
    float near = clamp(1.0 - far / vFoot.w, 0.0, 1.0);
    gl_FragColor = vec4(0.0, 0.0, 0.0, vDark * near * near);
  }`;

export class Contacts {
  readonly group = new THREE.Group();
  readonly #material = new THREE.ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    transparent: true,
    depthWrite: false,
  });
  /** One flat square for each patch, as many as there's been need for. */
  #mesh: THREE.InstancedMesh | null = null;
  /** By where they are, so that a pile darkens what's under it once. */
  readonly #patches = new Map<string, Patch>();

  readonly #axis = new THREE.Vector3();
  readonly #middle = new THREE.Vector3();

  /** Something is where `root` is; `floor` tells how high the table is at a point. */
  add(root: THREE.Object3D, { middle, half, round }: Footprint, floor: (x: number, z: number) => number) {
    // Which of its sides is down, if it lies on one: what leans or tumbles has no footprint.
    let height = 0;
    let level = false;
    let yaw = 0;
    const flat: number[] = [];
    for (const [i, extent] of half.toArray().entries()) {
      this.#axis.setFromMatrixColumn(root.matrix.compose(root.position, root.quaternion, root.scale), i);
      if (Math.abs(this.#axis.y) > 0.98) {
        height = extent;
        level = true;
        continue;
      }
      if (!flat.length) yaw = Math.atan2(-this.#axis.z, this.#axis.x);
      flat.push(extent);
    }
    if (!level) return;
    const { x, y, z } = this.#middle.copy(middle).applyMatrix4(root.matrix);
    const [bottom, top] = [y - height, y + height];
    // A board is what the floor's height is measured on, so it lies lower than that.
    const ground = Math.min(floor(x, z), bottom);
    if (bottom - ground > CLEAR) {
      // Not near anything, unless it's high up in a pile.
      const under = this.#patches.get(spot(x, z));
      if (under && under.top > bottom - 0.2) under.top = Math.max(under.top, top);
      return;
    }
    const known = this.#patches.get(spot(x, z));
    if (known && known.bottom <= bottom) known.top = Math.max(known.top, top);
    else this.#patches.set(spot(x, z), { x, y: ground, z, yaw, half: [flat[0]!, flat[1]!], round, bottom, top: Math.max(top, known?.top ?? top) });
  }

  /** Draws the patches of all that was added since the last time. */
  draw() {
    const count = this.#patches.size;
    if (!this.#mesh || this.#mesh.instanceMatrix.count < count) this.#grow(Math.max(16, count * 2));
    const mesh = this.#mesh!;
    const foot = mesh.geometry.getAttribute("foot") as THREE.InstancedBufferAttribute;
    const dark = mesh.geometry.getAttribute("dark") as THREE.InstancedBufferAttribute;
    let i = 0;
    for (const { x, y, z, yaw, half, round, bottom, top } of this.#patches.values()) {
      const lifted = Math.min(1, (bottom - y) / CLEAR);
      const out = Math.min(FARTHEST, 0.15 + (top - bottom) * PER_CM) * (1 + lifted);
      foot.setXYZW(i, half[0], half[1], Math.min(...half) * round, out);
      dark.setX(i, DARKEST * (1 - lifted) ** 2);
      mesh.setMatrixAt(i, PLACE.makeRotationY(yaw).setPosition(x, y + ABOVE, z));
      i++;
    }
    mesh.count = count;
    for (const attribute of [foot, dark, mesh.instanceMatrix]) attribute.needsUpdate = true;
    this.#patches.clear();
  }

  #grow(size: number) {
    this.#drop();
    const square = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
    square.setAttribute("foot", new THREE.InstancedBufferAttribute(new Float32Array(size * 4), 4));
    square.setAttribute("dark", new THREE.InstancedBufferAttribute(new Float32Array(size), 1));
    const mesh = new THREE.InstancedMesh(square, this.#material, size);
    mesh.frustumCulled = false;
    // After the cards, which are see-through at their corners: it lies on those under a thing, too.
    mesh.renderOrder = 1;
    this.#mesh = mesh;
    this.group.add(mesh);
  }

  #drop() {
    this.#mesh?.geometry.dispose();
    this.#mesh?.dispose();
    this.#mesh?.removeFromParent();
  }

  dispose() {
    this.#drop();
    this.#material.dispose();
  }
}

const PLACE = new THREE.Matrix4();

/** A pile's things lie on the same one, as near as makes no difference. */
const spot = (x: number, z: number) => `${Math.round(x * 4)} ${Math.round(z * 4)}`;
