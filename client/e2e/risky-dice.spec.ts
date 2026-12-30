// Risky Dice with the mouse and with a finger: clicking, tapping and dragging
// scoring dice to the selected area, rolling on, and banking. What the dice show is up to the
// physics, so these play on past any bust.

import { type Player, expect, inZone, other, test, whoseTurn } from "./table";

const CHOOSE = "Pick dice that score";

/** Dice that score together: a 1 or a 5, or else three of a kind. A first roll that's no bust has one or the other. */
async function scoring(p: Player): Promise<string[]> {
  const dice = inZone(await p.things(), "tray");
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

test("Risky Dice: drag dice, roll on, and bank", async ({ table }) => {
  test.slow();
  const players = await table.sitDown("Risky Dice");
  const click = (p: Player) => p.button("Roll").click();

  const roller = await untilAChoice(players, click);
  await expect(roller.button("Roll")).toBeDisabled();
  await expect(roller.button("Bank")).toBeDisabled();
  const taken = await scoring(roller);
  // A click takes a die there, and another brings it back; dragging does too.
  await roller.choose(taken[0]!);
  await expect.poll(() => idsIn(roller, "selected")).toEqual([taken[0]]);
  await roller.choose(taken[0]!);
  await expect.poll(() => countIn(roller, "selected")).toBe(0);
  for (const id of taken) await roller.dragTo(id, { zone: "selected" });
  for (const p of players) await expect.poll(() => countIn(p, "selected")).toBe(taken.length);
  await expect(roller.status).toHaveText(/^Roll on, or bank \d+( \(\d+ if you take more\))?$/);
  await roller.button(`Roll ${6 - taken.length} dice`).click();
  // Set aside for both to see, bust or not.
  for (const p of players) await expect.poll(() => countIn(p, "set-aside")).toBe(taken.length);
  await expect(roller.status).not.toHaveText("Rolling…", { timeout: 20_000 });

  // Whoever has a choice next banks.
  const still = (await roller.myTurn()) ? roller : null;
  const banker = still ?? (await untilAChoice(players, click));
  // A later roll of fewer dice can also score with a 1, a 5 or three of a kind only.
  for (const id of await scoring(banker)) {
    await banker.choose(id);
    await expect.poll(() => idsIn(banker, "selected")).toContain(id);
  }
  await banker.button(/^Bank \d+$/).click();
  await expect.poll(() => other(players, banker).myTurn()).toBe(true);
  for (const p of players) {
    await expect(p.log.filter({ hasText: /banks \d+, now at \d+/ })).toHaveCount(1);
    await expect.poll(() => countIn(p, "tray")).toBe(6);
  }
});

test("Risky Dice on a phone: a finger drags a die, a tap takes it back and there again, and a tap banks", async ({ table }) => {
  test.slow();
  const players = await table.sitDown("Risky Dice", 2, { phone: true });
  const p = await untilAChoice(players, (p) => p.button("Roll").tap());
  const finger = await p.finger();
  for (const id of await scoring(p)) {
    await p.settle();
    const [x, y] = await p.pointAt(id);
    const [toX, toY] = await p.spotAt({ zone: "selected" });
    expect(toX).toBeGreaterThan(0);
    expect(toX).toBeLessThan(390);
    await finger.down([x, y]);
    for (let i = 1; i <= 10; i++) await finger.move([x + ((toX - x) * i) / 10, y + ((toY - y) * i) / 10]);
    await p.page.waitForTimeout(150);
    await finger.up();
    await expect.poll(() => idsIn(p, "selected")).toContain(id);
  }
  const [die] = await idsIn(p, "selected");
  for (const zone of ["tray", "selected"]) {
    await p.settle();
    await p.page.touchscreen.tap(...(await p.pointAt(die!)));
    await expect.poll(() => idsIn(p, zone)).toContain(die);
  }
  await p.button(/^Bank \d+$/).tap();
  await expect.poll(() => other(players, p).myTurn()).toBe(true);
});
