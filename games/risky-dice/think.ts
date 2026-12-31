// How the computer chooses which dice to take, and when to secure its points.
//
// Easy takes everything that scores and secures its points early. Medium goes by rules of thumb.
// Hard works out the odds: a turn's points only ever go up, so the best play for the
// rest of a turn can be worked out exactly, from the most points down. What's left to
// judge is how good the scores are when the turn ends, and that's in a table made by
// solving the whole game for two players.
//
// Only numbers in and out, so it can be tried without a table. Nothing here is random:
// the computer is asked again after each die it moves, and must not change its mind.

import { score } from "./score.ts";

export type Level = "easy" | "medium" | "hard";

export interface Position {
  /** The dice of this roll. Something in them must score. */
  values: readonly number[];
  /** Points from earlier rolls this turn. */
  turnPoints: number;
  /** Points the computer has yet to secure to win, before this turn's. */
  need: number;
  /** The same for each of the others. */
  others: readonly number[];
}

export interface Decision {
  /** What the dice to set aside show. */
  take: number[];
  /** Whether to secure the points then, and not roll on. */
  secure: boolean;
}

interface Pick {
  take: number[];
  points: number;
  /** How many dice the next roll would throw. */
  left: number;
}

/** Everything that can be taken from a roll. */
function picks(values: readonly number[]): Pick[] {
  // Sorted, so that it doesn't matter how the dice lie.
  const sorted = [...values].sort((a, b) => a - b);
  const out: Pick[] = [];
  for (let mask = 1; mask < 1 << sorted.length; mask++) {
    const take = sorted.filter((_, i) => mask & (1 << i));
    const points = score(take);
    if (points !== null) out.push({ take, points, left: sorted.length - take.length || 6 });
  }
  return out;
}

/** The pick that's worth the most; the first of equals. */
const top = (from: readonly Pick[], worth: (p: Pick) => number) => from.reduce((a, b) => (worth(b) > worth(a) ? b : a));

// ---------------------------------------------------------------- rules of thumb

/** Easy secures its points as soon as it has this much, however many dice are left. */
const EASY_STOPS = 200;

/** Whether medium stops: enough points for the dice left to risk them. */
function stops(total: number, left: number) {
  if (left <= 2) return total >= 300;
  if (left <= 4) return total >= 500;
  return total >= 1500;
}

function byThumb(level: "easy" | "medium", { values, turnPoints, need }: Position): Decision {
  const all = picks(values);
  const most = top(all, (p) => p.points);
  const total = turnPoints + most.points;
  if (total >= need) return { take: most.take, secure: true };
  if (level === "easy") return { take: most.take, secure: total >= EASY_STOPS };
  // Points, with something for each die left to roll.
  const pick = top(all, (p) => p.points + 60 * p.left);
  if (!stops(turnPoints + pick.points, pick.left)) return { take: pick.take, secure: false };
  // No more rolls to keep dice for, unless taking them all gives six new ones.
  return { take: most.take, secure: stops(total, most.left) };
}

// ---------------------------------------------------------------- the odds

/** Every score is a multiple of this, so points are counted in it below. */
const UNIT = 50;

/** The points still needed that the table below has, in units. */
const NEEDS = [1, 2, 3, 4, 5, 6, 7, 8, 10, 12, 14, 17, 20, 25, 30, 40, 50, 60, 80, 100, 130, 160];

/**
 * How often, in 1000 games, the player about to roll wins when both play their best:
 * by what they need (down) and what the other needs (across), as in `NEEDS`.
 */
const WINS = [
  [970, 970, 971, 971, 972, 973, 975, 977, 981, 983, 985, 988, 990, 993, 995, 997, 999, 999, 1000, 1000, 1000, 1000],
  [967, 967, 967, 968, 969, 970, 972, 975, 979, 982, 983, 987, 988, 993, 994, 997, 998, 999, 1000, 1000, 1000, 1000],
  [955, 955, 955, 956, 958, 960, 963, 966, 971, 975, 977, 982, 984, 990, 992, 996, 998, 999, 1000, 1000, 1000, 1000],
  [940, 941, 941, 942, 944, 947, 951, 955, 962, 967, 970, 976, 979, 987, 990, 994, 997, 998, 1000, 1000, 1000, 1000],
  [907, 907, 908, 909, 913, 916, 922, 928, 940, 947, 952, 962, 966, 978, 983, 991, 995, 997, 999, 1000, 1000, 1000],
  [864, 864, 866, 867, 872, 877, 885, 894, 911, 921, 929, 943, 949, 967, 974, 986, 993, 996, 999, 1000, 1000, 1000],
  [799, 800, 802, 804, 810, 818, 829, 841, 865, 880, 891, 913, 922, 949, 960, 978, 988, 994, 998, 999, 1000, 1000],
  [734, 734, 737, 740, 747, 756, 771, 786, 816, 835, 850, 879, 890, 928, 943, 968, 983, 991, 997, 999, 1000, 1000],
  [610, 611, 614, 618, 627, 638, 656, 676, 716, 742, 763, 804, 822, 880, 905, 945, 971, 984, 995, 999, 1000, 1000],
  [536, 537, 540, 544, 553, 565, 585, 606, 650, 679, 704, 752, 774, 847, 878, 930, 963, 980, 994, 998, 1000, 1000],
  [479, 479, 483, 487, 496, 508, 528, 550, 596, 628, 654, 707, 731, 815, 852, 914, 953, 974, 992, 998, 1000, 1000],
  [376, 377, 380, 384, 393, 405, 424, 446, 492, 526, 556, 621, 652, 755, 802, 881, 933, 962, 987, 996, 999, 1000],
  [336, 337, 339, 343, 351, 363, 381, 402, 448, 482, 513, 577, 610, 714, 766, 854, 914, 950, 983, 994, 999, 1000],
  [213, 214, 216, 219, 225, 234, 248, 265, 307, 341, 378, 454, 493, 607, 671, 786, 868, 919, 970, 990, 998, 1000],
  [166, 166, 168, 170, 176, 183, 195, 209, 243, 277, 311, 380, 418, 524, 593, 722, 818, 883, 954, 983, 996, 999],
  [91, 91, 92, 94, 97, 101, 109, 118, 145, 171, 196, 245, 278, 366, 437, 580, 700, 792, 907, 961, 991, 998],
  [46, 47, 47, 48, 50, 52, 56, 61, 80, 98, 115, 150, 177, 246, 308, 443, 572, 683, 840, 926, 979, 995],
  [24, 25, 25, 25, 26, 27, 30, 32, 46, 57, 68, 91, 111, 161, 210, 325, 448, 566, 755, 875, 960, 989],
  [8, 8, 8, 8, 8, 8, 9, 10, 15, 19, 23, 33, 41, 64, 91, 161, 249, 350, 557, 730, 890, 961],
  [2, 2, 2, 2, 2, 2, 3, 3, 5, 6, 7, 11, 15, 24, 36, 72, 125, 194, 366, 551, 775, 904],
  [0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 3, 5, 8, 19, 39, 68, 164, 303, 545, 750],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 2, 5, 11, 21, 62, 140, 323, 541],
];

/** Where `need` is in `NEEDS`: the entry before it, and how far on to the next. */
function between(need: number): [at: number, part: number] {
  const n = Math.min(need, NEEDS.at(-1)!);
  let i = 0;
  while (i < NEEDS.length - 2 && NEEDS[i + 1]! <= n) i++;
  return [i, (n - NEEDS[i]!) / (NEEDS[i + 1]! - NEEDS[i]!)];
}

/** The chance that a player about to roll, who needs `mine`, beats one who needs `theirs`. */
export function chance(mine: number, theirs: number): number {
  const [i, x] = between(mine);
  const [j, y] = between(theirs);
  const along = (row: readonly number[]) => row[j]! * (1 - y) + row[j + 1]! * y;
  return (along(WINS[i]!) * (1 - x) + along(WINS[i + 1]!) * x) / 1000;
}

/** Rolls that leave the same choices: how likely they are, and by dice left the most units to take, flat: left, units, left, units… */
type Rolls = { odds: number; choices: number[] }[];

/** Per number of dice thrown. Made when first needed: only hard uses it. */
let rolls: Rolls[] | null = null;

function everyRoll(): Rolls[] {
  // All ways to roll up to six dice, as dice per face; what each is worth; and how likely it is.
  const known = new Map<string, number | null>();
  const worth = (counts: readonly number[]) => {
    const key = counts.join("");
    let w = known.get(key);
    if (w === undefined) known.set(key, (w = score(counts.flatMap((n, f) => Array<number>(n).fill(f)))));
    return w;
  };
  const factorial = [1, 1, 2, 6, 24, 120, 720];
  return Array.from({ length: 7 }, (_, dice) => {
    const alike = new Map<string, { odds: number; choices: number[] }>();
    const each = (counts: number[], face: number, more: number) => {
      if (face < 6) {
        for (let n = 0; n <= more; n++) each([...counts, n], face + 1, more - n);
        return;
      }
      const roll = [...counts, more];
      const most = [0, 0, 0, 0, 0, 0, 0];
      const take = (taken: number[], face: number, left: number) => {
        if (face <= 6) {
          for (let n = 0; n <= roll[face]!; n++) take([...taken, n], face + 1, left - n);
          return;
        }
        const points = worth(taken);
        if (points !== null) most[left || 6] = Math.max(most[left || 6]!, points / UNIT);
      };
      take([0], 1, dice);
      const key = most.join();
      const same = alike.get(key) ?? { odds: 0, choices: most.flatMap((units, left) => (units ? [left, units] : [])) };
      same.odds += roll.reduce((w, n) => w / factorial[n]!, factorial[dice]!) / 6 ** dice;
      alike.set(key, same);
    };
    if (dice) each([0], 1, dice);
    return [...alike.values()];
  });
}

/** How many more units hard looks ahead in a turn, past what it has: few turns get that far, and it's the time it takes. */
const AHEAD = 80;

function byOdds({ values, turnPoints, need, others }: Position): Decision {
  const all = picks(values);
  const most = top(all, (p) => p.points);
  if (turnPoints + most.points >= need) return { take: most.take, secure: true };

  const units = Math.ceil(need / UNIT);
  const start = turnPoints / UNIT;
  /** The chance to win once the turn ends with `more` units secured. With several others, as if each were played apart. */
  const ended = (more: number) => others.reduce((p, theirs) => p * (1 - chance(theirs / UNIT, units - more)), 1);
  const bust = ended(0);
  const secured: number[] = [];
  for (let t = start; t < units; t++) secured[t] = ended(t);

  // The chance to win by rolling `n` dice with `t` units this turn, at `t * 7 + n`.
  // This is where the time goes, and packs run in an interpreter: hence the plain loops.
  rolls ??= everyRoll();
  const rolling: number[] = new Array<number>(units * 7).fill(0);
  for (let t = Math.min(units - 1, start + AHEAD); t > start; t--) {
    for (let n = 1; n <= 6; n++) {
      const list = rolls[n]!;
      let sum = 0;
      for (let i = 0; i < list.length; i++) {
        const { odds, choices } = list[i]!;
        let best = choices.length ? 0 : bust;
        for (let k = 0; k < choices.length; k += 2) {
          const then = t + choices[k + 1]!;
          if (then >= units) {
            best = 1;
            break;
          }
          const stop = secured[then]!;
          const on = rolling[then * 7 + choices[k]!]!;
          if (stop > best) best = stop;
          if (on > best) best = on;
        }
        sum += odds * best;
      }
      rolling[t * 7 + n] = sum;
    }
  }

  const stop = (p: Pick) => secured[start + p.points / UNIT]!;
  const on = (p: Pick) => rolling[(start + p.points / UNIT) * 7 + p.left]!;
  const pick = top(all, (p) => Math.max(stop(p), on(p)));
  return { take: pick.take, secure: stop(pick) >= on(pick) };
}

/** What the computer does with a roll. */
export function decide(level: Level, position: Position): Decision {
  return level === "hard" ? byOdds(position) : byThumb(level, position);
}
