// Borrowed Words with three people: words clicked and dragged into a clue, which
// the others then see just as it was laid out, and guess at in secret.

import { type Player, type Thing, expect, test } from "./table";

const PHONE = { width: 390, height: 844 };

const cellOf = (t: Thing) => ("cell" in t.location ? t.location.cell : { col: -1, row: -1 });

/** What's in one of the places on a player's own desk, the nearest line first, from the left. */
async function onDesk(p: Player, place: "tiles" | "clue" | "books" | "choices" | "guesses"): Promise<Thing[]> {
  const { viewer, objects } = await p.probe();
  const order = (t: Thing) => cellOf(t).row * 100 + cellOf(t).col;
  return objects.filter((t) => "zone" in t.location && t.location.zone === `${place}-${viewer}`).sort((a, b) => order(a) - order(b));
}

/** The sheet is above the tray, whose tiles are on rows up to 8. */
const onSheet = async (p: Player) => (await onDesk(p, "tiles")).filter((t) => cellOf(t).row > 8);
const inTray = async (p: Player) => (await onDesk(p, "tiles")).filter((t) => cellOf(t).row <= 8);
const laidOut = (things: readonly Thing[]) => things.map((t) => ({ text: t.text, ...cellOf(t) }));

for (const phone of [false, true]) {
  test(`Borrowed Words${phone ? " on phones" : ""}: a clue is made, taken back, read and guessed`, async ({ table }) => {
    test.slow();
    const players = await table.sitDown("Borrowed Words", 3, { phone });
    const [ana, ben, cleo] = players as [Player, Player, Player];
    const press = async (p: Player, id: string) => {
      await p.settle();
      const at = await p.pointAt(id);
      await (phone ? p.page.touchscreen.tap(...at) : p.page.mouse.click(...at));
    };
    const carry = async (p: Player, id: string, col: number, row: number) => {
      const to = await p.spotAt({ zone: `tiles-${(await p.probe()).viewer}`, cell: { col, row } });
      if (!phone) return p.drag(id, to);
      await p.settle();
      const [x, y] = await p.pointAt(id);
      const finger = await p.finger();
      await finger.down([x, y]);
      for (let i = 1; i <= 8; i++) await finger.move([x + ((to[0] - x) * i) / 8, y + ((to[1] - y) * i) / 8]);
      await finger.up();
    };
    const useOne = async (p: Player) => {
      const count = (await onSheet(p)).length;
      await press(p, (await inTray(p))[0]!.id);
      await expect.poll(async () => (await onSheet(p)).length).toBe(count + 1);
    };

    // Everyone can read their own tiles and the four words, all of them on the screen, and nobody else's.
    const size = phone ? PHONE : { width: 1280, height: 800 };
    for (const p of players) {
      const mine = [...(await onDesk(p, "tiles")), ...(await onDesk(p, "books"))];
      expect(mine).toHaveLength(19);
      for (const { at: [x, y] } of mine) {
        expect(x > 0 && x < size.width && y > 0 && y < size.height).toBe(true);
      }
      expect((await p.things()).filter((t) => t.text !== undefined)).toHaveLength(19);
    }
    for (const t of await onDesk(ana, "tiles")) expect(await ana.canPick(t.id), `${t.text} can be reached`).toBe(true);

    // Two by clicking, and a third dragged between them.
    await expect(ana.button("Tap two words or more")).toBeDisabled();
    await useOne(ana);
    await useOne(ana);
    const [first, second] = await onSheet(ana);
    const third = (await inTray(ana))[0]!;
    await carry(ana, third.id, (cellOf(first!).col + cellOf(second!).col) / 2, cellOf(first!).row);
    await expect.poll(async () => (await onSheet(ana)).map((t) => t.text)).toEqual([first!.text, third.text, second!.text]);
    // One to a line of its own, further in.
    await carry(ana, second!.id, 10, 15);
    await expect.poll(async () => cellOf(await ana.thing(second!.id))).toEqual({ col: 10, row: 14 });
    // Clicked, one goes back.
    await press(ana, third.id);
    await expect.poll(async () => (await onSheet(ana)).length).toBe(2);
    const clue = laidOut(await onSheet(ana));

    await ana.button("My clue is ready").click();
    await expect(ana.status).toHaveText("Waiting for Blue and Green");
    await ana.button("Change my clue").click();
    await expect(ana.status).toHaveText(/^Make a clue for /);
    await ana.button("My clue is ready").click();
    for (const p of [ben, cleo]) {
      await useOne(p);
      await useOne(p);
      await p.button("My clue is ready").click();
    }

    for (const p of players) await expect.poll(async () => laidOut(await onDesk(p, "clue"))).toEqual(clue);
    await expect(ana.status).toHaveText("Your clue · waiting for Blue and Green");
    await expect(ben.status).toHaveText("Which word is Red's clue for?");
    const words = await onDesk(ben, "choices");
    expect(words).toHaveLength(4);
    await press(ben, words[0]!.id);
    await expect(ben.status).toHaveText(`You say ${words[0]!.text} · waiting for Green`);
    await press(ben, words[1]!.id);
    await expect(ben.status).toHaveText(`You say ${words[1]!.text} · waiting for Green`);
    await expect(ana.status).toHaveText("Your clue · waiting for Green");
    expect((await onDesk(cleo, "choices")).map((t) => t.state!.split("-")[0])).toEqual(["plain", "plain", "plain", "plain"]);

    await press(cleo, (await onDesk(cleo, "choices"))[1]!.id);
    for (const p of players) {
      await expect(p.status).toHaveText(/^It was .*got it$/);
      expect((await onDesk(p, "guesses")).map((t) => t.state).sort()).toEqual(["p2", "p3"]);
    }
    // The next one comes on its own.
    await expect(ana.status).toHaveText("Which word is Blue's clue for?");
  });
}
