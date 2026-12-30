// Loose Letters: arranging tiles in front of oneself, alone and several
// together, with a mouse and with a finger, while someone else does the same.

import type { Cell, Location } from "../src/lib/protocol";
import type { PagePoint } from "../src/three/scene";
import { type Player, type Thing, expect, test } from "./table";

const NAME = "Loose Letters";

const cellOf = (t: Thing): Cell | null => ("cell" in t.location ? t.location.cell : null);

/** A player's letters, the nearest first, from the left. */
async function letters(p: Player): Promise<Thing[]> {
  const { viewer, objects } = await p.probe();
  const order = (t: Thing) => cellOf(t)!.row * 100 + cellOf(t)!.col;
  return objects.filter((t) => "zone" in t.location && t.location.zone === `tiles-${viewer}`).sort((a, b) => order(a) - order(b));
}

const spot = async (p: Player, col: number, row: number): Promise<Location> => ({ zone: `tiles-${(await p.probe()).viewer}`, cell: { col, row } });
const isAt = (p: Player, id: string, col: number, row: number) =>
  expect.poll(async () => cellOf(await p.thing(id)), { message: `${id} at ${col}, ${row}` }).toEqual({ col, row });

/** Draws a box from the middle of one cell to that of another, and `more` pixels further at both ends. */
async function box(p: Player, from: Location, to: Location, more = 0) {
  const [[x0, y0], [x1, y1]] = [await p.spotAt(from), await p.spotAt(to)];
  const [dx, dy] = [Math.sign(x1 - x0) * more, (Math.sign(Math.round(y1 - y0)) || 1) * more];
  await p.page.mouse.move(x0 - dx, y0 - dy);
  await p.page.mouse.down();
  await p.page.mouse.move(x1 + dx, y1 + dy, { steps: 8 });
  await p.page.mouse.up();
}

test("tiles go where they're dropped, change places, and move together in a box or with the arrows", async ({ table }) => {
  const [ana, ben] = (await table.sitDown(NAME)) as [Player, Player];
  await ana.settle();
  const [a, b, c] = await letters(ana);

  // Both at once: neither waits for the other.
  const [bens] = await letters(ben);
  await Promise.all([ana.dragTo(a!.id, await spot(ana, 5, 12)), ben.dragTo(bens!.id, await spot(ben, 2, 9))]);
  await isAt(ana, a!.id, 5, 12);
  await isAt(ben, bens!.id, 2, 9);
  await ana.dragTo(b!.id, await spot(ana, 6, 12));
  await isAt(ana, b!.id, 6, 12);

  // A click, and a click on an empty cell: it goes there.
  await ana.choose(c!.id);
  await ana.page.mouse.click(...(await ana.spotAt(await spot(ana, 7, 12))));
  await isAt(ana, c!.id, 7, 12);

  // Dropped on another, they change places.
  await ana.dragTo(a!.id, await spot(ana, 7, 12));
  await isAt(ana, a!.id, 7, 12);
  await isAt(ana, c!.id, 5, 12);

  // A box round the three, and they move as one.
  await box(ana, await spot(ana, 3, 14), await spot(ana, 9, 10));
  expect((await ana.probe()).group.sort()).toEqual([a!.id, b!.id, c!.id].sort());
  await ana.dragTo(b!.id, await spot(ana, 8, 16));
  await isAt(ana, c!.id, 7, 16);
  await isAt(ana, b!.id, 8, 16);
  await isAt(ana, a!.id, 9, 16);
  await ana.page.keyboard.press("ArrowDown");
  await ana.page.keyboard.press("ArrowLeft");
  await isAt(ana, a!.id, 8, 15);

  // Out of their room, they stay where they were.
  await ana.dragTo(a!.id, await spot(ana, 1, 15));
  await expect(ana.notice).toHaveText("There's no room for them there.");
  await isAt(ana, a!.id, 8, 15);
  await ana.page.keyboard.press("Escape");
  expect((await ana.probe()).group).toEqual([]);

  // Ben sees them where Ana put them.
  await expect.poll(async () => (await ben.things()).filter((t) => t.location && "zone" in t.location && t.location.zone === "tiles-p1" && cellOf(t)!.row === 15).length).toBe(3);
});

test("a tile thrown back on the heap brings three others", async ({ table }) => {
  const [ana, ben] = (await table.sitDown(NAME)) as [Player, Player];
  const [a] = await letters(ana);
  await ana.drag(a!.id, await ana.spotAt({ zone: "heap" }));
  for (const p of [ana, ben]) await expect(p.page.getByText("100 tiles in the heap")).toBeVisible();
  await expect.poll(async () => (await letters(ana)).length).toBe(23);
  await expect(ana.status).toHaveText("23 loose tiles");
});

test("a whole game: everyone draws whenever Ana has used every tile, then the others look over her words", async ({ table }) => {
  test.setTimeout(150_000);
  const players = await table.sitDown(NAME, 4);
  const [ana, ben, cleo, dev] = players as [Player, Player, Player, Player];
  await expect(ana.button("Everyone draws")).toBeDisabled();
  // They lie in three rows, on every other cell: the second fills the gaps in the
  // first, and the third then comes right up against it.
  await ana.settle();
  for (const [row, count] of [[1, 7], [2, 6]] as const) {
    const [left, right] = row === 1 ? [0, 14] : [13, 0];
    await box(ana, await spot(ana, left, row), await spot(ana, right, row), 9);
    expect((await ana.probe()).group.length).toBe(count);
    await ana.page.keyboard.press("ArrowDown");
    await expect(ana.status).toHaveText(row === 1 ? "6 loose tiles" : "All joined: draw!");
    await ana.page.keyboard.press("Escape");
  }
  // Row 1 has nine gaps left, and then there's row 2.
  const gaps = [1, 3, 5, 7, 9, 11, 12, 13, 14].map((col) => [col, 1] as const);
  for (const [col, row] of [...gaps, ...[0, 1, 2, 3, 4, 5].map((col) => [col, 2] as const)]) {
    const before = new Set((await letters(ana)).map((t) => t.id));
    await ana.button("Everyone draws").click();
    await expect(ana.status).toHaveText("1 loose tile");
    const drawn = (await letters(ana)).find((t) => !before.has(t.id))!;
    if (cellOf(drawn)!.col !== col || cellOf(drawn)!.row !== row) await ana.dragTo(drawn.id, await spot(ana, col, row));
    await expect(ana.status).toHaveText(/^All joined/);
  }
  await expect(ben.status).toHaveText("36 loose tiles");

  await ana.button("I'm done!").click();
  await expect(ana.status).toHaveText("The others are looking over your words");
  await expect(ben.page.getByText("Ana is done. Are these all words?")).toBeVisible();
  if (process.env.LOOK) await ben.page.screenshot({ path: `${process.env.LOOK}/ll-claim.png` });
  await ben.button("No, play on").click();
  await expect(ana.status).toHaveText("All joined: say you're done!");

  await ana.button("I'm done!").click();
  for (const p of [ben, cleo, dev]) await p.button("They're fine").click();
  for (const p of players) await expect(p.page.getByText(/Ana used every tile/).first()).toBeVisible();
  if (process.env.LOOK) await ben.page.screenshot({ path: `${process.env.LOOK}/ll-won.png` });
});

test("on a phone: a finger carries tiles, taps them into place and draws a box; two turn the camera", async ({ table }) => {
  const [ana] = (await table.sitDown(NAME, 2, { phone: true })) as [Player, Player];
  await ana.settle();
  const [a, b] = await letters(ana);
  const finger = await ana.finger();
  const slide = async (from: PagePoint, to: PagePoint) => {
    await finger.down(from);
    for (let i = 1; i <= 8; i++) await finger.move([from[0] + ((to[0] - from[0]) * i) / 8, from[1] + ((to[1] - from[1]) * i) / 8]);
    await finger.up();
  };
  await slide(await ana.pointAt(a!.id), await ana.spotAt(await spot(ana, 6, 12)));
  await isAt(ana, a!.id, 6, 12);
  await ana.settle();

  await ana.page.touchscreen.tap(...(await ana.pointAt(b!.id)));
  await expect.poll(async () => (await ana.probe()).selected).toBe(b!.id);
  // Right beside another tile, which a finger there also touches.
  await ana.page.touchscreen.tap(...(await ana.spotAt(await spot(ana, 7, 12))));
  await isAt(ana, b!.id, 7, 12);
  await ana.settle();

  await slide(await ana.spotAt(await spot(ana, 4, 14)), await ana.spotAt(await spot(ana, 9, 10)));
  expect((await ana.probe()).group.sort()).toEqual([a!.id, b!.id].sort());
  await slide(await ana.pointAt(a!.id), await ana.spotAt(await spot(ana, 3, 16)));
  await isAt(ana, b!.id, 4, 16);

  // The whole table, and back to one's own side.
  const corner = await spot(ana, 0, 0);
  const near = await ana.spotAt(corner);
  await ana.button("Whole table").click();
  await ana.settle();
  const far = await ana.spotAt(corner);
  expect(Math.hypot(far[0] - near[0], far[1] - near[1])).toBeGreaterThan(40);
  await ana.button("My side").click();
  await ana.settle();
  const back = await ana.spotAt(corner);
  expect(Math.hypot(back[0] - near[0], back[1] - near[1])).toBeLessThan(3);
});
