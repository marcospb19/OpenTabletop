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
// On a grid that's the viewer's to arrange, a drag that starts on an empty cell
// draws a box instead, and what it catches is moved together: dragged, or with
// the arrow keys. A click on an empty cell brings what's chosen there.
//
// This file ties the pieces together: what a press means is `gestures`, where a
// drop goes is `hints`, what moves together is `arrange`, what's at hand to let
// fall is `dropper`, the camera's place is `camera`, and the table, the markers,
// dice in the air, falling discs and pieces on their way round a track are drawn
// by `tableArt`, `markers`, `ghosts`, `flights`, `falls` and `walks`.
//
// It's drawn only when something may look different (`frames`): whatever changes
// the picture calls `#wake`. A pointer or a key does on its own, as does a view.

import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { ARROWS, inBox, landings, ownCell, ownGrid, stepsTo } from "../lib/arrange";
import { type Covered, FARTHEST, FIELD, type Framing, type Screen, closeUp, focusOf, framing, nearest, screenOf } from "../lib/camera";
import { nextToDrop } from "../lib/drop";
import { DOUBLE_TAP_MS, Gestures, type PointerInput, around, dragged, turned } from "../lib/gestures";
import { countAt, dropOn, inColumn, isMove, sameLocation, sameZone, snapTurn, turnOf } from "../lib/hints";
import { Layout, type Spot, appearanceOf, hiddenAppearance, thickness, yawOf } from "../lib/layout";
import { renames } from "../lib/renames";
import type { Cell, ClientObject, Location, Manifest, Pose, Rolling } from "../lib/protocol";
import type { Cover } from "../lib/tops.svelte";
import { wayBetween } from "../lib/walk";
import { Assets } from "./assets";
import { Contacts, type Footprint, footprint } from "./contacts";
import { Dropper } from "./dropper";
import { Falls } from "./falls";
import { Flights } from "./flights";
import { Frames } from "./frames";
import { Ghosts } from "./ghosts";
import { Lamps } from "./lamps";
import { clearMarkers, drawMarkers, lightMarker, markerAt } from "./markers";
import { surround } from "./surroundings";
import { type TableArt, drawTable } from "./tableArt";
import { build, faceUp } from "./things";
import { drawCover } from "./tops";
import { Walks } from "./walks";

export interface Hooks {
  /** Where an object may go. */
  hints(object: string): Promise<Location[]>;
  /** Whether the server took the move. `turn`: for a free spot, how it's turned. */
  move(object: string, to: Location, turn?: number): Promise<boolean>;
  /** Whether the server moved these, all on one grid, so many columns and rows. */
  shift(objects: string[], by: Cell): Promise<boolean>;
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
  /** What a box caught, to be moved together. */
  group: string[];
  objects: {
    id: string;
    proto: string | null;
    state: string | null;
    value: number | null;
    /** What's written on it. */
    text: string | undefined;
    faceUp: boolean;
    location: Location;
    rolling: boolean;
    /** The middle of what's drawn, as it is now. */
    at: PagePoint;
  }[];
  markers: { location: Location; at: PagePoint }[];
  /** Whether something is at hand to let fall, and the cell it would land in from where the pointer is. */
  drop: { ready: boolean; over: Location | null };
  /** How far round the table the light on the viewer's own cards is from the camera, in degrees. */
  sun: number;
  /** How many times the table has been drawn. */
  drawn: number;
  /** What the table is covered with: what was chosen last only once it's drawn. */
  cover: Cover;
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

/** A press on an empty cell of the viewer's own grid: a box, once it's dragged. */
interface Box {
  from: PointerInput;
  /** The viewer's own grid it's drawn on. */
  zone: string;
  /** The cell it was pressed on, if it was on one. */
  cell: Location | null;
  /** What was chosen when it was pressed: a click brings it there. */
  chosen: string | null;
  /** What's drawn on the page, once it's a box. */
  drawn: HTMLElement | null;
}

/** How long the camera takes from one place to another, in seconds. */
const GLIDE = 0.5;

/** How long the camera stays to show how a turn ended before it goes to the next player's, in ms. */
const LINGER = 1500;

/** What a pointer does that may change what the table looks like. */
const POINTING = ["pointerdown", "pointermove", "pointerup", "pointercancel", "pointerleave", "dblclick", "wheel"] as const;

/** How high what's carried is held over the table. */
const LIFT = 3;

export class TableScene {
  readonly #layout: Layout;
  readonly #manifest: Manifest;
  readonly #hooks: Hooks;
  readonly #renderer: THREE.WebGLRenderer;
  readonly #scene = new THREE.Scene();
  readonly #camera = new THREE.PerspectiveCamera(FIELD, 1, 1, 2000);
  readonly #controls: OrbitControls;
  readonly #items = new Map<string, Item>();
  readonly #things = new THREE.Group();
  readonly #markers = new THREE.Group();
  readonly #art: TableArt;
  /** What the table is covered with, and what the player chose last: the same, once that's drawn. */
  #cover: Cover;
  #chosen: Cover;
  #gone = false;
  #lamps: Lamps;
  readonly #contacts = new Contacts();
  readonly #unsurround: () => void;
  readonly #ray = new THREE.Raycaster();
  readonly #frames = new Frames((dt) => this.#animate(dt));
  /** The table may look different now: has it drawn. */
  readonly #wake = this.#frames.wake;
  readonly #resize: ResizeObserver;
  readonly #assets: Assets;
  readonly #flights = new Flights();
  readonly #falls = new Falls();
  readonly #walks = new Walks();
  readonly #gestures = new Gestures();
  readonly #dropper: Dropper;
  readonly #ghosts = new Ghosts();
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
  /** What's under the mouse, if a click would move it at once: its marker says where to. */
  #preview: string | null = null;
  /** How what's carried is turned, in degrees clockwise. */
  #heldTurn = 0;
  /** A marked loose spot the pack turns, that what's held is over: it shows turned so. */
  #heldSnap: number | null = null;
  /** Held up against an upright grid: facing it this way (radians), standing on edge. */
  #heldWall: number | null = null;
  /** Chosen with a click or a tap. */
  #selected: string | null = null;
  /** Caught in a box on the viewer's own grid: moved together. */
  #group = new Set<string>();
  #box: Box | null = null;
  /** How many pixels of the table's top, right and bottom are under panels that the camera keeps clear of. */
  #over: Covered | null = null;
  /** Whether the camera starts on the zone the viewer's seat has for it, rather than on the whole table. */
  #close = true;
  /** The camera on its way somewhere. */
  #glide: { from: [THREE.Vector3, THREE.Vector3]; to: [THREE.Vector3, THREE.Vector3]; time: number } | null = null;
  /** Whose turn the camera shows, in a game where it follows that. */
  #turn: string | null = null;
  /** Whose it shows next, in a moment. */
  #next: { seat: string; timer: ReturnType<typeof setTimeout> } | null = null;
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
  constructor(container: HTMLElement, manifest: Manifest, assets: Record<string, string>, hooks: Hooks, cover: Cover = { top: "felt", variant: 0 }) {
    this.#manifest = manifest;
    this.#cover = this.#chosen = cover;
    // As each piece of art comes in, what uses it is drawn again.
    this.#assets = new Assets(manifest, assets, () => {
      for (const { cells, art } of this.#art.ownCells) cells.visible = !this.#assets.image(art);
      this.#wake();
      if (this.#last) this.setView(...this.#last);
    });
    // Looks that nothing has yet, too, or they'd come in late when first needed.
    for (const { appearance, states } of Object.values(manifest.prototypes)) {
      for (const look of [appearance, ...Object.values(states ?? {})]) if ("model" in look && look.model) this.#assets.model(look.model);
    }
    this.#layout = new Layout(manifest);
    this.#hooks = hooks;
    this.#dropper = new Dropper(hooks.hints);
    this.#renderer = new THREE.WebGLRenderer({ antialias: true });
    this.#renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.#renderer.shadowMap.enabled = true;
    this.#renderer.shadowMap.type = THREE.PCFShadowMap;
    this.#renderer.toneMapping = THREE.ACESFilmicToneMapping;
    container.append(this.#renderer.domElement);
    this.#renderer.domElement.style.display = "block";
    this.#renderer.domElement.style.touchAction = "none";

    this.#controls = new OrbitControls(this.#camera, this.#renderer.domElement);
    this.#controls.mouseButtons = { LEFT: null, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.ROTATE };
    this.#controls.enableDamping = true;
    this.#controls.maxPolarAngle = Math.PI * 0.45;
    this.#controls.minDistance = 20;
    this.#controls.maxDistance = FARTHEST;
    this.#controls.addEventListener("start", () => (this.#glide = null));
    this.#controls.addEventListener("change", this.#wake);

    this.#scene.background = new THREE.Color("#0d2619");
    this.#scene.add(this.#things, this.#contacts.group, this.#markers, this.#ghosts.group);
    this.#unsurround = surround(this.#renderer, this.#scene);
    this.#lamps = new Lamps(this.#scene, this.#layout);
    this.#art = drawTable(this.#scene, this.#layout, cover);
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
    // Whatever a pointer or a key does to the table, it's drawn after.
    for (const kind of POINTING) canvas.addEventListener(kind, this.#wake);
    window.addEventListener("keydown", this.#wake);
    // A page that comes back from the background may have lost its picture.
    document.addEventListener("visibilitychange", this.#wake);
    canvas.addEventListener("webglcontextrestored", this.#wake);
    this.#resize = new ResizeObserver(() => this.#fit(container));
    this.#resize.observe(container);
    this.#fit(container);
    this.#wake();
  }

  dispose() {
    this.#gone = true;
    this.#frames.stop();
    clearTimeout(this.#next?.timer);
    this.#assets.dispose();
    this.#resize.disconnect();
    window.removeEventListener("keydown", this.#key);
    window.removeEventListener("keydown", this.#wake);
    document.removeEventListener("visibilitychange", this.#wake);
    this.#controls.dispose();
    this.#unsurround();
    this.#art.dispose();
    this.#ghosts.dispose();
    this.#contacts.dispose();
    this.#lamps.dispose();
    this.#box?.drawn?.remove();
    this.#renderer.dispose();
    this.#renderer.domElement.remove();
  }

  /** Covers the table with something else: at once if it's drawn, else once it is, unless another is chosen meanwhile. */
  cover(cover: Cover) {
    this.#chosen = cover;
    const drawing = drawCover(cover);
    if (!drawing) return this.#coverWith(cover);
    void drawing.then((drawn) => {
      if (drawn && this.#chosen === cover && !this.#gone) this.#coverWith(cover);
    });
  }

  #coverWith(cover: Cover) {
    if (cover.top === this.#cover.top && cover.variant === this.#cover.variant) return;
    this.#cover = cover;
    this.#art.cover(cover);
    this.#wake();
  }

  // ---------------------------------------------------------------- the camera

  /** Puts the camera behind a seat (or the first one, to watch), and the lamps with it. */
  #look(seat: string | null) {
    const side = this.#layout.seatSide(seat);
    for (const label of this.#art.labels) label.rotation.y = yawOf(side);
    this.#lamps.shineFor(side);
    const { position, target } = this.#framing(seat);
    this.#glide = null;
    this.#camera.position.set(...position);
    this.#controls.target.set(...target);
    this.#controls.update();
    this.#framed = { position: this.#camera.position.clone(), target: this.#controls.target.clone() };
    this.#wake();
  }

  /** Moves what's round the table to where its players sit now: their names and the lamps. */
  #sitAgain() {
    this.#art.sit();
    this.#lamps.dispose();
    this.#lamps = new Lamps(this.#scene, this.#layout);
    this.#lamps.shineFor(this.#layout.seatSide(this.#viewer ?? null));
  }

  /** Where the camera belongs for a seat: close to what it has for that, or behind it. */
  #framing(seat: string | null) {
    const side = this.#layout.seatSide(seat);
    const focus = (this.#close ? focusOf(this.#manifest, seat, this.#turn) : undefined) ?? this.#layout.inSight(side);
    const aspect = this.#camera.aspect || 1;
    return focus ? closeUp(this.#layout, focus, side, aspect, this.#screen, this.#covered()) : framing(this.#layout, side, aspect, this.#screen);
  }

  /** How much of the picture is under panels. */
  #covered(): Covered | null {
    const { clientWidth: w, clientHeight: h } = this.#renderer.domElement;
    const over = this.#over;
    return over && w && h ? { top: over.top / h, right: over.right / w, bottom: over.bottom / h } : null;
  }

  /**
   * Panels lie over this many pixels of the table's edges: the camera moves to keep what
   * it starts on clear of them, unless the player has put it elsewhere.
   */
  keepClear(over: Covered | null) {
    if (JSON.stringify(over) === JSON.stringify(this.#over)) return;
    this.#over = over;
    this.#slide();
    if (this.#viewer !== undefined && !this.#lookedAround()) this.#glideTo(this.#framing(this.#viewer));
  }

  /** Draws the middle of the picture in the middle of what no panel covers, across. */
  #slide() {
    const { clientWidth: w, clientHeight: h } = this.#renderer.domElement;
    if (this.#over?.right) this.#camera.setViewOffset(w, h, this.#over.right / 2, 0, w, h);
    else this.#camera.clearViewOffset();
    this.#wake();
  }

  /** Takes the camera to the zone the viewer's seat has for it, or back from it to see the whole table. */
  lookClose(close: boolean) {
    if (close === this.#close) return;
    this.#close = close;
    this.#glideTo(this.#framing(this.#viewer ?? null));
  }

  /**
   * Takes the camera to whoever's turn it is, if the game wants that: after a moment, for
   * the last turn's end to be seen, but at once if dice are thrown. Once nobody has a turn
   * it stays where it is.
   */
  #follow(active: readonly string[], rolling: boolean) {
    if (!this.#manifest.followTurn) return;
    const seat = active.find((s) => s === this.#viewer) ?? active[0];
    if (this.#next && (this.#next.seat !== seat || rolling)) {
      clearTimeout(this.#next.timer);
      this.#next = null;
    }
    if (seat === undefined || seat === this.#turn || this.#next) return;
    const go = () => {
      this.#next = null;
      this.#turn = seat;
      if (this.#close) this.#glideTo(this.#framing(this.#viewer ?? null));
    };
    if (this.#turn === null || rolling) go();
    else this.#next = { seat, timer: setTimeout(go, LINGER) };
  }

  #glideTo({ position, target }: Framing) {
    const to: [THREE.Vector3, THREE.Vector3] = [new THREE.Vector3(...position), new THREE.Vector3(...target)];
    this.#glide = { from: [this.#camera.position.clone(), this.#controls.target.clone()], to, time: 0 };
    this.#framed = { position: to[0].clone(), target: to[1].clone() };
    this.#wake();
  }

  /** Whether the player turned, slid or zoomed the camera since it was last put behind their seat. */
  #lookedAround() {
    if (this.#glide) return false;
    const { position, target } = this.#framed;
    return position.distanceTo(this.#camera.position) > 0.01 || target.distanceTo(this.#controls.target) > 0.01;
  }

  #fit(container: HTMLElement) {
    const { clientWidth: w, clientHeight: h } = container;
    if (!w || !h) return;
    this.#renderer.setSize(w, h);
    this.#camera.aspect = w / h;
    this.#slide();
    this.#camera.updateProjectionMatrix();
    // A window made narrower or wider wants the camera elsewhere, unless the
    // player chose where it is. A phone turned on its side does in any case.
    const screen = screenOf(w, h);
    if (screen === this.#screen && this.#lookedAround()) return;
    this.#screen = screen;
    if (this.#viewer !== undefined) this.#look(this.#viewer);
  }

  /** For a picture of the table: the camera here, looking there, and nothing marked on the cloth. */
  pose(position: [number, number, number], target: [number, number, number]) {
    for (const mark of this.#art.marks) mark.visible = false;
    this.#controls.minDistance = 1;
    this.#camera.position.set(...position);
    this.#controls.target.set(...target);
    this.#controls.update();
    this.#wake();
  }

  /** Whether some of the pack's art is still on its way. */
  get loading(): boolean {
    return this.#assets.loading;
  }

  // ---------------------------------------------------------------- objects

  /**
   * Shows the objects as the server last described them. `now` is the room's
   * clock when it did, for dice thrown a moment ago. `rules`: whether they're
   * on; without them nothing is put at hand, and things are moved by dragging.
   * `active`: whose turn it is.
   */
  setView(
    objects: readonly ClientObject[],
    viewer: string | null,
    rolling: readonly Rolling[],
    poses: Record<string, Pose>,
    canAct: boolean,
    now: number,
    rules: boolean,
    active: readonly string[] = [],
  ) {
    // Drawn again only because some art came in: nothing to ask the server.
    const news = this.#last?.[0] !== objects || this.#last[1] !== viewer || this.#last[4] !== canAct || this.#last[6] !== rules;
    this.#last = [objects, viewer, rolling, poses, canAct, now, rules, active];
    this.#wake();
    const moved = this.#layout.sit(objects);
    if (moved) this.#sitAgain();
    if (viewer !== this.#viewer) {
      this.#viewer = viewer;
      this.#look(viewer);
    } else if (moved && viewer !== undefined && !this.#lookedAround()) this.#glideTo(this.#framing(viewer));
    this.#follow(active, rolling.length > 0);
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
    const went: { item: Item; was: Location }[] = [];
    for (const object of shown) gone.delete(object.id);
    for (const object of shown) {
      const target = spots.get(object.id)!;
      const key = `${object.proto} ${object.state} ${object.text} ${this.#shownValue(object)} ${this.#rolling.has(object.id)} ${this.#assets.version}`;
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
          root.quaternion.copy(this.#turnAt(object, target));
        }
        this.#items.set(object.id, item);
      }
      const was = item.object.location;
      item.object = object;
      item.target = target;
      if (sameLocation(was, object.location)) continue;
      this.#falls.stop(object.id);
      this.#walks.stop(object.id);
      went.push({ item, was });
      const mouth = this.#fallsIn(was, object.location);
      if (mouth) {
        item.held = null;
        const end = { position: new THREE.Vector3(target.x, target.y, target.z), quaternion: this.#turnAt(object, target) };
        this.#falls.start(object.id, item.root, mouth, end);
      }
    }
    this.#walk(went);
    for (const [alias, item] of gone) {
      this.#falls.stop(alias);
      this.#walks.stop(alias);
      this.#things.remove(item.root);
      this.#items.delete(alias);
    }
    if (this.#selected && !this.#items.has(this.#selected)) this.#clearSelection();
    if (!canAct) this.#clearSelection();
    this.#group = new Set([...this.#group].filter((id) => this.#mine(id)));
    if (!canAct) this.#group.clear();
    this.#showGhosts();
    // Any change may change where the chosen thing can go: a button's, too, that moves nothing.
    const showing = this.#selected ?? this.#preview;
    if (showing && !this.#gestures.pressed) this.#askHints(showing);
    if (news) this.#offer();
    this.#chooseReady();
  }

  /** Sends what moved on a grid with routes on its way, but for what a player carried there. */
  #walk(moved: readonly { item: Item; was: Location }[]) {
    /** When whoever is going to a place gets there, in ms. */
    const arrivals: { at: Location; in: number }[] = [];
    const ways = moved.flatMap(({ item, was }) => {
      if (item.held) return [];
      const { object, root, target } = item;
      const way = wayBetween(this.#layout, was, object.location, Math.hypot(root.position.x - target.x, root.position.z - target.z));
      if (way) arrivals.push({ at: object.location, in: way.duration });
      return way ? [{ item, was, way }] : [];
    });
    for (const { item, was, way } of ways) {
      const wait = Math.max(0, ...arrivals.filter((a) => sameLocation(a.at, was)).map((a) => a.in));
      this.#walks.start(item.object.id, item.root, way, wait);
    }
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

  /** How something is turned on its spot: a d6 with its value up. */
  #turnAt(object: ClientObject, spot: Spot): THREE.Quaternion {
    const q = quaternion(spot, this.#isCard(object));
    const up = faceUp(this.#lookOf(object), object.value);
    return up ? q.multiply(up) : q;
  }

  /** A pose as if everything lay on its base: a die's says which face is up, too. */
  #lying(object: ClientObject, pose: Pose): Pose {
    const up = faceUp(this.#lookOf(object), object.value);
    if (!up) return pose;
    const { x, y, z, w } = new THREE.Quaternion(pose[3], pose[4], pose[5], pose[6]).multiply(up.invert());
    return [pose[0], pose[1], pose[2], x, y, z, w];
  }

  /** A pose's turn, for drawing: a face-down card lies on its back in it. */
  #poseQuaternion(object: ClientObject, pose: Pose): THREE.Quaternion {
    const q = new THREE.Quaternion(pose[3], pose[4], pose[5], pose[6]);
    if (this.#isCard(object) && !object.faceUp) q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI));
    return q;
  }

  /**
   * The value to draw something with. None for a d6: it's drawn in its own frame, 1 up,
   * 2 on +X, 3 on +Z, and how it's turned says which face is up, on its spot as in its
   * flight and where it landed.
   */
  #shownValue(object: ClientObject): number | null {
    return this.#rolling.has(object.id) || faceUp(this.#lookOf(object), object.value) ? null : object.value;
  }

  #mesh(object: ClientObject, from?: THREE.Object3D): THREE.Group {
    const root = new THREE.Group();
    root.add(build(this.#lookOf(object), { ...object, value: this.#shownValue(object) }, this.#assets));
    root.userData.alias = object.id;
    root.userData.footprint = footprint(root, this.#lookOf(object));
    if (from) {
      root.position.copy(from.position);
      root.quaternion.copy(from.quaternion);
    }
    this.#things.add(root);
    return root;
  }

  /** Moves everything on by `dt` seconds, and draws it. Whether anything is still on its way. */
  #animate(dt: number): boolean {
    const k = 1 - Math.exp(-dt * 14);
    const t = performance.now() / 1000;
    let moving = false;
    for (const [alias, item] of this.#items) {
      const { root, target } = item;
      if (item.held) {
        this.#walks.stop(alias);
        // Flat while carried, turned as the carrier turns it (or as the marked
        // spot under it); on edge against a wall; a die keeps the face it shows.
        const held =
          this.#heldWall === null
            ? { ...target, tilt: 0, yaw: yawOf(this.#heldSnap ?? this.#heldTurn) }
            : { ...target, tilt: Math.PI / 2, yaw: this.#heldWall };
        if (approach(root, item.held, this.#turnAt(item.object, held), 1 - Math.exp(-dt * 30), 1 - Math.exp(-dt * 20))) moving = true;
        continue;
      }
      if (this.#flights.follow(alias, root) || this.#falls.follow(alias, root) || this.#walks.follow(alias, root, target)) {
        moving = true;
        continue;
      }
      if (this.#rolling.has(alias)) {
        // In the air until the server lands it, with no path to follow.
        const phase = alias.length + alias.charCodeAt(alias.length - 1);
        root.position.lerp(new THREE.Vector3(target.x, target.y + 4 + Math.abs(Math.sin(t * 7 + phase)) * 3, target.z), k);
        root.rotation.x += dt * 9;
        root.rotation.z += dt * 7;
        moving = true;
        continue;
      }
      const lifted = alias === this.#hover || alias === this.#selected || this.#group.has(alias) ? 0.8 : 0;
      const pose = this.#poses[alias];
      if (pose) {
        if (approach(root, new THREE.Vector3(pose[0], pose[1] + lifted, pose[2]), this.#poseQuaternion(item.object, pose), k)) moving = true;
        continue;
      }
      if (approach(root, new THREE.Vector3(target.x, target.y + lifted, target.z), this.#turnAt(item.object, target), k)) moving = true;
    }
    if (this.#glide) {
      const { from, to } = this.#glide;
      this.#glide.time = Math.min(1, this.#glide.time + dt / GLIDE);
      const along = THREE.MathUtils.smoothstep(this.#glide.time, 0, 1);
      this.#camera.position.lerpVectors(from[0], to[0], along);
      this.#controls.target.lerpVectors(from[1], to[1], along);
      if (this.#glide.time === 1) this.#glide = null;
    }
    // Its slowing down after a push counts, too.
    if (this.#controls.update() || this.#glide) moving = true;
    this.#camera.near = nearest(this.#camera.position.length(), this.#layout);
    this.#camera.updateProjectionMatrix();
    for (const { root } of this.#items.values()) this.#contacts.add(root, root.userData.footprint as Footprint, this.#floor);
    this.#contacts.draw();
    this.#renderer.render(this.#scene, this.#camera);
    return moving;
  }

  readonly #floor = (x: number, z: number) => this.#layout.floor(x, z);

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
    const round = (position: THREE.Vector3) => THREE.MathUtils.radToDeg(Math.atan2(position.x, position.z));
    return {
      viewer: this.#viewer ?? null,
      selected: this.#selected,
      group: [...this.#group],
      objects: [...this.#items.values()].map(({ object, root }) => ({
        id: object.id,
        proto: object.proto,
        state: object.state,
        value: object.value,
        text: object.text,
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
      sun: THREE.MathUtils.euclideanModulo(round(this.#lamps.behind) - round(this.#camera.position), 360),
      drawn: this.#frames.drawn,
      cover: this.#cover,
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
    this.#wake();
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
    this.#dropper.shade(
      this.#scene,
      { position: new THREE.Vector3(spot.x, spot.y, spot.z), quaternion: quaternion(spot, this.#isCard(item.object)) },
      () => build(this.#lookOf(item.object), item.object, this.#assets),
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

  // ---------------------------------------------------------------- arranging one's own grid

  /** Where something is on the viewer's own grid, if it's there. */
  #mine(alias: string): Location | null {
    const item = this.#items.get(alias);
    return item ? ownCell(this.#layout, item.object.location, this.#viewer) : null;
  }

  /** The point on the table under the pointer. */
  #floorUnder() {
    const { origin: o, direction: d } = this.#ray.ray;
    return this.#layout.onFloor([o.x, o.y, o.z], [d.x, d.y, d.z]);
  }

  /** The place on the table under the pointer. */
  #placeUnder(): Location | null {
    const at = this.#floorUnder();
    return at && this.#layout.locate(...at, this.#viewer ?? null, 0);
  }

  /** Where on the viewer's own grid the pointer is, if nothing's right under it: the start of a box. */
  #emptySpot(): Pick<Box, "zone" | "cell"> | null {
    const at = this.#floorUnder();
    const zone = at && ownGrid(this.#layout, at, this.#viewer);
    const under = this.#placeUnder();
    const cell = under && ownCell(this.#layout, under, this.#viewer);
    return zone && !this.#pick() && !(cell && this.#count(cell)) ? { zone, cell } : null;
  }

  /** Marks what's chosen on the viewer's own grid; while it's carried, where it would land. */
  #showGhosts() {
    this.#wake();
    const pressed = this.#gestures.dragging ? this.#gestures.pressed : null;
    const objects = [...this.#items.values()].map((i) => i.object);
    const ghost = (location: Location, look: "chosen" | "lands" | "blocked", above: number) => {
      const anchor = this.#layout.anchor(location, 0);
      const zone = "zone" in location ? this.#layout.zone(location.zone) : undefined;
      if (!anchor || zone?.kind !== "grid") return [];
      return [{ at: [anchor[0], anchor[1] + above, anchor[2]] as const, turn: zone.rotation ?? 0, side: zone.cell * 0.96, look }];
    };
    if (pressed) {
      this.#aimAtPointer();
      const to = this.#placeUnder();
      const cell = to && ownCell(this.#layout, to, this.#viewer);
      if (!cell) return this.#ghosts.show([]);
      const by = this.#group.has(pressed) ? stepsTo(this.#items.get(pressed)!.object.location, cell) : null;
      // On its own, it may go where another is: the rules may have them change places.
      const lands = by ? landings(this.#layout, objects, this.#group, by) : [{ location: cell, free: true }];
      return this.#ghosts.show(lands.flatMap((l) => ghost(l.location, l.free ? "lands" : "blocked", 0.12)));
    }
    const chosen = this.#group.size ? [...this.#group] : this.#selected ? [this.#selected] : [];
    this.#ghosts.show(
      chosen.flatMap((id) => {
        const at = this.#mine(id);
        const item = this.#items.get(id);
        return at && item ? ghost(at, "chosen", thickness(this.#lookOf(item.object)) + 0.9) : [];
      }),
    );
  }

  #aimAtPointer() {
    if (this.#pointer) this.#aim(this.#pointer);
  }

  /** Moves these together. They stay where they were put down until the server says where they are. */
  async #shift(objects: string[], by: Cell) {
    const items = objects.flatMap((id) => this.#items.get(id) ?? []);
    const ok = await this.#hooks.shift(objects, by);
    if (ok) setTimeout(() => items.forEach((i) => this.#drop(i)), 400);
    else items.forEach((i) => this.#drop(i));
  }

  /** The box as it's drawn now, and what it catches. */
  #drawBox(box: Box, to: PointerInput) {
    const canvas = this.#renderer.domElement;
    if (!box.drawn) {
      box.drawn = document.createElement("div");
      box.drawn.style.cssText =
        "position:absolute;pointer-events:none;border:1.5px dashed #ffd873;border-radius:6px;background:rgb(255 216 115 / 0.14)";
      canvas.parentElement?.append(box.drawn);
    }
    const rect = canvas.getBoundingClientRect();
    const [x, y] = [Math.min(box.from.x, to.x), Math.min(box.from.y, to.y)];
    Object.assign(box.drawn.style, {
      left: `${x - rect.left}px`,
      top: `${y - rect.top}px`,
      width: `${Math.abs(to.x - box.from.x)}px`,
      height: `${Math.abs(to.y - box.from.y)}px`,
    });
    const caught = [...this.#items.values()].filter(({ object, root }) => {
      const own = this.#mine(object.id);
      const inIt = own && "zone" in own && own.zone === box.zone;
      return inIt && inBox(this.#onPage(root.position), [box.from.x, box.from.y], [to.x, to.y]);
    });
    this.#group = new Set(caught.map((i) => i.object.id));
    this.#showGhosts();
  }

  /** The box is done with: the camera's free again. */
  #endBox(): Box | null {
    const box = this.#box;
    box?.drawn?.remove();
    this.#box = null;
    if (box) this.#controls.enabled = true;
    return box;
  }

  #clearGroup() {
    this.#group.clear();
    this.#showGhosts();
  }

  /** A second finger means the camera, not a drop or a box. */
  #second = (e: PointerEvent) => {
    if (this.#box && e.pointerId !== this.#box.from.id) {
      this.#endBox();
      this.#clearGroup();
    }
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
    // An empty spot on one's own grid is just that, though a finger on it touches the ones beside it.
    const empty = this.#emptySpot();
    if (empty) {
      this.#box = { from: input(e), ...empty, chosen: selected, drawn: null };
      this.#clearSelection();
      this.#controls.enabled = false;
      this.#renderer.domElement.setPointerCapture(e.pointerId);
      return;
    }
    const alias = this.#under(e, () => this.#pick());
    if (!alias || !this.#group.has(alias)) this.#clearGroup();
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
    if (this.#box?.from.id === e.pointerId) {
      this.#endBox();
      return this.#clearGroup();
    }
    if (this.#dropper.pointer === e.pointerId) {
      this.#endAim();
      this.#leave();
      return;
    }
    const alias = this.#gestures.cancel(e.pointerId);
    if (alias === null) return;
    this.#controls.enabled = true;
    this.#drop(this.#items.get(alias));
    for (const id of this.#group) this.#drop(this.#items.get(id));
    this.#clearSelection();
    this.#chooseReady();
  };

  #move = (e: PointerEvent) => {
    if (this.#box) {
      const now = input(e);
      if (now.id === this.#box.from.id && (this.#box.drawn || dragged(this.#box.from, now))) this.#drawBox(this.#box, now);
      return;
    }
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
      this.#show(this.#hover);
      this.#renderer.domElement.style.cursor = marked ? "pointer" : this.#hover ? "grab" : "";
    }
    if (means === "drag") this.#carry(e);
  };

  /** Shows where a click would send what's under the mouse, if one click is all it takes. */
  #show(alias: string | null) {
    if (this.#selected || alias === this.#preview) return;
    const item = alias ? this.#items.get(alias) : undefined;
    const quick = item && this.#isQuick(item);
    if (this.#preview) {
      this.#clearSelection();
      this.#chooseReady();
    }
    if (!quick) return;
    this.#preview = alias;
    this.#askHints(alias!);
  }

  /** Whether one click is enough for something: with the rules on, if the pack says so. */
  #isQuick(item: Item): boolean {
    const { proto } = item.object;
    return !!this.#last?.[6] && !!proto && !!this.#manifest.prototypes[proto]?.quick;
  }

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
      this.#heldTurn = pose ? turnOf(this.#lying(item.object, pose)) : this.#layout.seatSide(this.#viewer ?? null);
    }
    this.#heldWall = wall?.yaw ?? null;
    this.#heldSnap = wall || this.#hintsFor !== alias ? null : snapTurn(this.#shown, [at.x, at.z], this.#layout, this.#lookOf(item.object));
    item.held = at;
    // The rest of what moves together keeps its place beside it.
    if (this.#group.has(alias)) {
      for (const id of this.#group) {
        const other = this.#items.get(id);
        if (!other || other === item) continue;
        other.held = new THREE.Vector3(at.x + other.target.x - item.target.x, at.y, at.z + other.target.z - item.target.z);
      }
    }
    this.#pointer = { clientX: e.clientX, clientY: e.clientY };
    this.#showGhosts();
  }

  #up = async (e: PointerEvent) => {
    if (this.#box) {
      if (e.pointerId !== this.#box.from.id) return;
      const { cell, chosen, drawn } = this.#endBox()!;
      if (drawn) return;
      // A click: what was chosen goes there. A group is let go of.
      this.#clearGroup();
      if (cell && chosen && this.#mine(chosen)) await this.#send(chosen, cell);
      return;
    }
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
    if (this.#group.has(release.alias)) {
      if (release.kind === "drop") return this.#putGroupDown(e, release.alias);
      this.#group.clear();
    }
    switch (release.kind) {
      case "double":
        // The first tap has done it.
        if (item && this.#isQuick(item)) return;
        this.#clearSelection();
        if (item) this.#act(item);
        return;
      case "tap":
        if (item && this.#isQuick(item)) return this.#quick(item);
        this.#choose(release.alias);
        // It can't go anywhere: back to what's ready to be put down, if anything is.
        void this.#hints?.then((hints) => {
          if (hints.length || this.#selected !== release.alias || !this.#ready()) return;
          this.#clearSelection();
          this.#chooseReady();
        });
        return;
      case "drop":
        // Put back on its cell, though the pointer may be over the next one: a tall
        // piece held by its head is, from where the camera looks.
        if (release.back && item && "cell" in item.object.location) {
          this.#drop(item);
          this.#clearSelection();
          return this.#chooseReady();
        }
        return this.#putDown(e, release.alias, item);
    }
  };

  /** Puts down what was carried together: each as far from where it was as the one the pointer holds. */
  async #putGroupDown(e: PointerEvent, alias: string) {
    this.#aim(e);
    const to = this.#placeUnder();
    const by = to && stepsTo(this.#items.get(alias)!.object.location, to);
    this.#clearSelection();
    if (by && (by.col || by.row)) return this.#shift([...this.#group], by);
    for (const id of this.#group) this.#drop(this.#items.get(id));
  }

  /** One click was enough: sends something to the one place it can go, or throws a die that has none. */
  async #quick(item: Item) {
    const alias = item.object.id;
    const asked = this.#hints;
    this.#choose(alias);
    const hints = (await asked) ?? [];
    // There's a choice to make.
    if (hints.length > 1) return;
    // Unless something else was clicked meanwhile: then each still goes where it was sent.
    const still = this.#selected === alias;
    if (still) this.#clearSelection();
    if (hints.length) await this.#send(alias, hints[0]!);
    else if (!still) return;
    else if (this.#lookOf(item.object).shape === "die") this.#act(item);
    else this.#chooseReady();
  }

  /** Puts what was carried down where the pointer let go: where it says, or back. */
  async #putDown(e: PointerEvent, alias: string, item: Item | undefined) {
    this.#aim(e);
    const wall = this.#onWall();
    const { origin: o, direction: d } = this.#ray.ray;
    const at = this.#layout.onFloor([o.x, o.y, o.z], [d.x, d.y, d.z]);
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

  /** What a drop at this point means: back where it was, the marked place it's on, or else whatever is there. */
  #where(hints: readonly Location[], item: Item, at: readonly [number, number]): Location {
    const mine = [...this.#items.values()].filter((i) => this.#ownHand(i.object.location)).length;
    const under = this.#layout.locate(...at, this.#viewer ?? null, mine);
    if ("free" in under && this.#freehand(item.object.id)) return { ...under, turn: this.#heldTurn };
    return dropOn(hints, at, item.object.location, under, this.#layout, (l) => this.#count(l), this.#lookOf(item.object));
  }

  /** How far something that goes down just where it's let go turns at a time, if it's such a thing. */
  #freehand(alias: string | null): number | undefined {
    const proto = alias && this.#items.get(alias)?.object.proto;
    return proto ? this.#manifest.prototypes[proto]?.freehand : undefined;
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
    this.#wake();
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
      this.#wake();
    });
  }

  /** Chooses an object, and says what can be done to it. */
  #choose(alias: string) {
    this.#selected = alias;
    this.#showGhosts();
    const item = this.#items.get(alias);
    const shape = item ? appearanceOf(this.#manifest, item.object)?.shape : undefined;
    this.#hooks.chosen?.({ alias, flip: shape === "card", roll: shape === "die" });
  }

  /** Something of the viewer's that the pack has chosen for them, waiting in an area: the last there, so the rest stay put. */
  #ready(): string | null {
    let last: string | null = null;
    for (const { object } of this.#items.values()) {
      if (!object.proto || object.owner !== this.#viewer || !this.#manifest.prototypes[object.proto]?.ready) continue;
      if ("zone" in object.location && this.#layout.zone(object.location.zone)?.kind === "area") last = object.id;
    }
    return last;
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
    this.#preview = null;
    this.#hintsFor = null;
    this.#hints = null;
    this.#shown = [];
    clearMarkers(this.#markers);
    this.#showGhosts();
  }

  #double = (e: MouseEvent) => {
    // Touch screens get double taps of their own (some send this too).
    if (!this.#canAct || !this.#gestures.doubleClick(performance.now())) return;
    if (performance.now() - this.#droppedAt < DOUBLE_TAP_MS) return;
    this.#aim(e);
    const alias = this.#pick();
    const item = alias ? this.#items.get(alias) : undefined;
    // For what one click is enough for, the first has done it.
    if (!item || this.#isQuick(item)) return;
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
      this.#endBox();
      this.#clearGroup();
      this.#clearSelection();
      if (this.#dropper.pointer !== null) this.#endAim();
    }
    // Q and E turn what's being carried.
    const turn = this.#gestures.dragging ? turned(this.#heldTurn, e.key, this.#freehand(this.#gestures.pressed)) : null;
    if (turn !== null) {
      this.#heldTurn = turn;
      return;
    }
    // The arrows move what's chosen on one's own grid.
    const by = ARROWS[e.key];
    const chosen = this.#group.size ? [...this.#group] : this.#selected && this.#mine(this.#selected) ? [this.#selected] : [];
    if (by && chosen.length && this.#canAct && !this.#gestures.pressed) {
      e.preventDefault();
      void this.#shift(chosen, by);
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

/** Closer than this to where it's going, something is there: in centimetres, and as an angle in radians. */
const THERE = 0.005;

/** Brings something part of the way to a place and a turn, and for the last bit, there. Whether it's still on its way. */
function approach(root: THREE.Object3D, position: THREE.Vector3, turn: THREE.Quaternion, part: number, turned = part): boolean {
  root.position.lerp(position, part);
  root.quaternion.slerp(turn, turned);
  if (root.position.distanceTo(position) > THERE || root.quaternion.angleTo(turn) > THERE) return true;
  root.position.copy(position);
  root.quaternion.copy(turn);
  return false;
}

/** A spot's turn: its yaw, its lean, and for a face-down card, a flip. */
function quaternion(spot: Spot, card: boolean): THREE.Quaternion {
  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), spot.yaw);
  q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), spot.tilt));
  if (card && !spot.faceUp) q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI));
  return q;
}
