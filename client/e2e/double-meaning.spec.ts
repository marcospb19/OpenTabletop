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

async function giveClue({ page }: Player, word: string, number: string) {
  await page.getByRole("textbox").fill(word);
  await page.getByRole("combobox").selectOption(number);
  await page.getByRole("button", { name: "Give clue" }).click();
}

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
    const number = giver.page.getByRole("combobox", { name: "How many words" });
    await line.fill("river 2");
    // Without a number, the browser goes to it.
    await line.press("Enter");
    await expect(number).toBeFocused();
    await expect(number).toHaveValue("");
    await number.selectOption("2");
    await giver.button("Give clue").click();
    await expect(giver.notice).toContainText("one word");
    await expect(line).toHaveValue("river 2");
    await expect(number).toHaveValue("2");
    await line.fill("zzz");
    if (phone) await giver.button("Give clue").click();
    else {
      // By keyboard alone.
      await number.selectOption("3");
      await line.press("Tab");
      await giver.page.keyboard.press("2");
      await giver.page.keyboard.press("Enter");
    }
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

test("Double Meaning: a half-typed clue outlasts a dropped connection and a new layout, but not being given", async ({ table }) => {
  test.slow();
  const players = await table.sitDown("Double Meaning", 4);
  const giver = await whoseTurn(players);
  const [me, them] = giver === players[0] ? [0, 1] : [1, 0];
  const line = giver.page.getByRole("textbox");
  const number = giver.page.getByRole("combobox");
  /** Guesses a word that's nobody's, which ends the turn. */
  const guessPlain = async (guesser: Player) => {
    await expect(guesser.status).toContainText("click a word");
    const word = await wordOf(giver, "plain");
    await guesser.settle();
    await guesser.page.mouse.click(...(await guesser.pointAt((await wordOn(guesser, word)).id)));
    await guesser.button(`Guess ${word}`).click();
    for (const p of players) await expect.poll(async () => (await wordOn(p, word))?.state).toBe("plain");
  };
  /** Closes the page's connection as soon as it has sent something next. */
  const dropAfterSending = () =>
    giver.page.evaluate(() => {
      const send = WebSocket.prototype.send;
      WebSocket.prototype.send = function (data) {
        WebSocket.prototype.send = send;
        send.call(this, data);
        this.close();
      };
    });

  // Refused, perhaps, but the page never hears.
  await line.fill("two words");
  await number.selectOption("3");
  await line.evaluate((it) => Object.assign(it, { old: true }));
  await dropAfterSending();
  await line.press("Enter");
  // Another field, in a panel that came again.
  await expect.poll(() => line.evaluate((it) => "old" in it)).toBe(false);
  await expect(line).toHaveValue("two words");
  await expect(number).toHaveValue("3");

  await giver.page.setViewportSize({ width: 600, height: 800 });
  await expect(giver.page.locator(".drawer")).toBeVisible();
  await expect(line).toHaveValue("two words");
  await expect(number).toHaveValue("3");
  await giver.page.setViewportSize({ width: 1280, height: 800 });
  await expect(giver.page.locator(".drawer")).toHaveCount(0);

  // Taken, but the page isn't told so.
  await line.fill("zzz");
  await dropAfterSending();
  await line.press("Enter");
  await guessPlain(players[me + 2]!);
  await giveClue(players[them]!, "yyy", "1");
  await guessPlain(players[them + 2]!);
  await expect(line).toHaveValue("");
  await expect(number).toHaveValue("");

  // And when it is told.
  await giveClue(giver, "xxx", "1");
  await guessPlain(players[me + 2]!);
  await giveClue(players[them]!, "www", "1");
  await guessPlain(players[them + 2]!);
  await expect(line).toHaveValue("");
  await expect(number).toHaveValue("");
});

test("Double Meaning can't start without a clue-giver and a guesser on each side", async ({ table }) => {
  const [host, ...others] = await table.sitDown("Double Meaning", 4, { start: false });
  await expect(host!.button("Start the game")).toBeEnabled();
  await others[2]!.page.getByRole("button", { name: "Spectate instead" }).click();
  await expect(host!.page.getByText("Waiting for 1 more player.")).toBeVisible();
  await others[2]!.button("Play as Red guesser 2").click();
  await expect(host!.page.getByText("Someone has to play as Blue guesser.")).toBeVisible();
  await expect(host!.button("Start the game")).toBeDisabled();
});
