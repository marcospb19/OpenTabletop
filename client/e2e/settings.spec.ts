// What a player sets for themselves, behind the cog along the top.

import { expect, test } from "./table";

test("a table covered with something else stays so after a reload, for that player alone", async ({ table }) => {
  const [ana, ben] = await table.sitDown("Crazy Eights");
  const settings = ana!.button("Settings");
  await settings.click();
  await expect(ana!.page.getByRole("radio", { name: "Green felt" })).toBeChecked();
  for (const top of ["Red leather", "Blue linen", "Black marble", "Slate", "Cork", "Purple velvet", "Walnut"]) {
    await ana!.page.getByText(top).click();
    await expect(ana!.page.getByRole("radio", { name: top })).toBeChecked();
  }
  // Closed by a press anywhere else, or by Escape.
  await ana!.page.mouse.click(400, 300);
  await expect(ana!.page.getByRole("radio")).toHaveCount(0);

  await ana!.page.reload();
  await ana!.page.waitForFunction(() => (window.table?.probe().objects.length ?? 0) > 0);
  await settings.click();
  await expect(ana!.page.getByRole("radio", { name: "Walnut" })).toBeChecked();
  await ana!.page.keyboard.press("Escape");
  await expect(ana!.page.getByRole("radio")).toHaveCount(0);

  await ben!.button("Settings").click();
  await expect(ben!.page.getByRole("radio", { name: "Green felt" })).toBeChecked();
});
