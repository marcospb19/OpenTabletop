// Cloth table tops besides felt (see `cloth`): linen woven plain, fine or in
// herringbone, and velvet brushed, even or crushed.

import { PIXELS, type Square, clamp, noise, painted, smooth, tinted } from "./square";

/** Threads over and under one another, no two quite as thick or as light. */
export function linen(): Square {
  const THREADS = 128;
  const thick = PIXELS / THREADS;
  const threads = () => Float32Array.from({ length: THREADS }, () => Math.random());
  const [across, down] = [threads(), threads()];
  // Thicker and thinner stretches along each thread.
  const [slubAcross, slubDown] = [noise(14, THREADS), noise(THREADS, 14)];
  const fibre = noise(512, 512);
  return painted(
    (x, y) => {
      const [col, row] = [Math.floor(x / thick), Math.floor(y / thick)];
      const [u, v] = [(x + 0.5) / thick - col - 0.5, (y + 0.5) / thick - row - 0.5];
      const over = (col + row) % 2 === 0;
      // How far from the middle of the thread on top, and from where it's highest.
      const [aside, along] = over ? [v, u] : [u, v];
      const slub = over ? slubAcross(x, row * thick) : slubDown(col * thick, y);
      const height = clamp(Math.cos(aside * (3.1 - slub * 0.9)) * Math.cos(along * 1.9));
      const tone = (over ? across[row]! : down[col]!) - 0.5;
      return [height * 0.7, clamp(0.36 + height * 0.26 + tone * 0.2 + (slub - 0.5) * 0.24 + (fibre(x, y) - 0.5) * 0.2)];
    },
    [24, 37, 60],
    [98, 126, 160],
  );
}

/** A fine, even, close weave in deep navy: threads nearly all alike, with a faint heather from their fibres. */
export function navyLinen(): Square {
  const THREADS = 256;
  const thick = PIXELS / THREADS;
  const threads = () => Float32Array.from({ length: THREADS }, () => Math.random());
  const [across, down] = [threads(), threads()];
  const [slubAcross, slubDown] = [noise(10, THREADS), noise(THREADS, 10)];
  const fibre = noise(512, 512);
  const cloud = noise(6, 6);
  return painted(
    (x, y) => {
      const [col, row] = [Math.floor(x / thick), Math.floor(y / thick)];
      const [u, v] = [(x + 0.5) / thick - col - 0.5, (y + 0.5) / thick - row - 0.5];
      const over = (col + row) % 2 === 0;
      const [aside, along] = over ? [v, u] : [u, v];
      const slub = over ? slubAcross(x, row * thick) : slubDown(col * thick, y);
      const height = clamp(Math.cos(aside * 2.6) * Math.cos(along * 1.8));
      const tone = (over ? across[row]! : down[col]!) - 0.5;
      return [height * 0.5, clamp(0.43 + height * 0.2 + tone * 0.1 + (slub - 0.5) * 0.1 + (fibre(x, y) - 0.5) * 0.12 + (cloud(x, y) - 0.5) * 0.06)];
    },
    [16, 24, 48],
    [80, 102, 148],
  );
}

/** A herringbone twill: diagonal ribs that turn back every few centimetres, navy one way and greyer blue the other, softly washed out in places. */
export function herringboneLinen(): Square {
  const THREADS = 256;
  const BAND = 16;
  const thick = PIXELS / THREADS;
  const threads = () => Float32Array.from({ length: THREADS }, () => Math.random());
  const [across, down] = [threads(), threads()];
  const [slubAcross, slubDown] = [noise(12, THREADS), noise(THREADS, 12)];
  const fibre = noise(512, 512);
  const washed = noise(5, 5);
  return tinted(
    (x, y) => {
      const [col, row] = [Math.floor(x / thick), Math.floor(y / thick)];
      const [u, v] = [(x + 0.5) / thick - col - 0.5, (y + 0.5) / thick - row - 0.5];
      // Within each band of columns the ribs climb one way, in the next the other, mirrored at the seam.
      const band = Math.floor(col / BAND);
      const turn = band % 2 === 0 ? col : 2 * band * BAND + BAND - 1 - col;
      const step = (((row + turn) % 4) + 4) % 4;
      // Down threads lie on top for two rows, then under for two; along how far through those two they are.
      const downOver = step < 2;
      let aside: number;
      let along: number;
      if (downOver) [aside, along] = [u, ((step % 2) + v + 0.5) / 2 - 0.5];
      else {
        // The across thread floats over two columns: which of those two this one is.
        const first = step === (band % 2 === 0 ? 2 : 3) ? 0 : 1;
        [aside, along] = [v, (first + u + 0.5) / 2 - 0.5];
      }
      const slub = downOver ? slubDown(col * thick, y) : slubAcross(x, row * thick);
      const height = clamp(Math.cos(aside * 2.8) * Math.cos(along * 2.2));
      const tone = (downOver ? down[col]! : across[row]!) - 0.5;
      const wash = smooth(clamp((washed(x, y) - 0.3) / 0.5));
      const light = 0.38 + height * 0.22 + tone * 0.1 + (slub - 0.5) * 0.12 + (fibre(x, y) - 0.5) * 0.14 + wash * 0.1;
      return [height * 0.55, clamp(light), downOver ? 0 : 1];
    },
    [20, 30, 54],
    [76, 100, 140],
    [32, 44, 66],
    [100, 120, 150],
  );
}

/** Short pile, brushed this way here and that way there: lighter where it leans one way. */
export function velvet(): Square {
  const [bendX, bendY] = [noise(6, 6), noise(6, 6)];
  const [broad, narrow] = [noise(7, 5), noise(18, 14)];
  const pile = noise(512, 512);
  return painted(
    (x, y) => {
      const gx = x + (bendX(x, y) - 0.5) * 200;
      const gy = y + (bendY(x, y) - 0.5) * 200;
      const lean = smooth(clamp((broad(gx, gy) * 0.7 + narrow(gx, gy) * 0.3 - 0.2) / 0.6));
      const tip = pile(x, y);
      return [tip * 0.35, clamp(0.22 + lean * 0.42 + (tip - 0.5) * 0.24)];
    },
    [34, 14, 52],
    [122, 74, 158],
  );
}

/** Even short pile, one deep tone throughout: only the finest grain and a faint drift of shade. */
export function evenVelvet(): Square {
  const [broad, middling] = [noise(5, 5), noise(16, 16)];
  const pile = noise(512, 512);
  const finest = noise(1024, 1024);
  return painted(
    (x, y) => {
      const tip = pile(x, y) * 0.6 + finest(x, y) * 0.4;
      const drift = (broad(x, y) - 0.5) * 0.14 + (middling(x, y) - 0.5) * 0.05;
      return [tip * 0.3, clamp(0.42 + drift + (tip - 0.5) * 0.22)];
    },
    [36, 14, 56],
    [118, 66, 156],
  );
}

/** Pile pressed into small creases every which way: soft crinkled glints over a deep ground, lighter and darker in patches. */
export function crushedVelvet(): Square {
  const [bendX, bendY] = [noise(10, 10), noise(10, 10)];
  const [shakeX, shakeY] = [noise(48, 48), noise(48, 48)];
  const creases = [noise(36, 48), noise(60, 44), noise(96, 110)];
  const [patch, shade] = [noise(14, 12), noise(5, 5)];
  const pile = noise(512, 512);
  return painted(
    (x, y) => {
      const gx = x + (bendX(x, y) - 0.5) * 90 + (shakeX(x, y) - 0.5) * 24;
      const gy = y + (bendY(x, y) - 0.5) * 90 + (shakeY(x, y) - 0.5) * 24;
      // Each crease is where its noise is halfway: brightest on the fold, fading away from it.
      let fold = 0;
      creases.forEach((crease, i) => {
        const ridge = 1 - Math.abs(crease(gx, gy) - 0.5) * 2;
        fold += ridge ** 4 * [0.4, 0.35, 0.3][i]!;
      });
      // Some patches lie flatter and glint more.
      const flat = smooth(clamp((patch(gx, gy) - 0.25) / 0.6));
      const tip = pile(x, y);
      const light = 0.3 + fold * (0.1 + flat * 0.16) + flat * 0.07 + (shade(x, y) - 0.5) * 0.08 + (tip - 0.5) * 0.18;
      return [fold * 0.12 + tip * 0.28, clamp(light)];
    },
    [36, 13, 54],
    [134, 82, 170],
  );
}
