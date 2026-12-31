// Risky Dice with the mouse and with a finger: clicking, tapping and dragging
// scoring dice to the selected area, rolling on, and securing points. What the dice show is up to the
// physics, so these play on past any bust.

import { type Player, expect, inZone, other, test, whoseTurn } from "./table";

/** The seats of the players, who sat down in turn. */
const SEATS: Record<string, string> = { Ana: "p1", Ben: "p2", Cleo: "p3" };

/** A place in the box of one of the players. */
const inBox = (of: Player, place: "tray" | "selected" | "set-aside") => `${place}-${SEATS[of.name]}`;

const CHOOSE = "Pick dice that score";

/** Dice that score together: a 1 or a 5, or else three of a kind. A first roll that's no bust has one or the other. */
async function scoring(p: Player): Promise<string[]> {
  const dice = inZone(await p.things(), inBox(p, "tray"));
  const single = dice.find((d) => d.value === 1 || d.value === 5);
  if (single) return [single.id];
  for (const d of dice) {
    const same = dice.filter((e) => e.value === d.value);
    if (same.length >= 3) return same.slice(0, 3).map((e) => e.id);
  }
  throw new Error(`nothing scores in ${dice.map((d) => d.value).join(" ")}`);
}

/** Has whoever's turn it is throw all six, until a throw isn't a bust; says who threw it. */
async function untilAChoice(players: readonly Player[], press: (p: Player) => Promise<void>): Promise<Player> {
  for (let i = 0; i < 10; i++) {
    const p = await whoseTurn(players);
    await press(p);
    // Either they choose, or the turn has passed.
    await expect
      .poll(async () => (await p.status.textContent())?.trim() === CHOOSE || !(await p.myTurn()), { timeout: 20_000 })
      .toBe(true);
    if (await p.myTurn()) return p;
  }
  throw new Error("ten busts in a row");
}

const idsIn = async (p: Player, zone: string) => inZone(await p.things(), zone).map((t) => t.id);
const countIn = async (p: Player, zone: string) => (await idsIn(p, zone)).length;

test("Risky Dice: drag dice, roll on, and secure points", async ({ table }) => {
  test.slow();
  const players = await table.sitDown("Risky Dice");
  const click = (p: Player) => p.button("Roll").click();

  const roller = await untilAChoice(players, click);
  await expect(roller.button("Roll")).toBeDisabled();
  await expect(roller.button("Secure")).toBeDisabled();
  const taken = await scoring(roller);
  // A click takes a die there, and another brings it back; dragging does too.
  await roller.choose(taken[0]!);
  await expect.poll(() => idsIn(roller, inBox(roller, "selected"))).toEqual([taken[0]]);
  await roller.choose(taken[0]!);
  await expect.poll(() => countIn(roller, inBox(roller, "selected"))).toBe(0);
  for (const id of taken) await roller.dragTo(id, { zone: inBox(roller, "selected") });
  for (const p of players) await expect.poll(() => countIn(p, inBox(roller, "selected"))).toBe(taken.length);
  await expect(roller.status).toHaveText(/^Roll on, or secure \d+( \(\d+ if you take more\))?$/);
  await roller.button(`Roll ${6 - taken.length} dice`).click();
  // Set aside for both to see, bust or not.
  for (const p of players) await expect.poll(() => countIn(p, inBox(roller, "set-aside"))).toBe(taken.length);
  await expect(roller.status).not.toHaveText("Rolling…", { timeout: 20_000 });

  // Whoever has a choice next secures points.
  const still = (await roller.myTurn()) ? roller : null;
  const securer = still ?? (await untilAChoice(players, click));
  // A later roll of fewer dice can also score with a 1, a 5 or three of a kind only.
  for (const id of await scoring(securer)) {
    await securer.choose(id);
    await expect.poll(() => idsIn(securer, inBox(securer, "selected"))).toContain(id);
  }
  await securer.button(/^Secure \d+$/).click();
  await expect.poll(() => other(players, securer).myTurn()).toBe(true);
  for (const p of players) {
    await expect(p.log.filter({ hasText: /secures \d+, now at \d+/ })).toHaveCount(1);
    await expect.poll(() => countIn(p, inBox(securer, "tray"))).toBe(6);
  }
});

test("Risky Dice on a phone: a finger drags a die, a tap takes it back and there again, and a tap secures points", async ({ table }) => {
  test.slow();
  const players = await table.sitDown("Risky Dice", 2, { phone: true });
  const p = await untilAChoice(players, (p) => p.button("Roll").tap());
  const finger = await p.finger();
  for (const id of await scoring(p)) {
    await p.settle();
    const [x, y] = await p.pointAt(id);
    const [toX, toY] = await p.spotAt({ zone: inBox(p, "selected") });
    expect(toX).toBeGreaterThan(0);
    expect(toX).toBeLessThan(390);
    await finger.down([x, y]);
    for (let i = 1; i <= 10; i++) await finger.move([x + ((toX - x) * i) / 10, y + ((toY - y) * i) / 10]);
    await p.page.waitForTimeout(150);
    await finger.up();
    await expect.poll(() => idsIn(p, inBox(p, "selected"))).toContain(id);
  }
  const [die] = await idsIn(p, inBox(p, "selected"));
  for (const place of ["tray", "selected"] as const) {
    await p.settle();
    await p.page.touchscreen.tap(...(await p.pointAt(die!)));
    await expect.poll(() => idsIn(p, inBox(p, place))).toContain(die);
  }
  await p.button(/^Secure \d+$/).tap();
  await expect.poll(() => other(players, p).myTurn()).toBe(true);
});

/** Whether a player sees all of a box's tray. */
const sees = async (p: Player, of: Player) => {
  const dice = inZone(await p.things(), inBox(of, "tray"));
  return dice.length > 0 && dice.every(({ at: [x, y] }) => x > 0 && x < 1280 && y > 64 && y < 800);
};

/** How many boxes are on a player's table. */
const boxes = async (p: Player) => (await p.things()).filter((t) => t.proto === "floor").length;

test("Risky Dice: the camera goes to the box of whoever's turn it is, for each player from their own side", async ({ table }) => {
  const players = await table.sitDown("Risky Dice");
  const [ana, ben] = players as [Player, Player];
  for (const p of players) expect(await boxes(p)).toBe(2);
  // Until Ben's turn, however Ana's go.
  await untilAChoice([ana], (p) => p.button("Roll").click()).catch(() => {});
  if (await ana.myTurn()) {
    for (const p of players) await expect.poll(() => sees(p, ana)).toBe(true);
    for (const id of await scoring(ana)) await ana.choose(id);
    await ana.button(/^Secure \d+$/).click();
  }
  await expect.poll(() => ben.myTurn()).toBe(true);
  for (const p of players) {
    await expect.poll(() => sees(p, ben)).toBe(true);
    await p.settle();
  }
  // They sit across from each other: what's on Ben's left is on Ana's right.
  const across = async (p: Player) => {
    const [first, second] = inZone(await p.things(), inBox(ben, "tray"));
    return Math.sign(second!.at[0] - first!.at[0]);
  };
  expect(await across(ana)).toBe(-(await across(ben)));
  if (process.env.RISKY_SHOTS) for (const p of players) await p.page.screenshot({ path: `${process.env.RISKY_SHOTS}/two-${p.name}.png` });
  await ben.button("Whole table").click();
  await ben.settle();
  for (const p of players) await expect.poll(() => sees(ben, p)).toBe(true);
  if (process.env.RISKY_SHOTS) await ben.page.screenshot({ path: `${process.env.RISKY_SHOTS}/two-whole.png` });
});

test("Risky Dice for three: three boxes round the table, and everyone sees the one whose turn it is", async ({ table }) => {
  test.slow();
  const players = await table.sitDown("Risky Dice", 3);
  const [ana, ben] = players as [Player, Player, Player];
  for (const p of players) expect(await boxes(p)).toBe(3);
  for (const p of players) await expect.poll(() => sees(p, ana)).toBe(true);
  // Ana's turn passes, a bust or secured, to Ben, whose box is 120° round from Cleo's.
  const first = await untilAChoice([ana], (p) => p.button("Roll").click()).catch(() => null);
  if (first) {
    for (const id of await scoring(ana)) await ana.choose(id);
    await ana.button(/^Secure \d+$/).click();
  }
  await expect.poll(() => ben.myTurn()).toBe(true);
  for (const p of players) await expect.poll(() => sees(p, ben)).toBe(true);
  // His dice can be thrown, and land in his box.
  await ben.button("Roll").click();
  await expect(ben.status).not.toHaveText("Rolling…", { timeout: 20_000 });
  for (const p of players) {
    await p.settle();
    await expect.poll(() => sees(p, ben)).toBe(true);
    if (process.env.RISKY_SHOTS) await p.page.screenshot({ path: `${process.env.RISKY_SHOTS}/three-${p.name}.png` });
  }
  // The whole table shows the three boxes.
  await ana.button("Whole table").click();
  await ana.settle();
  for (const p of players) await expect.poll(() => sees(ana, p)).toBe(true);
  if (process.env.RISKY_SHOTS) await ana.page.screenshot({ path: `${process.env.RISKY_SHOTS}/three-whole.png` });
});
