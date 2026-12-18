// The table in 3D: the cloth, the pack's zones, and its objects where the
// server says they are. Players pick objects up with the left button (drag, or
// click then click where to), turn the camera with the right one, and zoom with
// the wheel. Rules live on the server: this only shows where things may go and
// asks.

import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import {
  Layout,
  type Spot,
  appearanceOf,
  hiddenAppearance,
  toward,
  turn,
  yawOf,
} from "../lib/layout";
import type { ClientObject, Location, Manifest, Pose, Rolling } from "../lib/protocol";
import { felt, label } from "./paint";
import { Assets } from "./assets";
import { build } from "./things";

export interface Hooks {
  /** Where an object may go. */
  hints(object: string): Promise<Location[]>;
  /** Whether the server took the move. `turn`: for a free spot, how it's turned. */
  move(object: string, to: Location, turn?: number): Promise<boolean>;
  flip(object: string): void;
  roll(dice: string[]): void;
}

interface Item {
  object: ClientObject;
  root: THREE.Group;
  /** What the mesh was built from; a change rebuilds it. */
  key: string;
  target: Spot;
  /** Where the pointer holds it, while dragged. */
  held: THREE.Vector3 | null;
}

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

/** How far Q and E turn what's held, in degrees. */
const TURN_STEP = 15;

/** How long a die takes to get from where it lay into its throw, in ms. */
const PICK_UP = 150;

const LIFT = 3;
const sameLocation = (a: Location, b: Location) => JSON.stringify(a) === JSON.stringify(b);

export class TableScene {
  readonly #layout: Layout;
  readonly #manifest: Manifest;
  readonly #hooks: Hooks;
  readonly #renderer: THREE.WebGLRenderer;
  readonly #scene = new THREE.Scene();
  readonly #camera = new THREE.PerspectiveCamera(38, 1, 1, 2000);
  readonly #controls: OrbitControls;
  readonly #items = new Map<string, Item>();
  readonly #things = new THREE.Group();
  readonly #markers = new THREE.Group();
  /** Zone names, turned to face whoever is looking. */
  readonly #labels: THREE.Object3D[] = [];
  readonly #ray = new THREE.Raycaster();
  readonly #clock = new THREE.Clock();
  readonly #resize: ResizeObserver;
  #frame = 0;
  #viewer: string | null | undefined = undefined;
  #rolling = new Set<string>();
  /** Dice with a path to follow, by alias. */
  readonly #flights = new Map<string, Flight>();
  /** Where thrown dice came to rest, by alias. */
  #poses: Record<string, Pose> = {};
  #canAct = false;
  readonly #assets: Assets;
  /** Grids' own squares and points, with the image of the board they lie on. */
  readonly #ownCells: { cells: THREE.Object3D; art: string }[] = [];
  /** What `setView` was last given. */
  #last: Parameters<TableScene["setView"]> | null = null;

  /** The object under the pointer, picked up, or chosen with a click. */
  #hover: string | null = null;
  /** How what's carried is turned, in degrees clockwise. */
  #heldTurn = 0;
  #press: { alias: string; x: number; y: number; dragging: boolean } | null = null;
  #selected: string | null = null;
  #hints: Promise<Location[]> | null = null;
  #hintsFor: string | null = null;

  /** `assets`: where the pack's art is, by asset name. */
  constructor(container: HTMLElement, manifest: Manifest, assets: Record<string, string>, hooks: Hooks) {
    this.#manifest = manifest;
    // As each piece of art comes in, what uses it is drawn again.
    this.#assets = new Assets(manifest, assets, () => {
      for (const { cells, art } of this.#ownCells) cells.visible = !this.#assets.image(art);
      if (this.#last) this.setView(...this.#last);
    });
    this.#layout = new Layout(manifest);
    this.#hooks = hooks;
    this.#renderer = new THREE.WebGLRenderer({ antialias: true });
    this.#renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.#renderer.shadowMap.enabled = true;
    this.#renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.#renderer.toneMapping = THREE.ACESFilmicToneMapping;
    container.append(this.#renderer.domElement);
    this.#renderer.domElement.style.display = "block";
    this.#renderer.domElement.style.touchAction = "none";

    this.#controls = new OrbitControls(this.#camera, this.#renderer.domElement);
    this.#controls.mouseButtons = { LEFT: null, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.ROTATE };
    this.#controls.enableDamping = true;
    this.#controls.maxPolarAngle = Math.PI * 0.45;
    this.#controls.minDistance = 20;
    this.#controls.maxDistance = 400;

    this.#scene.background = new THREE.Color("#15191d");
    this.#scene.add(this.#things, this.#markers);
    this.#light();
    this.#drawTable();
    this.#look(null);

    const canvas = this.#renderer.domElement;
    canvas.addEventListener("pointerdown", this.#down);
    canvas.addEventListener("pointermove", this.#move);
    canvas.addEventListener("pointerup", this.#up);
    canvas.addEventListener("dblclick", this.#double);
    canvas.addEventListener("contextmenu", (e) => e.preventDefault());
    window.addEventListener("keydown", this.#key);
    this.#resize = new ResizeObserver(() => this.#fit(container));
    this.#resize.observe(container);
    this.#fit(container);
    const tick = () => {
      this.#frame = requestAnimationFrame(tick);
      this.#animate(Math.min(this.#clock.getDelta(), 0.1));
    };
    tick();
  }

  dispose() {
    cancelAnimationFrame(this.#frame);
    this.#assets.dispose();
    this.#resize.disconnect();
    window.removeEventListener("keydown", this.#key);
    this.#controls.dispose();
    this.#renderer.dispose();
    this.#renderer.domElement.remove();
  }

  // ---------------------------------------------------------------- the room

  #light() {
    this.#scene.add(new THREE.HemisphereLight("#fff8ee", "#2a2f36", 1.1));
    const sun = new THREE.DirectionalLight("#fff4e0", 2.2);
    const r = this.#layout.handDistance + 15;
    sun.position.set(r * 0.4, r * 1.6, r * 0.7);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 1, far: r * 4 });
    sun.shadow.bias = -0.0005;
    this.#scene.add(sun);
  }

  /** The cloth, and every zone drawn on it. */
  /** The image of the board lying at a point, if it has one. */
  #boardImageAt(x: number, z: number): string | null {
    for (const spawn of this.#manifest.objects ?? []) {
      const look = this.#manifest.prototypes[spawn.proto]?.appearance;
      if (look?.shape !== "board" || !("free" in spawn.at)) continue;
      const [bx, , bz] = spawn.at.free;
      if (Math.abs(x - bx) <= look.size[0] / 2 && Math.abs(z - bz) <= look.size[1] / 2) return look.image;
    }
    return null;
  }

  #drawTable() {
    const layout = this.#layout;
    const size = (layout.handDistance + layout.card[1] + 6) * 2;
    const cloth = felt().clone();
    cloth.needsUpdate = true;
    cloth.repeat.set(size / 40, size / 40);
    const table = new THREE.Mesh(
      new THREE.BoxGeometry(size, 2, size),
      new THREE.MeshStandardMaterial({ map: cloth, roughness: 0.95 }),
    );
    table.position.y = -1;
    table.receiveShadow = true;
    this.#scene.add(table);
    const rim = new THREE.Mesh(
      new THREE.BoxGeometry(size + 6, 4, size + 6),
      new THREE.MeshStandardMaterial({ color: "#4a2e1b", roughness: 0.6 }),
    );
    rim.position.y = -2.2;
    this.#scene.add(rim);

    const flat = (w: number, d: number, color: THREE.ColorRepresentation, opacity = 1) => {
      const mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(w, d),
        new THREE.MeshStandardMaterial({ color, roughness: 0.8, transparent: opacity < 1, opacity }),
      );
      mesh.rotation.x = -Math.PI / 2;
      mesh.receiveShadow = true;
      return mesh;
    };
    const place = (mesh: THREE.Object3D, x: number, z: number, rotation = 0, above = 0.02) => {
      const holder = new THREE.Group();
      holder.add(mesh);
      holder.position.set(x, layout.floor(x, z) + above, z);
      holder.rotation.y = yawOf(rotation);
      this.#scene.add(holder);
      return holder;
    };
    const outline = (w: number, d: number) => {
      const shape = new THREE.Shape();
      shape.moveTo(-w / 2, -d / 2);
      shape.lineTo(w / 2, -d / 2);
      shape.lineTo(w / 2, d / 2);
      shape.lineTo(-w / 2, d / 2);
      shape.lineTo(-w / 2, -d / 2);
      const line = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(shape.getPoints()),
        new THREE.LineBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.35 }),
      );
      line.rotation.x = Math.PI / 2;
      return line;
    };
    const name = (text: string, x: number, z: number, rotation: number, width: number) => {
      const { texture, aspect } = label(text);
      const h = Math.min(1.6, width / aspect);
      const mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(h * aspect, h),
        new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false }),
      );
      mesh.rotation.x = -Math.PI / 2;
      this.#labels.push(place(mesh, x, z, rotation, 0.03));
    };

    for (const [id, zone] of Object.entries(this.#manifest.zones)) {
      switch (zone.kind) {
        case "grid": {
          const stacking = (zone.capacity ?? 1) > 1;
          // Squares and points of my own, until the board under them shows its art.
          const cells = new THREE.Group();
          this.#scene.add(cells);
          const art = this.#boardImageAt(zone.at[0], zone.at[1]);
          if (art) this.#ownCells.push({ cells, art });
          for (let col = 0; col < zone.cols; col++) {
            for (let row = 0; row < zone.rows; row++) {
              const usable = zone.mask?.[row]?.[col] !== ".";
              const [x, z] = layout.cellCentre(id, col, row);
              if (stacking) {
                if (!usable) continue;
                // A point, from the cell's inner edge outward, as on a
                // backgammon board: where its checkers stack.
                const away = row < (zone.rows - 1) / 2 ? 1 : -1;
                const length = layout.pointLength(id);
                const shape = new THREE.Shape();
                const half = zone.cell * 0.45;
                shape.moveTo(-half, 0);
                shape.lineTo(half, 0);
                shape.lineTo(0, -away * length);
                const point = new THREE.Mesh(
                  new THREE.ShapeGeometry(shape),
                  new THREE.MeshStandardMaterial({
                    color: (col + row) % 2 ? "#e9dcc0" : "#8c2f23",
                    roughness: 0.8,
                    side: THREE.DoubleSide,
                  }),
                );
                point.rotation.x = -Math.PI / 2;
                point.position.z = (-away * zone.cell) / 2;
                point.receiveShadow = true;
                cells.add(place(point, x, z, zone.rotation ?? 0));
              } else {
                const dark = (col + row) % 2 === 0;
                cells.add(place(flat(zone.cell, zone.cell, dark ? "#6f4a30" : "#e8d5b0"), x, z, zone.rotation ?? 0));
              }
            }
          }
          break;
        }
        case "pile": {
          const [w, d] = layout.card;
          place(outline(w, d), zone.at[0], zone.at[1], zone.rotation ?? 0);
          name(words(id), zone.at[0], zone.at[1] + d / 2 + 1.2, zone.rotation ?? 0, w * 1.4);
          break;
        }
        case "area": {
          const [w, d] = zone.size;
          place(flat(w, d, "#ffffff", 0.06), zone.at[0], zone.at[1], zone.rotation ?? 0);
          place(outline(w, d), zone.at[0], zone.at[1], zone.rotation ?? 0);
          const [ox, oz] = turn([0, d / 2 + 1.2], zone.rotation ?? 0);
          name(words(id), zone.at[0] + ox, zone.at[1] + oz, zone.rotation ?? 0, w);
          break;
        }
        case "hand":
          break;
      }
    }
    // Each seat's name at its edge, in its colour.
    for (const seat of this.#manifest.seats) {
      const [x, z] = turn([0, layout.handDistance + layout.card[1] * 0.75 + 1], seat.side);
      const { texture, aspect } = label(seat.name, seat.color);
      const mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(2.4 * aspect, 2.4),
        new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false }),
      );
      mesh.rotation.x = -Math.PI / 2;
      place(mesh, x, z, seat.side, 0.03);
    }
  }

  /** Puts the camera behind a seat (or the first one, to watch). */
  #look(seat: string | null) {
    const side = this.#layout.seatSide(seat);
    for (const label of this.#labels) label.rotation.y = yawOf(side);
    const [dx, dz] = toward(side);
    // With hands, back far enough to see one's own and everyone else's.
    const hands = Object.values(this.#manifest.zones).some((z) => z.kind === "hand");
    const r = hands ? this.#layout.handDistance : this.#layout.reach * 0.85;
    this.#camera.position.set(dx * (r * 1.6 + 26), r * 1.55 + 24, dz * (r * 1.6 + 26));
    this.#controls.target.set(dx * r * 0.16, 0, dz * r * 0.16);
    this.#controls.update();
  }

  #fit(container: HTMLElement) {
    const { clientWidth: w, clientHeight: h } = container;
    if (!w || !h) return;
    this.#renderer.setSize(w, h);
    this.#camera.aspect = w / h;
    this.#camera.updateProjectionMatrix();
  }

  // ---------------------------------------------------------------- objects

  /**
   * Shows the objects as the server last described them. `now` is the room's
   * clock when it did, for dice thrown a moment ago.
   */
  setView(
    objects: readonly ClientObject[],
    viewer: string | null,
    rolling: readonly Rolling[],
    poses: Record<string, Pose>,
    canAct: boolean,
    now: number,
  ) {
    this.#last = [objects, viewer, rolling, poses, canAct, now];
    if (viewer !== this.#viewer) {
      this.#viewer = viewer;
      this.#look(viewer);
    }
    this.#rolling = new Set(rolling.flatMap((r) => r.dice));
    this.#poses = poses;
    this.#canAct = canAct;
    for (const throw_ of rolling) {
      throw_.dice.forEach((alias, i) => {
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
      if (!this.#rolling.has(alias)) this.#flights.delete(alias);
    }
    const spots = this.#layout.place(objects, viewer);
    const gone = new Map(this.#items);
    for (const object of objects) {
      const target = spots.get(object.id);
      if (!target) continue;
      gone.delete(object.id);
      const key = `${object.proto} ${object.state} ${object.value} ${this.#rolling.has(object.id)} ${this.#posedDie(object)} ${this.#assets.version}`;
      let item = this.#items.get(object.id);
      if (item && item.key !== key) {
        this.#things.remove(item.root);
        item.root = this.#mesh(object, item.root);
        item.key = key;
      }
      if (!item) {
        // An object that just got a new name (a card going into a hand, say)
        // starts where an object that lost its name was.
        const was = [...gone.values()].find((g) => sameZone(g.object.location, object.location));
        const root = this.#mesh(object, was?.root);
        item = { object, root, key, target, held: null };
        if (!was) {
          root.position.set(target.x, target.y, target.z);
          root.quaternion.copy(quaternion(target, this.#isCard(object)));
        } else {
          gone.delete(was.object.id);
          this.#things.remove(was.root);
        }
        this.#items.set(object.id, item);
      }
      item.object = object;
      item.target = target;
    }
    for (const [alias, item] of gone) {
      this.#things.remove(item.root);
      this.#items.delete(alias);
    }
    if (this.#selected && !this.#items.has(this.#selected)) this.#clearSelection();
    if (!canAct) this.#clearSelection();
  }

  #isCard(object: ClientObject) {
    return (appearanceOf(this.#manifest, object) ?? hiddenAppearance(this.#manifest)).shape === "card";
  }

  /** Whether the server says where it lies: a die as it landed, or anything put down loose. */
  #posed(object: ClientObject): boolean {
    return object.id in this.#poses;
  }

  /**
   * Whether a d6 lies as it landed. Its pose then says which face is up, so
   * it's drawn in its own frame: 1 up, 2 on +X, 3 on +Z.
   */
  #posedDie(object: ClientObject): boolean {
    const look = appearanceOf(this.#manifest, object);
    return this.#posed(object) && look?.shape === "die" && look.sides === 6;
  }

  /** A pose's turn, for drawing: a face-down card lies on its back in it. */
  #poseQuaternion(object: ClientObject, pose: Pose): THREE.Quaternion {
    const q = new THREE.Quaternion(pose[3], pose[4], pose[5], pose[6]);
    if (this.#isCard(object) && !object.faceUp) q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI));
    return q;
  }

  #mesh(object: ClientObject, from?: THREE.Object3D): THREE.Group {
    const look = appearanceOf(this.#manifest, object) ?? hiddenAppearance(this.#manifest);
    const value = this.#rolling.has(object.id) || this.#posedDie(object) ? null : object.value;
    const root = new THREE.Group();
    root.add(build(look, object.proto, object.state, value, this.#assets));
    root.userData.alias = object.id;
    if (from) {
      root.position.copy(from.position);
      root.quaternion.copy(from.quaternion);
    }
    this.#things.add(root);
    return root;
  }

  #animate(dt: number) {
    const k = 1 - Math.exp(-dt * 14);
    const t = performance.now() / 1000;
    for (const [alias, item] of this.#items) {
      const { root, target } = item;
      if (item.held) {
        root.position.lerp(item.held, 1 - Math.exp(-dt * 30));
        // Flat while carried, turned as the carrier turns it; a die that
        // landed keeps the face it shows.
        if (!this.#posedDie(item.object)) {
          const flat = quaternion({ ...item.target, tilt: 0, yaw: yawOf(this.#heldTurn) }, this.#isCard(item.object));
          root.quaternion.slerp(flat, 1 - Math.exp(-dt * 20));
        }
        continue;
      }
      const flight = this.#flights.get(alias);
      if (flight) {
        this.#follow(root, flight);
        continue;
      }
      if (this.#rolling.has(alias)) {
        // In the air until the server lands it, with no path to follow.
        const phase = alias.length + alias.charCodeAt(alias.length - 1);
        root.position.lerp(new THREE.Vector3(target.x, target.y + 4 + Math.abs(Math.sin(t * 7 + phase)) * 3, target.z), k);
        root.rotation.x += dt * 9;
        root.rotation.z += dt * 7;
        continue;
      }
      const lifted = alias === this.#hover || alias === this.#selected ? 0.8 : 0;
      const pose = this.#poses[alias];
      if (pose) {
        root.position.lerp(new THREE.Vector3(pose[0], pose[1] + lifted, pose[2]), k);
        root.quaternion.slerp(this.#poseQuaternion(item.object, pose), k);
        continue;
      }
      root.position.lerp(new THREE.Vector3(target.x, target.y + lifted, target.z), k);
      root.quaternion.slerp(quaternion(target, this.#isCard(item.object)), k);
    }
    this.#controls.update();
    this.#renderer.render(this.#scene, this.#camera);
  }

  /** Puts a die where its path has it now, between two frames. */
  #follow(root: THREE.Object3D, flight: Flight) {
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
  }

  // ---------------------------------------------------------------- the pointer

  #pointer(e: PointerEvent | MouseEvent) {
    const rect = this.#renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    this.#ray.setFromCamera(ndc, this.#camera);
  }

  /** The object under the pointer, if it can be picked up. */
  #pick(): string | null {
    const hits = this.#ray.intersectObjects(this.#things.children, true);
    for (const hit of hits) {
      let o: THREE.Object3D | null = hit.object;
      while (o && o.userData.alias === undefined) o = o.parent;
      const alias = o?.userData.alias as string | undefined;
      const item = alias ? this.#items.get(alias) : undefined;
      if (!item) continue;
      const proto = item.object.proto ? this.#manifest.prototypes[item.object.proto] : undefined;
      if (proto?.fixed) continue;
      return this.#topOf(item);
    }
    return null;
  }

  /** Only a pile's top can be taken: a press anywhere on it means that. */
  #topOf(item: Item): string {
    const loc = item.object.location;
    if (!("zone" in loc) || this.#layout.zone(loc.zone)?.kind !== "pile") return item.object.id;
    let top = item;
    for (const other of this.#items.values()) {
      const l = other.object.location;
      if ("index" in l && l.zone === loc.zone && "index" in top.object.location && l.index > top.object.location.index) {
        top = other;
      }
    }
    return top.object.id;
  }

  /** The point on the table under the pointer, at height `y`. */
  #onTable(y: number): THREE.Vector3 | null {
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -y);
    return this.#ray.ray.intersectPlane(plane, new THREE.Vector3());
  }

  #markerAt(): Location | null {
    const hits = this.#ray.intersectObjects(this.#markers.children, true);
    return (hits[0]?.object.userData.location as Location | undefined) ?? null;
  }

  #down = (e: PointerEvent) => {
    if (e.button !== 0 || !this.#canAct) return;
    this.#pointer(e);
    // With something chosen, a click on a marked place moves it there.
    const marked = this.#selected ? this.#markerAt() : null;
    if (marked && this.#selected) {
      const alias = this.#selected;
      this.#clearSelection();
      void this.#send(alias, marked);
      return;
    }
    const alias = this.#pick();
    if (!alias) {
      this.#clearSelection();
      return;
    }
    this.#press = { alias, x: e.clientX, y: e.clientY, dragging: false };
    this.#renderer.domElement.setPointerCapture(e.pointerId);
    this.#askHints(alias);
  };

  #move = (e: PointerEvent) => {
    this.#pointer(e);
    const press = this.#press;
    if (!press) {
      const over = this.#canAct ? this.#pick() : null;
      this.#hover = over;
      this.#renderer.domElement.style.cursor = over ? "grab" : "";
      return;
    }
    if (!press.dragging && Math.hypot(e.clientX - press.x, e.clientY - press.y) < 5) return;
    press.dragging = true;
    this.#renderer.domElement.style.cursor = "grabbing";
    const item = this.#items.get(press.alias);
    const at = this.#onTable(LIFT);
    if (item && at) {
      // Picked up turned as it lay loose, or the right way round for whoever carries it.
      if (!item.held) {
        const pose = this.#poses[press.alias];
        this.#heldTurn = pose ? turnOf(pose) : this.#layout.seatSide(this.#viewer ?? null);
      }
      item.held = at;
    }
  };

  #up = async (e: PointerEvent) => {
    const press = this.#press;
    this.#press = null;
    if (!press) return;
    this.#renderer.domElement.style.cursor = "";
    if (!press.dragging) {
      // A click chooses: the markers show where it may go.
      this.#selected = press.alias;
      return;
    }
    this.#pointer(e);
    const item = this.#items.get(press.alias);
    const at = this.#onTable(0);
    if (!item || !at) return this.#drop(item);
    const to = await this.#where(press.alias, at);
    if (!to || sameLocation(to, item.object.location) || (sameZone(to, item.object.location) && !("cell" in to) && !this.#isHand(to))) {
      this.#drop(item);
      this.#clearSelection();
      return;
    }
    this.#clearSelection();
    await this.#send(press.alias, to, "free" in to ? this.#heldTurn : undefined);
  };

  #isHand(location: Location) {
    return "zone" in location && this.#layout.zone(location.zone)?.kind === "hand";
  }

  /** Lets go of a held object: it goes back to where the server has it. */
  #drop(item: Item | undefined) {
    if (item) item.held = null;
  }

  async #send(alias: string, to: Location, turn?: number) {
    const item = this.#items.get(alias);
    // Leave it where it was dropped until the server says where it is.
    const ok = await this.#hooks.move(alias, to, turn);
    if (!ok) this.#drop(item);
    else if (item) setTimeout(() => this.#drop(item), 400);
  }

  /** What a drop at this point means: the nearest hint there, or whatever is there. */
  async #where(alias: string, at: THREE.Vector3): Promise<Location | null> {
    const hints = (this.#hintsFor === alias && this.#hints ? await this.#hints : []) ?? [];
    let best: { location: Location; distance: number } | null = null;
    for (const hint of hints) {
      const anchor = this.#layout.anchor(hint, this.#count(hint));
      if (!anchor) continue;
      const [w, d] = this.#layout.markerSize(hint);
      const distance = Math.hypot(anchor[0] - at.x, anchor[2] - at.z);
      if (distance <= Math.max(w, d) / 2 + 1.5 && (!best || distance < best.distance)) best = { location: hint, distance };
    }
    if (best) return best.location;
    const handCount = [...this.#items.values()].filter((i) => this.#isHand(i.object.location) && this.#ownHand(i.object.location)).length;
    return this.#layout.locate(at.x, at.z, this.#viewer ?? null, handCount);
  }

  #ownHand(location: Location) {
    if (!("zone" in location)) return false;
    const zone = this.#layout.zone(location.zone);
    return zone?.kind === "hand" && zone.owner === this.#viewer;
  }

  #count(location: Location): number {
    if (!("zone" in location)) return 0;
    return [...this.#items.values()].filter((i) => "zone" in i.object.location && i.object.location.zone === location.zone).length;
  }

  #askHints(alias: string) {
    this.#hintsFor = alias;
    this.#hints = this.#hooks.hints(alias);
    void this.#hints.then((hints) => {
      if (this.#hintsFor === alias) this.#showHints(hints);
    });
  }

  #showHints(hints: readonly Location[]) {
    this.#markers.clear();
    for (const hint of hints) {
      const anchor = this.#layout.anchor(hint, this.#count(hint));
      if (!anchor) continue;
      const [w, d] = this.#layout.markerSize(hint);
      const marker = new THREE.Mesh(
        new THREE.PlaneGeometry(w, d),
        new THREE.MeshBasicMaterial({ color: "#8dffb0", transparent: true, opacity: 0.55, depthWrite: false }),
      );
      marker.rotation.x = -Math.PI / 2;
      marker.userData.location = hint;
      const holder = new THREE.Group();
      holder.add(marker);
      holder.position.set(anchor[0], anchor[1] + 0.08, anchor[2]);
      const zone = "zone" in hint ? this.#layout.zone(hint.zone) : undefined;
      const rotation = zone?.kind === "hand" ? this.#layout.seatSide(zone.owner) : zone && "rotation" in zone ? (zone.rotation ?? 0) : 0;
      holder.rotation.y = yawOf(rotation);
      this.#markers.add(holder);
    }
  }

  #clearSelection() {
    this.#selected = null;
    this.#hintsFor = null;
    this.#hints = null;
    this.#markers.clear();
  }

  #double = (e: MouseEvent) => {
    if (!this.#canAct) return;
    this.#pointer(e);
    const alias = this.#pick();
    const item = alias ? this.#items.get(alias) : undefined;
    if (!item) return;
    this.#clearSelection();
    this.#act(item);
  };

  /** Flips a card, or throws a die with the others beside it. */
  #act(item: Item) {
    const look = appearanceOf(this.#manifest, item.object);
    if (look?.shape === "die") {
      const loc = item.object.location;
      const together = [...this.#items.values()]
        .filter((i) => appearanceOf(this.#manifest, i.object)?.shape === "die" && sameZone(i.object.location, loc))
        .map((i) => i.object.id);
      this.#hooks.roll("zone" in loc ? together : [item.object.id]);
    } else {
      this.#hooks.flip(item.object.id);
    }
  }

  #key = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    if (e.key === "Escape") this.#clearSelection();
    // Q and E turn what's being carried.
    if (this.#press?.dragging && (e.key === "q" || e.key === "Q" || e.key === "e" || e.key === "E")) {
      const step = e.key.toLowerCase() === "e" ? TURN_STEP : -TURN_STEP;
      this.#heldTurn = (((this.#heldTurn + step) % 360) + 360) % 360;
      return;
    }
    const alias = this.#selected ?? this.#hover;
    const item = alias ? this.#items.get(alias) : undefined;
    if (!item || !this.#canAct) return;
    if (e.key === "f" || e.key === "F") this.#hooks.flip(item.object.id);
    if (e.key === "r" || e.key === "R") this.#act(item);
  };
}

/** A zone's name for the table: "taken-by-white" is "taken by white". */
const words = (id: string) => id.replace(/[-_]+/g, " ");

function sameZone(a: Location, b: Location) {
  return "zone" in a && "zone" in b && a.zone === b.zone;
}

/** How a pose lying flat is turned, in degrees clockwise seen from above. */
function turnOf(pose: Pose): number {
  const degrees = (-2 * Math.atan2(pose[4], pose[6]) * 180) / Math.PI;
  return ((degrees % 360) + 360) % 360;
}

/** A spot's turn: its yaw, its lean, and for a face-down card, a flip. */
function quaternion(spot: Spot, card: boolean): THREE.Quaternion {
  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), spot.yaw);
  q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), spot.tilt));
  if (card && !spot.faceUp) q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI));
  return q;
}
