// A player leaves while the table waits for them, and someone watching steps in.

import { expect, test } from "./table";

test("an empty side can be taken over even on its turn", async ({ table }) => {
  const [ana, ben] = await table.sitDown("Borrowed Words", 2);
  const page = await table.newPage("Watcher");
  await page.goto(`/${new URL(ana!.page.url()).hash}`);
  await page.getByPlaceholder("What should we call you?").fill("Zoe");
  await page.getByRole("button", { name: "Join the room" }).click();
  await expect(page.getByText("1 spectating, including you")).toBeVisible();

  await ben!.page.getByRole("button", { name: "Leave room" }).click();
  await page.getByRole("button", { name: "Take over" }).click();
  await expect(page.getByText(/^Make a clue for /).first()).toBeVisible();
});
