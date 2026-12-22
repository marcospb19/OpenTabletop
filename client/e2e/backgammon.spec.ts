// Backgammon: dice from the server's physics, and moves that can be taken back
// until the player says they're done.

import { type Player, expect, test, whoseTurn } from "./table";

/** Each rolls a die to see who starts, again on a tie, until someone has a move. */
async function opening(players: readonly Player[]): Promise<Player> {
  await expect
    .poll(
      async () => {
        for (const p of players) {
          if (/^Move /.test((await p.status.textContent()) ?? "")) return true;
          const roll = p.button("Roll");
          if (await roll.isVisible()) await roll.click();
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

test("roll, then move a checker by clicking its marker", async ({ table }) => {
  const players = await table.sitDown("Backgammon");
  const mover = await opening(players);
  const { id, markers } = await mover.firstMovable((await checkers(mover)).map((c) => c.id));
  await mover.clickMarker(markers[0]!);
  await expect.poll(async () => (await mover.thing(id)).location).toEqual(markers[0]!.location);
  await expect(mover.log.last()).toBeVisible();
});

test("Undo takes a move back", async ({ table }) => {
  const players = await table.sitDown("Backgammon");
  const mover = await opening(players);
  const { id, markers } = await mover.firstMovable((await checkers(mover)).map((c) => c.id));
  const from = (await mover.thing(id)).location;
  await mover.page.keyboard.press("Escape");
  await mover.drag(id, markers[0]!.at);
  await expect.poll(async () => (await mover.thing(id)).location).toEqual(markers[0]!.location);
  await mover.button("Undo").click();
  await expect.poll(async () => (await mover.thing(id)).location).toEqual(from);
  await expect(mover.button("Undo")).toHaveCount(0);
});
