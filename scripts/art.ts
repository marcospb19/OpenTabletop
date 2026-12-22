// The packs' own art, drawn here so that it's ours to give away: card faces
// and backs, and boards. `npm run art` writes it into each pack's assets
// folder; games/assets.test.ts fails while it is out of date. Chess's pieces
// are models built with zizi3d from games/chess/art/ (`npm run pieces`).
//
// Images are SVG, in tenths of a millimetre for cards and millimetres for
// boards; a board's image is its top face, with the top of the image toward
// -Z (the far side from the seat at side 0).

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

/** The box art: a little hive, seen from above. */
export function hexbugsCover(): string {
  const r = 30;
  const w = r * Math.sqrt(3);
  const tiles: [q: number, row: number, kind: BugKind, color: "white" | "black"][] = [
    [0, 0, "queen", "white"],
    [1, 0, "spider", "black"],
    [-1, 0, "ant", "white"],
    [0.5, -1, "grasshopper", "black"],
    [-0.5, -1, "beetle", "white"],
    [0.5, 1, "ant", "black"],
    [1.5, 1, "queen", "black"],
  ];
  const parts = tiles.map(([q, row, kind, color]) => {
    const x = 150 + (q - 0.25) * w;
    const y = 78 + row * r * 1.5;
    const [face, ink] = color === "white" ? [IVORY, EBONY] : [EBONY, IVORY];
    const s = (r * 0.95) / 100;
    return (
      `<polygon points="${hexPoints(x + 2, y + 6, r * 0.95)}" fill="#000" fill-opacity="0.35"/>` +
      `<polygon points="${hexPoints(x, y + 3, r * 0.95)}" fill="${color === "white" ? "#b9ad93" : "#151412"}"/>` +
      `<polygon points="${hexPoints(x, y, r * 0.95)}" fill="${face}"/>` +
      `<g transform="translate(${x - 100 * s} ${y - 100 * s}) scale(${s})">${bug(kind, ink).replace('id="bee"', `id="bee-${color}"`).replace("url(#bee)", `url(#bee-${color})`)}</g>`
    );
  });
  return svg(300, 160, parts.join("\n"));
}

export const hexbugsArt = (): Record<string, string> => {
  const out: Record<string, string> = { "cover.svg": hexbugsCover() };
  for (const color of ["white", "black"] as const) {
    for (const kind of Object.keys(BUG_COLOR) as BugKind[]) out[`${color}-${kind}.svg`] = bugTile(kind, color);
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

/** The box art: the frame upright, with red's winning diagonal lit. */
export function fourInARowCover(): string {
  const cell = 19;
  const w = 7 * cell + 16;
  const h = 6 * cell + 16;
  const x0 = (300 - w) / 2;
  const y0 = 160 - h - 10;
  // By column, bottom up.
  const cols = ["ry", "yr", "yrr", "ryyr", "y", "", ""];
  const win = new Set(["0,0", "1,1", "2,2", "3,3"]);
  const parts = [
    `<rect x="${x0 - 14}" y="${y0 + h - 4}" width="${w + 28}" height="10" rx="3" fill="#163a80"/>`,
    `<rect x="${x0}" y="${y0}" width="${w}" height="${h}" rx="8" fill="${FRAME_BLUE}"/>`,
  ];
  for (let col = 0; col < 7; col++) {
    for (let row = 0; row < 6; row++) {
      const cx = x0 + 8 + col * cell + cell / 2;
      const cy = y0 + h - 8 - row * cell - cell / 2;
      const c = cols[col]![row];
      const fill = c === "r" ? DISC.red[0] : c === "y" ? DISC.yellow[0] : "#10264f";
      parts.push(`<circle cx="${cx}" cy="${cy}" r="7.5" fill="${fill}"/>`);
      if (c) parts.push(`<circle cx="${cx}" cy="${cy}" r="4.8" fill="none" stroke="#000" stroke-opacity="0.18" stroke-width="1.5"/>`);
      if (win.has(`${col},${row}`)) parts.push(`<circle cx="${cx}" cy="${cy}" r="5.6" fill="none" stroke="#fff" stroke-width="1.8"/>`);
    }
  }
  // A yellow disc about to drop.
  const dx = x0 + 8 + 4 * cell + cell / 2;
  parts.push(`<circle cx="${dx}" cy="${y0 - 11}" r="7.5" fill="${DISC.yellow[0]}"/>`);
  return svg(300, 160, parts.join("\n"));
}

export const fourInARowArt = (): Record<string, string> => ({
  "cover.svg": fourInARowCover(),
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

/** The box art: a corner of the board from above, with land walled off. */
export function fourWallsCover(): string {
  const u = 34;
  const x0 = 150 - 3.5 * u;
  const y0 = 80 - 2 * u;
  const parts = [`<rect x="${x0 - 6}" y="${y0 - 6}" width="${7 * u + 12}" height="${4 * u + 12}" rx="6" fill="#5a4434"/>`];
  const land: Record<string, Waller> = { "0,0": "red", "1,0": "red", "0,1": "red", "1,1": "red", "5,2": "blue", "6,2": "blue", "5,3": "blue", "6,3": "blue" };
  for (let col = 0; col < 7; col++) {
    for (let row = 0; row < 4; row++) {
      const box = `x="${x0 + col * u + 3}" y="${y0 + row * u + 3}" width="${u - 6}" height="${u - 6}" rx="3"`;
      parts.push(`<rect ${box} fill="#eadfc8"/>`);
      const owner = land[`${col},${row}`];
      if (owner) parts.push(`<rect ${box} fill="${WALLERS[owner][0]}" fill-opacity="0.3"/>`);
    }
  }
  /** From a corner of the squares, one square across or down. */
  const wall = (col: number, row: number, across: boolean, c: Waller) => {
    const [w, h] = across ? [u - 2, 6] : [6, u - 2];
    const x = x0 + col * u + (across ? 1 : -3);
    const y = y0 + row * u + (across ? -3 : 1);
    parts.push(
      `<rect x="${x + 1.5}" y="${y + 3}" width="${w}" height="${h}" rx="1.5" fill="#000" fill-opacity="0.35"/>`,
      `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="1.5" fill="${WALLERS[c][0]}" stroke="${WALLERS[c][1]}"/>`,
    );
  };
  wall(2, 0, false, "red");
  wall(2, 1, false, "yellow");
  wall(0, 2, true, "red");
  wall(1, 2, true, "blue");
  wall(5, 2, true, "blue");
  wall(6, 2, true, "red");
  wall(5, 2, false, "blue");
  wall(5, 3, false, "yellow");
  wall(3, 2, true, "yellow");
  wall(4, 1, false, "red");
  const piece = (col: number, row: number, c: Waller, kind: "square" | "round") => {
    const [x, y] = [x0 + (col + 0.5) * u, y0 + (row + 0.5) * u];
    const [face, edge] = WALLERS[c];
    parts.push(
      kind === "square"
        ? `<rect x="${x - 10}" y="${y - 10}" width="20" height="20" rx="2" fill="${face}" stroke="${edge}" stroke-width="2"/>`
        : `<circle cx="${x}" cy="${y}" r="10.5" fill="${face}" stroke="${edge}" stroke-width="2"/>`,
    );
  };
  piece(1, 0, "red", "square");
  piece(0, 1, "red", "round");
  piece(5, 3, "blue", "square");
  piece(6, 2, "blue", "round");
  piece(3, 1, "yellow", "round");
  piece(3, 3, "yellow", "square");
  return svg(300, 160, parts.join("\n"));
}

export const fourWallsArt = (): Record<string, string> => {
  const out: Record<string, string> = { "cover.svg": fourWallsCover(), "board.svg": fourWallsBoard() };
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

/** A short line of play: a double crosswise, the rest end to end. */
export function dominoesCover(): string {
  const u = 22; // a tile's short side
  const parts: string[] = [];
  // [x, y] of the middle, whether it lies along the line, and its pips (left or top first).
  const line: [number, number, boolean, number, number][] = [
    [45, 86, true, 2, 5],
    [92, 86, true, 5, 6],
    [127, 86, false, 6, 6],
    [162, 86, true, 6, 3],
    [209, 86, true, 3, 4],
    // Round the corner, its four against the four.
    [245, 74, false, 1, 4],
  ];
  for (const [x, y, along, a, b] of line) {
    const [w, h] = along ? [2 * u, u] : [u, 2 * u];
    const s = u / 300;
    // The face is drawn upright; along the line, turned to read left to right.
    const turn = along ? ` rotate(-90 ${x} ${y})` : "";
    parts.push(
      `<rect x="${x - w / 2 + 2}" y="${y - h / 2 + 5}" width="${w}" height="${h}" rx="3" fill="#000" fill-opacity="0.3"/>`,
      `<rect x="${x - w / 2}" y="${y - h / 2 + 3}" width="${w}" height="${h}" rx="3" fill="#cfc6b1"/>`,
      `<g transform="${turn.trim()} translate(${x - u / 2} ${y - u})"><g transform="scale(${s})">${tileFace(a, b)}</g></g>`,
    );
  }
  // One more, about to be played.
  parts.push(
    `<g transform="rotate(-18 262 128)"><rect x="252" y="110" width="${u}" height="${2 * u}" rx="3" fill="#000" fill-opacity="0.3"/>` +
      `<g transform="translate(250 106) scale(${u / 300})">${tileFace(1, 2)}</g></g>`,
  );
  return svg(300, 160, parts.join("\n"));
}

export const dominoesArt = (): Record<string, string> => ({
  "cover.svg": dominoesCover(),
  "tiles.svg": dominoSheet(),
  "back.svg": dominoBack(),
});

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
    backgammon: { "board.svg": backgammonBoard() },
    hexbugs: hexbugsArt(),
    "four-in-a-row": fourInARowArt(),
    "four-walls": fourWallsArt(),
    dominoes: dominoesArt(),
  };
}
