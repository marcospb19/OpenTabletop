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

test("the light comes from behind every player, on the cards they hold up", async ({ table }) => {
  const players = await table.sitDown("Crazy Eights", 4);
  // Over the right shoulder, from whichever side of the table they sit at.
  for (const p of players) expect((await p.probe()).sun, p.name).toBeCloseTo(29.7, 1);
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

for (const game of ["Chess", "Risky Dice"]) {
  test(`${game}: the table isn't built again when the connection comes back`, async ({ table }) => {
    const [ana] = (await table.sitDown(game, 2, { start: false })) as [Player];
    const same = () => ana.page.evaluate(() => window.table === (window as { kept?: unknown }).kept);
    const keep = () => ana.page.evaluate(() => void ((window as { kept?: unknown }).kept = window.table));
    await expect.poll(() => ana.page.evaluate(() => !!window.table)).toBe(true);
    await keep();
    await begin(ana);
    // Risky Dice lays its table for whoever sat down; in others it's there already.
    expect(await same()).toBe(game === "Chess");
    await keep();

    // The page's socket is found as it next asks for something, and then closed under it.
    await ana.page.evaluate(() => {
      const send = WebSocket.prototype.send;
      WebSocket.prototype.send = function (data) {
        (window as { socket?: WebSocket }).socket = this;
        send.call(this, data);
      };
    });
    const mine = inZone(await ana.things(), game === "Chess" ? "board" : "tray-p1").at(0)!;
    await ana.choose(mine.id);
    await expect.poll(() => ana.page.evaluate(() => !!(window as { socket?: WebSocket }).socket)).toBe(true);
    await ana.settle();
    const again = ana.page.waitForEvent("websocket", (ws) => ws.url().endsWith("/ws"));
    await ana.page.evaluate(() => (window as { socket?: WebSocket }).socket!.close());
    const socket = await again;
    await socket.waitForEvent("framereceived", (f) => String(f.payload).includes('"type":"update"'));
    await ana.settle();
    expect((await ana.things()).length).toBeGreaterThan(0);
    expect(await same()).toBe(true);
  });
}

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

  test("resigning is a small button at the top, which asks first", async ({ table }) => {
    const [red, blue] = await table.sitDown("Hex", 2, { phone: true });
    const resign = red!.page.locator(".top").getByRole("button", { name: "Resign", exact: true });
    const sure = red!.button("Yes, resign");
    const box = (await resign.boundingBox())!;
    expect(box.width, "just the icon").toBeLessThan(50);

    // Tapped by accident, even twice at once, it only asks, and then it stops asking.
    await resign.dblclick();
    await expect(sure).toHaveText("Sure?");
    await expect(sure).toHaveCSS("background-color", "rgb(181, 47, 53)");
    await expect(resign).toBeVisible({ timeout: 6000 });
    await expect(blue!.page.locator(".result")).toHaveCount(0);

    await red!.confirm("Resign", "Yes, resign");
    await expect(blue!.page.getByRole("heading", { name: "You won!" })).toBeVisible();
  });

  test("computers don't play on their own: someone has to take a side", async ({ table }) => {
    const [ana] = await table.sitDown("Four in a Row", 1, { start: false, phone: true });
    const start = ana!.button("Start the game");
    await ana!.button("Add computer as Yellow").click();
    await expect(start).toBeEnabled();
    await ana!.button("Spectate instead").click();
    await expect(ana!.page.getByText("Waiting for 1 more player.")).toBeVisible();
    await ana!.button("Add computer as Red").click();
    await expect(ana!.page.getByText("At least one person has to play.")).toBeVisible();
    await expect(start).toBeDisabled();
    await ana!.button("Remove Computer 2 from Red").click();
    await ana!.button("Play as Red").click();
    await expect(start).toBeEnabled();
  });

  test("playing again without enough players opens the room, which says what's missing", async ({ table }) => {
    const [host, ben] = await table.sitDown("Chess", 2, { phone: true });
    await host!.confirm("Resign", "Yes, resign");
    await ben!.button("Sides").click();
    await ben!.button("Spectate instead").click();
    await expect(ben!.button("Play as Black")).toBeVisible();
    await host!.button("Play again").click();
    await expect(host!.page.getByText("Waiting for 1 more player.")).toBeVisible();
    await ben!.button("Play as Black").click();
    await host!.page.locator(".lobby").getByRole("button", { name: "Play again" }).click();
    await expect(host!.page.locator(".status.mine")).toBeVisible();
  });

  test("in the room, the players line up, and no button covers a side's name", async ({ table }) => {
    const [ana] = await table.sitDown("Arcana", 2, { start: false, phone: true });
    await ana!.button("Add computer as Player 3").click();
    const rows = ana!.page.locator(".slot");
    await expect(rows.locator(".who")).toHaveCount(3);
    const lefts = await rows.locator(".who").evaluateAll((all) => all.map((e) => Math.round(e.getBoundingClientRect().left)));
    expect(new Set(lefts).size, `${lefts}`).toBe(1);
    // The last is open, with a button for a computer and one to play.
    const name = (await rows.last().locator(".side").boundingBox())!;
    const button = (await rows.last().getByRole("button").first().boundingBox())!;
    expect(button.x).toBeGreaterThan(name.x + name.width);
  });
});

test("the table is drawn while something on it moves, and not while it lies still", async ({ table }) => {
  const [ana] = await table.sitDown("Chess");
  const drawn = async () => (await ana!.probe()).drawn;
  /** Waits until it hasn't been drawn for half a second. */
  const asleep = async () => {
    let last = -1;
    await expect
      .poll(async () => last === (last = await drawn()), { intervals: [500], message: "the table to be left alone" })
      .toBe(true);
  };
  await ana!.settle();
  await asleep();

  // A pawn under the mouse rises, all the way, and stays up.
  const pawn = (await pawnOn(ana!, 4, 1))!;
  await ana!.page.mouse.move(...(await ana!.pointAt(pawn.id)));
  await expect.poll(async () => (await ana!.thing(pawn.id)).at[1]).toBeLessThan(pawn.at[1] - 3);
  await asleep();

  // Turned by the camera's own inertia, the table comes to rest too.
  const before = (await ana!.probe()).sun;
  await ana!.page.mouse.move(200, 600);
  await ana!.page.mouse.down({ button: "right" });
  await ana!.page.mouse.move(320, 600, { steps: 5 });
  await ana!.page.mouse.up({ button: "right" });
  await expect.poll(async () => Math.abs((await ana!.probe()).sun - before)).toBeGreaterThan(5);
  await asleep();
});
