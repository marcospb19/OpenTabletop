import type { End, TunnelCard } from "./cards.ts";
import { CARDS, SHEET_COLS } from "./game.ts";

type Spot = readonly [x: number, y: number];

/** Half a card, a square, at 100 to the centimetre. */
const HALF = 400;
const [W, H] = [HALF * 2, HALF];
/** From the middle of a tunnel to its wall. */
const BORE = 70;
/** The same for the hollow a guard sits in. */
const HOLLOW = 146;
/** And of the den everything starts from, across and up. */
const DEN: Spot = [250, 158];

const INK = "#2c2030";
const PAPER = "#f1e6cd";
const CLAY = "#b8674a";
const LIGHT = "#f2b32c";

const LEFT: Spot = [HALF / 2, HALF / 2];
const RIGHT: Spot = [HALF * 1.5, HALF / 2];
const CENTRE: Spot = [HALF, HALF / 2];
/** Where a tunnel leaves the card, well past its edge, and the middle of the square it's in. */
const MOUTHS: Record<End, readonly [Spot, Spot]> = {
  topLeft: [[LEFT[0], -80], LEFT],
  topRight: [[RIGHT[0], -80], RIGHT],
  right: [[W + 80, H / 2], RIGHT],
  bottomRight: [[RIGHT[0], H + 80], RIGHT],
  bottomLeft: [[LEFT[0], H + 80], LEFT],
  left: [[-80, H / 2], LEFT],
  guard: [LEFT, LEFT],
  den: [CENTRE, CENTRE],
};

const n1 = (n: number) => String(+n.toFixed(1));
const mix = (a: Spot, b: Spot, t: number): Spot => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const apart = (a: Spot, b: Spot) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Numbers from 0 to 1, the same ones for the same seed. */
function dice(seed: number): () => number {
  let n = seed * 7919 + 17;
  for (let i = 0; i < 5; i++) n = (n * 48271) % 2147483647;
  return () => (n = (n * 48271) % 2147483647) / 2147483647;
}

/** The middle of a tunnel from one of its ends to another, its corner cut across in a curve. */
function middle(a: End, b: End): Spot[] {
  const all = [MOUTHS[a][0], MOUTHS[a][1], MOUTHS[b][1], MOUTHS[b][0]];
  const spots = all.filter((s, i) => i === 0 || apart(s, all[i - 1]!) > 0);
  return spots.flatMap((s, i) => {
    const [before, after] = [spots[i - 1], spots[i + 1]];
    if (!before || !after) return [s];
    const [p, q] = [mix(s, before, 110 / apart(s, before)), mix(s, after, 110 / apart(s, after))];
    return [0, 0.2, 0.4, 0.6, 0.8, 1].map((t) => mix(mix(p, s, t), mix(s, q, t), t));
  });
}

function fromLine(p: Spot, a: Spot, b: Spot): number {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

/** How a knife wanders: slow waves, their size about 1. */
function wander(seed: number): (p: Spot) => number {
  const next = dice(seed);
  const waves = [90, 60, 38, 24].map((long) => {
    const angle = next() * Math.PI * 2;
    return [Math.cos(angle) / long, Math.sin(angle) / long, next() * 7] as const;
  });
  return ([x, y]) => waves.reduce((sum, [kx, ky, at]) => sum + Math.sin((x * kx + y * ky) * 2 * 1.6 + at), 0) / 2;
}

/** The outlines of where `inside` is below 0, as cut with a few straight strokes of a knife. */
function outlines(inside: (p: Spot) => number): Spot[][] {
  const step = 10;
  const [x0, y0, cols, rows] = [-40, -40, (W + 80) / step, (H + 80) / step];
  const at = (c: number, r: number): Spot => [x0 + c * step, y0 + r * step];
  const rim = (c: number, r: number) => c <= 0 || r <= 0 || c >= cols || r >= rows;
  const height = Array.from({ length: rows + 1 }, (_, r) => Array.from({ length: cols + 1 }, (_, c) => (rim(c, r) ? 1 : inside(at(c, r)))));
  // Each square of the grid the outline crosses gives a piece of it, inside on its left.
  const pieces = new Map<string, { to: string; spot: Spot }>();
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const corners = [[c, r], [c + 1, r], [c + 1, r + 1], [c, r + 1]] as const;
      const crossings = corners.flatMap((a, i) => {
        const b = corners[(i + 1) % 4]!;
        const [ha, hb] = [height[a[1]]![a[0]]!, height[b[1]]![b[0]]!];
        if (ha < 0 === hb < 0) return [];
        const name = [a, b].map((q) => q.join()).sort().join("|");
        return [{ out: ha < 0, name, spot: mix(at(...a), at(...b), ha / (ha - hb)) }];
      });
      const outs = crossings.filter((x) => x.out);
      const ins = crossings.filter((x) => !x.out);
      outs.forEach((x, i) => pieces.set(x.name, { to: ins[i]!.name, spot: x.spot }));
    }
  }
  const loops: Spot[][] = [];
  while (pieces.size) {
    const loop: Spot[] = [];
    let name = pieces.keys().next().value!;
    for (let piece = pieces.get(name); piece; piece = pieces.get(name)) {
      loop.push(piece.spot);
      pieces.delete(name);
      name = piece.to;
    }
    loops.push(loop);
  }
  // Chips too small for a block to hold are gone.
  const size = (loop: Spot[]) => Math.abs(loop.reduce((sum, [x, y], i) => sum + x * loop.at(i - 1)![1] - y * loop.at(i - 1)![0], 0)) / 2;
  return loops.filter((loop) => size(loop) > 900).map((loop) => cut(loop, 2.6));
}

/** A line with fewer corners, none of it farther than `off` from where it was. */
function cut(line: readonly Spot[], off: number): Spot[] {
  if (line.length < 3) return [...line];
  const [a, b] = [line[0]!, line.at(-1)!];
  let far = 0;
  let most = 0;
  line.forEach((p, i) => {
    const d = fromLine(p, a, b);
    if (d > most) [far, most] = [i, d];
  });
  return most <= off ? [a, b] : [...cut(line.slice(0, far + 1), off).slice(0, -1), ...cut(line.slice(far), off)];
}

const shape = (loop: readonly Spot[]) => `M${loop.map(([x, y]) => `${Math.round(x)},${Math.round(y)}`).join("L")}Z`;

/** One push of a gouge: thin where it goes in, wider where it comes out. */
function gouge([x, y]: Spot, angle: number, long: number, wide: number, bend: number): string {
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  const p = (along: number, across: number) => `${n1(x + c * along - s * across)},${n1(y + s * along + c * across)}`;
  const l = long / 2;
  return `M${p(-l, bend)}Q${p(l * 0.3, -wide - bend)} ${p(l, bend - wide * 0.3)}L${p(l * 0.94, bend + wide * 0.5)}Q${p(l * 0.2, wide - bend)} ${p(-l, bend)}Z`;
}

// Things lost in the ground, about 100 long or 70 high, the middle at 0,0.
const BONE =
  "M-34,-7L-41,-19L-53,-17L-56,-6L-50,1L-57,9L-51,19L-40,18L-34,8L33,6L41,18L52,16L55,6L49,-1L56,-10L50,-20L39,-18L33,-8Z";
/** What's left of it. */
const FISH =
  "M-56,-1L-44,-15L-29,-14L-24,-4L-13,-4L-17,-17L-10,-19L-4,-4L6,-3L4,-15L11,-16L15,-3L24,-2L23,-11L29,-12L33,-2L42,-1L56,-15L51,1L57,15L42,6L33,4L29,13L23,12L24,4L15,4L11,16L4,15L6,4L-4,4L-10,18L-17,16L-13,4L-24,4L-30,13L-45,12Z M-45,-6L-40,-2L-36,-7L-41,-10Z";
const KEY =
  "M-54,-3L-46,-17L-30,-19L-18,-9L-15,-4L50,-5L51,3L46,4L46,17L38,17L37,5L29,5L29,14L21,14L20,5L-15,6L-20,14L-34,20L-49,13Z M-43,0L-36,9L-27,5L-26,-5L-35,-9Z";
const BOOT =
  "M-31,-30L2,-31L4,-24L2,-15L5,-9L13,-5L25,-3L34,2L38,9L37,14L-32,15L-33,5L-30,-7L-32,-20Z M-33,19L38,18L38,24L31,27L-2,27L-6,24L-11,24L-13,31L-33,31Z M-27,-25L-27,-21L-2,-22L-2,-26Z M-8,-16L-8,-13L1,-11L1,-14Z M-7,-8L-8,-5L3,-2L4,-5Z M22,-1L18,4L18,12L22,12L22,5L26,0Z";
const ACORN =
  "M-27,-3L-26,-12L-18,-20L-5,-24L-4,-33L3,-34L5,-24L18,-20L26,-12L28,-3L21,0L-20,1Z M-21,5L22,4L21,14L14,24L5,30L0,36L-5,30L-14,24L-20,14Z M-16,-8L-12,-13L-9,-10L-13,-5Z M-2,-13L3,-13L3,-9L-2,-8Z M10,-10L14,-13L18,-8L14,-5Z M-13,10L-10,17L-5,23L-3,21L-8,15L-10,9Z";
/** On the cards by turns: some turn up more than others. */
const BURIED = [BONE, FISH, BOOT, BONE, FISH, KEY, ACORN] as const;

/** A guard's lantern, never set down quite straight. */
function lantern(tilt: number): string {
  const [x, y] = LEFT;
  const part = (path: string, color: string) => `<path d="${path}" fill="${color}" fill-rule="evenodd"/>`;
  return (
    `<g transform="translate(${x} ${y + 6}) rotate(${n1(tilt)})">` +
    // Its ring, its cap and foot, and the bars, all of one piece.
    part(
      "M-25,-55L-27,-75L-16,-91L3,-95L20,-88L28,-73L25,-54L16,-55L18,-71L11,-81L1,-84L-11,-80L-18,-70L-16,-55Z" +
        "M-46,-36L-29,-58L30,-59L45,-37L46,-29L37,-28L39,40L49,43L50,61L-49,62L-51,44L-40,41L-37,-27L-47,-28Z",
      INK,
    ) +
    part("M-27,-27L-6,-28L-5,39L-29,40Z M5,-28L27,-27L29,39L6,40Z", PAPER) +
    part("M-1,-21L13,3L17,20L9,33L-9,34L-17,21L-14,6Z", CLAY) +
    part("M0,4L7,18L4,28L-6,28L-8,17Z", LIGHT) +
    part("M-33,-40L-22,-51L-8,-51L-20,-41Z M-40,50L-12,49L-14,54L-39,55Z", PAPER) +
    `</g>`
  );
}

/** The one they're all after, about 270 by 250, the middle at 0,0: a raccoon with a stolen spoon. */
function raccoon(): string {
  const part = (path: string, color: string) => `<path d="${path}" fill="${color}" fill-rule="evenodd"/>`;
  /** The same on the other side, a little off, as a hand would have it. */
  const both = (path: string, color: string) => part(path, color) + `<g transform="translate(1 -1) scale(-1 1) rotate(1)">${part(path, color)}</g>`;

  // The tail, out from behind and up, in rings.
  const curve = ([a, b, c, d]: readonly [Spot, Spot, Spot, Spot], t: number) => {
    const [p, q, r] = [mix(a, b, t), mix(b, c, t), mix(c, d, t)];
    return mix(mix(p, q, t), mix(q, r, t), t);
  };
  const spine = [[-52, 112], [-150, 132], [-186, 56], [-138, -22]] as const;
  const thick = [15, 23, 27, 29, 30, 30, 28, 24, 17, 3];
  const rungs = thick.map((half, i): [Spot, Spot] => {
    const [at, on] = [curve(spine, i / 9), curve(spine, i / 9 + 0.01)];
    const far = apart(at, on);
    const [nx, ny] = [(-(on[1] - at[1]) / far) * half, ((on[0] - at[0]) / far) * half];
    const jag = i % 2 ? 1.1 : 0.92;
    return [[at[0] + nx * jag, at[1] + ny * jag], [at[0] - nx, at[1] - ny]];
  });
  const rings = (from: number, to: number, color: string) => part(shape([...rungs.slice(from, to + 1).map((r) => r[0]), ...rungs.slice(from, to + 1).map((r) => r[1]).reverse()]), color);
  const tail = rings(0, 9, INK) + [1, 3, 5, 7].map((i) => rings(i, i + 1, CLAY)).join("");

  const fur = [[-14, -66, 1.5], [0, -70, 1.57], [15, -66, 1.65], [-7, -52, 1.55], [9, -52, 1.6]] as const;
  const coat = [[-62, 66, 1.9], [-70, 92, 1.75], [-50, 48, 2.1], [-54, 102, 1.7], [64, 104, 1.4], [50, 112, 1.5]] as const;
  return (
    `<g transform="translate(${CENTRE[0] + 8} ${CENTRE[1] + 10})">` +
    tail +
    // The spoon, behind the paw that has it.
    `<g transform="translate(16 -8) rotate(4)">` +
    part("M97,158L105,158L108,-22L119,-34L122,-56L115,-78L102,-85L89,-77L83,-54L88,-33L99,-22Z", INK) +
    part("M103,-75L111,-68L114,-53L110,-41L108,-58Z", PAPER) +
    `</g>` +
    // Shoulders and arms.
    part("M-56,8L-78,44L-92,96L-98,160L94,160L90,94L120,86L131,67L127,44L113,33L94,38L78,46L58,10Z", INK) +
    part("M-26,54L0,48L27,55L36,88L30,122L-1,126L-32,121L-36,86Z", CLAY) +
    part([[-14, 74, 1.4], [2, 70, 1.6], [17, 76, 1.75], [-20, 98, 1.45], [-4, 96, 1.55], [12, 100, 1.65]].map(([x, y, a]) => gouge([x!, y!], a!, 20, 3.4, 0)).join(""), INK) +
    part(coat.map(([x, y, a]) => gouge([x, y], a, 22, 3.6, 0)).join(""), CLAY) +
    part("M99,47L126,49L126,53L99,51Z M98,59L128,61L127,65L98,63Z M98,71L122,73L119,77L98,75Z", PAPER) +
    // The head, with its mask left standing.
    part("M-26,-84L-40,-92L-58,-112L-74,-115L-81,-99L-77,-73L-86,-48L-101,-20L-82,-15L-90,3L-66,6L-46,25L-19,40L2,44L23,39L48,24L67,5L91,1L83,-16L102,-23L87,-50L78,-74L81,-100L73,-116L57,-112L41,-93L26,-85L0,-88Z", INK) +
    both("M-71,-103L-59,-98L-45,-83L-62,-70L-68,-82Z", CLAY) +
    both("M-9,-37L-15,-52L-33,-62L-56,-59L-74,-46L-83,-27L-66,-39L-49,-46L-33,-45L-19,-34Z", PAPER) +
    both("M-90,-22L-72,-20L-57,-2L-80,-1L-74,-13Z", PAPER) +
    part("M-7,-32L8,-33L14,-10L33,-1L53,4L38,19L19,32L1,36L-18,32L-39,18L-54,5L-33,-1L-13,-10Z", PAPER) +
    both("M-50,-21L-40,-30L-27,-27L-22,-17L-35,-12Z", PAPER) +
    both("M-40,-27L-31,-26L-28,-18L-35,-14L-41,-19Z", INK) +
    part("M-13,-5L0,-10L14,-6L11,5L1,12L-10,6Z M-1,11L3,11L4,19L15,22L27,15L25,21L15,28L2,24L-12,27L-22,22L-12,22L-1,19Z", INK) +
    part("M-6,-4L2,-6L1,-3L-5,-1Z", PAPER) +
    part(fur.map(([x, y, a]) => gouge([x, y], a, 17, 3, 0)).join(""), CLAY) +
    `</g>`
  );
}

/** The light a lantern throws: long and short points, longest down the tunnel, to the right. */
function light(next: () => number): Spot[] {
  const points = 19;
  return Array.from({ length: points }, (_, i) => i).flatMap((i) => {
    const angle = ((i + (next() - 0.5) * 0.45) / points) * Math.PI * 2;
    const ahead = Math.max(0, Math.cos(angle)) ** 6;
    const out = 112 + next() * 22 + ahead * (60 + next() * 50);
    const at = (r: number, turn: number): Spot => [LEFT[0] + Math.cos(angle + turn) * r, LEFT[1] + Math.sin(angle + turn) * r];
    return [at(out, 0), at(88 + next() * 14 + ahead * 14, Math.PI / points)];
  });
}

/** A raccoon's print, 44 long, going to the right: a little hand. */
const PAW =
  "M-20,-6L-8,-13L3,-9L6,-1L4,8L-6,13L-19,7L-24,0Z M-3,-15L8,-23L13,-20L4,-11Z M6,-10L20,-15L23,-11L9,-5Z M9,-3L26,-3L26,2L9,3Z M7,6L21,11L19,15L5,11Z M-1,13L9,21L5,24L-6,16Z";

/** A few prints of someone who came this way, left and right by turns, in the middle of it. */
function prints(way: readonly Spot[], next: () => number): string {
  const long = way.slice(1).reduce((sum, b, i) => sum + apart(way[i]!, b), 0);
  return [-54, 0, 54]
    .map((step, i) => {
      let left = long / 2 + step;
      const n = way.slice(1).findIndex((b, i) => (left -= apart(way[i]!, b)) <= 0);
      const [a, b] = [way[n]!, way[n + 1]!];
      const [x, y] = mix(b, a, -left / apart(a, b));
      const angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
      const aside = (i % 2 ? 1 : -1) * 16;
      const turn = (angle * 180) / Math.PI + (next() - 0.5) * 16;
      return `<path d="${PAW}" transform="translate(${n1(x - Math.sin(angle) * aside)} ${n1(y + Math.cos(angle) * aside)}) rotate(${n1(turn)}) scale(0.8)" fill="${INK}"/>`;
    })
    .join("");
}

function face({ tunnels }: TunnelCard, seed: number): string {
  const next = dice(seed);
  const guarded = tunnels.some((ends) => ends.includes("guard"));
  const start = tunnels.some((ends) => ends.includes("den"));
  const lines = tunnels.flatMap((ends) => ends.flatMap((a, i) => ends.slice(i + 1).map((b) => middle(a, b))));
  const wobble = wander(seed);
  /** How far outside the tunnels a spot is; less than 0 in one. */
  const outside = (p: Spot) => {
    // At the card's edge every tunnel is as wide as the next card's.
    const edge = Math.min(p[0], p[1], W - p[0], H - p[1]);
    const rough = wobble(p) * 7 * Math.max(0, Math.min(1, edge / 60));
    const near = Math.min(...lines.map((line) => Math.min(...line.slice(1).map((b, i) => fromLine(p, line[i]!, b)))));
    // The den: wider than it's high.
    const den = start ? (Math.hypot((p[0] - CENTRE[0]) / DEN[0], (p[1] - CENTRE[1]) / DEN[1]) - 1) * DEN[1] : Infinity;
    return Math.min(near - BORE, den, guarded ? apart(p, LEFT) - HOLLOW : Infinity) + rough;
  };
  const slope = (p: Spot): Spot => {
    const [x, y] = [outside([p[0] + 3, p[1]]) - outside([p[0] - 3, p[1]]), outside([p[0], p[1] + 3]) - outside([p[0], p[1] - 3])];
    const far = Math.hypot(x, y) || 1;
    return [x / far, y / far];
  };

  // Something lost, where there's room for it.
  let lost: { at: Spot; path: string } | null = null;
  for (let i = 0; i < 80 && !lost; i++) {
    const at: Spot = [70 + next() * (W - 140), 46 + next() * (H - 92)];
    const turn = Math.round(next() * 40 - 20);
    const c = Math.cos((turn * Math.PI) / 180);
    const s = Math.sin((turn * Math.PI) / 180);
    if (![-55, -28, 0, 28, 55].every((d) => outside([at[0] + d * c, at[1] + d * s]) > 32)) continue;
    // What stands up needs room above and below, too.
    if (![-36, 36].every((d) => outside([at[0] - d * s, at[1] + d * c]) > 10)) continue;
    const path = BURIED[seed % BURIED.length]!;
    lost = { at, path: `<path d="${path}" transform="translate(${n1(at[0])} ${n1(at[1])}) rotate(${turn})" fill="${PAPER}" fill-rule="evenodd"/>` };
  }

  // The gouge goes round the tunnels in rows, less and less of it farther out.
  const marks: Spot[][] = [];
  const cuts: string[] = [];
  for (let i = 0; i < 3500; i++) {
    const from: Spot = [next() * W, next() * H];
    const row = Math.max(0, Math.round((outside(from) - 24) / 21));
    const [gx, gy] = slope(from);
    const by = outside(from) - (24 + row * 21);
    if (Math.abs(by) > 12) continue;
    const at: Spot = [from[0] - gx * by, from[1] - gy * by];
    const long = (62 - row * 5) * (0.55 + next() * 0.7);
    if (long < 9 || at[0] < 8 || at[1] < 8 || at[0] > W - 8 || at[1] > H - 8) continue;
    if (lost && ((at[0] - lost.at[0]) / 86) ** 2 + ((at[1] - lost.at[1]) / 48) ** 2 < 1) continue;
    const angle = Math.atan2(gx, -gy) + (next() - 0.5) * 0.16;
    const along = [-0.5, -0.25, 0, 0.25, 0.5].map((t): Spot => [at[0] + Math.cos(angle) * long * t, at[1] + Math.sin(angle) * long * t]);
    if (marks.some((mark) => mark.some((m) => along.some((p) => apart(m, p) < 14)))) continue;
    marks.push(along);
    cuts.push(gouge(at, angle, long, Math.max(2.4, 7.5 - row * 0.8) * (0.75 + next() * 0.5), (next() - 0.5) * 3));
  }

  const walls = outlines(outside).map(shape).join("");
  // Specks: where the ink didn't take, and where it went by mistake.
  const speck = ([x, y]: Spot, r: number) => `M${n1(x - r)},${n1(y)}l${n1(r)},${n1(-r * 0.8)}l${n1(r * 0.9)},${n1(r)}l${n1(-r)},${n1(r * 0.7)}Z`;
  const bare: string[] = [];
  const spilt: string[] = [];
  for (let i = 0; i < 90; i++) {
    const p: Spot = [next() * W, next() * H];
    const d = outside(p);
    if (d > 8) bare.push(speck(p, 0.8 + next() * 1.6));
    else if (d < -10 && !(guarded && apart(p, LEFT) < HOLLOW + 90) && !start) spilt.push(speck(p, 0.8 + next() * 2));
  }
  return (
    `<rect width="${W}" height="${H}" rx="20" fill="${INK}"/>` +
    `<path d="${cuts.join("")}" fill="${CLAY}"/><path d="${bare.join("")}" fill="${PAPER}"/>` +
    (lost?.path ?? "") +
    `<path d="${walls}" fill="${PAPER}" fill-rule="evenodd"/><path d="${spilt.join("")}" fill="${INK}"/>` +
    (guarded ? `<path d="${shape(light(next))}" fill="${LIGHT}"/>` + lantern(next() * 9 - 4.5) : start ? raccoon() : seed % 5 === 0 ? prints(lines[Math.floor(next() * lines.length)]!, next) : "")
  );
}

const drawing = (w: number, h: number, body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">\n${body}\n</svg>\n`;

/** Every card on one sheet. */
export function tunnelSheet(cards: readonly TunnelCard[], cols: number): string {
  const cells = cards.map((card, i) => `<g transform="translate(${(i % cols) * W} ${Math.floor(i / cols) * H})"><g clip-path="url(#card)">${face(card, i + 1)}</g></g>`);
  return drawing(W * cols, H * Math.ceil(cards.length / cols), `<defs><clipPath id="card"><rect width="${W}" height="${H}" rx="20"/></clipPath></defs>\n${cells.join("\n")}`);
}

/** Their backs: earth nobody has dug in, but for one print. */
function back(): string {
  const next = dice(99);
  const strokes: string[] = [];
  const marks: Spot[] = [];
  for (let i = 0; i < 1500; i++) {
    const at: Spot = [30 + next() * (W - 60), 24 + next() * (H - 48)];
    const [dx, dy] = [at[0] - CENTRE[0], at[1] - CENTRE[1]];
    // Round and round the print.
    if (Math.hypot(dx, dy) < 118 || marks.some((m) => apart(m, at) < 34)) continue;
    marks.push(at);
    strokes.push(gouge(at, Math.atan2(dx, -dy) + (next() - 0.5) * 0.2, 26 + next() * 16, 4 + next() * 2, 0));
  }
  return drawing(
    W,
    H,
    `<rect width="${W}" height="${H}" rx="20" fill="${INK}"/><path d="${strokes.join("")}" fill="${CLAY}"/>` +
      `<path d="${PAW}" transform="translate(${CENTRE[0] - 4} ${CENTRE[1]}) rotate(-90) scale(3.4)" fill="${PAPER}"/>`,
  );
}

export const noWayOutArt = (): Record<string, string> => ({
  "cards.svg": tunnelSheet(Object.values(CARDS), SHEET_COLS),
  "back.svg": back(),
});
