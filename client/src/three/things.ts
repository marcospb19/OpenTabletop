// What objects look like in 3D, built from their appearance, with the pack's
// art where it has some. Without it, cards are painted from their names,
// boards are plain wood, and models named like chess pieces are turned on a
// lathe.

import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import type { Appearance } from "../lib/protocol";
import { cardBack, cardFace, dieFace, isDark } from "./paint.ts";

/** The pack's art, where it has it and it has come in. */
export interface Art {
  image(name: string, side?: number): THREE.Texture | null;
  card(sheet: string, index: number): THREE.Texture | null;
  back(sheet: string): THREE.Texture | null;
  model(name: string): THREE.Object3D | null;
  written(text: string, ink: string, aspect: number): THREE.Texture | null;
}

/** What there is to an object that shows. */
export interface Shown {
  proto: string | null;
  value: number | null;
  text?: string | undefined;
}

// Cache for shapes/surfaces that were already built but can be shared
// E.g. cards. We don't need many different instances of a card in GPU memory,
// even if we have several of them in-game, so this helps performance
//
// Each table has its own cache, since three.js links surfaces to the
// table that drew them, so one cache for all would keep old tables in memory
const caches = new WeakMap<Art, Map<string, THREE.BufferGeometry | THREE.Material>>();

// Looks up `key` in the table's cache. If it isn't there yet, creates it and saves it for next time
function getOrCreate<T extends THREE.BufferGeometry | THREE.Material>(art: Art, key: string, create: () => T): T {
  let cache = caches.get(art);
  if (!cache) {
    cache = new Map();
    caches.set(art, cache);
  }

  const existing = cache.get(key) as T | undefined;
  if (existing) return existing;

  const created = create();
  cache.set(key, created);
  return created;
}

// A surface that takes in a light
const surface = (art: Art, look: THREE.MeshStandardMaterialParameters) =>
  getOrCreate(art, `lit ${sayLook(look)}`, () => new THREE.MeshStandardMaterial(look));

// A surface that looks the same in any light
const unlit = (art: Art, look: THREE.MeshBasicMaterialParameters) =>
  getOrCreate(art, `unlit ${sayLook(look)}`, () => new THREE.MeshBasicMaterial(look));

const sayLook = ({ map, ...rest }: THREE.MeshBasicMaterialParameters) => `${map?.uuid} ${JSON.stringify(rest)}`;

/**
 * How rough each kind of thing is says how clearly the room shows in it: pieces
 * and dice are a bit polished, cards aren't. What has a picture or signs to read
 * is rougher than it might be, or from a low angle a window's reflection hides them.
 */
const plain = (art: Art, color: string, roughness = 0.6) => surface(art, { color, roughness, metalness: 0.05 });

/** How many times as wide as it's high the line written on a card may be. */
const LINE = 4.6;

/**
 * A card, lying face up with its top edge toward -Z. With a thickness it's a
 * tile (a domino): a block, its face on top and the sheet's back underneath.
 * What's written on it goes across its middle.
 */
function card(a: Extract<Appearance, { shape: "card" }>, { proto, text }: Shown, art: Art): THREE.Object3D {
  const [w, d] = a.size;
  const group = new THREE.Group();
  const aspect = d / w;
  const back = art.back(a.sheet) ?? cardBack(aspect);
  const thick = a.thickness ?? 0.04;
  const face = new THREE.Mesh(
    new THREE.PlaneGeometry(w, d),
    surface(art, {
      map: proto ? (art.card(a.sheet, a.index) ?? cardFace(proto, aspect)) : back,
      roughness: a.thickness ? 0.65 : 0.9,
      transparent: true,
      alphaTest: 0.5,
    }),
  );
  face.rotation.x = -Math.PI / 2;
  face.position.y = thick / 2 + 0.001;
  const under = new THREE.Mesh(
    new THREE.PlaneGeometry(w, d),
    surface(art, { map: back, roughness: a.thickness ? 0.65 : 0.9, transparent: true, alphaTest: 0.5 }),
  );
  under.rotation.x = Math.PI / 2;
  under.position.y = -thick / 2 - 0.001;
  // Thinner than the faces are apart, so that from afar they don't fight its top
  // and bottom: closer than about 0.01, the depth buffer can't tell them apart.
  const edge = a.thickness
    ? new THREE.Mesh(new THREE.BoxGeometry(w * 0.99, thick - 0.04, d * 0.995), plain(art, "#f3f1ea", 0.65))
    : new THREE.Mesh(new THREE.BoxGeometry(w * 0.96, 0.03, d * 0.97), plain(art, "#f3f1ea", 0.9));
  group.add(face, under, edge);
  const line = text ? art.written(text, a.ink ?? "#26221d", LINE) : null;
  if (line) {
    const wide = w * 0.88;
    const words = new THREE.Mesh(
      new THREE.PlaneGeometry(wide, wide / LINE),
      // Not shared, or the table would keep every line there has been
      new THREE.MeshStandardMaterial({ map: line, roughness: 0.9, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    );
    words.rotation.x = -Math.PI / 2;
    words.position.y = thick / 2 + 0.01;
    words.renderOrder = 1;
    group.add(words);
  }
  return group;
}

// Drawn at 2048 pixels, each picture takes 22 MB of GPU memory, even if it's a simple vector art image
//
// Tokens are only a few centimeters wide, so theirs are drawn at 512, which takes 1.4 MB
// and looks the same from as close as the camera gets
const TOKEN_SIDE = 512;

function token(a: Extract<Appearance, { shape: "token" }>, art: Art): THREE.Object3D {
  const r = a.diameter / 2;
  const color = a.color ?? "#999";
  const group = new THREE.Group();
  const top = a.image ? art.image(a.image, TOKEN_SIDE) : null;
  const side = plain(art, color, 0.52);
  // Its image on top, if it has one; then it needs no ring.
  const faces = top ? [side, surface(art, { map: top, roughness: 0.65 }), side] : side;
  const geometry = new THREE.CylinderGeometry(r, r, a.height, a.sides ?? 40);
  if (top) upright(geometry, r);
  const body = new THREE.Mesh(geometry, faces);
  group.add(body);
  if (!a.sides) group.add(...rimLines(r, a.height, color, art));
  // One with an image has no ring, not even while the image is loading.
  if (a.image) return group;
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(r * 0.62, r * 0.06, 8, 40),
    plain(art, a.ring ?? (isDark(color) ? "#444" : "#ccc"), 0.28),
  );
  ring.rotation.x = Math.PI / 2;
  ring.position.y = a.height / 2;
  group.add(ring);
  return group;
}

/** Thin dark lines round a chip's top and bottom edges, just proud of it so they don't fight. */
function rimLines(r: number, height: number, color: string, art: Art): THREE.Mesh[] {
  const width = Math.min(r * 0.03, height * 0.15);
  const out = 0.012;
  const y = height / 2;
  // The top one: up the side, then in over the top.
  const profile = [
    new THREE.Vector2(r + out, y - width),
    new THREE.Vector2(r + out, y + out),
    new THREE.Vector2(r - width, y + out),
  ];
  // Unlit: under the light the top one would shine as bright as the chip, and the bottom one go black.
  const dark = unlit(art, { color: new THREE.Color(color).multiplyScalar(0.2) });
  const top = new THREE.Mesh(new THREE.LatheGeometry(profile, 40), dark);
  const bottom = top.clone();
  bottom.rotation.x = Math.PI;
  return [top, bottom];
}

/**
 * Maps a cylinder's top cap so its image reads upright from the +Z edge: the
 * image's top away from that seat, its right to +X. (three.js maps the cap with
 * the image's top toward +X.) A tile's corners at ±Z land on the image's top and
 * bottom middle, so a hexagon tile shows a pointy-topped hexagon drawn in a square.
 */
function upright(geometry: THREE.CylinderGeometry, r: number) {
  const cap = geometry.groups[1];
  const index = geometry.index;
  if (!cap || !index) return;
  const position = geometry.getAttribute("position");
  const uv = geometry.getAttribute("uv");
  for (let i = cap.start; i < cap.start + cap.count; i++) {
    const v = index.getX(i);
    uv.setXY(v, position.getX(v) / (2 * r) + 0.5, -position.getZ(v) / (2 * r) + 0.5);
  }
  uv.needsUpdate = true;
  // Sharing goes by a shape's name and size. Without a name of its own, this could be
  // swapped for a plain cylinder of the same size, and its image would show sideways.
  geometry.name = "upright";
}

/** Which face of a d6 points up: +y is 1, and the opposite sides add up to 7. */
const UP: Record<number, THREE.Euler> = {
  1: new THREE.Euler(0, 0, 0),
  6: new THREE.Euler(Math.PI, 0, 0),
  2: new THREE.Euler(0, 0, Math.PI / 2),
  5: new THREE.Euler(0, 0, -Math.PI / 2),
  3: new THREE.Euler(-Math.PI / 2, 0, 0),
  4: new THREE.Euler(Math.PI / 2, 0, 0),
};

/** The turn that brings a d6's face up from its own frame, where 1 is; null for what's on no d6. */
export function faceUp(a: Appearance, value: number | null): THREE.Quaternion | null {
  const turn = a.shape === "die" && a.sides === 6 && value !== null ? UP[value] : undefined;
  return turn ? new THREE.Quaternion().setFromEuler(turn) : null;
}

function die(a: Extract<Appearance, { shape: "die" }>, value: number | null, art: Art): THREE.Object3D {
  const color = a.color ?? "#f5f2ea";
  const group = new THREE.Group();
  if (a.sides === 6) {
    // BoxGeometry's faces: +x, -x, +y, -y, +z, -z.
    const faces = [2, 5, 1, 6, 3, 4].map(
      (n) => surface(art, { map: dieFace(n, color), roughness: 0.3 }),
    );
    const cube = new THREE.Mesh(new RoundedBoxGeometry(a.size, a.size, a.size, 4, a.size * 0.12), faces);
    cube.rotation.copy(UP[value ?? 1]!);
    group.add(cube);
    return group;
  }
  const r = a.size * 0.6;
  const geometry =
    a.sides === 4
      ? new THREE.TetrahedronGeometry(r)
      : a.sides === 8
        ? new THREE.OctahedronGeometry(r)
        : a.sides === 12
          ? new THREE.DodecahedronGeometry(r)
          : new THREE.IcosahedronGeometry(r);
  group.add(new THREE.Mesh(geometry, plain(art, color, 0.3)));
  if (value !== null) {
    const top = new THREE.Mesh(
      new THREE.PlaneGeometry(r, r),
      unlit(art, { map: dieFace(value, color), transparent: true }),
    );
    top.rotation.x = -Math.PI / 2;
    top.position.y = r * 0.95;
    group.add(top);
  }
  return group;
}

function board(a: Extract<Appearance, { shape: "board" }>, art: Art): THREE.Object3D {
  const [w, d] = a.size;
  if (a.upright) {
    // Standing on its bottom edge, its image on its front (+Z) and its back.
    // Where the image is transparent there's a hole, and what's in it shows.
    const image = art.image(a.image);
    const face = image
      ? surface(art, { map: image, roughness: 0.4, alphaTest: 0.5, side: THREE.DoubleSide })
      : plain(art, "#a8794c", 0.7);
    const edge = plain(art, a.color ?? "#6b4426", 0.7);
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, d, a.thickness), [edge, edge, edge, edge, face, face]);
    mesh.position.y = d / 2;
    const group = new THREE.Group();
    group.add(mesh);
    return group;
  }
  // Its image is its top, the top of the image toward -Z.
  const image = art.image(a.image);
  const edge = plain(art, a.color ?? "#6b4426", 0.7);
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, a.thickness, d), [
    edge,
    edge,
    image ? surface(art, { map: image, roughness: 0.75 }) : plain(art, "#a8794c", 0.7),
    edge,
    edge,
    edge,
  ]);
  // Boards stand on the table: their origin is their bottom.
  mesh.position.y = a.thickness / 2;
  const group = new THREE.Group();
  group.add(mesh);
  return group;
}

/** A lathe profile (radius, height) for each chess piece, about 6 cm for a king. */
const PROFILES: Record<string, [number, number][]> = {
  pawn: [[0, 0], [1.6, 0], [1.6, 0.35], [1.25, 0.55], [0.75, 1.1], [0.55, 1.9], [0.95, 2.05], [0.5, 2.25]],
  rook: [[0, 0], [1.7, 0], [1.7, 0.4], [1.35, 0.6], [1.0, 1.0], [1.0, 3.0], [1.35, 3.3], [1.35, 4.0], [0, 4.0]],
  bishop: [[0, 0], [1.7, 0], [1.7, 0.4], [1.3, 0.6], [0.7, 1.4], [0.55, 3.0], [1.0, 3.15], [0.5, 3.35]],
  knight: [[0, 0], [1.7, 0], [1.7, 0.4], [1.3, 0.6], [1.0, 1.4], [1.1, 1.8], [0, 1.8]],
  queen: [[0, 0], [1.8, 0], [1.8, 0.4], [1.4, 0.65], [0.75, 1.6], [0.6, 3.6], [1.15, 3.8], [0.8, 4.0], [1.25, 4.8], [0, 4.8]],
  king: [[0, 0], [1.8, 0], [1.8, 0.4], [1.4, 0.65], [0.8, 1.6], [0.65, 3.9], [1.2, 4.1], [0.85, 4.3], [1.15, 5.1], [0, 5.1]],
};

function model(name: string, scale: number, art: Art): THREE.Object3D {
  const lower = name.toLowerCase();
  const kind = Object.keys(PROFILES).find((k) => lower.includes(k));
  const color = lower.includes("black") ? "#2a2724" : lower.includes("white") ? "#ece4d2" : "#b89a6a";
  const paint = plain(art, color, 0.3);
  const group = new THREE.Group();
  if (!kind) {
    group.add(new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.6, 3, 24), paint));
    group.children[0]!.position.y = 1.5;
    return group;
  }
  const profile = PROFILES[kind]!.map(([r, y]) => new THREE.Vector2(r, y));
  group.add(new THREE.Mesh(new THREE.LatheGeometry(profile, 40), paint));
  const add = (mesh: THREE.Mesh, x: number, y: number, z = 0) => {
    mesh.position.set(x, y, z);
    group.add(mesh);
    return mesh;
  };
  switch (kind) {
    case "pawn":
      add(new THREE.Mesh(new THREE.SphereGeometry(0.85, 24, 16), paint), 0, 2.85);
      break;
    case "bishop": {
      const mitre = add(new THREE.Mesh(new THREE.SphereGeometry(0.85, 24, 16), paint), 0, 3.95);
      mitre.scale.set(1, 1.35, 1);
      add(new THREE.Mesh(new THREE.SphereGeometry(0.3, 12, 8), paint), 0, 5.2);
      break;
    }
    case "knight": {
      // A head and muzzle, looking toward -Z (the far side, for white).
      const neck = add(new THREE.Mesh(new THREE.BoxGeometry(1.3, 2.6, 1.6), paint), 0, 2.9, 0.2);
      neck.rotation.x = -0.25;
      const muzzle = add(new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.0, 2.0), paint), 0, 3.6, -0.9);
      muzzle.rotation.x = 0.35;
      add(new THREE.Mesh(new THREE.ConeGeometry(0.25, 0.6, 8), paint), 0.35, 4.4, 0.4);
      add(new THREE.Mesh(new THREE.ConeGeometry(0.25, 0.6, 8), paint), -0.35, 4.4, 0.4);
      break;
    }
    case "queen":
      add(new THREE.Mesh(new THREE.SphereGeometry(0.4, 16, 12), paint), 0, 5.1);
      break;
    case "king":
      add(new THREE.Mesh(new THREE.BoxGeometry(0.35, 1.3, 0.35), paint), 0, 5.7);
      add(new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.35, 0.35), paint), 0, 5.8);
      break;
  }
  group.scale.setScalar(scale);
  // Black's pieces face the other way.
  if (lower.includes("black")) group.rotation.y = Math.PI;
  return group;
}

/**
 * An object's look, with its origin at its middle (a board's: the middle of its
 * underside), as the layout places them.
 *
 * Its shapes and materials are shared with everything that looks the same, so
 * don't change or dispose of them: to make one thing look different, give it copies.
 */
export function build(a: Appearance, shown: Shown, art: Art): THREE.Object3D {
  let object: THREE.Object3D;
  switch (a.shape) {
    case "card":
      object = card(a, shown, art);
      break;
    case "token":
      object = token(a, art);
      break;
    case "die":
      object = die(a, shown.value, art);
      break;
    case "board":
      object = board(a, art);
      break;
    case "model": {
      // Models stand on their base; the layout counts 5 cm for one.
      const scale = a.scale ?? 1;
      object = new THREE.Group();
      // The pack's model stands on its base, facing as it should; mine turn black's round.
      // A pack's model is in metres, as glTF has it, and the table is in cm.
      const loaded = art.model(a.model);
      if (loaded) loaded.scale.setScalar(scale * 100);
      const piece = loaded ?? model(a.model, scale, art);
      piece.position.y = -2.5 * scale;
      object.add(piece);
      break;
    }
  }
  object.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      // (A pack's own models have no parameters, and share their shapes already.)
      const { type, name, parameters } = o.geometry;
      if (parameters) o.geometry = getOrCreate(art, `${type} ${name} ${JSON.stringify(parameters)}`, () => o.geometry);
      // What's written on something has its shadow already.
      o.castShadow = !o.renderOrder;
      o.receiveShadow = true;
    }
  });
  return object;
}
