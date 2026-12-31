// What a player sets for themselves, behind the cog along the top.

import { expect, test } from "./table";

test("a table covered with something else stays so after a reload, for that player alone", async ({ table }) => {
  const [ana, ben] = await table.sitDown("Crazy Eights");
  const settings = ana!.button("Settings");
  await settings.click();
  await expect(ana!.page.getByRole("radio", { name: "Green felt" })).toBeChecked();
  for (const top of ["Red leather", "Blue linen", "Black marble", "Slate", "Starry night", "Purple velvet", "Walnut"]) {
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

test("on a phone, held either way, the whole menu can be reached and the buttons leave the room's code alone", async ({ table }) => {
  // Chess has a button of its own along the top.
  const [ana] = await table.sitDown("Chess", 2, { phone: true });
  const page = ana!.page;
  for (const [width, height] of [[390, 844], [360, 740], [320, 568], [844, 390], [568, 320]] as const) {
    await page.setViewportSize({ width, height });
    await ana!.button("Settings").click();
    const menu = page.getByRole("group", { name: "Table" });
    await expect(menu).toBeInViewport({ ratio: 1 });
    await page.getByText("Purple velvet").click();
    await expect(page.getByRole("radio", { name: "Purple velvet" })).toBeChecked();
    await page.getByText("Green felt").click();
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    const code = (await page.locator(".code").boundingBox())!;
    const actions = (await page.locator(".actions").boundingBox())!;
    expect(code.x + code.width, `the code's end at ${width} wide`).toBeLessThanOrEqual(actions.x);
  }
});
