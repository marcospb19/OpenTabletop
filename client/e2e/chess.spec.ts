import { type Player, type Thing, expect, test } from "./table";

const cell = (col: number, row: number) => ({ zone: "board", cell: { col, row } });
const at = (things: Thing[], col: number, row: number) =>
  things.find((t) => "cell" in t.location && t.location.cell.col === col && t.location.cell.row === row);

/** The piece on a square, as this player sees it. */
async function pieceOn(player: Player, col: number, row: number) {
  const piece = at(await player.things(), col, row);
  expect(piece, `a piece on ${"abcdefgh"[col]}${row + 1}`).toBeTruthy();
  return piece!;
}

test("moves by dragging and by choosing, and shows both players", async ({ table }) => {
  const [white, black] = await table.sitDown("Chess");
  await expect(white!.status).toHaveText("Your move");
  await expect(black!.status).toHaveText("White to move");

  // White drags e2 to e4.
  const pawn = await pieceOn(white!, 4, 1);
  expect(pawn.proto).toBe("white-pawn");
  await white!.dragTo(pawn.id, cell(4, 3));
  await expect.poll(async () => (await white!.thing(pawn.id)).location).toEqual(cell(4, 3));
  await expect.poll(async () => (await at(await black!.things(), 4, 3))?.proto).toBe("white-pawn");
  await expect(black!.status).toHaveText("Your move");

  // Black clicks e7: two squares are marked; a click on e5 moves it there.
  const theirs = await pieceOn(black!, 4, 6);
  const marked = await black!.markersFor(theirs.id);
  expect(marked.map((m) => m.location).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)))).toEqual([cell(4, 4), cell(4, 5)]);
  await black!.clickMarker(marked.find((m) => "cell" in m.location && m.location.cell.row === 4)!);
  await expect.poll(async () => (await at(await white!.things(), 4, 4))?.proto).toBe("black-pawn");
  await expect.poll(async () => (await black!.markers()).length).toBe(0);
});

test("refuses an illegal drop and puts the piece back", async ({ table }) => {
  const [white] = await table.sitDown("Chess");
  const pawn = await pieceOn(white!, 3, 1);
  await white!.dragTo(pawn.id, cell(3, 5));
  await expect(white!.notice).toBeVisible();
  await white!.settle();
  expect((await white!.thing(pawn.id)).location).toEqual(cell(3, 1));
  await expect(white!.status).toHaveText("Your move");
});

test("Escape clears the markers", async ({ table }) => {
  const [white] = await table.sitDown("Chess");
  const knight = await pieceOn(white!, 6, 0);
  expect(await white!.markersFor(knight.id)).toHaveLength(2);
  await white!.page.keyboard.press("Escape");
  await expect.poll(async () => (await white!.markers()).length).toBe(0);
});

test("the camera sits behind each player's own pieces", async ({ table }) => {
  const [white, black] = await table.sitDown("Chess");
  // Each side's own back rank is nearer the bottom of their screen.
  const height = async (p: Player, row: number) => (await pieceOn(p, 0, row)).at[1];
  expect(await height(white!, 0)).toBeGreaterThan(await height(white!, 7));
  expect(await height(black!, 7)).toBeGreaterThan(await height(black!, 0));
});
