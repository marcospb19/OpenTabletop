// The packs' own art, drawn here so that it's ours to give away: card faces
// and backs, boards, and chess pieces. `npm run art` writes it into each pack's
// assets folder; games/assets.test.ts fails while it is out of date.
//
// Images are SVG, in tenths of a millimetre for cards and millimetres for
// boards; a board's image is its top face, with the top of the image toward
// -Z (the far side from the seat at side 0). Models are GLB, in cm, standing
// on their base, facing -Z.

// ---------------------------------------------------------------- cards

const RED = "#bf2530";
const BLACK = "#1d1d1f";
const SUITS = ["S", "H", "D", "C"] as const;
const RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"] as const;
type Suit = (typeof SUITS)[number];

/** Each suit in a box from -0.5 to 0.5. */
const SUIT_PATH: Record<Suit, string> = {
  S:
    "M0,-0.5 C0.1,-0.35 0.5,-0.12 0.5,0.1 C0.5,0.28 0.36,0.36 0.24,0.36 C0.14,0.36 0.06,0.3 0.03,0.22 " +
    "C0.05,0.34 0.1,0.44 0.18,0.5 L-0.18,0.5 C-0.1,0.44 -0.05,0.34 -0.03,0.22 C-0.06,0.3 -0.14,0.36 -0.24,0.36 " +
    "C-0.36,0.36 -0.5,0.28 -0.5,0.1 C-0.5,-0.12 -0.1,-0.35 0,-0.5 Z",
  H:
    "M0,0.45 C-0.1,0.3 -0.5,0.05 -0.5,-0.18 C-0.5,-0.38 -0.33,-0.48 -0.2,-0.48 C-0.1,-0.48 -0.02,-0.4 0,-0.3 " +
    "C0.02,-0.4 0.1,-0.48 0.2,-0.48 C0.33,-0.48 0.5,-0.38 0.5,-0.18 C0.5,0.05 0.1,0.3 0,0.45 Z",
  D: "M0,-0.5 L0.38,0 L0,0.5 L-0.38,0 Z",
  C:
    "M0.03,0.05 C0.05,0.3 0.1,0.42 0.18,0.5 L-0.18,0.5 C-0.1,0.42 -0.05,0.3 -0.03,0.05 Z " +
    "M0,-0.45 a0.21,0.21 0 1,0 0.001,0 Z M-0.24,-0.12 a0.21,0.21 0 1,0 0.001,0 Z M0.24,-0.12 a0.21,0.21 0 1,0 0.001,0 Z " +
    "M0,-0.12 a0.12,0.12 0 1,0 0.001,0 Z",
};

const colorOf = (suit: Suit) => (suit === "H" || suit === "D" ? RED : BLACK);

/** A suit sign, `size` across, centred at (x, y); upside down in a card's lower half. */
function pip(suit: Suit, x: number, y: number, size: number, flip = false): string {
  const turn = flip ? " rotate(180)" : "";
  return `<path d="${SUIT_PATH[suit]}" transform="translate(${x} ${y})${turn} scale(${size})"/>`;
}

const CARD = [630, 880] as const;
const [L, C, R] = [205, 315, 425];

/** Where the pips go on a number card, by rank. */
const PIPS: Record<string, [number, number][]> = {
  A: [[C, 440]],
  "2": [[C, 210], [C, 670]],
  "3": [[C, 210], [C, 440], [C, 670]],
  "4": [[L, 210], [R, 210], [L, 670], [R, 670]],
  "5": [[L, 210], [R, 210], [C, 440], [L, 670], [R, 670]],
  "6": [[L, 210], [R, 210], [L, 440], [R, 440], [L, 670], [R, 670]],
  "7": [[L, 210], [R, 210], [C, 325], [L, 440], [R, 440], [L, 670], [R, 670]],
  "8": [[L, 210], [R, 210], [C, 325], [L, 440], [R, 440], [C, 555], [L, 670], [R, 670]],
  "9": [[L, 210], [R, 210], [L, 363], [R, 363], [C, 440], [L, 517], [R, 517], [L, 670], [R, 670]],
  "10": [[L, 210], [R, 210], [C, 287], [L, 363], [R, 363], [L, 517], [R, 517], [C, 593], [L, 670], [R, 670]],
};

function cardFace(rank: string, suit: Suit): string {
  const [w, h] = CARD;
  const index = (flip: boolean) =>
    `<g${flip ? ` transform="rotate(180 ${w / 2} ${h / 2})"` : ""}>` +
    `<text x="70" y="135" font-size="${rank === "10" ? 92 : 110}" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-weight="bold"${rank === "10" ? ' letter-spacing="-8"' : ""}>${rank}</text>` +
    pip(suit, 70, 195, 66) +
    `</g>`;
  let middle: string;
  const pips = PIPS[rank];
  if (pips) {
    const size = rank === "A" ? 250 : 112;
    middle = pips.map(([x, y]) => pip(suit, x, y, size, y > 450)).join("");
  } else {
    // Court cards: a framed panel with the letter and the suit, top and bottom.
    const half = (flip: boolean) =>
      `<g${flip ? ` transform="rotate(180 ${w / 2} ${h / 2})"` : ""}>` +
      `<text x="${w / 2}" y="395" font-size="230" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-weight="bold">${rank}</text>` +
      pip(suit, w / 2 + 120, 250, 70) +
      `</g>`;
    middle =
      `<rect x="140" y="140" width="${w - 280}" height="${h - 280}" rx="18" fill="${suit === "H" || suit === "D" ? "#fbe9e6" : "#e9ecf3"}" stroke="currentColor" stroke-width="8"/>` +
      `<line x1="150" y1="${h / 2}" x2="${w - 150}" y2="${h / 2}" stroke="currentColor" stroke-width="4"/>` +
      half(false) +
      half(true);
  }
  return (
    `<g color="${colorOf(suit)}" fill="${colorOf(suit)}">` +
    `<rect x="4" y="4" width="${w - 8}" height="${h - 8}" rx="42" fill="#fbfaf6" stroke="#c9c4b8" stroke-width="4"/>` +
    index(false) +
    index(true) +
    middle +
    `</g>`
  );
}

/** Every card, a row per suit (S, H, D, C) and a column per rank (A to K). */
export function cardSheet(): string {
  const [w, h] = CARD;
  const cells = SUITS.flatMap((suit, row) =>
    RANKS.map((rank, col) => `<g transform="translate(${col * w} ${row * h})">${cardFace(rank, suit)}</g>`),
  );
  return svg(w * 13, h * 4, cells.join("\n"));
}

export function cardBack(): string {
  const [w, h] = CARD;
  return svg(
    w,
    h,
    `<defs><pattern id="lattice" width="60" height="60" patternUnits="userSpaceOnUse">` +
      `<rect width="60" height="60" fill="#1f3d7a"/>` +
      `<path d="M30,4 L56,30 L30,56 L4,30 Z" fill="none" stroke="#c9d6f2" stroke-width="5"/>` +
      `<circle cx="30" cy="30" r="6" fill="#c9d6f2"/></pattern></defs>` +
      `<rect x="4" y="4" width="${w - 8}" height="${h - 8}" rx="42" fill="#fbfaf6" stroke="#c9c4b8" stroke-width="4"/>` +
      `<rect x="40" y="40" width="${w - 80}" height="${h - 80}" rx="20" fill="url(#lattice)"/>` +
      `<rect x="40" y="40" width="${w - 80}" height="${h - 80}" rx="20" fill="none" stroke="#1f3d7a" stroke-width="10"/>`,
  );
}

// ---------------------------------------------------------------- boards

const WOOD = "#5b3a21";
const SERIF = `font-family="Georgia, 'Times New Roman', serif"`;

/** An 8×8 board, 5 cm squares in a 2 cm frame, row 0 nearest +Z, a1 dark. */
function squares(light: string, dark: string, labels: boolean): string {
  const parts = [`<rect width="440" height="440" fill="${WOOD}"/>`];
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const x = 20 + col * 50;
      const y = 20 + (7 - row) * 50;
      parts.push(`<rect x="${x}" y="${y}" width="50" height="50" fill="${(row + col) % 2 === 0 ? dark : light}"/>`);
    }
  }
  parts.push(`<rect x="19" y="19" width="402" height="402" fill="none" stroke="#2e1d10" stroke-width="2"/>`);
  if (labels) {
    const text = (x: number, y: number, s: string) =>
      `<text x="${x}" y="${y}" font-size="11" fill="#e8d3ad" text-anchor="middle" ${SERIF}>${s}</text>`;
    for (let i = 0; i < 8; i++) {
      const file = "abcdefgh"[i]!;
      parts.push(text(45 + i * 50, 434, file), text(45 + i * 50, 14, file));
      parts.push(text(10, 49 + (7 - i) * 50, String(i + 1)), text(430, 49 + (7 - i) * 50, String(i + 1)));
    }
  }
  return svg(440, 440, parts.join("\n"));
}

export const chessBoard = () => squares("#ecd8b0", "#a8744a", true);
export const checkersBoard = () => squares("#e8dcc0", "#2f5a3f", false);

/**
 * 56 × 30 cm: 13 columns of 4 cm (the bar in the middle), points running from
 * the middle out toward each long edge, as the client stacks checkers on them.
 * Row 0 (+Z, the bottom of the image) is White's side.
 */
export function backgammonBoard(): string {
  const parts = [`<rect width="560" height="300" fill="${WOOD}"/>`, `<rect x="20" y="10" width="520" height="280" fill="#1f4a33"/>`];
  for (let col = 0; col < 13; col++) {
    if (col === 6) continue;
    const x = 20 + col * 40;
    for (const row of [0, 1]) {
      const fill = (col + row) % 2 === 0 ? "#e6d2a6" : "#9b3129";
      const [base, tip] = row === 0 ? [152, 288] : [148, 12];
      parts.push(`<path d="M${x + 2},${base} L${x + 38},${base} L${x + 20},${tip} Z" fill="${fill}"/>`);
    }
  }
  parts.push(`<rect x="260" y="0" width="40" height="300" fill="${WOOD}"/>`);
  parts.push(`<rect x="262" y="10" width="36" height="280" fill="none" stroke="#2e1d10" stroke-width="1.5"/>`);
  parts.push(`<rect x="19" y="9" width="522" height="282" fill="none" stroke="#2e1d10" stroke-width="2"/>`);
  return svg(560, 300, parts.join("\n"));
}

function svg(width: number, height: number, body: string): string {
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">\n` +
    body +
    `\n</svg>\n`
  );
}

// ---------------------------------------------------------------- chess pieces

type V3 = [number, number, number];

/** Triangles with a normal per corner, in one colour. */
class Mesh {
  readonly positions: number[] = [];
  readonly normals: number[] = [];
  readonly indices: number[] = [];

  /** Adds a part, moved: scaled, turned about X then Y, then put at `at`. */
  add(part: Mesh, at: V3 = [0, 0, 0], turnX = 0, scale: V3 = [1, 1, 1], turnY = 0): this {
    const base = this.positions.length / 3;
    const move = (p: V3, normal: boolean): V3 => {
      let [x, y, z] = normal ? [p[0] / scale[0], p[1] / scale[1], p[2] / scale[2]] : [p[0] * scale[0], p[1] * scale[1], p[2] * scale[2]];
      [y, z] = [y * Math.cos(turnX) - z * Math.sin(turnX), y * Math.sin(turnX) + z * Math.cos(turnX)];
      [x, z] = [x * Math.cos(turnY) + z * Math.sin(turnY), -x * Math.sin(turnY) + z * Math.cos(turnY)];
      if (normal) {
        const n = Math.hypot(x, y, z) || 1;
        return [x / n, y / n, z / n];
      }
      return [x + at[0], y + at[1], z + at[2]];
    };
    for (let i = 0; i < part.positions.length; i += 3) {
      this.positions.push(...move([part.positions[i]!, part.positions[i + 1]!, part.positions[i + 2]!], false));
      this.normals.push(...move([part.normals[i]!, part.normals[i + 1]!, part.normals[i + 2]!], true));
    }
    this.indices.push(...part.indices.map((i) => i + base));
    return this;
  }

  vertex(p: V3, n: V3): number {
    this.positions.push(...p);
    this.normals.push(...n);
    return this.positions.length / 3 - 1;
  }

  /** A triangle, wound so that it faces the way its corners' normals do. */
  triangle(a: number, b: number, c: number) {
    const p = (i: number): V3 => [this.positions[i * 3]!, this.positions[i * 3 + 1]!, this.positions[i * 3 + 2]!];
    const [pa, pb, pc] = [p(a), p(b), p(c)];
    const u = sub(pb, pa);
    const v = sub(pc, pa);
    const face: V3 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const n: V3 = [0, 1, 2].map((k) => this.normals[a * 3 + k]! + this.normals[b * 3 + k]! + this.normals[c * 3 + k]!) as V3;
    if (face[0] * n[0] + face[1] * n[1] + face[2] * n[2] < 0) this.indices.push(a, c, b);
    else this.indices.push(a, b, c);
  }
}

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

const SEGMENTS = 32;

/** A profile (radius, height) turned on a lathe, each band with its own crisp normal. */
function lathe(profile: [number, number][]): Mesh {
  const mesh = new Mesh();
  for (let i = 0; i + 1 < profile.length; i++) {
    const [r0, y0] = profile[i]!;
    const [r1, y1] = profile[i + 1]!;
    const len = Math.hypot(r1 - r0, y1 - y0);
    if (!len) continue;
    // Outward, for a profile that goes out along the bottom and up the side.
    const [nr, ny] = [(y1 - y0) / len, -(r1 - r0) / len];
    const ring: [number, number][] = [];
    for (let s = 0; s <= SEGMENTS; s++) {
      const a = (s / SEGMENTS) * Math.PI * 2;
      const [cos, sin] = [Math.cos(a), Math.sin(a)];
      const n: V3 = [nr * cos, ny, nr * sin];
      ring.push([mesh.vertex([r0 * cos, y0, r0 * sin], n), mesh.vertex([r1 * cos, y1, r1 * sin], n)]);
    }
    for (let s = 0; s < SEGMENTS; s++) {
      const [a0, a1] = ring[s]!;
      const [b0, b1] = ring[s + 1]!;
      if (r0 > 0) mesh.triangle(a0, b0, a1);
      if (r1 > 0) mesh.triangle(b0, b1, a1);
    }
  }
  return mesh;
}

/** A smooth sphere. */
function sphere(radius: number, rows = 12, segments = SEGMENTS): Mesh {
  const mesh = new Mesh();
  const grid: number[][] = [];
  for (let i = 0; i <= rows; i++) {
    const phi = (i / rows) * Math.PI;
    const line: number[] = [];
    for (let s = 0; s <= segments; s++) {
      const a = (s / segments) * Math.PI * 2;
      const n: V3 = [Math.sin(phi) * Math.cos(a), Math.cos(phi), Math.sin(phi) * Math.sin(a)];
      line.push(mesh.vertex([n[0] * radius, n[1] * radius, n[2] * radius], n));
    }
    grid.push(line);
  }
  for (let i = 0; i < rows; i++) {
    for (let s = 0; s < segments; s++) {
      const [a, b, c, d] = [grid[i]![s]!, grid[i]![s + 1]!, grid[i + 1]![s]!, grid[i + 1]![s + 1]!];
      if (i > 0) mesh.triangle(a, b, c);
      if (i < rows - 1) mesh.triangle(b, d, c);
    }
  }
  return mesh;
}

/** A box, centred. */
function box(w: number, h: number, d: number): Mesh {
  const mesh = new Mesh();
  const half: V3 = [w / 2, h / 2, d / 2];
  for (let axis = 0; axis < 3; axis++) {
    for (const sign of [1, -1]) {
      const n: V3 = [0, 0, 0];
      n[axis] = sign;
      const [u, v] = [(axis + 1) % 3, (axis + 2) % 3];
      const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => {
        const p: V3 = [0, 0, 0];
        p[axis] = sign * half[axis]!;
        p[u] = a! * half[u]!;
        p[v] = b! * half[v]!;
        return mesh.vertex(p, n);
      });
      mesh.triangle(corners[0]!, corners[1]!, corners[2]!);
      mesh.triangle(corners[0]!, corners[2]!, corners[3]!);
    }
  }
  return mesh;
}

/** A cone standing on its base. */
const cone = (r: number, h: number) => lathe([[0, 0], [r, 0], [0, h]]);

/** About 6 cm for a king, as the client draws its own. */
const PROFILES: Record<string, [number, number][]> = {
  pawn: [[0, 0], [1.6, 0], [1.6, 0.35], [1.25, 0.55], [0.75, 1.1], [0.55, 1.9], [0.95, 2.05], [0.5, 2.25]],
  rook: [[0, 0], [1.7, 0], [1.7, 0.4], [1.35, 0.6], [1.0, 1.0], [1.0, 3.0], [1.35, 3.3], [1.35, 4.0], [0, 4.0]],
  bishop: [[0, 0], [1.7, 0], [1.7, 0.4], [1.3, 0.6], [0.7, 1.4], [0.55, 3.0], [1.0, 3.15], [0.5, 3.35]],
  knight: [[0, 0], [1.7, 0], [1.7, 0.4], [1.3, 0.6], [1.0, 1.4], [1.1, 1.8], [0, 1.8]],
  queen: [[0, 0], [1.8, 0], [1.8, 0.4], [1.4, 0.65], [0.75, 1.6], [0.6, 3.6], [1.15, 3.8], [0.8, 4.0], [1.25, 4.8], [0, 4.8]],
  king: [[0, 0], [1.8, 0], [1.8, 0.4], [1.4, 0.65], [0.8, 1.6], [0.65, 3.9], [1.2, 4.1], [0.85, 4.3], [1.15, 5.1], [0, 5.1]],
};

export const PIECES = ["pawn", "rook", "knight", "bishop", "queen", "king"] as const;

function piece(kind: (typeof PIECES)[number]): Mesh {
  const mesh = new Mesh().add(lathe(PROFILES[kind]!));
  switch (kind) {
    case "pawn":
      mesh.add(sphere(0.85), [0, 2.85, 0]);
      break;
    case "rook":
      // Battlements: four notches' worth of merlons round the top.
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
        mesh.add(box(0.7, 0.55, 0.5), [Math.cos(a) * 1.05, 4.27, Math.sin(a) * 1.05], 0, [1, 1, 1], -a);
      }
      break;
    case "bishop":
      mesh.add(sphere(0.85), [0, 3.95, 0], 0, [1, 1.35, 1]);
      mesh.add(sphere(0.3, 8, 16), [0, 5.2, 0]);
      break;
    case "knight":
      // A head and muzzle, looking toward -Z.
      mesh.add(box(1.3, 2.6, 1.6), [0, 2.9, 0.2], -0.25);
      mesh.add(box(1.1, 1.0, 2.0), [0, 3.6, -0.9], 0.35);
      mesh.add(cone(0.25, 0.6), [0.35, 4.1, 0.4]);
      mesh.add(cone(0.25, 0.6), [-0.35, 4.1, 0.4]);
      break;
    case "queen":
      mesh.add(sphere(0.4, 8, 16), [0, 5.1, 0]);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        mesh.add(sphere(0.17, 6, 12), [Math.cos(a) * 1.1, 4.85, Math.sin(a) * 1.1]);
      }
      break;
    case "king":
      mesh.add(box(0.35, 1.3, 0.35), [0, 5.7, 0]);
      mesh.add(box(0.95, 0.35, 0.35), [0, 5.8, 0]);
      break;
  }
  return mesh;
}

/** A chess piece: white faces -Z, black +Z (toward white). */
export function chessPiece(color: "white" | "black", kind: (typeof PIECES)[number]): Uint8Array {
  const mesh = new Mesh().add(piece(kind), [0, 0, 0], 0, [1, 1, 1], color === "black" ? Math.PI : 0);
  return glb(`${color} ${kind}`, mesh, color === "white" ? "#ece4d2" : "#2a2724", 0.35);
}

/** A colour as glTF wants it: linear. */
function linear(hex: string): number[] {
  return [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return Number((c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4).toFixed(4));
  });
}

/** One mesh in one material, as a binary glTF. */
function glb(name: string, mesh: Mesh, color: string, roughness: number): Uint8Array {
  const round = (v: number) => Math.round(v * 1e4) / 1e4;
  const positions = new Float32Array(mesh.positions.map(round));
  const normals = new Float32Array(mesh.normals.map(round));
  const indices = new Uint16Array(mesh.indices);
  if (positions.length / 3 > 65535) throw new Error(`${name} has too many vertices`);
  const pad4 = (n: number) => (n + 3) & ~3;
  const views = [positions.byteLength, normals.byteLength, indices.byteLength];
  const offsets = [0, pad4(views[0]!), pad4(views[0]!) + pad4(views[1]!)];
  const binLength = offsets[2]! + pad4(views[2]!);
  const min = [0, 1, 2].map((k) => Math.min(...positions.filter((_, i) => i % 3 === k)));
  const max = [0, 1, 2].map((k) => Math.max(...positions.filter((_, i) => i % 3 === k)));
  const json = {
    asset: { version: "2.0", generator: "OpenTabletop scripts/art.ts" },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ name, mesh: 0 }],
    meshes: [{ name, primitives: [{ attributes: { POSITION: 0, NORMAL: 1 }, indices: 2, material: 0 }] }],
    materials: [{ name: color, pbrMetallicRoughness: { baseColorFactor: [...linear(color), 1], metallicFactor: 0.05, roughnessFactor: roughness } }],
    buffers: [{ byteLength: binLength }],
    bufferViews: [
      { buffer: 0, byteOffset: offsets[0], byteLength: views[0], target: 34962 },
      { buffer: 0, byteOffset: offsets[1], byteLength: views[1], target: 34962 },
      { buffer: 0, byteOffset: offsets[2], byteLength: views[2], target: 34963 },
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, count: positions.length / 3, type: "VEC3", min, max },
      { bufferView: 1, componentType: 5126, count: normals.length / 3, type: "VEC3" },
      { bufferView: 2, componentType: 5123, count: indices.length, type: "SCALAR" },
    ],
  };
  let text = JSON.stringify(json);
  text += " ".repeat(pad4(text.length) - text.length);
  const jsonBytes = new TextEncoder().encode(text);
  const total = 12 + 8 + jsonBytes.length + 8 + binLength;
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  view.setUint32(0, 0x46546c67, true); // "glTF"
  view.setUint32(4, 2, true);
  view.setUint32(8, total, true);
  view.setUint32(12, jsonBytes.length, true);
  view.setUint32(16, 0x4e4f534a, true); // "JSON"
  out.set(jsonBytes, 20);
  const bin = 20 + jsonBytes.length;
  view.setUint32(bin, binLength, true);
  view.setUint32(bin + 4, 0x004e4942, true); // "BIN"
  const at = bin + 8;
  out.set(new Uint8Array(positions.buffer), at + offsets[0]!);
  out.set(new Uint8Array(normals.buffer), at + offsets[1]!);
  out.set(new Uint8Array(indices.buffer), at + offsets[2]!);
  return out;
}

// ---------------------------------------------------------------- by pack

/** Every pack's art, by pack and then by path in its assets folder. */
export function art(): Record<string, Record<string, string | Uint8Array>> {
  const cards = { "cards.svg": cardSheet(), "back.svg": cardBack() };
  return {
    goofspiel: cards,
    "crazy-eights": cards,
    chess: {
      "board.svg": chessBoard(),
      ...Object.fromEntries(
        (["white", "black"] as const).flatMap((c) => PIECES.map((k) => [`${c}-${k}.glb`, chessPiece(c, k)])),
      ),
    },
    checkers: { "board.svg": checkersBoard() },
    backgammon: { "board.svg": backgammonBoard() },
  };
}
