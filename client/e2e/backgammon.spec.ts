// Backgammon: dice from the server's physics that line up once they've landed,
// checkers that go with one click, and moves that can be taken back until the
// player says they're done.

import { type Player, expect, test, whoseTurn } from "./table";

/** Each rolls a die to see who starts, again on a tie, until someone has a move. */
async function opening(players: readonly Player[]): Promise<Player> {
  await expect
    .poll(
      async () => {
        for (const p of players) {
          if (/^Move /.test((await p.status.textContent()) ?? "")) return true;
          const roll = p.button("Roll");
          // It may go before it's clicked, when the other's dice land: then look again.
          if (await roll.isVisible()) await roll.click({ timeout: 1000 }).catch(() => {});
        }
        return false;
      },
      { intervals: [500], timeout: 20_000, message: "someone to have a move" },
    )
    .toBe(true);
  const mover = await whoseTurn(players);
  await mover.settle();
  return mover;
}

/** The mover's own checkers. */
async function checkers(p: Player) {
  const { viewer, objects } = await p.probe();
  return objects.filter((t) => t.proto === `${viewer}-checker`);
}

/** Points the mouse at the mover's checkers in turn, until one shows `places` places to go. */
async function pointAtOneWith(p: Player, places: number) {
  for (const { id } of await checkers(p)) {
    if (!(await p.canPick(id))) continue;
    await p.page.mouse.move(...(await p.pointAt(id)));
    try {
      await expect.poll(async () => (await p.markers()).length, { timeout: 500 }).toBe(places);
      return { id, markers: await p.markers() };
    } catch {
      // Another number of them, or it can't move.
    }
  }
  return null;
}

test("a click on the dice rolls them, and they line up for whoever starts", async ({ table }) => {
  const players = await table.sitDown("Backgammon");
  const [ana] = players;
  const dice = async () => (await ana!.things()).filter((t) => t.proto === "die");
  const inRow = async (row: string) => (await dice()).filter((d) => "zone" in d.location && d.location.zone === row);
  expect(await inRow("row-white")).toHaveLength(1);
  expect(await inRow("row-black")).toHaveLength(1);
  await ana!.settle();
  await ana!.page.mouse.click(...(await ana!.pointAt((await inRow("row-white"))[0]!.id)));
  await expect(ana!.status).toHaveText("Rolling…");
  await expect(ana!.button("Roll")).toHaveCount(0);
  await expect.poll(async () => [(await inRow("row-white")).length, (await inRow("row-black")).length].sort(), { timeout: 20_000 }).toEqual([0, 2]);
});

test("a checker with one place to go goes there with one click; with two, they're shown first", async ({ table }) => {
  const players = await table.sitDown("Backgammon");
  const mover = await opening(players);
  // From the start, any roll that isn't a double leaves a checker with two.
  const two = await pointAtOneWith(mover, 2);
  expect(two).not.toBeNull();
  await mover.page.mouse.click(...(await mover.pointAt(two!.id)));
  await mover.clickMarker(two!.markers[0]!);
  await expect.poll(async () => (await mover.thing(two!.id)).location).toEqual(two!.markers[0]!.location);
  await expect(mover.log.last()).toBeVisible();

  // One die is left: whatever can move has one place to go.
  await mover.settle();
  const one = await pointAtOneWith(mover, 1);
  expect(one).not.toBeNull();
  await mover.page.mouse.click(...(await mover.pointAt(one!.id)));
  await expect.poll(async () => (await mover.thing(one!.id)).location).toEqual(one!.markers[0]!.location);
  await mover.button("Done").click();
  await expect(mover.status).toContainText("to play");
});

test("Undo takes a move back", async ({ table }) => {
  const players = await table.sitDown("Backgammon");
  const mover = await opening(players);
  const { id, markers } = (await pointAtOneWith(mover, 2))!;
  const from = (await mover.thing(id)).location;
  await mover.drag(id, markers[0]!.at);
  await expect.poll(async () => (await mover.thing(id)).location).toEqual(markers[0]!.location);
  await mover.button("Undo").click();
  await expect.poll(async () => (await mover.thing(id)).location).toEqual(from);
  await expect(mover.button("Undo")).toHaveCount(0);
});
