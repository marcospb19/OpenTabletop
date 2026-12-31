// What dice are worth.

const STRAIGHTS: [faces: number[], points: number][] = [
  [[1, 2, 3, 4, 5, 6], 1500],
  [[1, 2, 3, 4, 5], 500],
  [[2, 3, 4, 5, 6], 750],
];

const triple = (face: number) => (face === 1 ? 1000 : 100 * face);

/** The best split of `counts` (dice per face) into combinations; null if some die is in none. */
function best(counts: readonly number[]): number | null {
  // The lowest face there is must go in something.
  const f = counts.findIndex((n, i) => i > 0 && n > 0);
  if (f < 0) return 0;
  let top: number | null = null;
  const take = (faces: readonly number[], points: number) => {
    const rest = [...counts];
    for (const x of faces) rest[x]!--;
    const r = best(rest);
    if (r !== null && (top === null || points + r > top)) top = points + r;
  };
  if (f === 1) take([1], 100);
  if (f === 5) take([5], 50);
  for (let n = 3; n <= counts[f]!; n++) take(Array(n).fill(f), triple(f) * 2 ** (n - 3));
  for (const [run, points] of STRAIGHTS) if (run[0] === f && run.every((x) => counts[x]! > 0)) take(run, points);
  return top;
}

const countsOf = (values: readonly number[]) => {
  const counts = [0, 0, 0, 0, 0, 0, 0];
  for (const v of values) counts[v]!++;
  return counts;
};

/** What a selection of dice is worth; null if it's empty or a die in it scores nothing. */
export function score(values: readonly number[]): number | null {
  return values.length ? best(countsOf(values)) : null;
}

/** The most that can be taken from a roll; 0 if nothing in it scores. */
export function most(values: readonly number[]): number {
  let top = 0;
  for (let mask = 1; mask < 1 << values.length; mask++) top = Math.max(top, score(values.filter((_, i) => mask & (1 << i))) ?? 0);
  return top;
}

/** Whether a roll has anything that scores: any straight has a 1 or a 5 in it. */
export function scores(values: readonly number[]): boolean {
  const counts = countsOf(values);
  return counts[1]! > 0 || counts[5]! > 0 || counts.some((n) => n >= 3);
}

/** Whether a die showing `face` can be part of something that scores in a roll it's in. */
export function usable(values: readonly number[], face: number): boolean {
  const counts = countsOf(values);
  return face === 1 || face === 5 || counts[face]! >= 3 || STRAIGHTS.some(([run]) => run.includes(face) && run.every((x) => counts[x]! > 0));
}
