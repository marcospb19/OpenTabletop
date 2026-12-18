// The home screen's table: a round one, turning slowly, with a game of chess
// under way, a hand of cards, dice and a stack of draughts on it. Drawn as the
// room draws things, with the packs' own art where the server has it.

import * as THREE from "three";
import type { Appearance, PackInfo } from "../lib/protocol";
import { Assets } from "./assets";
import { felt } from "./paint";
import { build, type Art } from "./things";

const NO_ART: Art = { image: () => null, card: () => null, back: () => null, model: () => null };

/** One thing on the table: its look, where it lies, and how it's turned. */
type Thing = {
  pack: string;
  look: Appearance;
  proto?: string | null;
  state?: string | null;
  value?: number | null;
  at: [number, number, number];
  yaw?: number;
  tilt?: [number, number];
};

const RADIUS = 46;
const BOARD_TOP = 1.5;

/** A game of chess in its middle game, square by square. */
const CHESS: [string, string][] = [
  ["white-king", "g1"],
  ["white-rook", "f1"],
  ["white-queen", "d2"],
  ["white-bishop", "c4"],
  ["white-knight", "f3"],
  ["white-pawn", "e4"],
  ["white-pawn", "d3"],
  ["white-pawn", "f2"],
  ["white-pawn", "g2"],
  ["white-pawn", "h3"],
  ["black-king", "g8"],
  ["black-rook", "e8"],
  ["black-queen", "e7"],
  ["black-knight", "c6"],
  ["black-bishop", "b4"],
  ["black-pawn", "e5"],
  ["black-pawn", "f7"],
  ["black-pawn", "g7"],
  ["black-pawn", "h6"],
  ["black-pawn", "d6"],
];

function square(name: string): [number, number] {
  const file = name.charCodeAt(0) - 97;
  const rank = Number(name[1]) - 1;
  return [-17.5 + file * 5, 17.5 - rank * 5];
}

function things(): Thing[] {
  const list: Thing[] = [];
  const CARD: [number, number] = [6.3, 8.8];

  // Chess, toward the back.
  list.push({
    pack: "org.tabletop.chess",
    look: { shape: "board", size: [44, 44], thickness: 1.5, image: "board" },
    at: [-9, 0, -10],
  });
  for (const [model, at] of CHESS) {
    const [x, z] = square(at);
    list.push({ pack: "org.tabletop.chess", look: { shape: "model", model }, at: [x - 9, BOARD_TOP + 2.5, z - 10] });
  }

  // A hand of cards, fanned, at the front right.
  const hand = ["KS", "QH", "JD", "10C", "AH"];
  const index: Record<string, number> = { KS: 12, QH: 24, JD: 36, "10C": 48, AH: 13 };
  hand.forEach((proto, i) => {
    const angle = (i - 2) * 0.22;
    list.push({
      pack: "org.tabletop.goofspiel",
      look: { shape: "card", size: CARD, sheet: "faces", index: index[proto]! },
      proto,
      at: [24 + Math.sin(angle) * 9, 0.05 + i * 0.05, 22 - Math.cos(angle) * 9 + 6],
      yaw: -angle - 0.35,
    });
  });
  // The deck they came from, face down.
  for (let i = 0; i < 9; i++) {
    list.push({
      pack: "org.tabletop.goofspiel",
      look: { shape: "card", size: CARD, sheet: "faces", index: 0 },
      proto: null,
      at: [27 + i * 0.03, 0.03 + i * 0.05, -2 - i * 0.02],
      yaw: 0.25 + i * 0.012,
    });
  }

  // Dice, just thrown.
  const dice: [number, number, number, number][] = [
    [8, 26, 6, 0.4],
    [12, 21.5, 6, -0.3],
    [15.5, 27, 5, 0.9],
  ];
  for (const [x, z, value, yaw] of dice) {
    list.push({
      pack: "org.tabletop.five-dice",
      look: { shape: "die", sides: 6, size: 2.8, color: "#fbf6ea" },
      value,
      at: [x, 1.4, z],
      yaw,
    });
  }
  list.push({
    pack: "org.tabletop.five-dice",
    look: { shape: "die", sides: 6, size: 2.8, color: "#c8373b" },
    value: 4,
    at: [4, 1.4, 20],
    yaw: 0.2,
  });

  // Draughts: a stack of each, at the front left.
  for (let i = 0; i < 5; i++) {
    list.push({
      pack: "org.tabletop.checkers",
      look: { shape: "token", diameter: 4, height: 0.8, color: "#c8373b" },
      at: [-24 + (i % 2) * 0.15, 0.4 + i * 0.8, 24],
    });
  }
  for (let i = 0; i < 3; i++) {
    list.push({
      pack: "org.tabletop.checkers",
      look: { shape: "token", diameter: 4, height: 0.8, color: "#222" },
      at: [-19.5, 0.4 + i * 0.8, 27.5],
    });
  }
  list.push({
    pack: "org.tabletop.checkers",
    look: { shape: "token", diameter: 4, height: 0.8, color: "#222" },
    state: "king",
    at: [-15, 0.4, 23],
  });
  return list;
}

export class HeroTable {
  readonly #renderer: THREE.WebGLRenderer;
  readonly #scene = new THREE.Scene();
  // The table is at least 1.2 m away: a near plane close to it keeps the depth
  // buffer fine enough for cards lying on each other.
  readonly #camera = new THREE.PerspectiveCamera(30, 1, 40, 2000);
  readonly #turntable = new THREE.Group();
  readonly #contents = new THREE.Group();
  readonly #art = new Map<string, Assets>();
  readonly #resize: ResizeObserver;
  readonly #container: HTMLElement;
  #frame = 0;
  #last = performance.now();
  #angle = -0.35;
  #lean = new THREE.Vector2();
  #wantLean = new THREE.Vector2();
  #dirty = true;

  constructor(container: HTMLElement, packs: PackInfo[]) {
    this.#container = container;
    this.#renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.#renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.#renderer.shadowMap.enabled = true;
    this.#renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.#renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.#renderer.toneMappingExposure = 1.05;
    const canvas = this.#renderer.domElement;
    canvas.style.display = "block";
    canvas.style.width = "100%";
    canvas.style.height = "100%";
    container.append(canvas);

    for (const pack of packs) {
      this.#art.set(pack.id, new Assets({ assets: pack.assets }, pack.assetUrls, () => (this.#dirty = true)));
    }

    this.#light();
    this.#table();
    this.#turntable.add(this.#contents);
    this.#scene.add(this.#turntable);

    this.#resize = new ResizeObserver(() => this.#fit());
    this.#resize.observe(container);
    this.#fit();
    window.addEventListener("pointermove", this.#point);
    this.#frame = requestAnimationFrame(this.#tick);
  }

  dispose() {
    cancelAnimationFrame(this.#frame);
    this.#resize.disconnect();
    window.removeEventListener("pointermove", this.#point);
    for (const art of this.#art.values()) art.dispose();
    this.#scene.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose();
        for (const m of [o.material].flat()) m.dispose();
      }
    });
    this.#renderer.dispose();
    this.#renderer.domElement.remove();
  }

  #point = (e: PointerEvent) => {
    this.#wantLean.set((e.clientX / innerWidth) * 2 - 1, (e.clientY / innerHeight) * 2 - 1);
  };

  #fit() {
    const { clientWidth: w, clientHeight: h } = this.#container;
    if (!w || !h) return;
    this.#renderer.setSize(w, h, false);
    this.#camera.aspect = w / h;
    // Far enough back that the whole table fits, whatever the shape.
    const fit = Math.max(1, 1.25 / this.#camera.aspect);
    this.#camera.position.set(0, 100 * fit, 134 * fit);
    this.#camera.lookAt(0, -4, 0);
    this.#camera.updateProjectionMatrix();
  }

  #light() {
    this.#scene.add(new THREE.HemisphereLight("#fff6e6", "#1d3a2c", 1.15));
    const sun = new THREE.DirectionalLight("#fff1dc", 2.4);
    sun.position.set(-40, 110, 50);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -60, right: 60, top: 60, bottom: -60, near: 10, far: 300 });
    sun.shadow.bias = -0.0004;
    // Thin things lying on each other speckle with their own shadow as they turn without it.
    sun.shadow.normalBias = 0.03;
    sun.shadow.radius = 4;
    this.#scene.add(sun);
    const rim = new THREE.DirectionalLight("#ffd9a0", 0.6);
    rim.position.set(60, 30, -80);
    this.#scene.add(rim);
  }

  #table() {
    const cloth = felt().clone();
    cloth.needsUpdate = true;
    cloth.repeat.set(4, 4);
    const top = new THREE.Mesh(
      new THREE.CylinderGeometry(RADIUS, RADIUS, 1, 96),
      new THREE.MeshStandardMaterial({ map: cloth, roughness: 0.95, color: "#c4f2d6" }),
    );
    top.position.y = -0.5;
    top.receiveShadow = true;
    const wood = new THREE.MeshStandardMaterial({ color: "#6b4426", roughness: 0.45, metalness: 0.05 });
    const rim = new THREE.Mesh(new THREE.TorusGeometry(RADIUS + 1.2, 1.8, 24, 128), wood);
    rim.rotation.x = Math.PI / 2;
    rim.position.y = -0.3;
    rim.castShadow = true;
    rim.receiveShadow = true;
    const apron = new THREE.Mesh(new THREE.CylinderGeometry(RADIUS + 1.5, RADIUS - 2, 6, 96), wood);
    apron.position.y = -4.2;
    this.#turntable.add(top, rim, apron);
  }

  #fill() {
    // What's drawn shares its meshes with the art's: only taken off, not thrown away.
    this.#contents.clear();
    for (const thing of things()) {
      const art = this.#art.get(thing.pack) ?? NO_ART;
      const object = build(thing.look, thing.proto ?? null, thing.state ?? null, thing.value ?? null, art);
      object.position.set(...thing.at);
      object.rotation.y = thing.yaw ?? 0;
      this.#contents.add(object);
    }
  }

  #tick = (now: number) => {
    this.#frame = requestAnimationFrame(this.#tick);
    const dt = Math.min(0.05, (now - this.#last) / 1000);
    this.#last = now;
    if (this.#dirty) {
      this.#dirty = false;
      this.#fill();
    }
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!still) this.#angle += dt * 0.06;
    this.#lean.lerp(this.#wantLean, Math.min(1, dt * 3));
    this.#turntable.rotation.y = this.#angle + this.#lean.x * 0.12;
    this.#turntable.rotation.x = this.#lean.y * 0.04;
    this.#renderer.render(this.#scene, this.#camera);
  };
}
