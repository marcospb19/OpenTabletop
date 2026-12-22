// A turn or two of every game, played with the mouse: pick something up, see
// where it may go, and put it there by dragging or by clicking a marker. What
// one player does, the other sees.

import type { Location } from "../src/lib/protocol";
import { type Player, type Thing, expect, inZone, landed, other, test, whoseTurn } from "./table";

/** What this player's seat owns, by the pack's names: `white-pawn` is White's. */
async function mine(p: Player): Promise<Thing[]> {
  const { viewer, objects } = await p.probe();
  return objects.filter((t) => t.proto?.startsWith(`${viewer}-`));
}

/** The cards or tiles in this player's own hand: the ones they can see. */
async function hand(p: Player): Promise<Thing[]> {
  const things = (await p.things()).filter((t) => "zone" in t.location && t.location.zone.startsWith("hand") && t.proto);
  const zone = things[0] && "zone" in things[0].location ? things[0].location.zone : "";
  return inZone(things, zone);
}

/** How many things this player sees where `to` says. */
const countAt = async (p: Player, to: Location) => (await p.things()).filter((t) => landed(t.location, to)).length;

/**
 * The player whose turn it is moves the first of `candidates` that can go
 * anywhere: by dragging it onto its first marker, or by clicking the marker.
 * Both players then see it there.
 */
async function playOne(players: readonly Player[], mover: Player, candidates: readonly Thing[], how: "drag" | "click") {
  const { id, markers } = await mover.firstMovable(candidates.map((t) => t.id));
  const to = markers[0]!.location;
  const before = await Promise.all(players.map((p) => countAt(p, to)));
  if (how === "click") await mover.clickMarker(markers[0]!);
  else {
    await mover.page.keyboard.press("Escape");
    await mover.drag(id, markers[0]!.at);
  }
  // Everyone sees one more thing there. (It may get a new name on the way.)
  for (const [i, p] of players.entries()) {
    await expect.poll(() => countAt(p, to), { message: `${p.name} sees it at ${JSON.stringify(to)}` }).toBe(before[i]! + 1);
  }
  // And as many things as each other: none left behind under an old name.
  const total = (await mover.things()).length;
  for (const p of players) await expect.poll(async () => (await p.things()).length, { message: `${p.name}'s count of things` }).toBe(total);
  return to;
}

/** The two take a turn each: the first by dragging, the second by clicking a marker. */
async function aTurnEach(players: readonly Player[], candidates: (p: Player) => Promise<Thing[]>) {
  const first = await whoseTurn(players);
  await playOne(players, first, await candidates(first), "drag");
  const second = await whoseTurn(players);
  expect(second, "the turn passes").not.toBe(first);
  await playOne(players, second, await candidates(second), "click");
}

test("Checkers", async ({ table }) => {
  const players = await table.sitDown("Checkers");
  // The front row first: only it can move at the start.
  const front = async (p: Player) =>
    (await mine(p)).sort((a, b) => Math.abs(row(a) - 3.5) - Math.abs(row(b) - 3.5));
  await aTurnEach(players, front);
});

test("Four in a Row: discs go into the upright frame", async ({ table }) => {
  const players = await table.sitDown("Four in a Row");
  await aTurnEach(players, mine);
  // Both discs fell as far as they could: each column fills from the bottom.
  const discs = (await players[0]!.things()).filter((t) => "cell" in t.location);
  expect(discs).toHaveLength(2);
  const col = (t: Thing) => ("cell" in t.location ? t.location.cell.col : -1);
  for (const d of discs) expect(row(d)).toBe(discs.filter((e) => col(e) === col(d) && row(e) < row(d)).length);
});

test("Four in a Row: four down a column wins, and the host can play again", async ({ table }) => {
  const players = await table.sitDown("Four in a Row");
  const [first, second] = [await whoseTurn(players), other(players, await whoseTurn(players))];
  const into = async (p: Player, col: number) => {
    const { markers } = await p.firstMovable((await mine(p)).filter((t) => !("cell" in t.location)).map((t) => t.id));
    const marker = markers.find((m) => "cell" in m.location && m.location.cell.col === col);
    expect(marker, `a marker in column ${col}`).toBeTruthy();
    await p.clickMarker(marker!);
    await expect(other(players, p).page.locator(".status.mine")).toBeVisible();
  };
  for (let i = 0; i < 3; i++) {
    await into(first, 0);
    await into(second, 1);
  }
  const { markers } = await first.firstMovable((await mine(first)).filter((t) => !("cell" in t.location)).map((t) => t.id));
  await first.clickMarker(markers.find((m) => "cell" in m.location && m.location.cell.col === 0)!);
  await expect(first.page.getByRole("heading", { name: "You won!" })).toBeVisible();
  await expect(second.page.getByRole("heading", { name: `${first.name} won` })).toBeVisible();
  await players[0]!.button("Play again").click();
  await expect.poll(async () => (await players[1]!.things()).filter((t) => "cell" in t.location).length).toBe(0);
});

test("Hexbugs", async ({ table }) => {
  const players = await table.sitDown("Hexbugs");
  await aTurnEach(players, mine);
});

test("Dominoes", async ({ table }) => {
  const players = await table.sitDown("Dominoes");
  // A tile from the hand; with none to play, one from the boneyard.
  const tiles = async (p: Player) => [...(await hand(p)), ...inZone(await p.things(), "boneyard").slice(-1)];
  const first = await whoseTurn(players);
  const to = await playOne(players, first, await tiles(first), "drag");
  expect("free" in to, "a tile goes on the bare table").toBe(true);
});

test("Crazy Eights", async ({ table }) => {
  const players = await table.sitDown("Crazy Eights");
  // A card from the hand; with none to play, the top of the stock.
  const cards = async (p: Player) => [...(await hand(p)), ...inZone(await p.things(), "stock").slice(-1)];
  const first = await whoseTurn(players);
  await playOne(players, first, await cards(first), "click");
});

test("Crazy Eights: a card dragged along the hand moves there", async ({ table }) => {
  const [ana] = await table.sitDown("Crazy Eights");
  const cards = await hand(ana!);
  const [card, last] = [cards[0]!, cards.at(-1)!];
  await ana!.drag(card.id, last.at);
  await expect
    .poll(async () => (await hand(ana!)).map((c) => c.id).indexOf(card.id), { message: "the card's place in the hand" })
    .toBe(cards.length - 1);
});

test("Goofspiel: both bid at once, then the bids show", async ({ table }) => {
  const players = await table.sitDown("Goofspiel");
  for (const p of players) {
    await expect(p.page.locator(".status.mine")).toBeVisible();
    const { markers } = await p.firstMovable((await hand(p)).map((c) => c.id));
    expect(markers.map((m) => m.location)).toEqual([{ zone: `bid-${(await p.probe()).viewer}` }]);
    await p.clickMarker(markers[0]!);
    await expect(p.page.locator(".status.mine")).toHaveCount(0);
  }
  await expect(players[0]!.log.first()).toBeVisible();
  // Each now sees the other's bid face up.
  await expect
    .poll(async () => (await players[0]!.things()).filter((t) => "zone" in t.location && t.location.zone.startsWith("spent") && t.proto).length)
    .toBeGreaterThanOrEqual(2);
});

test("Five Dice: roll with the button, keep a die, roll with R", async ({ table }) => {
  const players = await table.sitDown("Five Dice");
  const mover = await whoseTurn(players);
  await expect(mover.status).toHaveText("Roll the dice");
  await mover.button("Roll").click();
  const landedDice = async (p: Player) => {
    await expect.poll(async () => (await p.things()).every((d) => !d.rolling && d.value !== null), { timeout: 15_000 }).toBe(true);
    await p.settle();
  };
  await landedDice(mover);
  await expect(mover.status).toHaveText("Keep dice and roll again, or score");

  // Keep one: drag it onto the kept row.
  const die = inZone(await mover.things(), "tray")[0]!;
  const { markers } = await mover.firstMovable([die.id]);
  await mover.page.keyboard.press("Escape");
  await mover.drag(die.id, markers.find((m) => "zone" in m.location && m.location.zone === "kept")!.at);
  await expect.poll(async () => ("zone" in (await mover.thing(die.id)).location ? (await mover.thing(die.id)).location : null)).toMatchObject({ zone: "kept" });
  await expect.poll(async () => inZone(await other(players, mover).things(), "kept").length).toBe(1);

  // R over a die in the tray throws the tray's dice; the kept one stays.
  const kept = (await mover.thing(die.id)).value;
  const loose = inZone(await mover.things(), "tray")[0]!;
  await mover.settle();
  await mover.page.mouse.move(...(await mover.pointAt(loose.id)));
  await mover.page.keyboard.press("r");
  await expect(mover.button(/^Roll again \(1 left\)/)).toBeVisible();
  await landedDice(mover);
  expect((await mover.thing(die.id)).value).toBe(kept);
});

const row = (t: Thing) => ("cell" in t.location ? t.location.cell.row : -1);
