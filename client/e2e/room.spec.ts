// What every game shares: the sandbox, watching, coming back after a reload,
// and a phone's touch screen.

import { Player, type Thing, begin, expect, inZone, landed, test, whoseTurn } from "./table";

const pawnOn = async (p: Player, col: number, row: number) =>
  (await p.things()).find((t) => "cell" in t.location && t.location.cell.col === col && t.location.cell.row === row);

test("in the sandbox, cards turn over with F and go anywhere", async ({ table }) => {
  const [ana] = await table.sitDown("Crazy Eights", 2, { start: false });
  await ana!.page.getByRole("switch").click();
  await expect(ana!.page.getByText("Sandbox: anything can be moved anywhere")).toBeVisible();
  await begin(ana!);

  // F over the stock's top card turns it face up.
  const top = inZone(await ana!.things(), "stock").at(-1)!;
  expect(top.faceUp).toBe(false);
  await ana!.settle();
  await ana!.page.mouse.move(...(await ana!.pointAt(top.id)));
  await ana!.page.keyboard.press("f");
  await expect.poll(async () => (await ana!.thing(top.id)).faceUp).toBe(true);

  // Dropped on the bare cloth, it stays there.
  const card = inZone(await ana!.things(), "stock").at(-1)!;
  const cloth = await ana!.spotAt({ free: [-25, 0, 12] });
  await ana!.drag(card.id, cloth);
  await expect.poll(async () => "free" in (await ana!.thing(card.id)).location).toBe(true);
  await expect(ana!.notice).toHaveCount(0);
});

test("a card drawn into a hand someone else can't see leaves nothing behind", async ({ table }) => {
  const [ana, ben] = await table.sitDown("Crazy Eights", 2, { start: false });
  await ana!.page.getByRole("switch").click();
  await begin(ana!);
  const handOf = async (p: Player) => inZone(await p.things(), "hand-p1").length;
  const dealt = await handOf(ana!);

  // Ana takes the stock's top card into her hand. Ben's names for her cards
  // all change, so he can't tell which is new.
  const top = inZone(await ana!.things(), "stock").at(-1)!;
  await ana!.dragTo(top.id, { zone: "hand-p1" });
  await expect.poll(() => handOf(ana!)).toBe(dealt + 1);
  await expect.poll(() => handOf(ben!)).toBe(dealt + 1);
  expect((await ben!.things()).length).toBe((await ana!.things()).length);
});

test("a card an opponent draws glides from the stock to their hand", async ({ table }) => {
  const [ana, ben] = await table.sitDown("Crazy Eights", 2, { start: false });
  await ana!.page.getByRole("switch").click();
  await begin(ana!);
  const top = inZone(await ana!.things(), "stock").at(-1)!;
  await ben!.settle();
  const stock = inZone(await ben!.things(), "stock").at(-1)!.at;

  // Looks at Ben's table as the update that grows her hand comes in, before
  // anything has had a frame to move.
  const dealt = inZone(await ben!.things(), "hand-p1").length;
  await ben!.page.evaluate((dealt) => {
    const table = window.table!;
    const setView = table.setView.bind(table);
    const seen = new Promise<[number, number][]>((resolve) => {
      table.setView = (...view) => {
        setView(...view);
        const hand = table.probe().objects.filter((o) => "zone" in o.location && o.location.zone === "hand-p1");
        if (hand.length > dealt) resolve(hand.map((o) => o.at));
      };
    });
    Object.assign(window, { seen });
  }, dealt);
  await ana!.dragTo(top.id, { zone: "hand-p1" });
  const nearest = (cards: [number, number][]) => Math.min(...cards.map(([x, y]) => Math.hypot(x - stock[0], y - stock[1])));
  const first = nearest(await ben!.page.evaluate(() => (window as unknown as { seen: Promise<[number, number][]> }).seen));
  await ben!.settle();
  const last = nearest(inZone(await ben!.things(), "hand-p1").map((t) => t.at));
  expect(first, "one card of the hand sets out from the stock").toBeLessThan(last / 4);
});

test("someone watching sees the moves but can't touch", async ({ table }) => {
  const [white] = await table.sitDown("Chess");
  const page = await table.newPage("Cleo");
  await page.goto(`/${new URL(white!.page.url()).hash}`);
  await page.getByPlaceholder("What should we call you?").fill("Cleo");
  await page.getByRole("button", { name: "Join the room" }).click();
  const cleo = new Player(page, "Cleo");
  await page.waitForFunction(() => (window.table?.probe().objects.length ?? 0) > 0);
  await expect(cleo.status).toHaveText("White to move");

  // Cleo's clicks do nothing.
  const theirs = (await pawnOn(cleo, 4, 1))!;
  await cleo.settle();
  const [x, y] = await cleo.pointAt(theirs.id);
  await page.mouse.click(x, y);
  await page.waitForTimeout(500);
  expect(await cleo.markers()).toHaveLength(0);
  expect((await cleo.probe()).selected).toBeNull();

  // White's move shows up for her.
  const pawn = (await pawnOn(white!, 4, 1))!;
  await white!.dragTo(pawn.id, { zone: "board", cell: { col: 4, row: 3 } });
  await expect.poll(async () => (await pawnOn(cleo, 4, 3))?.proto).toBe("white-pawn");
});

test("a reload comes back to the same seat and game", async ({ table }) => {
  const [white, black] = await table.sitDown("Chess");
  const pawn = (await pawnOn(white!, 4, 1))!;
  await white!.dragTo(pawn.id, { zone: "board", cell: { col: 4, row: 3 } });
  await expect(black!.status).toHaveText("Your move");

  await black!.page.reload();
  await black!.page.waitForFunction(() => (window.table?.probe().objects.length ?? 0) > 0);
  await expect(black!.status).toHaveText("Your move");
  expect((await pawnOn(black!, 4, 3))?.proto).toBe("white-pawn");
  expect((await black!.probe()).viewer).toBe("black");

  // And can still move.
  const theirs = (await pawnOn(black!, 4, 6))!;
  await black!.dragTo(theirs.id, { zone: "board", cell: { col: 4, row: 4 } });
  await expect.poll(async () => (await pawnOn(white!, 4, 4))?.proto).toBe("black-pawn");
});

test.describe("on a phone", () => {
  /** Taps a thing with a finger. */
  async function tap(p: Player, thing: Thing) {
    await p.settle();
    await p.page.touchscreen.tap(...(await p.pointAt(thing.id)));
  }

  test("a tap chooses, a tap on a marker plays", async ({ table }) => {
    const players = await table.sitDown("Crazy Eights", 2, { phone: true });
    const mover = await whoseTurn(players);
    const hand = (await mover.things()).filter((t) => "zone" in t.location && t.location.zone.startsWith("hand") && t.proto);
    for (const card of [...hand, inZone(await mover.things(), "stock").at(-1)!]) {
      await tap(mover, card);
      try {
        await expect.poll(async () => (await mover.markers()).length, { timeout: 1500 }).toBeGreaterThan(0);
      } catch {
        continue;
      }
      // (Played, or drawn when nothing could be: either way, it's there now.)
      const [marker] = await mover.markers();
      const there = async () => (await mover.things()).filter((t) => landed(t.location, marker!.location)).length;
      const before = await there();
      await mover.page.touchscreen.tap(...marker!.at);
      await expect.poll(there).toBe(before + 1);
      return;
    }
    throw new Error("no card could be played");
  });

  test("the side panels fold into a drawer", async ({ table }) => {
    const [ana] = await table.sitDown("Chess", 2, { phone: true });
    const drawer = ana!.page.locator(".drawer .handle");
    await expect(drawer).toBeVisible();
    await expect(ana!.page.locator("aside.right")).toHaveCount(0);
    await drawer.click();
    await expect(ana!.page.locator(".drawer-body")).toBeVisible();
  });
});
