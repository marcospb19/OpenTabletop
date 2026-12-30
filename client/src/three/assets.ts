// A pack's own art, as the server serves it: images as textures (card sheets
// cut into faces), models as scenes to copy. Each is fetched once, when first
// asked for; until it's in, and if it never comes, the caller draws its own.

import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { Manifest } from "../lib/protocol";
import { LETTERS, written } from "./paint";

/** The longest side of a texture made from an image. */
const LARGEST = 4096;
/** SVGs are drawn at least this large on their longest side: they're sharp at any size. */
const SVG_SIDE = 2048;
// SVGs that are for one card, like its back, don't need as many pixels as a sheet of many.
// Drawn at 1024 they take 4 MB of GPU memory, not 16
const CARD_SIDE = 1024;

type Loading<T> = { done: false } | { done: true; value: T | null };

export class Assets {
  readonly #manifest: Pick<Manifest, "assets">;
  readonly #urls: Record<string, string>;
  readonly #changed: () => void;
  readonly #images = new Map<string, Loading<THREE.Texture>>();
  readonly #cards = new Map<string, THREE.Texture>();
  readonly #models = new Map<string, Loading<THREE.Object3D>>();
  /** Whether the letters to write on things are in; null until something's written. */
  #letters: boolean | null = null;
  #disposed = false;

  /** `changed` is called whenever something has come in. */
  constructor(manifest: Pick<Manifest, "assets">, urls: Record<string, string>, changed: () => void) {
    this.#manifest = manifest;
    this.#urls = urls;
    this.#changed = changed;
  }

  /** How many assets have come in: what's drawn depends on it. */
  version = 0;

  /** Whether any that was asked for hasn't come in, or failed to, yet. */
  get loading(): boolean {
    return this.#letters === false || [...this.#images.values(), ...this.#models.values()].some((l) => !l.done);
  }

  // An image asset as a texture
  //
  // SVGs are drawn at least `side` pixels large
  image(name: string, side = SVG_SIDE): THREE.Texture | null {
    // One used at two sizes is drawn once for each
    const key = `${name} ${side}`;
    const known = this.#images.get(key);
    if (known) return known.done ? known.value : null;
    const url = this.#urls[name];
    const asset = this.#manifest.assets[name];
    if (!url || !asset || asset.kind === "model") {
      this.#images.set(key, { done: true, value: null });
      return null;
    }
    this.#images.set(key, { done: false });
    const svg = asset.path.toLowerCase().endsWith(".svg");
    void (svg ? drawn(url, side) : decoded(url)).then(
      (value) => this.#arrived(this.#images, key, value),
      (error) => {
        console.warn(`The pack's ${name} didn't load; drawing my own.`, error);
        this.#arrived(this.#images, key, null);
      },
    );
    return null;
  }

  /** Face `index` of a card sheet. */
  card(sheet: string, index: number): THREE.Texture | null {
    const asset = this.#manifest.assets[sheet];
    if (asset?.kind !== "cardSheet") return null;
    const whole = this.image(sheet, asset.cols * asset.rows === 1 ? CARD_SIDE : SVG_SIDE);
    if (!whole) return null;
    const key = `${sheet} ${index}`;
    let face = this.#cards.get(key);
    if (!face) {
      const col = index % asset.cols;
      const row = Math.floor(index / asset.cols);
      face = whole.clone();
      face.repeat.set(1 / asset.cols, 1 / asset.rows);
      // Rows count down from the top of the image; texture coordinates up.
      face.offset.set(col / asset.cols, 1 - (row + 1) / asset.rows);
      face.needsUpdate = true;
      this.#cards.set(key, face);
    }
    return face;
  }

  /** The back of a card sheet's cards. */
  back(sheet: string): THREE.Texture | null {
    const asset = this.#manifest.assets[sheet];
    return asset?.kind === "cardSheet" ? this.image(asset.back, CARD_SIDE) : null;
  }

  /** A line to go on a card, once the letters for it are in. */
  written(text: string, ink: string, aspect: number): THREE.Texture | null {
    if (this.#letters) return written(text, ink, aspect);
    if (this.#letters === null) {
      this.#letters = false;
      // Written in others, if they never come.
      void document.fonts.load(LETTERS).catch(() => []).then(() => {
        this.#letters = true;
        this.#came();
      });
    }
    return null;
  }

  /** A copy of a model, once it's in. Copies share their meshes and materials. */
  model(name: string): THREE.Object3D | null {
    const known = this.#models.get(name);
    if (known) return known.done && known.value ? known.value.clone(true) : null;
    const url = this.#urls[name];
    if (!url || this.#manifest.assets[name]?.kind !== "model") {
      this.#models.set(name, { done: true, value: null });
      return null;
    }
    this.#models.set(name, { done: false });
    new GLTFLoader().load(
      url,
      (gltf) => this.#arrived(this.#models, name, gltf.scene),
      undefined,
      (error) => {
        console.warn(`The pack's ${name} didn't load; drawing my own.`, error);
        this.#arrived(this.#models, name, null);
      },
    );
    return null;
  }

  #arrived<T>(map: Map<string, Loading<T>>, name: string, value: T | null) {
    if (this.#disposed) return;
    map.set(name, { done: true, value });
    if (value) this.#came();
  }

  #came() {
    if (this.#disposed) return;
    this.version++;
    this.#changed();
  }

  dispose() {
    this.#disposed = true;
    for (const image of this.#images.values()) if (image.done) image.value?.dispose();
    for (const face of this.#cards.values()) face.dispose();
  }
}

// An SVG as a texture, drawn on a canvas at least `least` pixels large
async function drawn(url: string, least: number): Promise<THREE.Texture> {
  const image = new Image();
  image.decoding = "async";
  image.src = url;
  await image.decode();
  const [w, h] = [image.naturalWidth || 512, image.naturalHeight || 512];
  const side = Math.max(w, h);
  const scale = Math.min(Math.max(side, least), LARGEST) / side;
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(w * scale));
  canvas.height = Math.max(1, Math.round(h * scale));
  canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
  return finished(new THREE.CanvasTexture(canvas));
}

// Any other image, as a texture. The browser decodes these in the background, straight into
// what the GPU takes
//
// Going through a canvas instead froze the page while a big card sheet
// was copied: over half a second when the processor is slow
async function decoded(url: string): Promise<THREE.Texture> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  // three.js can't flip these or change their alpha later, so it's done here
  let image = await createImageBitmap(await response.blob(), { imageOrientation: "flipY", premultiplyAlpha: "none" });
  const scale = LARGEST / Math.max(image.width, image.height);
  if (scale < 1) {
    image = await createImageBitmap(image, {
      resizeWidth: Math.max(1, Math.round(image.width * scale)),
      resizeHeight: Math.max(1, Math.round(image.height * scale)),
      resizeQuality: "high",
      premultiplyAlpha: "none",
    });
  }
  const made = new THREE.Texture(image);
  made.flipY = false;
  made.needsUpdate = true;
  return finished(made);
}

function finished(made: THREE.Texture): THREE.Texture {
  made.colorSpace = THREE.SRGBColorSpace;
  made.anisotropy = 8;
  return made;
}
