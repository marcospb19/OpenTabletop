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
  };
}
