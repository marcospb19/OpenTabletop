// The panels at the table's sides fold down to their titles, out of the way.

import { type Player, type Thing, expect, inZone, test } from "./table";

const words = (p: Player) => p.page.getByText("Play a tile from your hand on either end");

/** Loads the page again, at another size if given, and waits for the table. */
async function reload(p: Player, width?: number, height = 800) {
  if (width) await p.page.setViewportSize({ width, height });
  await p.page.reload();
  await p.page.waitForFunction(() => (window.table?.probe().objects.length ?? 0) > 0);
}

test("a panel folds to its title, and stays so after a reload", async ({ table }) => {
  const [ana, ben] = await table.sitDown("Dominoes");
  await expect(words(ana!)).toBeVisible();
  await ana!.button("How to play").click();
  await expect(words(ana!)).toHaveCount(0);
  // The score's own panel is untouched, and so is everyone else's table.
  await expect(ana!.page.getByRole("cell", { name: "Player 1" })).toBeVisible();
  await expect(words(ben!)).toBeVisible();
  await reload(ana!);
  await expect(ana!.button("How to play")).toHaveAttribute("aria-expanded", "false");
  await ana!.button("How to play").click();
  await expect(words(ana!)).toBeVisible();
});

test("in a small window, what's only to read starts folded, until it's opened", async ({ table }) => {
  const [ana] = await table.sitDown("Dominoes");
  await reload(ana!, 1100);
  await expect(ana!.button("How to play")).toBeVisible();
  await expect(words(ana!)).toHaveCount(0);
  await expect(ana!.button("Players")).toHaveAttribute("aria-expanded", "true");
  await expect(ana!.button("Play to 100")).toHaveAttribute("aria-expanded", "true");
  await ana!.button("How to play").click();
  await reload(ana!);
  await expect(words(ana!)).toBeVisible();
});

/** How many of these things a click would reach: nothing of the page is over them. */
const reachable = (p: Player, things: readonly Thing[]) =>
  p.page.evaluate(
    (at) => at.filter(([x, y]) => document.elementFromPoint(x, y)?.tagName === "CANVAS").length,
    things.map((t) => t.at),
  );

test("in a square window, the panels cover neither the boneyard nor the hand", async ({ table }) => {
  const ben = (await table.sitDown("Dominoes"))[1]!;
  const clear = async () => {
    await ben.settle();
    const things = await ben.things();
    const mine = things.filter((t) => t.proto);
    expect(mine).toHaveLength(7);
    expect(await reachable(ben, mine)).toBe(7);
    const boneyard = inZone(things, "boneyard");
    expect(await reachable(ben, boneyard)).toBe(boneyard.length);
  };
  // Made square while playing, and opened so.
  await ben.page.setViewportSize({ width: 1000, height: 1115 });
  await clear();
  await reload(ben);
  await clear();
});

test("a window made narrower keeps the camera where the player turned it", async ({ table }) => {
  const [ana] = await table.sitDown("Chess");
  await ana!.settle();
  const spread = async () => {
    const xs = (await ana!.things()).filter((t) => t.proto?.endsWith("-rook")).map((t) => t.at[0]);
    return Math.max(...xs) - Math.min(...xs);
  };
  const before = await spread();
  // Left alone, it backs off: the board gets smaller on the page.
  await ana!.page.setViewportSize({ width: 800, height: 800 });
  await ana!.settle();
  expect(await spread()).toBeLessThan(before * 0.9);
  // Zoomed by the player, it stays: the same height shows the board the same size.
  await ana!.page.mouse.move(400, 600);
  await ana!.page.mouse.wheel(0, -300);
  await ana!.settle();
  const zoomed = await spread();
  await ana!.page.setViewportSize({ width: 700, height: 800 });
  await ana!.settle();
  expect(Math.abs((await spread()) - zoomed)).toBeLessThan(3);
});
