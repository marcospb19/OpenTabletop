// The table in 3D: the cloth, the pack's zones, and its objects where the
// server says they are. Players pick objects up with the left button (drag, or
// click then click where to), turn the camera with the right one, and zoom with
// the wheel. On a touch screen, a finger on an object picks it up and a finger
// anywhere else turns the camera; two fingers zoom and slide it; a double tap
// flips or throws. Where a game's discs fall into an upright grid, the next one
// is at hand on one's turn: point at a column, or slide a finger over them, and
// let go. Rules live on the server: this only shows where things may
// go and asks.
//
// This file ties the pieces together: what a press means is `gestures`, where
// a drop goes is `hints`, what's at hand to let fall is `dropper`, the camera's
// place is `camera`, and the table, the markers, dice in the air and falling
// discs are drawn by `tableArt`, `markers`, `flights` and `falls`.

import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { type Screen, framing, screenOf } from "../lib/camera";
import { nextToDrop } from "../lib/drop";
import { DOUBLE_TAP_MS, Gestures, type PointerInput, around, turned } from "../lib/gestures";
import { countAt, hintAt, inColumn, isMove, sameLocation, sameZone, snapTurn, turnOf } from "../lib/hints";
import { Layout, type Spot, appearanceOf, hiddenAppearance, yawOf } from "../lib/layout";
import { renames } from "../lib/renames";
import type { ClientObject, Location, Manifest, Pose, Rolling } from "../lib/protocol";
import { Assets } from "./assets";
import { Dropper } from "./dropper";
import { Falls } from "./falls";
import { Flights } from "./flights";
import { clearMarkers, drawMarkers, lightMarker, markerAt } from "./markers";
import { type TableArt, drawTable, light } from "./tableArt";
import { build } from "./things";

export interface Hooks {
  /** Where an object may go. */
  hints(object: string): Promise<Location[]>;
  /** Whether the server took the move. `turn`: for a free spot, how it's turned. */
  move(object: string, to: Location, turn?: number): Promise<boolean>;
  flip(object: string): void;
  roll(dice: string[]): void;
  /** What's chosen now, and what can be done to it there and then. */
  chosen?(choice: Choice | null): void;
}

/** Something chosen with a click or a tap. */
export interface Choice {
  alias: string;
  /** A card, which can be turned over. */
  flip: boolean;
  /** A die, which can be thrown (with the others beside it). */
  roll: boolean;
}

/** Where on the page, in CSS pixels from its top left. */
export type PagePoint = [number, number];

/** The table as browser tests see it. */
export interface Probe {
  viewer: string | null;
  selected: string | null;
  objects: {
    id: string;
    proto: string | null;
    value: number | null;
    faceUp: boolean;
    location: Location;
    rolling: boolean;
    /** The middle of what's drawn, as it is now. */
    at: PagePoint;
  }[];
  markers: { location: Location; at: PagePoint }[];
  /** Whether something is at hand to let fall, and the cell it would land in from where the pointer is. */
  drop: { ready: boolean; over: Location | null };
}

declare global {
  interface Window {
    /** The table, for browser tests. Only in development. */
    table?: TableScene;
  }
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

/** How high what's carried is held over the table. */
const LIFT = 3;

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
  readonly #art: TableArt;
  readonly #ray = new THREE.Raycaster();
  readonly #clock = new THREE.Clock();
  readonly #resize: ResizeObserver;
  readonly #assets: Assets;
  readonly #flights = new Flights();
  readonly #falls = new Falls();
  readonly #gestures = new Gestures();
  readonly #dropper: Dropper;
  #frame = 0;
  #screen: Screen = "usual";
  /** Where the camera was last put, behind the viewer's seat. */
  #framed = { position: new THREE.Vector3(), target: new THREE.Vector3() };
  #viewer: string | null | undefined = undefined;
  #rolling = new Set<string>();
  /** Where thrown dice came to rest, by alias. */
  #poses: Record<string, Pose> = {};
  #canAct = false;
  /** What `setView` was last given. */
  #last: Parameters<TableScene["setView"]> | null = null;

  /** The object under the mouse. */
  #hover: string | null = null;
  /** How what's carried is turned, in degrees clockwise. */
  #heldTurn = 0;
  /** A marked loose spot the pack turns, that what's held is over: it shows turned so. */
  #heldSnap: number | null = null;
  /** Held up against an upright grid: facing it this way (radians), standing on edge. */
  #heldWall: number | null = null;
  /** Chosen with a click or a tap. */
  #selected: string | null = null;
  /** Where the object pressed or chosen may go, once the server says. */
  #hints: Promise<Location[]> | null = null;
  #hintsFor: string | null = null;
  /** The hints the markers show. */
  #shown: readonly Location[] = [];
  /** Where the pointer last was over the table, to see what's under it when a turn begins. */
  #pointer: { clientX: number; clientY: number } | null = null;
  /** What's hung over a column, about to fall. */
  #hung: string | null = null;
  /** When something was last let fall. */
  #droppedAt = -Infinity;

  /** `assets`: where the pack's art is, by asset name. */
  constructor(container: HTMLElement, manifest: Manifest, assets: Record<string, string>, hooks: Hooks) {
    this.#manifest = manifest;
    // As each piece of art comes in, what uses it is drawn again.
    this.#assets = new Assets(manifest, assets, () => {
      for (const { cells, art } of this.#art.ownCells) cells.visible = !this.#assets.image(art);
      if (this.#last) this.setView(...this.#last);
    });
    this.#layout = new Layout(manifest);
    this.#hooks = hooks;
    this.#dropper = new Dropper(hooks.hints);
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

    this.#scene.background = new THREE.Color("#0d2619");
    this.#scene.add(this.#things, this.#markers);
    light(this.#scene, this.#layout);
    this.#art = drawTable(this.#scene, this.#layout);
    this.#look(null);

    const canvas = this.#renderer.domElement;
    // Before the camera's controls hear of it, so two fingers can zoom.
    canvas.addEventListener("pointerdown", this.#second, { capture: true });
    canvas.addEventListener("pointerdown", this.#down);
    canvas.addEventListener("pointermove", this.#move);
    canvas.addEventListener("pointerup", this.#up);
    canvas.addEventListener("pointercancel", this.#cancel);
    canvas.addEventListener("pointerleave", this.#leave);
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

  // ---------------------------------------------------------------- the camera

  /** Puts the camera behind a seat (or the first one, to watch). */
  #look(seat: string | null) {
    const side = this.#layout.seatSide(seat);
    for (const label of this.#art.labels) label.rotation.y = yawOf(side);
    const { position, target } = framing(this.#layout, side, this.#camera.aspect || 1, this.#screen);
    this.#camera.position.set(...position);
    this.#controls.target.set(...target);
    this.#controls.update();
    this.#framed = { position: this.#camera.position.clone(), target: this.#controls.target.clone() };
  }

  /** Whether the player turned, slid or zoomed the camera since it was last put behind their seat. */
  #lookedAround() {
    const { position, target } = this.#framed;
    return position.distanceTo(this.#camera.position) > 0.01 || target.distanceTo(this.#controls.target) > 0.01;
  }

  #fit(container: HTMLElement) {
    const { clientWidth: w, clientHeight: h } = container;
    if (!w || !h) return;
    this.#renderer.setSize(w, h);
    this.#camera.aspect = w / h;
    this.#camera.updateProjectionMatrix();
    // A window made narrower or wider wants the camera elsewhere, unless the
    // player chose where it is. A phone turned on its side does in any case.
    const screen = screenOf(w, h);
    if (screen === this.#screen && this.#lookedAround()) return;
    this.#screen = screen;
    if (this.#viewer !== undefined) this.#look(this.#viewer);
  }

  // ---------------------------------------------------------------- objects

  /**
   * Shows the objects as the server last described them. `now` is the room's
   * clock when it did, for dice thrown a moment ago. `rules`: whether they're
   * on; without them nothing is put at hand, and things are moved by dragging.
   */
  setView(
    objects: readonly ClientObject[],
    viewer: string | null,
    rolling: readonly Rolling[],
    poses: Record<string, Pose>,
    canAct: boolean,
    now: number,
    rules: boolean,
  ) {
    // Drawn again only because some art came in: nothing to ask the server.
    const news = this.#last?.[0] !== objects || this.#last[1] !== viewer || this.#last[4] !== canAct || this.#last[6] !== rules;
    this.#last = [objects, viewer, rolling, poses, canAct, now, rules];
    if (viewer !== this.#viewer) {
      this.#viewer = viewer;
      this.#look(viewer);
    }
    this.#rolling = new Set(rolling.flatMap((r) => r.dice));
    this.#poses = poses;
    this.#canAct = canAct;
    this.#flights.update(rolling, now);
    const spots = this.#layout.place(objects, viewer);
    const shown = objects.filter((o) => spots.has(o.id));
    // An object with a new name starts where its old self was.
    const renamed = renames(
      [...this.#items.values()].map((i) => i.object),
      shown,
    );
    const gone = new Map(this.#items);
    for (const object of shown) gone.delete(object.id);
    for (const object of shown) {
      const target = spots.get(object.id)!;
      const key = `${object.proto} ${object.state} ${object.value} ${this.#rolling.has(object.id)} ${this.#posedDie(object)} ${this.#assets.version}`;
      let item = this.#items.get(object.id);
      if (item && item.key !== key) {
        this.#things.remove(item.root);
        item.root = this.#mesh(object, item.root);
        item.key = key;
      }
      if (!item) {
        const old = renamed.get(object.id);
        const was = old === undefined ? undefined : this.#items.get(old);
        const root = this.#mesh(object, was?.root);
        item = { object, root, key, target, held: null };
        if (!was) {
          root.position.set(target.x, target.y, target.z);
          root.quaternion.copy(quaternion(target, this.#isCard(object)));
        }
        this.#items.set(object.id, item);
      }
      const was = item.object.location;
      item.object = object;
      item.target = target;
      if (sameLocation(was, object.location)) continue;
      this.#falls.stop(object.id);
      const mouth = this.#fallsIn(was, object.location);
      if (mouth) {
        item.held = null;
        const end = { position: new THREE.Vector3(target.x, target.y, target.z), quaternion: quaternion(target, this.#isCard(object)) };
        this.#falls.start(object.id, item.root, mouth, end);
      }
    }
    for (const [alias, item] of gone) {
      this.#falls.stop(alias);
      this.#things.remove(item.root);
      this.#items.delete(alias);
    }
    if (this.#selected && !this.#items.has(this.#selected)) this.#clearSelection();
    if (!canAct) this.#clearSelection();
    // Any change may change where the chosen thing can go: a button's, too, that moves nothing.
    if (this.#selected && !this.#gestures.pressed) this.#askHints(this.#selected);
    if (news) this.#offer();
    this.#chooseReady();
  }

  /** The mouth something falls in through, if going from `was` to `now` puts it into a grid things fall into. */
  #fallsIn(was: Location, now: Location): THREE.Vector3 | null {
    if (!("cell" in now) || sameZone(was, now)) return null;
    const zone = this.#layout.zone(now.zone);
    const mouth = zone?.kind === "grid" && zone.drop ? this.#layout.mouth(now.zone, now.cell.col) : null;
    return mouth && new THREE.Vector3(...mouth);
  }

  /** What an object looks like, as far as this viewer knows. */
  #lookOf(object: ClientObject) {
    return appearanceOf(this.#manifest, object) ?? hiddenAppearance(this.#manifest);
  }

  #isCard(object: ClientObject) {
    return this.#lookOf(object).shape === "card";
  }

  /**
   * Whether a d6 lies as it landed. Its pose then says which face is up, so
   * it's drawn in its own frame: 1 up, 2 on +X, 3 on +Z.
   */
  #posedDie(object: ClientObject): boolean {
    const look = appearanceOf(this.#manifest, object);
    return object.id in this.#poses && look?.shape === "die" && look.sides === 6;
  }

  /** A pose's turn, for drawing: a face-down card lies on its back in it. */
  #poseQuaternion(object: ClientObject, pose: Pose): THREE.Quaternion {
    const q = new THREE.Quaternion(pose[3], pose[4], pose[5], pose[6]);
    if (this.#isCard(object) && !object.faceUp) q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI));
    return q;
  }

  #mesh(object: ClientObject, from?: THREE.Object3D): THREE.Group {
    const value = this.#rolling.has(object.id) || this.#posedDie(object) ? null : object.value;
    const root = new THREE.Group();
    root.add(build(this.#lookOf(object), object.proto, object.state, value, this.#assets));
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
        // Flat while carried, turned as the carrier turns it (or as the marked
        // spot under it); on edge against a wall; a die that landed keeps the
        // face it shows.
        if (!this.#posedDie(item.object)) {
          const held =
            this.#heldWall === null
              ? { ...target, tilt: 0, yaw: yawOf(this.#heldSnap ?? this.#heldTurn) }
              : { ...target, tilt: Math.PI / 2, yaw: this.#heldWall };
          root.quaternion.slerp(quaternion(held, this.#isCard(item.object)), 1 - Math.exp(-dt * 20));
        }
        continue;
      }
      if (this.#flights.follow(alias, root) || this.#falls.follow(alias, root)) continue;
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

  // ---------------------------------------------------------------- what's under the pointer

  #aim(e: { clientX: number; clientY: number }, dx = 0, dy = 0) {
    const rect = this.#renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((e.clientX + dx - rect.left) / rect.width) * 2 - 1, -((e.clientY + dy - rect.top) / rect.height) * 2 + 1);
    this.#ray.setFromCamera(ndc, this.#camera);
  }

  /** What `find` finds under the pointer: right under it, or for a finger, a little way around. */
  #under<T>(e: PointerEvent, find: () => T | null): T | null {
    let found: T | null = null;
    for (const [dx, dy] of around(e.pointerType === "touch")) {
      this.#aim(e, dx, dy);
      found = find();
      if (found !== null) break;
    }
    this.#aim(e);
    return found;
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

  /** Where the pointer meets an upright grid from in front, if it does. */
  #onWall() {
    const { origin: o, direction: d } = this.#ray.ray;
    return this.#layout.onWall([o.x, o.y, o.z], [d.x, d.y, d.z]);
  }

  /** The point on the table under the pointer, at height `y`. */
  #onTable(y: number): THREE.Vector3 | null {
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -y);
    return this.#ray.ray.intersectPlane(plane, new THREE.Vector3());
  }

  // ---------------------------------------------------------------- for browser tests

  /** A point in the scene, on the page. */
  #onPage(point: THREE.Vector3): PagePoint {
    const rect = this.#renderer.domElement.getBoundingClientRect();
    const v = point.clone().project(this.#camera);
    return [rect.left + ((v.x + 1) / 2) * rect.width, rect.top + ((1 - v.y) / 2) * rect.height];
  }

  /** What's on the table and where on the page: browser tests read the table with it. */
  probe(): Probe {
    return {
      viewer: this.#viewer ?? null,
      selected: this.#selected,
      objects: [...this.#items.values()].map(({ object, root }) => ({
        id: object.id,
        proto: object.proto,
        value: object.value,
        faceUp: object.faceUp,
        location: object.location,
        rolling: this.#rolling.has(object.id),
        at: this.#onPage(new THREE.Box3().setFromObject(root).getCenter(new THREE.Vector3())),
      })),
      markers: this.#markers.children.flatMap((holder) =>
        holder.children.map((marker) => ({
          location: marker.userData.location as Location,
          at: this.#onPage(marker.getWorldPosition(new THREE.Vector3())),
        })),
      ),
      drop: { ready: !!this.#dropper.ready, over: this.#dropper.over },
    };
  }

  /**
   * A point on the page where a press picks `alias` up, nearest its middle:
   * what stands in front of it may cover part of it. Null if none does.
   */
  pointAt(alias: string): PagePoint | null {
    const item = this.#items.get(alias);
    if (!item) return null;
    const box = new THREE.Box3().setFromObject(item.root);
    const [cx, cy] = this.#onPage(box.getCenter(new THREE.Vector3()));
    const corners = [0, 1, 2, 3, 4, 5, 6, 7].map((i) =>
      this.#onPage(new THREE.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z)),
    );
    const xs = corners.map(([x]) => x);
    const ys = corners.map(([, y]) => y);
    const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const tries: PagePoint[] = [[cx, cy]];
    for (let i = 1; i < 10; i++) {
      for (let j = 1; j < 10; j++) tries.push([left + ((right - left) * i) / 10, top + ((bottom - top) * j) / 10]);
    }
    tries.sort((a, b) => Math.hypot(a[0] - cx, a[1] - cy) - Math.hypot(b[0] - cx, b[1] - cy));
    for (const [x, y] of tries) {
      this.#aim({ clientX: x, clientY: y });
      if (this.#pick() === alias) return [x, y];
    }
    return null;
  }

  /** Where on the page something put at `location` would go. */
  spotAt(location: Location): PagePoint | null {
    const anchor = this.#layout.anchor(location, this.#count(location));
    return anchor ? this.#onPage(new THREE.Vector3(...anchor)) : null;
  }

  // ---------------------------------------------------------------- letting things fall

  /** Puts the player's next thing to let fall at hand, if there is one and it's their turn. */
  #offer() {
    if (!this.#last) return;
    const [objects, viewer, , , canAct, , rules] = this.#last;
    const next = canAct && rules && viewer ? nextToDrop(this.#layout, objects, viewer) : null;
    this.#dropper.offer(next, () => this.#hang());
  }

  /**
   * Where what's at hand would land if let go with the pointer where it is, if
   * it's over a column with room and nothing else is in front of the grid.
   */
  #column(): Location | null {
    const ready = this.#dropper.ready;
    if (!ready || !this.#pointer) return null;
    this.#aim(this.#pointer);
    const picked = this.#items.get(this.#pick() ?? "");
    if (picked && picked.object.id !== this.#hung) {
      const at = picked.object.location;
      if (!("zone" in at) || at.zone !== ready.grid) return null;
    }
    const wall = this.#onWall();
    return wall && "zone" in wall.location && wall.location.zone === ready.grid ? wall.location : null;
  }

  /**
   * Hangs what's at hand over the column the pointer is on, with its shadow
   * where it would land; or puts it back, if the pointer isn't on one. Whether
   * it's on one.
   */
  #hang(): boolean {
    const over = this.#dropper.point(this.#gestures.pressed ? null : this.#column());
    const alias = over ? this.#dropper.ready!.alias : null;
    if (this.#hung !== alias) {
      this.#drop(this.#hung ? this.#items.get(this.#hung) : undefined);
      this.#hung = alias;
    }
    const item = alias ? this.#items.get(alias) : undefined;
    if (!item || !over || !("cell" in over)) {
      this.#dropper.unshade();
      return false;
    }
    const spot = this.#layout.place([{ ...item.object, location: over }], this.#viewer ?? null).get(item.object.id)!;
    item.held = new THREE.Vector3(...this.#layout.mouth(over.zone, over.cell.col)!);
    this.#heldWall = spot.yaw;
    this.#hover = null;
    const { proto, state, value } = item.object;
    this.#dropper.shade(
      this.#scene,
      { position: new THREE.Vector3(spot.x, spot.y, spot.z), quaternion: quaternion(spot, this.#isCard(item.object)) },
      () => build(this.#lookOf(item.object), proto, state, value, this.#assets),
    );
    return true;
  }

  /** Lets what's hung over a column fall. */
  async #letFall() {
    const fall = this.#dropper.release();
    if (!fall) return;
    this.#droppedAt = performance.now();
    // It hangs there until the server says it fell.
    this.#hung = null;
    this.#hang();
    if (await this.#send(fall.alias, fall.to)) return;
    // Refused: it's at hand again, if it's still this player's turn.
    this.#offer();
  }

  /** The pointer on the grid is up, or gone: the camera's free again. */
  #endAim() {
    this.#dropper.pointer = null;
    this.#controls.enabled = true;
  }

  /** A second finger means the camera, not a drop. */
  #second = (e: PointerEvent) => {
    if (this.#dropper.pointer === null || e.pointerId === this.#dropper.pointer) return;
    this.#endAim();
    this.#leave();
  };

  /** Nothing's pointed at any more. */
  #leave = () => {
    this.#pointer = null;
    this.#hang();
  };

  // ---------------------------------------------------------------- the pointer

  #down = (e: PointerEvent) => {
    if (!this.#canAct || !this.#gestures.canPress(e.button, e.isPrimary)) return;
    this.#pointer = { clientX: e.clientX, clientY: e.clientY };
    if (this.#hang()) {
      this.#clearSelection();
      this.#dropper.pointer = e.pointerId;
      this.#controls.enabled = false;
      this.#renderer.domElement.setPointerCapture(e.pointerId);
      return;
    }
    // The second click of a double click on a column isn't for what just fell.
    if (performance.now() - this.#droppedAt < DOUBLE_TAP_MS) return;
    this.#aim(e);
    // With something chosen, a click on a marked place moves it there.
    const selected = this.#selected;
    const marked = selected ? this.#under(e, () => markerAt(this.#ray, this.#markers)) : null;
    if (selected && marked) {
      this.#clearSelection();
      void this.#send(selected, marked);
      return;
    }
    const alias = this.#under(e, () => this.#pick());
    if (!alias) {
      this.#clearSelection();
      this.#chooseReady();
      return;
    }
    this.#gestures.press(alias, input(e));
    // The pointer carries the object, so the camera stays put.
    this.#controls.enabled = false;
    this.#renderer.domElement.setPointerCapture(e.pointerId);
    this.#askHints(alias);
  };

  #cancel = (e: PointerEvent) => {
    if (this.#dropper.pointer === e.pointerId) {
      this.#endAim();
      this.#leave();
      return;
    }
    const alias = this.#gestures.cancel(e.pointerId);
    if (alias === null) return;
    this.#controls.enabled = true;
    this.#drop(this.#items.get(alias));
    this.#clearSelection();
    this.#chooseReady();
  };

  #move = (e: PointerEvent) => {
    const aiming = this.#dropper.pointer;
    if (aiming !== null && aiming !== e.pointerId) return;
    const means = aiming === null ? this.#gestures.move(input(e)) : "hover";
    if (means === "hover") {
      this.#pointer = { clientX: e.clientX, clientY: e.clientY };
      if (this.#hang()) {
        this.#renderer.domElement.style.cursor = "pointer";
        return;
      }
      this.#aim(e);
      const marked = this.#selected ? markerAt(this.#ray, this.#markers) : null;
      lightMarker(this.#markers, marked);
      this.#hover = this.#canAct && !marked ? this.#pick() : null;
      this.#renderer.domElement.style.cursor = marked ? "pointer" : this.#hover ? "grab" : "";
    }
    if (means === "drag") this.#carry(e);
  };

  /** Holds what's pressed on under the pointer: over the table, or up against a wall. */
  #carry(e: PointerEvent) {
    const alias = this.#gestures.pressed;
    const item = alias ? this.#items.get(alias) : undefined;
    this.#renderer.domElement.style.cursor = "grabbing";
    this.#aim(e);
    const wall = this.#onWall();
    const at = wall ? new THREE.Vector3(...wall.point) : this.#onTable(LIFT);
    if (!alias || !item || !at) return;
    // Picked up turned as it lay loose, or the right way round for whoever carries it.
    if (!item.held) {
      const pose = this.#poses[alias];
      this.#heldTurn = pose ? turnOf(pose) : this.#layout.seatSide(this.#viewer ?? null);
    }
    this.#heldWall = wall?.yaw ?? null;
    this.#heldSnap = wall || this.#hintsFor !== alias ? null : snapTurn(this.#shown, [at.x, at.z], this.#layout, this.#lookOf(item.object));
    item.held = at;
  }

  #up = async (e: PointerEvent) => {
    if (this.#dropper.pointer === e.pointerId) {
      this.#endAim();
      this.#pointer = { clientX: e.clientX, clientY: e.clientY };
      this.#hang();
      const falling = this.#letFall();
      // A finger that's gone points at nothing.
      if (e.pointerType === "touch") this.#leave();
      return falling;
    }
    const release = this.#gestures.release(input(e));
    if (!release) return;
    this.#controls.enabled = true;
    this.#renderer.domElement.style.cursor = "";
    const item = this.#items.get(release.alias);
    switch (release.kind) {
      case "double":
        this.#clearSelection();
        if (item) this.#act(item);
        return;
      case "tap":
        this.#choose(release.alias);
        // It can't go anywhere: back to what's ready to be put down, if anything is.
        void this.#hints?.then((hints) => {
          if (hints.length || this.#selected !== release.alias || !this.#ready()) return;
          this.#clearSelection();
          this.#chooseReady();
        });
        return;
      case "drop":
        return this.#putDown(e, release.alias, item);
    }
  };

  /** Puts what was carried down where the pointer let go: where it says, or back. */
  async #putDown(e: PointerEvent, alias: string, item: Item | undefined) {
    this.#aim(e);
    const wall = this.#onWall();
    const at = this.#onTable(0);
    if (!item || (!wall && !at)) return this.#drop(item);
    const hints = (this.#hintsFor === alias && this.#hints ? await this.#hints : []) ?? [];
    const to = wall ? inColumn(hints, wall.location) : this.#where(hints, item, at!);
    this.#clearSelection();
    if (!isMove(to, item.object.location, this.#layout)) {
      this.#drop(item);
      return this.#chooseReady();
    }
    await this.#send(alias, to, "free" in to ? (to.turn ?? this.#heldTurn) : undefined);
  }

  /** What a drop at this point means: the marked place it's on, or else whatever is there. */
  #where(hints: readonly Location[], item: Item, at: THREE.Vector3): Location {
    const hint = hintAt(hints, [at.x, at.z], this.#layout, (l) => this.#count(l), this.#lookOf(item.object));
    if (hint) return hint;
    const mine = [...this.#items.values()].filter((i) => this.#ownHand(i.object.location)).length;
    return this.#layout.locate(at.x, at.z, this.#viewer ?? null, mine);
  }

  #ownHand(location: Location) {
    if (!("zone" in location)) return false;
    const zone = this.#layout.zone(location.zone);
    return zone?.kind === "hand" && zone.owner === this.#viewer;
  }

  /** How many things are already where `location` is: in its pile, or on its cell. */
  #count(location: Location): number {
    return countAt(location, [...this.#items.values()].map((i) => i.object.location));
  }

  /** Lets go of a held object: it goes back to where the server has it. */
  #drop(item: Item | undefined) {
    if (item) item.held = null;
  }

  /** Asks the server for a move. Whether it was done. */
  async #send(alias: string, to: Location, turn?: number): Promise<boolean> {
    const item = this.#items.get(alias);
    // Leave it where it was dropped until the server says where it is.
    const ok = await this.#hooks.move(alias, to, turn);
    if (!ok) this.#drop(item);
    else if (item) setTimeout(() => this.#drop(item), 400);
    return ok;
  }

  // ---------------------------------------------------------------- choosing

  #askHints(alias: string) {
    const again = this.#hintsFor === alias;
    this.#hintsFor = alias;
    const asked = this.#hooks.hints(alias);
    this.#hints = asked;
    void asked.then((hints) => {
      if (this.#hintsFor !== alias || this.#hints !== asked) return;
      // It could go somewhere and now can't: its turn is over, so it's put back down.
      if (again && this.#selected === alias && this.#shown.length && !hints.length) return this.#clearSelection();
      // Asked again and nothing's different: the marker under the mouse stays lit.
      if (again && JSON.stringify(hints) === JSON.stringify(this.#shown)) return;
      this.#shown = hints;
      const item = this.#items.get(alias);
      drawMarkers(this.#markers, hints, this.#layout, (l) => this.#count(l), item ? this.#lookOf(item.object) : null);
    });
  }

  /** Chooses an object, and says what can be done to it. */
  #choose(alias: string) {
    this.#selected = alias;
    const item = this.#items.get(alias);
    const shape = item ? appearanceOf(this.#manifest, item.object)?.shape : undefined;
    this.#hooks.chosen?.({ alias, flip: shape === "card", roll: shape === "die" });
  }

  /** Something of the viewer's that the pack has chosen for them, waiting in an area. */
  #ready(): string | null {
    for (const { object } of this.#items.values()) {
      if (!object.proto || object.owner !== this.#viewer || !this.#manifest.prototypes[object.proto]?.ready) continue;
      if ("zone" in object.location && this.#layout.zone(object.location.zone)?.kind === "area") return object.id;
    }
    return null;
  }

  /** Chooses what's ready to be put down, if it can go anywhere and nothing else is in hand. */
  #chooseReady() {
    if (!this.#canAct || this.#selected || this.#hintsFor || this.#gestures.pressed) return;
    const alias = this.#ready();
    if (!alias) return;
    this.#askHints(alias);
    const asked = this.#hints;
    void asked?.then((hints) => {
      if (this.#hints !== asked || this.#gestures.pressed) return;
      if (hints.length && this.#items.has(alias)) this.#choose(alias);
      else this.#clearSelection();
    });
  }

  /** Flips or throws what's chosen, for buttons outside the table. */
  actOnChosen() {
    const item = this.#selected ? this.#items.get(this.#selected) : undefined;
    if (!item || !this.#canAct) return;
    this.#clearSelection();
    this.#act(item);
  }

  #clearSelection() {
    if (this.#selected) this.#hooks.chosen?.(null);
    this.#selected = null;
    this.#hintsFor = null;
    this.#hints = null;
    this.#shown = [];
    clearMarkers(this.#markers);
  }

  #double = (e: MouseEvent) => {
    // Touch screens get double taps of their own (some send this too).
    if (!this.#canAct || !this.#gestures.doubleClick(performance.now())) return;
    if (performance.now() - this.#droppedAt < DOUBLE_TAP_MS) return;
    this.#aim(e);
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
    if (e.key === "Escape") {
      this.#clearSelection();
      if (this.#dropper.pointer !== null) this.#endAim();
    }
    // Q and E turn what's being carried.
    const turn = this.#gestures.dragging ? turned(this.#heldTurn, e.key) : null;
    if (turn !== null) {
      this.#heldTurn = turn;
      return;
    }
    const alias = this.#selected ?? this.#hover;
    const item = alias ? this.#items.get(alias) : undefined;
    if (!item || !this.#canAct) return;
    if (e.key === "f" || e.key === "F") this.#hooks.flip(item.object.id);
    if (e.key === "r" || e.key === "R") this.#act(item);
  };
}

/** A pointer event, as gestures see it. */
const input = (e: PointerEvent): PointerInput => ({
  id: e.pointerId,
  touch: e.pointerType === "touch",
  x: e.clientX,
  y: e.clientY,
  at: performance.now(),
});

/** A spot's turn: its yaw, its lean, and for a face-down card, a flip. */
function quaternion(spot: Spot, card: boolean): THREE.Quaternion {
  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), spot.yaw);
  q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), spot.tilt));
  if (card && !spot.faceUp) q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI));
  return q;
}
