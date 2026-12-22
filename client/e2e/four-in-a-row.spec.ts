// Four in a Row's turn: the next disc is at hand. Pointing at a column hangs it
// over the frame, with its shadow where it would land; a click lets it fall.

import type { Location } from "../src/lib/protocol";
import { type Player, begin, expect, other, test, whoseTurn } from "./table";

const hole = (col: number, row: number): Location => ({ zone: "frame", cell: { col, row } });

/** Where the discs in the frame are, as this player sees them. */
const inFrame = async (p: Player) => (await p.things()).filter((t) => "cell" in t.location);

/** Whether a disc is at hand, and where it would land from where the pointer is. */
const drop = async (p: Player) => (await p.probe()).drop;

/** Waits until this player's turn has begun and their disc is at hand. */
const atHand = (p: Player) => expect.poll(async () => (await drop(p)).ready, { message: `${p.name}'s disc to be at hand` }).toBe(true);

/** Points halfway up a column. */
const point = async (p: Player, col: number) => p.page.mouse.move(...(await p.spotAt(hole(col, 3))));

/** Lets a disc fall into a column, and waits until both see it there. */
async function letFall(players: readonly Player[], p: Player, col: number) {
  const before = (await inFrame(p)).length;
  await atHand(p);
  await point(p, col);
  await p.page.mouse.down();
  await p.page.mouse.up();
  for (const q of players) await expect.poll(async () => (await inFrame(q)).length).toBe(before + 1);
}

test("pointing at a column hangs the next disc over it, and a click lets it fall", async ({ table }) => {
  const players = await table.sitDown("Four in a Row");
  const first = await whoseTurn(players);
  const second = other(players, first);
  await atHand(first);
  await first.settle();
  const piled = (await first.things()).map((t) => t.at[1]);

  await point(first, 2);
  expect((await drop(first)).over).toEqual(hole(2, 0));
  await first.settle();
  // One disc is up over the column, above its top hole.
  const top = await first.spotAt(hole(2, 5));
  const hung = (await first.things()).filter((t) => t.at[1] < top[1]);
  expect(hung).toHaveLength(1);
  expect(Math.abs(hung[0]!.at[0] - top[0])).toBeLessThan(12);
  expect(hung[0]!.proto).toBe(`${(await first.probe()).viewer}-disc`);

  // Along to another column; then off the frame, and it goes back.
  await point(first, 5);
  expect((await drop(first)).over).toEqual(hole(5, 0));
  await first.page.mouse.move(40, 700);
  expect((await drop(first)).over).toBeNull();
  await first.settle();
  expect((await first.things()).map((t) => t.at[1]).map(Math.round)).toEqual(piled.map(Math.round));

  // Nothing's at hand for whoever's turn it isn't.
  expect((await drop(second)).ready).toBe(false);
  await point(second, 3);
  expect((await drop(second)).over).toBeNull();

  await letFall(players, first, 2);
  expect((await inFrame(second)).map((t) => t.location)).toEqual([hole(2, 0)]);
  // The second's pointer never moved: their disc hangs there as soon as it's their turn.
  await expect.poll(async () => (await drop(second)).over).toEqual(hole(3, 0));
  // On top of the first's, it lands a row up.
  await point(second, 2);
  await expect.poll(async () => (await drop(second)).over).toEqual(hole(2, 1));
});

test("the other player sees a disc go up over the frame and fall down its column", async ({ table }) => {
  const players = await table.sitDown("Four in a Row");
  const first = await whoseTurn(players);
  const second = other(players, first);
  await second.settle();
  const top = await second.spotAt(hole(4, 5));
  const bottom = await second.spotAt(hole(4, 0));
  // Where the disc in the frame is drawn, frame by frame, until it lies still.
  const path = second.page.evaluate(
    () =>
      new Promise<[number, number][]>((resolve) => {
        const seen: [number, number][] = [];
        const look = () => {
          const disc = window.table!.probe().objects.find((o) => "cell" in o.location);
          if (disc) seen.push(disc.at);
          const last = seen.slice(-15);
          const still = last.length === 15 && last.every((p) => Math.hypot(p[0] - last[0]![0], p[1] - last[0]![1]) < 0.01);
          if (still) resolve(seen);
          else requestAnimationFrame(look);
        };
        look();
      }),
  );
  await letFall(players, first, 4);
  const seen = await path;
  const highest = seen.reduce((best, p, i) => (p[1] < seen[best]![1] ? i : best), 0);
  expect(seen[highest]![1], "it goes in from above the frame").toBeLessThan(top[1]);
  const falling = seen.slice(highest);
  for (const [x] of falling) expect(Math.abs(x - top[0]), "it stays in its column").toBeLessThan(25);
  // Seen on its way, not only at both ends.
  expect(falling.filter(([, y]) => y > top[1] && y < bottom[1] - 20).length).toBeGreaterThan(3);
  expect(Math.hypot(seen.at(-1)![0] - bottom[0], seen.at(-1)![1] - bottom[1]), "it ends in the bottom hole").toBeLessThan(12);
});

test("a full column takes no more discs", async ({ table }) => {
  const players = await table.sitDown("Four in a Row");
  let mover = await whoseTurn(players);
  for (let i = 0; i < 6; i++) {
    await letFall(players, mover, 0);
    mover = other(players, mover);
  }
  await atHand(mover);
  await point(mover, 0);
  expect((await drop(mover)).over).toBeNull();
  await mover.page.mouse.down();
  await mover.page.mouse.up();
  await point(mover, 1);
  expect((await drop(mover)).over).toEqual(hole(1, 0));
  expect(await inFrame(mover)).toHaveLength(6);
  expect(await mover.myTurn()).toBe(true);
});

test("a double click lets one disc fall, and complains of nothing", async ({ table }) => {
  const players = await table.sitDown("Four in a Row");
  const first = await whoseTurn(players);
  await atHand(first);
  await first.page.mouse.dblclick(...(await first.spotAt(hole(3, 3))));
  await expect(other(players, first).page.locator(".status.mine")).toBeVisible();
  await first.settle();
  expect(await inFrame(first)).toHaveLength(1);
  await expect(first.notice).toHaveCount(0);
  expect((await first.probe()).selected).toBeNull();
});

test("on a phone, a finger slides over the columns and lifts to let go", async ({ table }) => {
  const players = await table.sitDown("Four in a Row", 2, { phone: true });
  const first = await whoseTurn(players);
  await atHand(first);
  await first.settle();
  const finger = await first.finger();
  // Off the frame before lifting: nothing falls.
  await finger.down(await first.spotAt(hole(1, 3)));
  await expect.poll(async () => (await drop(first)).over).toEqual(hole(1, 0));
  await finger.move([195, 700]);
  await expect.poll(async () => (await drop(first)).over).toBeNull();
  await finger.up();
  await first.settle();
  expect(await inFrame(first)).toHaveLength(0);
  expect(await first.myTurn()).toBe(true);
  // Along to another column, and up.
  await finger.down(await first.spotAt(hole(1, 3)));
  await finger.move(await first.spotAt(hole(5, 3)));
  await expect.poll(async () => (await drop(first)).over).toEqual(hole(5, 0));
  await finger.up();
  await expect.poll(async () => (await inFrame(other(players, first))).map((t) => t.location)).toEqual([hole(5, 0)]);
});

test("on a phone, a second finger means the camera: nothing falls", async ({ table }) => {
  const players = await table.sitDown("Four in a Row", 2, { phone: true });
  const first = await whoseTurn(players);
  await atHand(first);
  await first.settle();
  const at = await first.spotAt(hole(1, 3));
  const finger = await first.finger();
  await finger.down(at);
  await expect.poll(async () => (await drop(first)).over).toEqual(hole(1, 0));
  await finger.down(at, [at[0] + 150, at[1]]);
  await expect.poll(async () => (await drop(first)).over).toBeNull();
  await finger.up();
  await first.settle();
  expect(await inFrame(first)).toHaveLength(0);
  expect((await drop(first)).ready).toBe(true);
});

test("with the rules off nothing's at hand, and discs in the frame can be moved", async ({ table }) => {
  const [ana] = await table.sitDown("Four in a Row", 2, { start: false });
  await ana!.page.getByRole("switch").click();
  await expect(ana!.page.getByText("Sandbox: anything can be moved anywhere")).toBeVisible();
  await begin(ana!);
  await ana!.settle();
  const disc = (await ana!.things()).findLast((t) => t.proto === "red-disc")!;
  await ana!.dragTo(disc.id, hole(3, 0));
  await expect.poll(async () => (await ana!.thing(disc.id)).location).toEqual(hole(3, 0));
  await point(ana!, 5);
  await ana!.page.waitForTimeout(300);
  expect(await drop(ana!)).toEqual({ ready: false, over: null });
  await ana!.dragTo(disc.id, hole(5, 2));
  await expect.poll(async () => (await ana!.thing(disc.id)).location).toEqual(hole(5, 2));
});
