// The packs' own art, drawn here so that it's ours to give away: card faces
// and backs, and boards. `npm run art` writes it into each pack's assets
// folder; games/assets.test.ts fails while it is out of date. Models (chess's
// pieces, Backgammon's case) are built with zizi3d from their games' art/ folders
// (`npm run pieces`), and Arcana's cards are made from scans of an old deck
// (`npm run tarot`).
//
// Images are SVG, in tenths of a millimetre for cards and millimetres for
// boards; a board's image is its top face, with the top of the image toward
// -Z (the far side from the seat at side 0).

import { noWayOutArt } from "../games/no-way-out/art.ts";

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
/** Leather's grain, as noise to lay over a colour. */
const grain = (id: string, seed: number, depth: number) =>
  `<filter id="${id}" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB">\n` +
  `<feTurbulence type="fractalNoise" baseFrequency=".32 .36" numOctaves="4" seed="${seed}"/>\n` +
  `<feColorMatrix values="0 0 0 0 .03  0 0 0 0 .03  0 0 0 0 .05  ${depth} 0 0 0 ${-depth * 0.36}"/>\n` +
  `</filter>\n`;

/**
 * The floor of backgammon's case, 59 by 42.4 cm at 40 to the centimetre: the
 * field with its points, wide ends at the outer edge, and the gutter for what's
 * out of play. The case's walls and bar (games/backgammon/art/case.py) cover its
 * edges; its points are the cells of `points` in the game's manifest.
 */
export function backgammonBoard(): string {
  const [w, d] = [2360, 1696];
  // From the table's centimetres, the middle of the bar at 0, 0.
  const x = (cm: number) => +((cm + 26.7) * 40).toFixed(1);
  const z = (cm: number) => +((cm + 21.2) * 40).toFixed(1);
  const parts = [
    grain("hide", 7, 0.7),
    `<rect width="${w}" height="${d}" fill="#35505c"/>`,
    `<rect x="${x(26.5)}" y="0" width="${w - x(26.5)}" height="${d}" fill="#2a2320"/>`,
  ];
  for (let col = 0; col < 13; col++) {
    if (col === 6) continue;
    const middle = (col - 6) * 4;
    for (const side of [1, -1]) {
      const light = (col + (side > 0 ? 0 : 1)) % 2 === 0;
      const at = `M${x(middle - 1.8)},${z(side * 20)} L${x(middle + 1.8)},${z(side * 20)} L${x(middle)},${z(side * 2.5)} Z`;
      parts.push(`<path d="${at}" fill="${light ? "#d9bf92" : "#8c3b34"}" stroke="${light ? "#a98d5e" : "#5f2420"}" stroke-width="4" stroke-linejoin="round"/>`);
    }
  }
  // Stitching round each leaf, just inside its walls.
  for (const [left, right] of [[-25.75, -2.25], [2.25, 25.75]] as const) {
    parts.push(
      `<rect x="${x(left)}" y="${z(-20.25)}" width="${x(right) - x(left)}" height="${z(20.25) - z(-20.25)}" rx="12" ` +
        `fill="none" stroke="#c9b88f" stroke-opacity=".55" stroke-width="3" stroke-dasharray="14 9"/>`,
    );
  }
  parts.push(`<rect width="${w}" height="${d}" filter="url(#hide)"/>`);
  return svg(w, d, parts.join("\n"));
}

/** The top of the bar, 3.7 by 41.6 cm: the two leaves' edges, meeting in the middle. */
export function backgammonBar(): string {
  const [w, d] = [148, 1664];
  return svg(
    w,
    d,
    `<filter id="wood" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB">\n` +
      `<feTurbulence type="fractalNoise" baseFrequency=".12 .006" numOctaves="3" seed="4"/>\n` +
      `<feColorMatrix values="0 0 0 0 .12  0 0 0 0 .06  0 0 0 0 .02  1.3 0 0 0 -.42"/>\n` +
      `</filter>\n` +
      `<rect width="${w}" height="${d}" fill="#6b4328"/>\n` +
      `<rect width="${w}" height="${d}" filter="url(#wood)"/>\n` +
      `<rect x="${w / 2 - 2}" width="4" height="${d}" fill="#21130a"/>`,
  );
}

/** The top of the doubling cube, showing `n`. */
export function doublingCube(n: number): string {
  const size = n < 10 ? 150 : 124;
  return svg(
    200,
    200,
    `<rect width="200" height="200" fill="#efe6d2"/>\n` +
      `<rect x="14" y="14" width="172" height="172" rx="26" fill="none" stroke="#8c3b34" stroke-width="7"/>\n` +
      `<text x="100" y="${100 + size * 0.34}" font-size="${size}" text-anchor="middle" ${SERIF} font-weight="bold" fill="#2a2320">${n}</text>`,
  );
}

const CUBE = [2, 4, 8, 16, 32, 64] as const;

// ---------------------------------------------------------------- hexbugs

const BUG_COLOR = { queen: "#e0a82e", beetle: "#2f8f83", spider: "#c0532f", grasshopper: "#79a83a", ant: "#8a4fa0" } as const;
type BugKind = keyof typeof BUG_COLOR;
const IVORY = "#ece3cf";
const EBONY = "#2a2825";

/** Pointy-topped hexagon's corners, centred at (x, y). */
const hexPoints = (x: number, y: number, r: number) =>
  Array.from({ length: 6 }, (_, k) => {
    const a = (k * Math.PI) / 3;
    return `${(x + r * Math.sin(a)).toFixed(1)},${(y - r * Math.cos(a)).toFixed(1)}`;
  }).join(" ");

/** Legs, mirrored: each a polyline on the right, given as [x, y] pairs. */
function legs(ink: string, width: number, ...paths: number[][]): string {
  return paths
    .flatMap((p) => {
      const right = p.join(",");
      const left = p.map((v, i) => (i % 2 === 0 ? 200 - v : v)).join(",");
      return [right, left].map(
        (pts) => `<polyline points="${pts}" fill="none" stroke="${ink}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`,
      );
    })
    .join("");
}

/**
 * A bug, head up, in a 200 × 200 frame: drawn in its own colour, with legs and
 * lines in `ink`, which stands out from the tile.
 */
function bug(kind: BugKind, ink: string): string {
  const c = BUG_COLOR[kind];
  const line = `stroke="${ink}" stroke-width="3"`;
  switch (kind) {
    case "queen":
      return [
        legs(ink, 4, [112, 104, 134, 112, 140, 128], [112, 116, 130, 132, 132, 148], [110, 128, 122, 148, 118, 162]),
        // Wings, then the striped body over them.
        `<ellipse cx="70" cy="92" rx="30" ry="15" transform="rotate(-28 70 92)" fill="#fdf8ea" fill-opacity="0.85" ${line}/>`,
        `<ellipse cx="130" cy="92" rx="30" ry="15" transform="rotate(28 130 92)" fill="#fdf8ea" fill-opacity="0.85" ${line}/>`,
        `<clipPath id="bee"><ellipse cx="100" cy="118" rx="25" ry="38"/></clipPath>`,
        `<ellipse cx="100" cy="118" rx="25" ry="38" fill="${c}"/>`,
        `<g clip-path="url(#bee)" fill="#2a2825"><rect x="70" y="104" width="60" height="8"/><rect x="70" y="122" width="60" height="8"/><rect x="70" y="140" width="60" height="8"/></g>`,
        `<ellipse cx="100" cy="118" rx="25" ry="38" fill="none" ${line}/>`,
        `<circle cx="100" cy="74" r="13" fill="#2a2825" ${line}/>`,
        `<path d="M94,64 Q88,50 80,46 M106,64 Q112,50 120,46" fill="none" stroke="${ink}" stroke-width="3" stroke-linecap="round"/>`,
        // Her crown.
        `<polygon points="86,62 84,46 93,54 100,40 107,54 116,46 114,62" fill="${c}" ${line} stroke-linejoin="round"/>`,
      ].join("");
    case "beetle":
      return [
        legs(ink, 5, [126, 90, 146, 80, 152, 64], [130, 112, 152, 114, 160, 104], [126, 136, 146, 150, 150, 166]),
        `<path d="M86,62 Q80,46 72,42 M114,62 Q120,46 128,42" fill="none" stroke="${ink}" stroke-width="4" stroke-linecap="round"/>`,
        `<ellipse cx="100" cy="68" rx="18" ry="12" fill="${ink}"/>`,
        `<ellipse cx="100" cy="114" rx="36" ry="44" fill="${c}" ${line}/>`,
        `<path d="M100,72 L100,158" ${line}/>`,
        `<path d="M66,96 Q100,84 134,96" fill="none" ${line}/>`,
        `<ellipse cx="84" cy="114" rx="6" ry="12" fill="#ffffff" fill-opacity="0.35"/>`,
        `<ellipse cx="116" cy="114" rx="6" ry="12" fill="#ffffff" fill-opacity="0.35"/>`,
      ].join("");
    case "spider":
      return [
        legs(
          ink,
          4.5,
          [108, 88, 136, 58, 150, 66],
          [110, 94, 148, 84, 164, 96],
          [110, 100, 148, 116, 160, 134],
          [108, 106, 134, 138, 140, 160],
        ),
        `<circle cx="100" cy="128" r="28" fill="${c}" ${line}/>`,
        `<circle cx="100" cy="90" r="16" fill="${c}" ${line}/>`,
        `<path d="M100,112 L110,128 L100,144 L90,128 Z" fill="${ink}"/>`,
        `<circle cx="94" cy="84" r="3" fill="${ink}"/><circle cx="106" cy="84" r="3" fill="${ink}"/>`,
      ].join("");
    case "grasshopper":
      return [
        legs(ink, 4, [108, 74, 126, 62, 134, 70], [108, 90, 126, 92, 134, 102]),
        // The long hind legs: a thick thigh, folded back on a thin shin.
        `<path d="M110,108 L138,144" stroke="${c}" stroke-width="13" stroke-linecap="round"/>`,
        `<path d="M90,108 L62,144" stroke="${c}" stroke-width="13" stroke-linecap="round"/>`,
        `<polyline points="138,144 126,160 133,165" fill="none" stroke="${ink}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>`,
        `<polyline points="62,144 74,160 67,165" fill="none" stroke="${ink}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>`,
        `<path d="M95,50 Q86,30 70,30 M105,50 Q114,30 130,30" fill="none" stroke="${ink}" stroke-width="3" stroke-linecap="round"/>`,
        `<ellipse cx="100" cy="110" rx="15" ry="50" fill="${c}" ${line}/>`,
        `<path d="M100,78 L100,156" stroke="${ink}" stroke-width="2" stroke-opacity="0.6"/>`,
        `<ellipse cx="100" cy="62" rx="13" ry="14" fill="${c}" ${line}/>`,
        `<circle cx="94" cy="58" r="3" fill="${ink}"/><circle cx="106" cy="58" r="3" fill="${ink}"/>`,
      ].join("");
    case "ant":
      return [
        legs(ink, 4, [104, 88, 128, 72, 138, 56], [106, 96, 134, 98, 148, 92], [104, 104, 128, 124, 134, 146]),
        `<polyline points="94,58 84,40 70,34" fill="none" stroke="${ink}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`,
        `<polyline points="106,58 116,40 130,34" fill="none" stroke="${ink}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`,
        `<ellipse cx="100" cy="136" rx="21" ry="28" fill="${c}" ${line}/>`,
        `<ellipse cx="100" cy="96" rx="10" ry="16" fill="${c}" ${line}/>`,
        `<circle cx="100" cy="66" r="14" fill="${c}" ${line}/>`,
      ].join("");
  }
}

/** A tile's top: its colour to the edges (only the hexagon shows), a bevel, and its bug. */
function bugTile(kind: BugKind, color: "white" | "black"): string {
  const [face, ink] = color === "white" ? [IVORY, EBONY] : [EBONY, IVORY];
  return svg(
    200,
    200,
    `<rect width="200" height="200" fill="${face}"/>` +
      `<polygon points="${hexPoints(100, 100, 90)}" fill="none" stroke="${ink}" stroke-opacity="0.22" stroke-width="3"/>` +
      bug(kind, ink),
  );
}

export const hexbugsArt = (): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const color of ["white", "black"] as const) {
    for (const kind of Object.keys(BUG_COLOR) as BugKind[]) out[`${color}-${kind}.svg`] = bugTile(kind, color);
  }
  return out;
};

// ---------------------------------------------------------------- hex

const HEX_STONE: Record<"red" | "blue", [face: string, edge: string]> = {
  red: ["#d23a32", "#96241e"],
  blue: ["#2f6fd0", "#1c4a92"],
};
type HexColour = keyof typeof HEX_STONE;

/**
 * The board, 56 × 36 cm: a rhombus of 11 by 11 hexagons, 3 cm from centre to
 * centre, each line half a cell further right than the one above it. Its edges are
 * in the colour of whoever joins them, and its columns and lines named round it.
 */
export function hexBoard(): string {
  const N = 11;
  const CELL = 30;
  const R = CELL / Math.sqrt(3);
  const LINE = (CELL * Math.sqrt(3)) / 2;
  const centre = (x: number, y: number) => [280 + (x + y / 2 - 7.5) * CELL, 180 + (y - 5) * LINE] as const;
  /** A cell's corner, from the top one round clockwise. */
  const corner = (x: number, y: number, k: number) => {
    const [cx, cy] = centre(x, y);
    const a = (k * Math.PI) / 3;
    return `${(cx + R * Math.sin(a)).toFixed(1)},${(cy - R * Math.cos(a)).toFixed(1)}`;
  };
  const all = Array.from({ length: N }, (_, i) => i);
  // Round the outside clockwise: the upper left corner of a1 to the upper right of k1, and so on.
  const edges: [HexColour, string[]][] = [
    ["red", all.flatMap((x) => [corner(x, 0, 5), corner(x, 0, 0), corner(x, 0, 1)])],
    ["blue", all.flatMap((y) => [corner(N - 1, y, 1), corner(N - 1, y, 2)])],
    ["red", all.map((x) => N - 1 - x).flatMap((x) => [corner(x, N - 1, 2), corner(x, N - 1, 3), corner(x, N - 1, 4)])],
    ["blue", all.map((y) => N - 1 - y).flatMap((y) => [corner(0, y, 4), corner(0, y, 5)])],
  ];
  const parts = [
    `<rect width="560" height="360" fill="${WOOD}"/>`,
    `<rect x="7" y="7" width="546" height="346" rx="5" fill="none" stroke="#c89b3c" stroke-width="1.5"/>`,
    ...edges.map(([colour, points]) => `<polyline points="${points.join(" ")}" fill="none" stroke="${HEX_STONE[colour][0]}" stroke-width="17" stroke-linejoin="round"/>`),
  ];
  for (const y of all) {
    for (const x of all) {
      const [cx, cy] = centre(x, y);
      parts.push(`<polygon points="${hexPoints(cx, cy, R)}" fill="#ecdcb8" stroke="#8a6b47" stroke-width="1.4"/>`);
    }
  }
  const name = (x: number, y: number, s: string) => {
    const [cx, cy] = centre(x, y);
    return `<text x="${cx.toFixed(1)}" y="${(cy + 4).toFixed(1)}" font-size="12" font-weight="bold" fill="#e8d3ad" text-anchor="middle" ${SERIF}>${s}</text>`;
  };
  for (const i of all) {
    const letter = "abcdefghijk"[i]!;
    parts.push(name(i + 0.55, -1.1, letter), name(i - 0.55, N + 0.1, letter), name(-1.05, i, `${i + 1}`), name(N + 0.05, i, `${i + 1}`));
  }
  return svg(560, 360, parts.join("\n"));
}

/** A stone's top: a bevel, and a dot if it's the last one put down; one in the winning chain has a white ring. */
function hexStone(colour: HexColour, mark: "" | "last" | "won"): string {
  const [face, edge] = HEX_STONE[colour];
  const ring = (r: number, stroke: string, opacity: number, width: number) =>
    `<polygon points="${hexPoints(100, 100, r)}" fill="none" stroke="${stroke}" stroke-opacity="${opacity}" stroke-width="${width}"/>`;
  return svg(
    200,
    200,
    `<rect width="200" height="200" fill="${face}"/>` +
      ring(94, edge, 0.9, 9) +
      ring(82, "#fff", 0.28, 5) +
      (mark === "last" ? `<circle cx="100" cy="100" r="17" fill="#fff" fill-opacity="0.9"/>` : "") +
      (mark === "won" ? ring(56, "#fff", 1, 15) : ""),
  );
}

export const hexArt = (): Record<string, string> => {
  const out: Record<string, string> = { "board.svg": hexBoard() };
  for (const colour of Object.keys(HEX_STONE) as HexColour[]) {
    out[`${colour}.svg`] = hexStone(colour, "");
    out[`${colour}-last.svg`] = hexStone(colour, "last");
    out[`${colour}-won.svg`] = hexStone(colour, "won");
  }
  return out;
};

// ---------------------------------------------------------------- four in a row

const FRAME_BLUE = "#2456b0";
const DISC: Record<"red" | "yellow", [face: string, rim: string]> = {
  red: ["#d23a32", "#a3261f"],
  yellow: ["#f0c23a", "#c99a18"],
};

/** A disc's top: a rim and two moulded rings; a winning disc has a white one too. */
function discTop(color: "red" | "yellow", won: boolean): string {
  const [face, rim] = DISC[color];
  return svg(
    200,
    200,
    `<rect width="200" height="200" fill="${face}"/>` +
      `<circle cx="100" cy="100" r="92" fill="none" stroke="${rim}" stroke-width="10"/>` +
      `<circle cx="100" cy="100" r="62" fill="none" stroke="${rim}" stroke-opacity="0.55" stroke-width="5"/>` +
      `<circle cx="100" cy="100" r="34" fill="${rim}" fill-opacity="0.25"/>` +
      (won ? `<circle cx="100" cy="100" r="76" fill="none" stroke="#fff" stroke-width="12"/>` : ""),
  );
}

/**
 * The frame's face, 39 × 34 cm, standing up: seven columns and six rows of 5 cm
 * cells inside a 2 cm border, row 0 at the bottom. The holes are transparent,
 * so the discs in them show, and the table behind the empty ones.
 */
export function fourInARowFrame(): string {
  const holes: string[] = [];
  const rims: string[] = [];
  for (let col = 0; col < 7; col++) {
    for (let row = 0; row < 6; row++) {
      const x = 20 + col * 50 + 25;
      const y = 340 - 20 - row * 50 - 25;
      holes.push(`<circle cx="${x}" cy="${y}" r="21" fill="#000"/>`);
      rims.push(`<circle cx="${x}" cy="${y}" r="22.5" fill="none" stroke="#3d72d0" stroke-width="3"/>`);
    }
  }
  return svg(
    390,
    340,
    `<defs><mask id="holes"><rect width="390" height="340" fill="#fff"/>\n${holes.join("\n")}\n</mask></defs>\n` +
      `<g mask="url(#holes)">\n<rect width="390" height="340" fill="${FRAME_BLUE}"/>\n` +
      `<rect x="10" y="10" width="370" height="320" rx="6" fill="none" stroke="#1b4390" stroke-width="3"/>\n` +
      `${rims.join("\n")}\n</g>`,
  );
}

export const fourInARowArt = (): Record<string, string> => ({
  "frame.svg": fourInARowFrame(),
  "red.svg": discTop("red", false),
  "red-won.svg": discTop("red", true),
  "yellow.svg": discTop("yellow", false),
  "yellow-won.svg": discTop("yellow", true),
});

// ---------------------------------------------------------------- four walls

const WALLERS: Record<"red" | "blue" | "yellow", [face: string, edge: string]> = {
  red: ["#d23a32", "#96241e"],
  blue: ["#2f6fd0", "#1c4a92"],
  yellow: ["#e8b923", "#b0870f"],
};
type Waller = keyof typeof WALLERS;

/** The board, 46 cm across: seven rows of 6 cm squares apart enough for a wall, their names round the edge. */
export function fourWallsBoard(): string {
  const parts = [`<rect width="460" height="460" fill="#3b2c22"/>`, `<rect x="20" y="20" width="420" height="420" fill="#5a4434"/>`];
  for (let col = 0; col < 7; col++) {
    for (let row = 0; row < 7; row++) {
      parts.push(`<rect x="${20 + col * 60 + 4.5}" y="${20 + row * 60 + 4.5}" width="51" height="51" rx="4" fill="#eadfc8"/>`);
    }
  }
  const name = (x: number, y: number, s: string) =>
    `<text x="${x}" y="${y}" font-family="sans-serif" font-size="12" font-weight="bold" text-anchor="middle" fill="#d9c7a6">${s}</text>`;
  for (let i = 0; i < 7; i++) {
    const at = 50 + i * 60;
    const letter = String.fromCharCode(65 + i);
    parts.push(name(at, 14.5, letter), name(at, 454.5, letter), name(10, at + 4, `${i + 1}`), name(450, at + 4, `${i + 1}`));
  }
  return svg(460, 460, parts.join("\n"));
}

/** A piece's top: plain, with a bevel round its edge. Its shape says how it moves. */
function wallerTop(color: Waller, kind: "square" | "round"): string {
  const [face, edge] = WALLERS[color];
  const bevel = (inset: number, stroke: string, opacity: number, width: number) =>
    kind === "square"
      ? `<rect x="${inset}" y="${inset}" width="${200 - 2 * inset}" height="${200 - 2 * inset}" rx="6" fill="none" stroke="${stroke}" stroke-opacity="${opacity}" stroke-width="${width}"/>`
      : `<circle cx="100" cy="100" r="${100 - inset}" fill="none" stroke="${stroke}" stroke-opacity="${opacity}" stroke-width="${width}"/>`;
  return svg(200, 200, `<rect width="200" height="200" fill="${face}"/>` + bevel(5, edge, 0.8, 10) + bevel(13, "#fff", 0.3, 6));
}

/** A wall's face, 5.6 × 2.4 cm: bricks. */
function wallFace(color: Waller): string {
  const [face, edge] = WALLERS[color];
  const lines = [`M0,80 H560`, `M0,160 H560`];
  for (let row = 0; row < 3; row++) for (let x = row % 2 ? 70 : 140; x < 560; x += 140) lines.push(`M${x},${row * 80} v80`);
  return svg(560, 240, `<rect width="560" height="240" fill="${face}"/><path d="${lines.join(" ")}" stroke="${edge}" stroke-width="8" fill="none"/>`);
}

export const fourWallsArt = (): Record<string, string> => {
  const out: Record<string, string> = { "board.svg": fourWallsBoard() };
  for (const color of Object.keys(WALLERS) as Waller[]) {
    out[`${color}-square.svg`] = wallerTop(color, "square");
    out[`${color}-round.svg`] = wallerTop(color, "round");
    out[`${color}-wall.svg`] = wallFace(color);
  }
  return out;
};

// ---------------------------------------------------------------- dominoes

const BONE = "#f4efe2";
const PIP_INK = "#1f1d1b";
/** One tile's face: 300 × 600, a square half each. */
const TILE = [300, 600] as const;

/** Where the pips go in a 300 × 300 half, by count. */
const DOMINO_PIPS: Record<number, [number, number][]> = {
  0: [],
  1: [[150, 150]],
  2: [[75, 75], [225, 225]],
  3: [[75, 75], [150, 150], [225, 225]],
  4: [[75, 75], [225, 75], [75, 225], [225, 225]],
  5: [[75, 75], [225, 75], [150, 150], [75, 225], [225, 225]],
  6: [[75, 70], [75, 150], [75, 230], [225, 70], [225, 150], [225, 230]],
};

/** A tile's face: `top` pips in its upper half, `bottom` in its lower, a line and a pin between. */
function tileFace(top: number, bottom: number): string {
  const [w, h] = TILE;
  const half = (n: number, y: number) =>
    DOMINO_PIPS[n]!.map(([px, py]) => `<circle cx="${px}" cy="${y + py}" r="29" fill="${PIP_INK}"/>`).join("");
  return (
    `<rect x="4" y="4" width="${w - 8}" height="${h - 8}" rx="40" fill="${BONE}" stroke="#d9d0bb" stroke-width="6"/>` +
    `<line x1="40" y1="${h / 2}" x2="${w - 40}" y2="${h / 2}" stroke="${PIP_INK}" stroke-width="10" stroke-linecap="round"/>` +
    `<circle cx="${w / 2}" cy="${h / 2}" r="16" fill="#b08d3c" stroke="#7d6228" stroke-width="4"/>` +
    half(top, 0) +
    half(bottom, h / 2)
  );
}

/** Every tile, double six first, by the higher half and then the lower, seven to a row. */
export function dominoSheet(): string {
  const [w, h] = TILE;
  const tiles: string[] = [];
  for (let hi = 6; hi >= 0; hi--) for (let lo = hi; lo >= 0; lo--) tiles.push(tileFace(hi, lo));
  return svg(w * 7, h * 4, tiles.map((t, i) => `<g transform="translate(${(i % 7) * w} ${Math.floor(i / 7) * h})">${t}</g>`).join("\n"));
}

/** A tile's underside: black, with a bone inlay. */
export function dominoBack(): string {
  const [w, h] = TILE;
  return svg(
    w,
    h,
    `<rect x="4" y="4" width="${w - 8}" height="${h - 8}" rx="40" fill="#22201d" stroke="#3a3631" stroke-width="6"/>` +
      `<rect x="70" y="70" width="${w - 140}" height="${h - 140}" rx="24" fill="none" stroke="${BONE}" stroke-opacity="0.35" stroke-width="6"/>` +
      `<circle cx="${w / 2}" cy="${h / 2}" r="22" fill="none" stroke="${BONE}" stroke-opacity="0.5" stroke-width="6"/>`,
  );
}

export const dominoesArt = (): Record<string, string> => ({
  "tiles.svg": dominoSheet(),
  "back.svg": dominoBack(),
});

// ---------------------------------------------------------------- loose letters

/** The letters, seven to a row, and each tile's side. */
const LETTER_TILE = 200;

function letterFace(letter: string): string {
  const s = LETTER_TILE;
  return (
    `<rect width="${s}" height="${s}" fill="#d8c398"/>` +
    `<rect x="5" y="5" width="${s - 10}" height="${s - 10}" rx="26" fill="#f6ecd3"/>` +
    `<path d="M22 ${s - 12}H${s - 31}A19 19 0 0 0 ${s - 12} ${s - 31}V22" fill="none" stroke="#cdb581" stroke-width="7" stroke-linecap="round" opacity="0.7"/>` +
    `<text x="${s / 2}" y="${s / 2 + 52}" font-size="150" font-weight="bold" fill="#24323f" text-anchor="middle" ${SERIF}>${letter}</text>`
  );
}

export function letterSheet(): string {
  const s = LETTER_TILE;
  const tiles = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"].map(
    (letter, i) => `<g transform="translate(${(i % 7) * s} ${Math.floor(i / 7) * s})">${letterFace(letter)}</g>`,
  );
  return svg(s * 7, s * 4, tiles.join("\n"));
}

/** A tile's underside: a little flourish, the same whichever way it's turned. */
export function letterBack(): string {
  const s = LETTER_TILE;
  const petal = (turn: number) => `<ellipse cx="100" cy="72" rx="11" ry="24" transform="rotate(${turn} 100 100)" fill="#e6b85c"/>`;
  return svg(
    s,
    s,
    `<rect width="${s}" height="${s}" fill="#1d4a52"/>` +
      `<rect x="14" y="14" width="${s - 28}" height="${s - 28}" rx="20" fill="#2a6a72" stroke="#e6b85c" stroke-opacity="0.75" stroke-width="5"/>` +
      [0, 90, 180, 270].map(petal).join("") +
      `<circle cx="100" cy="100" r="10" fill="#f6ecd3"/>`,
  );
}

export const looseLettersArt = (): Record<string, string> => ({
  "letters.svg": letterSheet(),
  "back.svg": letterBack(),
});

// ---------------------------------------------------------------- fireworks

const FIREWORKS_CARD = [580, 820] as const;
const FIREWORKS_BG = "#141926";
const FIREWORKS_SUITS = [
  { key: "R", fill: "#e0483e", glow: "#ff8c7a" },
  { key: "Y", fill: "#f0c030", glow: "#ffe580" },
  { key: "G", fill: "#36b368", glow: "#80e6a8" },
  { key: "B", fill: "#3b8eea", glow: "#8bc4ff" },
  { key: "W", fill: "#f2efe9", glow: "#ffffff" },
] as const;
type FireworksSuit = (typeof FIREWORKS_SUITS)[number];

/** Distinct geometric firework emblem per colour so suits stay readable without colour. */
function fireworksEmblem(suit: FireworksSuit["key"], x: number, y: number, r: number, color: string): string {
  switch (suit) {
    case "R": {
      // Chrysanthemum: 8-point starburst
      const pts: string[] = [];
      for (let i = 0; i < 16; i++) {
        const a = (i * Math.PI) / 8 - Math.PI / 2;
        const rad = i % 2 === 0 ? r : r * 0.42;
        pts.push(`${(x + Math.cos(a) * rad).toFixed(1)},${(y + Math.sin(a) * rad).toFixed(1)}`);
      }
      return `<polygon points="${pts.join(" ")}" fill="${color}"/>`;
    }
    case "Y": {
      // Diamond lantern
      return `<polygon points="${x},${y - r} ${x + r * 0.85},${y} ${x},${y + r} ${x - r * 0.85},${y}" fill="${color}"/>`;
    }
    case "G": {
      // Ringed willow burst
      return (
        `<circle cx="${x}" cy="${y}" r="${r * 0.86}" fill="none" stroke="${color}" stroke-width="${(r * 0.24).toFixed(1)}"/>` +
        `<circle cx="${x}" cy="${y}" r="${r * 0.34}" fill="${color}"/>`
      );
    }
    case "B": {
      // Four-petal drop burst
      const d = r * 0.46;
      return (
        `<circle cx="${x}" cy="${y - d}" r="${d}" fill="${color}"/>` +
        `<circle cx="${x + d}" cy="${y}" r="${d}" fill="${color}"/>` +
        `<circle cx="${x}" cy="${y + d}" r="${d}" fill="${color}"/>` +
        `<circle cx="${x - d}" cy="${y}" r="${d}" fill="${color}"/>`
      );
    }
    case "W": {
      // Five-point star
      const pts: string[] = [];
      for (let i = 0; i < 10; i++) {
        const a = (i * Math.PI) / 5 - Math.PI / 2;
        const rad = i % 2 === 0 ? r : r * 0.45;
        pts.push(`${(x + Math.cos(a) * rad).toFixed(1)},${(y + Math.sin(a) * rad).toFixed(1)}`);
      }
      return `<polygon points="${pts.join(" ")}" fill="${color}"/>`;
    }
  }
}

/** One radiating firework burst. */
function fireworkBurst(cx: number, cy: number, r: number, suit: FireworksSuit): string {
  const rays: string[] = [];
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI) / 6;
    const x1 = cx + Math.cos(a) * r * 0.34;
    const y1 = cy + Math.sin(a) * r * 0.34;
    const x2 = cx + Math.cos(a) * r;
    const y2 = cy + Math.sin(a) * r;
    rays.push(
      `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" ` +
        `stroke="${suit.fill}" stroke-width="${(r * 0.085).toFixed(1)}" stroke-linecap="round"/>` +
        `<circle cx="${x2.toFixed(1)}" cy="${y2.toFixed(1)}" r="${(r * 0.09).toFixed(1)}" fill="${suit.glow}"/>`,
    );
  }
  return rays.join("") + fireworksEmblem(suit.key, cx, cy, r * 0.34, suit.glow);
}

const FIREWORKS_LAYOUTS: Record<number, [number, number, number][]> = {
  1: [[290, 410, 145]],
  2: [
    [290, 290, 108],
    [290, 530, 108],
  ],
  3: [
    [290, 250, 96],
    [200, 505, 86],
    [380, 505, 86],
  ],
  4: [
    [200, 295, 86],
    [380, 295, 86],
    [200, 525, 86],
    [380, 525, 86],
  ],
  5: [
    [200, 260, 80],
    [380, 260, 80],
    [290, 410, 84],
    [200, 560, 80],
    [380, 560, 80],
  ],
};

function fireworksFace(suit: FireworksSuit, rank: number): string {
  const [w, h] = FIREWORKS_CARD;
  const corner = (x: number, y: number, flip: boolean) => {
    const t = flip ? ` transform="rotate(180 ${w / 2} ${h / 2})"` : "";
    return (
      `<g${t}>` +
      `<text x="${x}" y="${y}" font-family="Georgia,serif" font-size="112" font-weight="bold" ` +
      `text-anchor="middle" fill="${suit.fill}">${rank}</text>` +
      fireworksEmblem(suit.key, x, y + 66, 36, suit.fill) +
      `</g>`
    );
  };
  const bursts = FIREWORKS_LAYOUTS[rank]!.map(([bx, by, br]) => fireworkBurst(bx, by, br, suit)).join("");
  return (
    `<rect x="6" y="6" width="${w - 12}" height="${h - 12}" rx="42" fill="${FIREWORKS_BG}" stroke="${suit.fill}" stroke-width="14"/>` +
    `<rect x="30" y="30" width="${w - 60}" height="${h - 60}" rx="26" fill="none" stroke="${suit.glow}" stroke-opacity="0.28" stroke-width="4"/>` +
    bursts +
    corner(86, 122, false) +
    corner(86, 122, true)
  );
}

export function fireworksSheet(): string {
  const [w, h] = FIREWORKS_CARD;
  const cells: string[] = [];
  FIREWORKS_SUITS.forEach((suit, row) => {
    for (let rank = 1; rank <= 5; rank++) {
      const col = rank - 1;
      cells.push(`<g transform="translate(${col * w} ${row * h})">${fireworksFace(suit, rank)}</g>`);
    }
  });
  return svg(w * 5, h * 5, cells.join("\n"));
}

export function fireworksBack(): string {
  const [w, h] = FIREWORKS_CARD;
  const cx = w / 2;
  const cy = h / 2;
  const rings = [200, 145, 92]
    .map((r, i) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#e5c158" stroke-opacity="${(0.32 + i * 0.16).toFixed(2)}" stroke-width="5"/>`)
    .join("");
  const spokes: string[] = [];
  for (let i = 0; i < 16; i++) {
    const a = (i * Math.PI) / 8;
    const x1 = cx + Math.cos(a) * 44;
    const y1 = cy + Math.sin(a) * 44;
    const x2 = cx + Math.cos(a) * (i % 2 === 0 ? 196 : 142);
    const y2 = cy + Math.sin(a) * (i % 2 === 0 ? 196 : 142);
    spokes.push(
      `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="#f0d378" stroke-width="${i % 2 === 0 ? 6 : 3}" stroke-linecap="round"/>`,
    );
  }
  return svg(
    w,
    h,
    `<rect x="6" y="6" width="${w - 12}" height="${h - 12}" rx="42" fill="#172038" stroke="#e5c158" stroke-width="14"/>` +
      `<rect x="34" y="34" width="${w - 68}" height="${h - 68}" rx="26" fill="#101729" stroke="#e5c158" stroke-opacity="0.45" stroke-width="4"/>` +
      rings +
      spokes.join("") +
      `<circle cx="${cx}" cy="${cy}" r="28" fill="#e5c158"/>` +
      `<circle cx="${cx}" cy="${cy}" r="14" fill="#101729"/>`,
  );
}

function fireworksChip(bg: string, rim: string, icon: string): string {
  return svg(
    200,
    200,
    `<circle cx="100" cy="100" r="94" fill="${bg}" stroke="${rim}" stroke-width="10"/>` +
      `<circle cx="100" cy="100" r="74" fill="none" stroke="${rim}" stroke-opacity="0.5" stroke-width="4"/>` +
      icon,
  );
}

export function fireworksClueChip(): string {
  const rays: string[] = [];
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    const x1 = 100 + Math.cos(a) * 24;
    const y1 = 100 + Math.sin(a) * 24;
    const x2 = 100 + Math.cos(a) * 58;
    const y2 = 100 + Math.sin(a) * 58;
    rays.push(`<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="#f7dc84" stroke-width="10" stroke-linecap="round"/>`);
  }
  return fireworksChip("#225ea8", "#f0cb63", rays.join("") + `<circle cx="100" cy="100" r="18" fill="#f7dc84"/>`);
}

export function fireworksFuseChip(): string {
  return fireworksChip(
    "#b8322a",
    "#f2a65a",
    `<path d="M100,44 L116,86 L158,86 L124,114 L138,156 L100,130 L62,156 L76,114 L42,86 L84,86 Z" fill="#ffd166"/>` +
      `<circle cx="100" cy="102" r="16" fill="#7a1c17"/>`,
  );
}

export const fireworksArt = (): Record<string, string> => ({
  "cards.svg": fireworksSheet(),
  "back.svg": fireworksBack(),
  "clue.svg": fireworksClueChip(),
  "fuse.svg": fireworksFuseChip(),
});

// ---------------------------------------------------------------- ludo

/** Clockwise from the yard at the bottom left of the board. */
const LUDO = {
  red: ["#cf3a30", "#8f1f18", "#e8897f"],
  green: ["#2f9552", "#1a6335", "#85c79a"],
  yellow: ["#ecb92c", "#a87a0c", "#f5dc8d"],
  blue: ["#2f6cc8", "#1a4387", "#87abe3"],
} as const;
type LudoColour = keyof typeof LUDO;
const LUDO_ORDER = Object.keys(LUDO) as LudoColour[];
const LUDO_PAPER = "#f6eeda";
const LUDO_INK = "#4b3a29";

/** A five-pointed star round (x, y). */
function ludoStar(x: number, y: number, r: number): string {
  const points = Array.from({ length: 10 }, (_, i) => {
    const a = (i * Math.PI) / 5 - Math.PI / 2;
    const d = i % 2 ? r * 0.45 : r;
    return `${(x + d * Math.cos(a)).toFixed(2)},${(y + d * Math.sin(a)).toFixed(2)}`;
  });
  return points.join(" ");
}

/**
 * A quarter of the board, as its seat sees it: the yard at its left, its start
 * square, its column up to home, and the arm in front of it. `u` is a square;
 * the origin is the middle of the board. Turned three times, it's all of it.
 */
function ludoQuarter(colour: LudoColour, u: number): string {
  const [face, edge, pale] = LUDO[colour];
  const parts: string[] = [];
  // The yard: a plate with a well for each piece, and a tray of cloth for the die.
  const [cx, cy] = [-4.5 * u, 4.5 * u];
  const plate = (inset: number, rx: number, look: string) =>
    `<rect x="${cx - 3 * u + inset * u}" y="${cy - 3 * u + inset * u}" width="${(6 - 2 * inset) * u}" height="${(6 - 2 * inset) * u}" rx="${rx * u}" ${look}/>`;
  parts.push(
    plate(0.06, 0.35, `fill="${face}" stroke="${edge}" stroke-width="${0.05 * u}"`),
    plate(0.26, 0.24, `fill="none" stroke="${pale}" stroke-opacity="0.75" stroke-width="${0.035 * u}"`),
  );
  // Lines from well to well, behind them.
  parts.push(plate(1.5, 0, `fill="none" stroke="${pale}" stroke-opacity="0.55" stroke-width="${0.1 * u}"`));
  for (const dx of [-1.5, 1.5]) {
    for (const dy of [-1.5, 1.5]) {
      const at = `cx="${cx + dx * u}" cy="${cy + dy * u}"`;
      parts.push(
        `<circle ${at} r="${0.72 * u}" fill="${edge}"/>`,
        `<circle ${at} r="${0.64 * u}" fill="${LUDO_PAPER}"/>`,
        `<circle ${at} r="${0.5 * u}" fill="none" stroke="${face}" stroke-width="${0.045 * u}"/>`,
      );
    }
  }
  parts.push(
    `<rect x="${cx - 1.06 * u}" y="${cy - 1.06 * u}" width="${2.12 * u}" height="${2.12 * u}" rx="${0.22 * u}" fill="${edge}"/>`,
    `<rect x="${cx - 0.98 * u}" y="${cy - 0.98 * u}" width="${1.96 * u}" height="${1.96 * u}" rx="${0.16 * u}" fill="#24493a"/>`,
  );
  // The arm in front: three columns of six, by column from the left and row from the middle out.
  for (let col = -1; col <= 1; col++) {
    for (let row = 0; row < 6; row++) {
      const [x, y] = [(col - 0.5) * u, (1.5 + row) * u];
      const start = col === -1 && row === 4;
      const own = start || (col === 0 && row < 5);
      parts.push(
        `<rect x="${x + 0.05 * u}" y="${y + 0.05 * u}" width="${0.9 * u}" height="${0.9 * u}" rx="${0.12 * u}" ` +
          `fill="${own ? face : LUDO_PAPER}" stroke="${own ? edge : LUDO_INK}" stroke-opacity="${own ? 1 : 0.55}" stroke-width="${0.035 * u}"/>`,
      );
      const [mx, my] = [x + u / 2, y + u / 2];
      if (start) {
        // Up and away: where a piece comes out, and which way it goes.
        parts.push(
          `<path d="M${mx},${my + 0.27 * u} V${my - 0.1 * u} M${mx - 0.2 * u},${my - 0.06 * u} L${mx},${my - 0.27 * u} L${mx + 0.2 * u},${my - 0.06 * u}" ` +
            `fill="none" stroke="${LUDO_PAPER}" stroke-width="${0.1 * u}" stroke-linecap="round" stroke-linejoin="round"/>`,
        );
      } else if (col === 1 && row === 3) {
        parts.push(`<polygon points="${ludoStar(mx, my + 0.02 * u, 0.33 * u)}" fill="#d9a73a" stroke="#8a6416" stroke-width="${0.035 * u}" stroke-linejoin="round"/>`);
      } else if (col === 0 && row === 5) {
        // Where this colour turns up its own column.
        parts.push(
          `<path d="M${mx - 0.2 * u},${my + 0.1 * u} L${mx},${my - 0.12 * u} L${mx + 0.2 * u},${my + 0.1 * u}" fill="none" stroke="${face}" stroke-width="${0.11 * u}" stroke-linecap="round" stroke-linejoin="round"/>`,
        );
      }
    }
  }
  // Home: a quarter of the middle.
  parts.push(
    `<path d="M0,0 L${-1.46 * u},${1.46 * u} H${1.46 * u} Z" fill="${face}" stroke="${LUDO_PAPER}" stroke-width="${0.07 * u}" stroke-linejoin="round"/>`,
    `<path d="M0,${0.38 * u} L${-0.92 * u},${1.3 * u} H${0.92 * u} Z" fill="none" stroke="${pale}" stroke-opacity="0.7" stroke-width="${0.035 * u}" stroke-linejoin="round"/>`,
  );
  return parts.join("\n");
}

/** The whole board but its frame, round the origin. */
const ludoField = (u: number) =>
  `<rect x="${-7.5 * u}" y="${-7.5 * u}" width="${15 * u}" height="${15 * u}" fill="#dccba6"/>\n` +
  LUDO_ORDER.map((c, i) => `<g transform="rotate(${90 * i})">\n${ludoQuarter(c, u)}\n</g>`).join("\n");

/** The board, 64 cm across: squares of 4 cm in a 2 cm frame of wood. */
export function ludoBoard(): string {
  return svg(
    640,
    640,
    `<rect width="640" height="640" fill="${WOOD}"/>\n` +
      `<rect x="7" y="7" width="626" height="626" rx="5" fill="none" stroke="#c89b3c" stroke-width="2"/>\n` +
      `<rect x="17" y="17" width="606" height="606" fill="#3d2615"/>\n` +
      `<g transform="translate(320 320)">\n${ludoField(40)}\n</g>`,
  );
}

export const ludoArt = (): Record<string, string> => ({ "board.svg": ludoBoard() });

// ---------------------------------------------------------------- Five Dice

/**
 * The felt that dice are thrown on, 19.4 by 17.4 cm: burgundy wool, its fibres
 * drawn as noise. Its frame (games/five-dice/art/tray.py) covers its edges.
 */
export function diceFelt(): string {
  const [w, d] = [1940, 1740];
  return svg(
    w,
    d,
    `<filter id="wool" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB">\n` +
      `<feTurbulence type="fractalNoise" baseFrequency=".22 .3" numOctaves="4" seed="5"/>\n` +
      `<feColorMatrix values="0 0 0 0 .07  0 0 0 0 .01  0 0 0 0 .02  1.1 0 0 0 -.38"/>\n` +
      `</filter>\n` +
      `<radialGradient id="worn" cx=".5" cy=".6" r=".7"><stop offset="0" stop-color="#96303a"/><stop offset="1" stop-color="#74202b"/></radialGradient>\n` +
      `<rect width="${w}" height="${d}" fill="url(#worn)"/>\n` +
      `<rect width="${w}" height="${d}" filter="url(#wool)"/>`,
  );
}

// ---------------------------------------------------------------- Risky Dice

/** A box's felt, 19.4 by 20.7 cm: midnight blue, darker in the two wells at the near side, with a gold line round each part. */
function riskyDiceFelt(): string {
  const [w, d] = [1940, 2070];
  // Under the frame's rails, 0.2 cm in from the edges: the part dice are thrown in, and the wells.
  const parts = [[20, 20, 1900, 1300], [20, 1420, 900, 630], [1020, 1420, 900, 630]] as const;
  const wells = parts.slice(1).map(([x, y, pw, ph]) => `<rect x="${x}" y="${y}" width="${pw}" height="${ph}" fill="#0b1428" fill-opacity=".38"/>\n`);
  const lines = parts.map(
    ([x, y, pw, ph]) => `<rect x="${x + 45}" y="${y + 45}" width="${pw - 90}" height="${ph - 90}" rx="30" fill="none" stroke="#d3a94f" stroke-opacity=".6" stroke-width="7"/>\n`,
  );
  return svg(
    w,
    d,
    `<filter id="wool" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB">\n` +
      `<feTurbulence type="fractalNoise" baseFrequency=".22 .3" numOctaves="4" seed="8"/>\n` +
      `<feColorMatrix values="0 0 0 0 .02  0 0 0 0 .03  0 0 0 0 .08  1.1 0 0 0 -.38"/>\n` +
      `</filter>\n` +
      `<radialGradient id="worn" cx=".5" cy=".36" r=".7"><stop offset="0" stop-color="#36568f"/><stop offset="1" stop-color="#243c6b"/></radialGradient>\n` +
      `<rect width="${w}" height="${d}" fill="url(#worn)"/>\n` +
      wells.join("") +
      lines.join("") +
      `<rect width="${w}" height="${d}" filter="url(#wool)"/>`,
  );
}

/** The top of a walnut rail, in tenths of a millimetre: its grain along it, its long edges worn lighter. */
function walnutRail(w: number, d: number, on = ""): string {
  const along = w > d;
  const edges = along ? [[0, 0, w, 9], [0, d - 9, w, 9]] : [[0, 0, 9, d], [w - 9, 0, 9, d]];
  return svg(
    w,
    d,
    `<filter id="grain" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB">\n` +
      `<feTurbulence type="fractalNoise" baseFrequency="${along ? ".003 .07" : ".07 .003"}" numOctaves="4" seed="3"/>\n` +
      `<feColorMatrix values="0 0 0 0 .12  0 0 0 0 .06  0 0 0 0 .03  1.2 0 0 0 -.42"/>\n` +
      `</filter>\n` +
      `<rect width="${w}" height="${d}" fill="#7a4d2e"/>\n` +
      `<rect width="${w}" height="${d}" filter="url(#grain)"/>\n` +
      edges.map(([x, y, ew, eh]) => `<rect x="${x}" y="${y}" width="${ew}" height="${eh}" fill="#b98556" fill-opacity=".6"/>`).join("\n") +
      on,
  );
}

/** A box's near rail: what the wells behind it are for, either side of a plate in its player's colour. */
function riskyDiceNearRail(color: string): string {
  const [w, d] = [2100, 240];
  const word = (x: number, s: string) => `<text x="${x}" y="${d / 2 + 34}" font-size="104" font-weight="bold" fill="#f0d9ae" text-anchor="middle" ${SERIF}>${s}</text>`;
  return walnutRail(
    w,
    d,
    `\n<rect x="${w / 2 - 110}" y="65" width="220" height="110" rx="30" fill="${color}" stroke="#d3a94f" stroke-width="10"/>\n` + word(550, "Selected") + word(1550, "Set aside"),
  );
}

/** The felt, and the rails of the frame round it, sized and coloured as in games/risky-dice/game.ts. */
const riskyDiceArt = (): Record<string, string> => ({
  "felt.svg": riskyDiceFelt(),
  "rail-far.svg": walnutRail(2100, 100),
  "rail-near-p1.svg": riskyDiceNearRail("#22aa66"),
  "rail-near-p2.svg": riskyDiceNearRail("#2266aa"),
  "rail-near-p3.svg": riskyDiceNearRail("#aa6622"),
  "rail-near-p4.svg": riskyDiceNearRail("#aa2266"),
  "rail-side.svg": walnutRail(100, 2030),
  "rail-middle.svg": walnutRail(1900, 100),
  "rail-between.svg": walnutRail(100, 630),
});

// ---------------------------------------------------------------- Double Meaning

/** Each kind of word's colour, and one a little darker or lighter to draw on it with. */
const WHOSE = {
  red: ["#c23b32", "#e0726a"],
  blue: ["#2c62b8", "#6f9be0"],
  plain: ["#d6c7a4", "#b7a57d"],
  black: ["#1b1a1e", "#5d5a66"],
} as const;

/** A sign for each kind, half as far across as it says, for those who don't tell the colours apart. */
const signOf = (kind: keyof typeof WHOSE, x: number, y: number, r: number, color: string): string => {
  switch (kind) {
    case "red":
      return `<path d="M${x},${y - r} L${x + r},${y} L${x},${y + r} L${x - r},${y} Z" fill="${color}"/>`;
    case "blue":
      return `<circle cx="${x}" cy="${y}" r="${+(r * 0.84).toFixed(1)}" fill="${color}"/>`;
    case "plain":
      return `<path d="M${x - r * 0.8},${y} h${r * 1.6}" stroke="${color}" stroke-width="${r * 0.45}" stroke-linecap="round"/>`;
    case "black": {
      const d = +(r * 0.72).toFixed(1);
      return `<path d="M${x - d},${y - d} L${x + d},${y + d} M${x + d},${y - d} L${x - d},${y + d}" stroke="${color}" stroke-width="${r * 0.5}" stroke-linecap="round"/>`;
    }
  }
};

/**
 * Double Meaning's words, 7.3 by 5 cm at 100 to the centimetre, without the word:
 * one nobody has guessed yet, one of each kind, and those left over at the end. And
 * the key's tiles under them, 7.8 cm square, of which only what's above and below the
 * word shows.
 */
function doubleMeaningArt(): Record<string, string> {
  const [w, h] = [730, 500];
  const PAPER = "#f6f0e1";
  const card = (fill: string, line: string, inside = "") =>
    `<rect width="${w}" height="${h}" rx="10" fill="${fill}"/>` +
    `<rect x="24" y="24" width="${w - 48}" height="${h - 48}" rx="18" fill="none" stroke="${line}" stroke-width="5"/>` +
    inside;
  const signs = (kind: keyof typeof WHOSE, color: string) => signOf(kind, w / 2, 92, 34, color) + signOf(kind, w / 2, h - 92, 34, color);
  const known = (kind: keyof typeof WHOSE) => card(WHOSE[kind][0], WHOSE[kind][1], signs(kind, WHOSE[kind][1]));
  const left = (kind: keyof typeof WHOSE) =>
    card(PAPER, WHOSE[kind][0], `<rect x="24" y="24" width="${w - 48}" height="${h - 48}" rx="18" fill="none" stroke="${WHOSE[kind][0]}" stroke-width="22"/>` + signs(kind, WHOSE[kind][0]));
  const faces = [card(PAPER, "#cfc3a6"), known("red"), known("blue"), known("plain"), known("black"), left("red"), left("blue"), left("black")];
  const at = (x: number, y: number, body: string) => `<g transform="translate(${x} ${y})">${body}</g>`;

  const side = 780;
  const tile = (fill: string, line: string, inside = "") =>
    `<rect width="${side}" height="${side}" rx="50" fill="${fill}"/>` +
    `<rect x="16" y="16" width="${side - 32}" height="${side - 32}" rx="36" fill="none" stroke="${line}" stroke-width="6"/>` +
    inside;
  const kinds = ["red", "blue", "plain", "black"] as const;
  const key = kinds.map((kind) => {
    const [fill, line] = WHOSE[kind];
    const row = (y: number) => [0.2, 0.5, 0.8].map((part) => signOf(kind, side * part, y, 30, line)).join("");
    return tile(fill, line, row(76) + row(side - 76));
  });
  return {
    "words.svg": svg(w * 4, h * 2, faces.map((face, i) => at((i % 4) * w, Math.floor(i / 4) * h, face)).join("\n")),
    "word-back.svg": svg(w, h, card("#e6dcc4", "#cfc3a6")),
    "key.svg": svg(side * 4, side, key.map((face, i) => at(i * side, 0, face)).join("\n")),
    "key-back.svg": svg(side, side, tile("#4d3828", "#6d523c")),
  };
}

// ---------------------------------------------------------------- Borrowed Words

/** The four books' cloth, and a darker one for their spines. */
const CLOTH = [
  ["#8e2f35", "#6d2228"],
  ["#2b5d86", "#1f4666"],
  ["#3f6f45", "#2e5434"],
  ["#a06a1c", "#7d5113"],
] as const;

/** A star with five points, `r` from its middle to each. */
const star = (x: number, y: number, r: number, fill: string) => {
  const at = Array.from({ length: 10 }, (_, i) => {
    const a = (i * Math.PI) / 5 - Math.PI / 2;
    const out = i % 2 ? r * 0.44 : r;
    return `${(x + Math.cos(a) * out).toFixed(1)},${(y + Math.sin(a) * out).toFixed(1)}`;
  });
  return `<polygon points="${at.join(" ")}" fill="${fill}"/>`;
};

/**
 * Borrowed Words' tiles, 7.7 by 5.5 cm at 100 to the centimetre, without the word;
 * the four books, 9.6 by 7.4, as they are and with the ribbon of whoever's it is; the
 * same to choose from, 19.6 by 8.5 at 50: as they are, chosen, what a clue was for,
 * and what it wasn't; and a desk, 44 by 55.4, at 50 to the
 * centimetre: a place for the books, a ruled sheet for a clue, and a tray for tiles.
 */
function borrowedWordsArt(): Record<string, string> {
  const at = (x: number, y: number, body: string) => `<g transform="translate(${x} ${y})">${body}</g>`;
  const box = (x: number, y: number, w: number, h: number, r: number, look: string) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" ${look}/>`;

  const [w, h] = [770, 550];
  const tile = box(0, 0, w, h, 34, 'fill="#fbf7ec"') + box(16, 16, w - 32, h - 32, 24, 'fill="none" stroke="#dccfb2" stroke-width="7"');
  const back =
    box(0, 0, w, h, 34, 'fill="#b99c6b"') +
    box(28, 28, w - 56, h - 56, 22, 'fill="none" stroke="#d9c398" stroke-width="9"') +
    [0.36, 0.5, 0.64].map((part, i) => `<path d="M${[250, 210, 290][i]},${h * part} H${[520, 560, 480][i]}" stroke="#d9c398" stroke-width="16" stroke-linecap="round"/>`).join("");

  const GOLD = "#f3cd62";
  const FADED = ["#cfc6b4", "#b9af9b"] as const;
  /** A book's cover: its spine, and lines over and under the title. */
  const cover = (w: number, h: number, [cloth, spine]: readonly [string, string], line: string) =>
    box(0, 0, w, h, 26, `fill="${cloth}"`) +
    `<path d="M26,0 H46 V${h} H26 A26,26 0 0 1 0,${h - 26} V26 A26,26 0 0 1 26,0 Z" fill="${spine}"/>` +
    [70, 92, h - 92, h - 70].map((y) => `<path d="M90,${y} H${w - 44}" stroke="${line}" stroke-width="7"/>`).join("");
  const edge = (w: number, h: number) => box(13, 13, w - 26, h - 26, 18, `fill="none" stroke="${GOLD}" stroke-width="26"`);
  const LINE = "#e9d9b0";

  const [bw, bh] = [960, 740];
  const ribbon = `<path d="M${bw - 206},0 h110 v214 l-55,-50 l-55,50 Z" fill="${GOLD}"/>`;
  const books = [0, 1].flatMap((mine) => CLOTH.map((cloth, n) => at(n * bw, mine * bh, cover(bw, bh, cloth, LINE) + (mine ? edge(bw, bh) + ribbon : ""))));

  const [cw, ch] = [980, 425];
  const choice = (n: number, look: "plain" | "chosen" | "right" | "wrong") => {
    const cloth = CLOTH[n]!;
    const [fill, spine] = look === "wrong" ? FADED : cloth;
    return (
      box(0, 0, cw, ch, 20, `fill="${fill}"`) +
      `<path d="M20,0 H34 V${ch} H20 A20,20 0 0 1 0,${ch - 20} V20 A20,20 0 0 1 20,0 Z" fill="${spine}"/>` +
      [34, 46, ch - 46, ch - 34].map((y) => `<path d="M60,${y} H${cw - 26}" stroke="${look === "wrong" ? FADED[1] : LINE}" stroke-width="4"/>`).join("") +
      (look === "chosen" || look === "right" ? box(9, 9, cw - 18, ch - 18, 14, `fill="none" stroke="${GOLD}" stroke-width="18"`) : "") +
      (look === "right" ? [-1, 0, 1].map((i) => star(cw / 2 + i * 84, 78, i ? 27 : 36, GOLD)).join("") : "")
    );
  };
  type Look = Parameters<typeof choice>[1];
  const four = (...looks: Look[]) => svg(cw * 4, ch * 2, looks.flatMap((look, r) => [0, 1, 2, 3].map((n) => at(n * cw, r * ch, choice(n, look)))).join("\n"));

  // The desk: a tile's line is 6 cm, and the middle of the lines is 4.2 below the desk's.
  const [dw, dh] = [2200, 2770];
  const bottom = (27.7 + 4.2 + 22) * 50;
  const [tray, sheet] = [18 * 50, 24 * 50];
  const lines = [1, 2, 3].map((i) => `<path d="M130,${bottom - tray - 100 - sheet + i * 300} H${dw - 130}" stroke="#9c8660" stroke-width="5"/>`).join("");
  const desk =
    box(0, 0, dw, dh, 70, 'fill="#4a3324"') +
    box(22, 22, dw - 44, dh - 44, 54, 'fill="none" stroke="#7a583d" stroke-width="8"') +
    // The sheet.
    box(70, bottom - tray - 100 - sheet - 20, dw - 140, sheet + 40, 16, 'fill="#b9a47c"') +
    lines +
    // The tray.
    box(70, bottom - tray - 20, dw - 140, tray + 40, 36, 'fill="#33221a"') +
    box(84, bottom - tray - 6, dw - 168, tray + 12, 26, 'fill="none" stroke="#5f432f" stroke-width="6"');
  return {
    "tile.svg": svg(w, h, tile),
    "tile-back.svg": svg(w, h, back),
    "books.svg": svg(bw * 4, bh * 2, books.join("\n")),
    "choices.svg": four("plain", "chosen"),
    "answers.svg": four("right", "wrong"),
    "desk.svg": svg(dw, dh, desk),
  };
}

function svg(width: number, height: number, body: string): string {
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">\n` +
    body +
    `\n</svg>\n`
  );
}

// ---------------------------------------------------------------- by pack

/** Every pack's art, by pack and then by path in its assets folder. */
export function art(): Record<string, Record<string, string>> {
  const cards = { "cards.svg": cardSheet(), "back.svg": cardBack() };
  return {
    goofspiel: cards,
    "crazy-eights": cards,
    chess: { "board.svg": chessBoard() },
    checkers: { "board.svg": checkersBoard() },
    backgammon: {
      "board.svg": backgammonBoard(),
      "bar.svg": backgammonBar(),
      ...Object.fromEntries(CUBE.map((n) => [`cube-${n}.svg`, doublingCube(n)])),
    },
    hex: hexArt(),
    hexbugs: hexbugsArt(),
    "four-in-a-row": fourInARowArt(),
    "four-walls": fourWallsArt(),
    dominoes: dominoesArt(),
    "borrowed-words": borrowedWordsArt(),
    "double-meaning": doubleMeaningArt(),
    "loose-letters": looseLettersArt(),
    "no-way-out": noWayOutArt(),
    fireworks: fireworksArt(),
    ludo: ludoArt(),
    "five-dice": { "felt.svg": diceFelt() },
    "risky-dice": riskyDiceArt(),
  };
}
