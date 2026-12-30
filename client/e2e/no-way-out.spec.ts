// No Way Out, alone and with two: a card is chosen, put on the end of a tunnel,
// turned there and left, on a computer and on phones.

import { type Player, type Thing, expect, inZone, test, whoseTurn } from "./table";

const loose = (things: readonly Thing[]) => things.filter((t) => "free" in t.location);
const waysOut = async (p: Player) => Number(/(\d+) ways? out/.exec((await p.status.textContent()) ?? "")![1]);

for (const phone of [false, true]) {
  const where = phone ? " on phones" : "";
  const press = (p: Player, at: readonly [number, number]) => (phone ? p.page.touchscreen.tap(...at) : p.page.mouse.click(...at));

  /** Drags a card in hand, or one that's being tried, to a place on the table. */
  const drag = async (p: Player, id: string, x: number, z: number) => {
    if (!phone) return p.dragTo(id, { free: [x, 0, z] });
    await p.settle();
    const [from, to] = [await p.pointAt(id), await p.spotAt({ free: [x, 0, z] })];
    const finger = await p.finger();
    await finger.down(from);
    for (let i = 1; i <= 8; i++) await finger.move([from[0] + ((to[0] - from[0]) * i) / 8, from[1] + ((to[1] - from[1]) * i) / 8]);
    await finger.up();
  };
  const lies = async (p: Player, id: string) => {
    const { location } = await p.thing(id);
    return "free" in location ? { x: Math.round(location.free[0]), z: Math.round(location.free[2]), turn: location.turn } : null;
  };

  /** Clicks a card in hand, and then the first tunnel marked for it. */
  const tryCard = async (p: Player, n: number) => {
    await p.settle();
    const card = inZone(await p.things(), `hand-${(await p.probe()).viewer}`)[n]!;
    await press(p, await p.pointAt(card.id));
    await expect.poll(async () => (await p.markers()).length).toBeGreaterThan(0);
    const [marker] = await p.markers();
    await press(p, marker!.at);
    await expect(p.button("Confirm")).toBeEnabled();
    return card.id;
  };

  test(`No Way Out${where}: alone, a card is dragged, turned, moved, taken back and laid`, async ({ table }) => {
    test.slow();
    const [me] = await table.sitDown("No Way Out", 1, { phone });
    const p = me!;
    expect(loose(await p.things())).toHaveLength(1);
    expect(await waysOut(p)).toBe(5);
    await p.settle();
    // All three cards are there to be clicked, and on the screen.
    const hand = inZone(await p.things(), "hand-p1");
    expect(hand).toHaveLength(3);
    for (const { id } of hand) {
      const [x, y] = await p.pointAt(id);
      expect(x > 0 && x < (phone ? 390 : 1280) && y > 0 && y < (phone ? 844 : 800)).toBe(true);
    }

    // It lies where it's let go, as it was held: to the left of the den, and then below it.
    const id = hand[1]!.id;
    await drag(p, id, -8, 0);
    await expect.poll(() => lies(p, id)).toEqual({ x: -8, z: 0, turn: 0 });
    await drag(p, id, 0, 4);
    await expect.poll(() => lies(p, id)).toEqual({ x: 0, z: 4, turn: 0 });
    await p.button("Turn it").click();
    await expect.poll(async () => (await lies(p, id))?.turn).toBe(90);
    // Nowhere near the others, it goes back to where it was.
    const before = await lies(p, id);
    await drag(p, id, -14, -10);
    await expect(p.page.getByText("Put it beside the cards on the table.")).toBeVisible();
    expect(await lies(p, id)).toEqual(before);

    await p.button("Take it back").click();
    await expect.poll(async () => inZone(await p.things(), "hand-p1").map((t) => t.id)).toEqual(hand.map((t) => t.id));

    await tryCard(p, 1);
    await p.button("Confirm").click();
    await expect(p.button("Confirm")).toHaveCount(0);
    await expect.poll(async () => loose(await p.things()).length).toBe(2);
    await expect.poll(async () => inZone(await p.things(), "hand-p1").length).toBe(3);
  });

  test(`No Way Out${where}: with two, the other one sees a card while it's being tried`, async ({ table }) => {
    test.slow();
    const players = await table.sitDown("No Way Out", 2, { phone });
    const mover = await whoseTurn(players);
    const other = players.find((p) => p !== mover)!;
    await tryCard(mover, 0);
    await expect.poll(async () => loose(await other.things()).length).toBe(2);
    await expect(other.button("Confirm")).toHaveCount(0);
    await mover.button("Confirm").click();
    await expect.poll(async () => (await whoseTurn(players)) === other).toBe(true);
    // Nobody is shown the other's cards.
    const theirs = inZone(await other.things(), `hand-${(await mover.probe()).viewer}`);
    expect(theirs.map((t) => t.proto)).toEqual([null, null, null]);
  });
}
