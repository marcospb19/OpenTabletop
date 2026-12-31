// Stone table tops: black marble with pale, gold or white veins, and slate riven,
// honed or laid in tiles.

import { type Color, PIXELS, type Square, clamp, drawSquare, mix, noise, painted, plot, smooth } from "./square";

/** Polished black stone, with thin pale veins that wander, cross and fade. */
export function marble(): Square {
  const [bendX, bendY] = [noise(5, 5), noise(5, 5)];
  const [shakeX, shakeY] = [noise(36, 36), noise(36, 36)];
  const cloud = noise(6, 6);
  const speck = noise(256, 256);
  // Each set of veins runs where its noise is halfway: how many pixels wide they are, and how light.
  const veins = [
    { path: noise(3, 5), strong: noise(6, 6), wide: 5, light: 0.7 },
    { path: noise(5, 8), strong: noise(8, 8), wide: 3, light: 0.4 },
    { path: noise(9, 14), strong: noise(9, 9), wide: 2.5, light: 0.22 },
  ].map(({ path, ...vein }) => {
    const bent = (x: number, y: number) =>
      path(x + (bendX(x, y) - 0.5) * 220 + (shakeX(x, y) - 0.5) * 30, y + (bendY(x, y) - 0.5) * 220 + (shakeY(x, y) - 0.5) * 30);
    return { bent, ...vein };
  });
  return painted(
    (x, y) => {
      let light = 0.05 + cloud(x, y) * 0.1 + (speck(x, y) - 0.5) * 0.03;
      for (const { bent, strong, wide, light: most } of veins) {
        const here = bent(x, y);
        // Too far from halfway for a vein to be near.
        if (Math.abs(here - 0.5) > 0.2) continue;
        // By how steep the noise is here, how many pixels away the vein is: else it'd swell where it's flat.
        const [dx, dy] = [bent(x + 1, y) - here, bent(x, y + 1) - here];
        const away = Math.abs(here - 0.5) / Math.max(0.0015, Math.sqrt(dx * dx + dy * dy));
        const strength = smooth(clamp((strong(x, y) - 0.3) * 2));
        light += (clamp(1 - away / (wide * strength + 0.5)) * 0.9 + clamp(1 - away / (wide * 5)) * 0.1) * strength * most;
      }
      return [0.5, clamp(light)];
    },
    [17, 18, 22],
    [186, 178, 164],
  );
}

/** A field bent this way and that by two noises, `reach` pixels at most, then shaken a little. */
function warped(field: (x: number, y: number) => number, reach: number, shake = 0, bumps = 40): (x: number, y: number) => number {
  const [bendX, bendY] = [noise(4, 4), noise(4, 4)];
  const [shakeX, shakeY] = [noise(bumps, bumps), noise(bumps, bumps)];
  return (x, y) =>
    field(x + (bendX(x, y) - 0.5) * reach + (shakeX(x, y) - 0.5) * shake, y + (bendY(x, y) - 0.5) * reach + (shakeY(x, y) - 0.5) * shake);
}

/** How many pixels a place is from where `field` crosses a whole number, on one side or the other, or Infinity if far. */
function across(field: (x: number, y: number) => number, x: number, y: number, near = 0.25): number {
  const here = field(x, y);
  const off = here - Math.round(here);
  if (Math.abs(off) > near) return Infinity;
  const [dx, dy] = [field(x + 1, y) - here, field(x, y + 1) - here];
  const steep = Math.sqrt(dx * dx + dy * dy);
  // Where the field folds over and goes flat, no line: else it'd swell to a blot.
  return steep < 0.0008 ? Infinity : off / steep;
}

/** Lines across the square, `count` times `along` and `down` of them, leaning that way. Their ends meet. */
function slanted(along: number, down: number, count: number): (x: number, y: number) => number {
  return (x, y) => (count * (along * x + down * y)) / PIXELS;
}

/** How much a line `wide` pixels wide, `far` pixels off, shows: a sharp core and a faint glow `glow` pixels wide. */
const line = (far: number, wide: number, glow: number) => clamp(1 - Math.abs(far) / (wide + 0.5)) * 0.85 + clamp(1 - Math.abs(far) / glow) ** 2 * 0.15;

/** From 0 where `strong` is below `from`, rising to 1: so lines come and go. */
const fading = (strong: number, from: number) => smooth(clamp((strong - from) * 2.5));

/** Black stone with thin warm gold veins, in bundles running mostly one way, and a few branching off. */
export function portoro(): Square {
  const cloud = warped(noise(5, 5), 300);
  const speck = noise(300, 300);
  const main = warped(slanted(1, 1, 2), 300, 14);
  const branches = [noise(4, 5), noise(5, 4)].map((path) => warped((x, y) => path(x, y) + 0.5, 240, 18));
  const [strongMain, strongBeside, strongBranch, strongHair] = [noise(5, 5), noise(7, 7), noise(6, 6), noise(8, 8)];
  const hair = warped(slanted(1, 1, 5), 260, 14);
  const golds = new Float32Array(PIXELS * PIXELS);
  const base = new Float32Array(PIXELS * PIXELS);
  for (let y = 0; y < PIXELS; y++) {
    for (let x = 0; x < PIXELS; x++) {
      const at = y * PIXELS + x;
      base[at] = clamp(0.5 + (cloud(x, y) - 0.5) * 0.8 + (speck(x, y) - 0.5) * 0.2);
      let gold = 0;
      const sMain = fading(strongMain(x, y), 0.2);
      if (sMain > 0) {
        // A vein, with thinner ones keeping beside it now and then.
        const far = across(main, x, y);
        const beside = fading(strongBeside(x, y), 0.35);
        gold += line(far, 1.6 * sMain, 9) * sMain + (line(far - 7, 0.5, 3) + line(far + 15, 0.4, 3) * 0.7) * sMain * beside * 0.6;
      }
      for (const branch of branches) {
        const s = fading(strongBranch(x, y), 0.55);
        if (s > 0) gold += line(across(branch, x, y), 0.5, 4) * s * 0.4;
      }
      const sHair = fading(strongHair(x, y), 0.4);
      if (sHair > 0) gold += line(across(hair, x, y), 0.35, 3) * sHair * 0.3;
      golds[at] = clamp(gold);
    }
  }
  const [dark, deep, gold]: [Color, Color, Color] = [[20, 19, 18], [38, 35, 31], [214, 168, 92]];
  return drawSquare(new Float32Array(PIXELS * PIXELS).fill(0.5), (c, at) => mix(mix(dark[c]!, deep[c]!, base[at]!), gold[c]!, golds[at]!));
}

/** Deep black stone with a few long crisp white veins all running roughly one way, hairlines beside them. */
export function marquina(): Square {
  const cloud = warped(noise(4, 4), 300);
  const speck = noise(300, 300);
  const main = warped(slanted(1, 1, 1), 170, 9, 90);
  const [strongMain, strongBeside] = [noise(4, 4), noise(7, 7)];
  const sets = [
    { path: warped(slanted(1, 1, 3), 260, 7, 90), strong: noise(6, 6), wide: 0.7, light: 0.42, from: 0.38 },
    { path: warped(slanted(1, 1, 7), 240, 6, 90), strong: noise(8, 8), wide: 0.3, light: 0.25, from: 0.4 },
    { path: warped(slanted(2, -1, 1), 300, 8, 90), strong: noise(5, 5), wide: 0.5, light: 0.3, from: 0.5 },
  ];
  return painted(
    (x, y) => {
      let light = 0.03 + cloud(x, y) * 0.05 + (speck(x, y) - 0.5) * 0.015;
      const sMain = fading(strongMain(x, y), 0.15);
      if (sMain > 0) {
        const far = across(main, x, y);
        const beside = fading(strongBeside(x, y), 0.3);
        light += (line(far, 1.8 * sMain, 8) + (line(far - 9, 0.5, 3) + line(far + 18, 0.4, 3)) * beside * 0.4) * sMain * 0.75;
      }
      for (const { path, strong, wide, light: most, from } of sets) {
        const strength = fading(strong(x, y), from);
        if (strength > 0) light += line(across(path, x, y), wide * strength, 6) * strength * most;
      }
      return [0.5, clamp(light)];
    },
    [20, 20, 22],
    [236, 234, 228],
  );
}

/** Stone split along its layers: low steps with ragged edges. */
export function slate(): Square {
  const LAYERS = 7;
  const [broad, middling, ragged] = [noise(3, 6), noise(9, 20), noise(40, 80)];
  const tones = Float32Array.from({ length: LAYERS + 2 }, () => Math.random());
  const grain = noise(512, 512);
  const cloud = noise(5, 24);
  return painted(
    (x, y) => {
      const deep = (broad(x, y) * 0.68 + middling(x, y) * 0.24 + ragged(x, y) * 0.08) * LAYERS;
      const layer = Math.floor(deep);
      // Flat for most of a layer, then up to the next.
      const step = smooth(clamp((deep - layer - 0.86) / 0.14));
      const rough = grain(x, y) - 0.5;
      const height = ((layer + step) / LAYERS) * 0.8 + ragged(x, y) * 0.12 + rough * 0.1;
      const tone = mix(tones[layer]!, tones[layer + 1]!, step) - 0.5;
      const edge = step * (1 - step) * 4;
      return [height, clamp(0.45 + tone * 0.16 + (cloud(x, y) - 0.5) * 0.2 + rough * 0.24 - edge * 0.07)];
    },
    [36, 42, 49],
    [112, 122, 132],
  );
}

/** Honed slate, smooth as a blackboard: soft clouds, faint wiped smudges and a fine even grain. */
export function honedSlate(): Square {
  const [broad, middling, small] = [noise(4, 4), noise(10, 10), noise(28, 28)];
  const [bendX, bendY] = [noise(5, 5), noise(5, 5)];
  const smudge = noise(7, 7);
  const grain = noise(512, 512);
  const fine = noise(160, 160);
  const heights = new Float32Array(PIXELS * PIXELS);
  const colors = new Float32Array(PIXELS * PIXELS * 3);
  const [dark, light]: [Color, Color] = [[30, 35, 41], [104, 112, 122]];
  for (let y = 0; y < PIXELS; y++) {
    for (let x = 0; x < PIXELS; x++) {
      const [gx, gy] = [x + (bendX(x, y) - 0.5) * 200, y + (bendY(x, y) - 0.5) * 200];
      const cloud = broad(gx, gy) * 0.55 + middling(gx, gy) * 0.3 + small(gx, gy) * 0.15 - 0.5;
      const rough = grain(x, y) - 0.5;
      // Where chalk was once wiped off: a faint pale haze.
      const wiped = smooth(clamp((smudge(gx, gy) - 0.6) / 0.3));
      const t = clamp(0.4 + cloud * 0.28 + (fine(x, y) - 0.5) * 0.06 + rough * 0.07 + wiped * 0.06);
      const at = y * PIXELS + x;
      heights[at] = 0.5 + rough * 0.03;
      for (let c = 0; c < 3; c++) colors[at * 3 + c] = mix(dark[c]!, light[c]!, t);
    }
  }
  return drawSquare(heights, (c, at) => colors[at * 3 + c]!);
}

/** Large riven slate tiles in a running bond, each its own shade, with thin dark joints. */
export function slateTiles(): Square {
  const ROWS = 4;
  const high = PIXELS / ROWS;
  const long = PIXELS / 2;
  const tiles = Float32Array.from({ length: ROWS * 2 * 4 }, () => Math.random());
  const [broad, middling, ragged] = [noise(6, 12), noise(18, 40), noise(60, 120)];
  const grain = noise(512, 512);
  const [cloud, wisp] = [noise(8, 8), noise(12, 60)];
  // Some tiles a little bluer, some a little greener.
  const hues = new Float32Array(PIXELS * PIXELS);
  const { heights, lights } = plot((x, y) => {
    const row = Math.floor(y / high);
    const along = (x + (row % 2) * (long / 2)) % PIXELS;
    const col = Math.floor(along / long);
    const t = (row * 2 + col) * 4;
    const [tone, ox, oy, hue] = [tiles[t]!, tiles[t + 1]! * PIXELS, tiles[t + 2]! * PIXELS, tiles[t + 3]! - 0.5];
    const [gx, gy] = [x + ox, y + oy];
    // A gentle riven face: shallow layers, far lower than today's.
    const deep = (broad(gx, gy) * 0.7 + middling(gx, gy) * 0.22 + ragged(gx, gy) * 0.08) * 4;
    const layer = Math.floor(deep);
    const step = smooth(clamp((deep - layer - 0.88) / 0.12));
    const rough = grain(x, y) - 0.5;
    const edge = Math.min(y % high, high - (y % high), along % long, long - (along % long));
    const joint = clamp(1 - (edge - 1.2) / 1.6);
    const bevel = clamp(1 - edge / 5);
    const height = ((layer + step) / 4) * 0.4 + rough * 0.05 - bevel * 0.15 - joint * 0.4;
    const shade = (tone - 0.5) * 0.24 + (cloud(gx, gy) - 0.5) * 0.16 + (wisp(gx, gy) - 0.5) * 0.08 + (layer % 2) * 0.03;
    const light = 0.44 + shade + rough * 0.1 - step * (1 - step) * 0.14;
    hues[y * PIXELS + x] = hue;
    return [height, clamp(light) * (1 - joint * 0.7)];
  });
  const [dark, light]: [Color, Color] = [[30, 35, 42], [108, 117, 128]];
  return drawSquare(heights, (c, at) => mix(dark[c]!, light[c]!, lights[at]!) * (1 + hues[at]! * [-0.05, 0.03, 0.03][c]!));
}
