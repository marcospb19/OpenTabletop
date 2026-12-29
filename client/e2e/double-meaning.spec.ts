// Double Meaning with four people: a clue typed in, a word clicked and then
// guessed, and a key that only the clue-givers see.

import { type Player, type Thing, expect, test, whoseTurn } from "./table";

const zoneOf = (t: Thing) => ("zone" in t.location ? t.location.zone : null);
const cellOf = (t: Thing) => ("cell" in t.location ? JSON.stringify(t.location.cell) : null);

/** A word nobody has guessed, of the kind a clue-giver's key says. */
async function wordOf(clueGiver: Player, kind: string): Promise<string> {
  const things = await clueGiver.things();
  const cells = things.filter((t) => t.proto === `key-${kind}`).map(cellOf);
  return things.find((t) => zoneOf(t) === "words" && t.state === "new" && cells.includes(cellOf(t)))!.text!;
}

const wordOn = async (p: Player, text: string) => (await p.things()).find((t) => t.text === text)!;

for (const phone of [false, true]) {
  test(`Double Meaning${phone ? " on phones" : ""}: a clue is typed, and a word is pointed at and then guessed`, async ({ table }) => {
    test.slow();
    const players = await table.sitDown("Double Meaning", 4, { phone });
    const giver = await whoseTurn(players);
    const team = giver === players[0] ? "red" : "blue";
    const guesser = players[team === "red" ? 2 : 3]!;
    const press = (p: Player, at: readonly [number, number]) => (phone ? p.page.touchscreen.tap(...at) : p.page.mouse.click(...at));

    // Only the clue-givers have the key.
    for (const [i, p] of players.entries()) {
      const key = (await p.things()).filter((t) => zoneOf(t) === "key");
      expect(key).toHaveLength(25);
      expect(key.every((t) => (t.proto !== null) === i < 2)).toBe(true);
    }
    // All the words are on the screen, for whoever guesses.
    for (const t of (await guesser.things()).filter((t) => zoneOf(t) === "words")) {
      expect(t.at[0]).toBeGreaterThan(0);
      expect(t.at[0]).toBeLessThan(phone ? 390 : 1280);
      expect(await guesser.canPick(t.id), `${t.text} can be clicked`).toBe(true);
    }

    // A clue that won't do stays there to be put right.
    const line = giver.page.getByRole("textbox");
    await line.fill("river");
    await line.press("Enter");
    await expect(giver.notice).toContainText("number");
    await expect(line).toHaveValue("river");
    await line.fill("zzz 2");
    await giver.button("Give clue").click();
    await expect(line).toHaveCount(0);
    await expect(guesser.status).toContainText("ZZZ 2: click a word");

    // Two of the team's own, the first after another was pointed at.
    const wrong = await wordOf(giver, "black");
    await guesser.settle();
    await press(guesser, await guesser.pointAt((await wordOn(guesser, wrong)).id));
    await expect(guesser.button(`Guess ${wrong}`)).toBeVisible();
    const right = await wordOf(giver, team);
    await guesser.settle();
    await press(guesser, await guesser.pointAt((await wordOn(guesser, right)).id));
    await guesser.button(`Guess ${right}`).click();
    for (const p of players) await expect.poll(async () => (await wordOn(p, right)).state).toBe(team);
    expect(zoneOf(await wordOn(guesser, wrong))).toBe("words");

    await guesser.button("End turn").click();
    const next = players[team === "red" ? 1 : 0]!;
    await expect(next.page.getByRole("textbox")).toBeVisible();
  });
}

test("Double Meaning can't start without a clue-giver and a guesser on each side", async ({ table }) => {
  const [host, ...others] = await table.sitDown("Double Meaning", 4, { start: false });
  await expect(host!.button("Start the game")).toBeEnabled();
  await others[2]!.page.getByRole("button", { name: "Spectate instead" }).click();
  await expect(host!.page.getByText("Waiting for 1 more player.")).toBeVisible();
  await others[2]!.button("Play as Red guesser 2").click();
  await expect(host!.page.getByText("Someone has to play as Blue guesser.")).toBeVisible();
  await expect(host!.button("Start the game")).toBeDisabled();
});
