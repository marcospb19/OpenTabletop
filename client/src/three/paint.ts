// Textures drawn on a canvas, for packs that ship no art yet: card faces from
// their prototype's name, card backs, die faces, and labels.

import * as THREE from "three";

const cache = new Map<string, THREE.Texture>();

function painted(key: string, width: number, height: number, paint: (g: CanvasRenderingContext2D) => void) {
  const known = cache.get(key);
  if (known) return known;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const g = canvas.getContext("2d")!;
  paint(g);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  cache.set(key, texture);
  return texture;
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.roundRect(x, y, w, h, r);
}

const SUITS: Record<string, { symbol: string; red: boolean }> = {
  S: { symbol: "♠", red: false },
  H: { symbol: "♥", red: true },
  D: { symbol: "♦", red: true },
  C: { symbol: "♣", red: false },
};

/** A playing card's face, if the prototype is named like `10H` or `AS`. */
function cardName(proto: string): { rank: string; suit: { symbol: string; red: boolean } } | null {
  const m = /^(A|[2-9]|10|J|Q|K)([SHDC])$/.exec(proto);
  return m ? { rank: m[1]!, suit: SUITS[m[2]!]! } : null;
}

const PIPS: Record<string, [number, number][]> = {
  A: [[0.5, 0.5]],
  "2": [[0.5, 0.2], [0.5, 0.8]],
  "3": [[0.5, 0.2], [0.5, 0.5], [0.5, 0.8]],
  "4": [[0.3, 0.2], [0.7, 0.2], [0.3, 0.8], [0.7, 0.8]],
  "5": [[0.3, 0.2], [0.7, 0.2], [0.5, 0.5], [0.3, 0.8], [0.7, 0.8]],
  "6": [[0.3, 0.2], [0.7, 0.2], [0.3, 0.5], [0.7, 0.5], [0.3, 0.8], [0.7, 0.8]],
  "7": [[0.3, 0.2], [0.7, 0.2], [0.5, 0.35], [0.3, 0.5], [0.7, 0.5], [0.3, 0.8], [0.7, 0.8]],
  "8": [[0.3, 0.2], [0.7, 0.2], [0.5, 0.35], [0.3, 0.5], [0.7, 0.5], [0.5, 0.65], [0.3, 0.8], [0.7, 0.8]],
  "9": [[0.3, 0.2], [0.7, 0.2], [0.3, 0.4], [0.7, 0.4], [0.5, 0.5], [0.3, 0.6], [0.7, 0.6], [0.3, 0.8], [0.7, 0.8]],
  "10": [[0.3, 0.2], [0.7, 0.2], [0.5, 0.3], [0.3, 0.4], [0.7, 0.4], [0.3, 0.6], [0.7, 0.6], [0.5, 0.7], [0.3, 0.8], [0.7, 0.8]],
};

/** The face of a card, by its prototype's name. */
export function cardFace(proto: string, aspect: number): THREE.Texture {
  const w = 256;
  const h = Math.round(w * aspect);
  return painted(`face ${proto} ${h}`, w, h, (g) => {
    roundRect(g, 0, 0, w, h, 18);
    g.fillStyle = "#fbfaf6";
    g.fill();
    g.strokeStyle = "#d8d4c8";
    g.lineWidth = 4;
    g.stroke();
    const card = cardName(proto);
    if (!card) {
      g.fillStyle = "#333";
      g.font = "bold 54px system-ui, sans-serif";
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText(proto, w / 2, h / 2, w - 30);
      return;
    }
    const color = card.suit.red ? "#c8102e" : "#1a1a1a";
    g.fillStyle = color;
    g.textAlign = "center";
    g.textBaseline = "middle";
    // Corners, as on a real card: rank above suit, and the same upside down.
    const corner = () => {
      g.font = "bold 44px Georgia, serif";
      g.fillText(card.rank, 30, 34);
      g.font = "36px system-ui, sans-serif";
      g.fillText(card.suit.symbol, 30, 76);
    };
    corner();
    g.save();
    g.translate(w, h);
    g.rotate(Math.PI);
    corner();
    g.restore();
    const face = card.rank === "J" || card.rank === "Q" || card.rank === "K";
    if (face) {
      roundRect(g, 60, 70, w - 120, h - 140, 10);
      g.strokeStyle = color;
      g.lineWidth = 3;
      g.stroke();
      g.font = "bold 120px Georgia, serif";
      g.fillText(card.rank, w / 2, h / 2 - 20);
      g.font = "70px system-ui, sans-serif";
      g.fillText(card.suit.symbol, w / 2, h / 2 + 70);
      return;
    }
    g.font = card.rank === "A" ? "130px system-ui, sans-serif" : "48px system-ui, sans-serif";
    for (const [px, py] of PIPS[card.rank] ?? []) {
      const x = 62 + px * (w - 124);
      const y = 70 + py * (h - 140);
      g.save();
      g.translate(x, y);
      if (py > 0.5) g.rotate(Math.PI);
      g.fillText(card.suit.symbol, 0, 0);
      g.restore();
    }
  });
}

/** What's written on cards is in the page's own letters. */
export const LETTERS = '800 100px "Figtree Variable", system-ui, sans-serif';

// Each line takes 0.3 MB of GPU memory, and a game that deals new words every round never
// needs the old ones again, so only the latest are kept
const LINES_KEPT = 64;
const lines = new Map<string, THREE.Texture>();

/** A line written across a card, `aspect` times as wide as it's high: as large as fits. */
export function written(text: string, ink: string, aspect: number): THREE.Texture {
  const w = 512;
  const h = Math.round(w / aspect);
  const key = `written ${text} ${ink} ${h}`;
  const line = painted(key, w, h, (g) => {
    g.font = LETTERS;
    const { width, actualBoundingBoxAscent: up, actualBoundingBoxDescent: down } = g.measureText(text);
    // Capitals of one size, whatever they are, unless the line is too long for it.
    const scale = Math.min((h * 0.82) / g.measureText("H").actualBoundingBoxAscent, (w - 8) / width);
    g.translate(w / 2, h / 2);
    g.scale(scale, scale);
    g.fillStyle = ink;
    g.textAlign = "center";
    g.fillText(text, 0, (up - down) / 2);
  });
  // The latest is last
  lines.delete(key);
  lines.set(key, line);
  const [oldest, texture] = lines.entries().next().value!;
  if (lines.size > LINES_KEPT) {
    lines.delete(oldest);
    cache.delete(oldest);
    // One that's still on the table is only sent to the GPU again
    texture.dispose();
  }
  return line;
}

export function cardBack(aspect: number): THREE.Texture {
  const w = 256;
  const h = Math.round(w * aspect);
  return painted(`back ${h}`, w, h, (g) => {
    roundRect(g, 0, 0, w, h, 18);
    g.fillStyle = "#fbfaf6";
    g.fill();
    roundRect(g, 14, 14, w - 28, h - 28, 10);
    g.fillStyle = "#24477a";
    g.fill();
    g.save();
    g.clip();
    g.strokeStyle = "rgba(255,255,255,0.25)";
    g.lineWidth = 3;
    for (let i = -h; i < w + h; i += 22) {
      g.beginPath();
      g.moveTo(i, 0);
      g.lineTo(i + h, h);
      g.moveTo(i + h, 0);
      g.lineTo(i, h);
      g.stroke();
    }
    g.restore();
  });
}

const DOTS: Record<number, [number, number][]> = {
  1: [[0.5, 0.5]],
  2: [[0.25, 0.25], [0.75, 0.75]],
  3: [[0.25, 0.25], [0.5, 0.5], [0.75, 0.75]],
  4: [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]],
  5: [[0.25, 0.25], [0.75, 0.25], [0.5, 0.5], [0.25, 0.75], [0.75, 0.75]],
  6: [[0.25, 0.22], [0.75, 0.22], [0.25, 0.5], [0.75, 0.5], [0.25, 0.78], [0.75, 0.78]],
};

/** A die's face: pips for 1 to 6, digits otherwise. */
export function dieFace(value: number, color: string): THREE.Texture {
  return painted(`die ${value} ${color}`, 128, 128, (g) => {
    g.fillStyle = color;
    g.fillRect(0, 0, 128, 128);
    const dark = isDark(color);
    g.fillStyle = dark ? "#f4f4f4" : "#1b1b1b";
    const dots = DOTS[value];
    if (dots) {
      for (const [x, y] of dots) {
        g.beginPath();
        g.arc(x * 128, y * 128, 12, 0, Math.PI * 2);
        g.fill();
      }
    } else {
      g.font = "bold 64px system-ui, sans-serif";
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText(String(value), 64, 68);
    }
  });
}

export function isDark(color: string): boolean {
  const c = new THREE.Color(color);
  return c.r * 0.3 + c.g * 0.59 + c.b * 0.11 < 0.5;
}

/** Text on a transparent background, for the table. */
export function label(text: string, color = "rgba(255,255,255,0.55)"): { texture: THREE.Texture; aspect: number } {
  const font = "600 48px system-ui, sans-serif";
  const measure = document.createElement("canvas").getContext("2d")!;
  measure.font = font;
  const width = Math.ceil(measure.measureText(text).width) + 24;
  const texture = painted(`label ${text} ${color}`, width, 64, (g) => {
    g.font = font;
    g.fillStyle = color;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(text, width / 2, 34);
  });
  return { texture, aspect: width / 64 };
}
