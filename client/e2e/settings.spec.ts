// What a player sets for themselves, behind the cog along the top.

import type { Page } from "@playwright/test";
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

test("picking a table again shows it another way, one step at a time, round to the first and kept after a reload", async ({ table }) => {
  const [ana] = await table.sitDown("Crazy Eights");
  const page = ana!.page;
  await ana!.button("Settings").click();
  // Which variant of the chosen table shows, of how many: only on one that has more than one.
  const count = page.locator(".count");
  await expect(page.getByRole("radio", { name: "Green felt" })).toBeChecked();
  await page.getByText("Green felt").click();
  await expect(count).toHaveCount(0);

  const walnut = page.getByRole("radio", { name: "Walnut" });
  await page.getByText("Walnut").click();
  await expect(walnut).toBeChecked();
  await expect(count).toHaveText("1/4");
  await expect(page.locator(".sample.walnut .count")).toBeVisible();
  await expect(walnut).toHaveAccessibleDescription("boards, 1 of 4");
  for (const shown of ["2/4", "3/4", "4/4", "1/4", "2/4"]) {
    await page.getByText("Walnut").click();
    await expect(count).toHaveText(shown);
  }
  // The picture too, and the number on it, pass a click on to the table it shows.
  await page.locator(".sample.walnut").click();
  await expect(count).toHaveText("3/4");
  await expect(walnut).toHaveAccessibleDescription("herringbone, 3 of 4");

  // Another table starts at its first, and the one before keeps the variant it was left at.
  await page.getByText("Red leather").click();
  await expect(count).toHaveText("1/3");
  await expect(page.locator(".sample.walnut .count")).toHaveCount(0);
  await expect(page.locator(".sample.walnut.herringbone")).toBeVisible();
  await page.getByText("Walnut").click();
  await expect(count).toHaveText("3/4");

  // By keys: arrows move to another table and choose it as it was; Space or Enter on the chosen one moves on.
  await walnut.focus();
  await page.keyboard.press("Space");
  await expect(count).toHaveText("4/4");
  await page.keyboard.press("Enter");
  await expect(count).toHaveText("1/4");
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("radio", { name: "Red leather" })).toBeChecked();
  await expect(count).toHaveText("1/3");
  await page.keyboard.press("ArrowLeft");
  await expect(walnut).toBeChecked();
  await expect(count).toHaveText("1/4");
  await page.keyboard.press("Enter");
  await expect(count).toHaveText("2/4");
  // Green felt has but one look.
  await page.getByText("Green felt").click();
  await page.getByText("Green felt").click();
  await expect(page.getByRole("radio", { name: "Green felt" })).toBeChecked();
  await expect(count).toHaveCount(0);
  const night = page.getByRole("radio", { name: "Starry night" });
  for (const said of ["clear, 1 of 4", "milky way, 2 of 4", "nebula, 3 of 4", "blue, 4 of 4", "clear, 1 of 4"]) {
    await page.getByText("Starry night").click();
    await expect(night).toHaveAccessibleDescription(said);
  }
  await page.getByText("Walnut").click();
  await expect(count).toHaveText("2/4");

  await page.reload();
  await page.waitForFunction(() => (window.table?.probe().objects.length ?? 0) > 0);
  await ana!.button("Settings").click();
  await expect(walnut).toBeChecked();
  await expect(count).toHaveText("2/4");
  await page.getByText("Red leather").click();
  await expect(count).toHaveText("1/3");
});

test("a table kept before there were variants, or a variant that's no more, is shown as well as can be", async ({ table }) => {
  const [ana] = await table.sitDown("Crazy Eights");
  const page = ana!.page;
  const count = page.locator(".count");
  for (const [variants, top, shown] of [
    [null, "Slate", "1/3"],
    ['{"slate": 2}', "Slate", "3/3"],
    ['{"slate": 3, "walnut": -1, "marble": "1", "leather": 1.5, "felt": 1}', "Slate", "1/3"],
    ["[2]", "Slate", "1/3"],
    ["not at all", "Slate", "1/3"],
  ] as const) {
    await page.evaluate((variants) => {
      localStorage.setItem("opentabletop.top", "slate");
      if (variants === null) localStorage.removeItem("opentabletop.variants");
      else localStorage.setItem("opentabletop.variants", variants);
    }, variants);
    await page.reload();
    await page.waitForFunction(() => (window.table?.probe().objects.length ?? 0) > 0);
    await ana!.button("Settings").click();
    await expect(page.getByRole("radio", { name: top })).toBeChecked();
    await expect(count, `kept: ${variants}`).toHaveText(shown);
    await page.keyboard.press("Escape");
  }
  await page.evaluate(() => localStorage.setItem("opentabletop.top", "cork"));
  await page.reload();
  await page.waitForFunction(() => (window.table?.probe().objects.length ?? 0) > 0);
  await ana!.button("Settings").click();
  await expect(page.getByRole("radio", { name: "Green felt" })).toBeChecked();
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

/** What the page's workers did, counted by `watchWorkers`. */
interface Workers {
  made: number;
  asked: string[];
}

/**
 * From the next load on, counts the workers made and what they're asked to draw. A worker
 * that's `stalled` never answers; with `none`, none can be made: the page draws itself.
 */
async function watchWorkers(page: Page, how: "working" | "stalled" | "none" = "working") {
  await page.addInitScript((how) => {
    const seen: Workers = { made: 0, asked: [] };
    (window as unknown as { workers: Workers }).workers = seen;
    const Made = window.Worker;
    window.Worker = class extends Made {
      constructor(...args: ConstructorParameters<typeof Worker>) {
        if (how === "none") throw new Error("No workers here");
        super(...args);
        seen.made++;
      }
      override postMessage(message: unknown, options?: Transferable[] | StructuredSerializeOptions) {
        seen.asked.push(String(message));
        if (how === "working") super.postMessage(message, options as StructuredSerializeOptions);
      }
    };
  }, how);
  await page.reload();
  await page.waitForFunction(() => (window.table?.probe().objects.length ?? 0) > 0);
}

const workers = (page: Page) => page.evaluate(() => (window as unknown as { workers: Workers }).workers);

/** The cover the menu says is chosen. */
async function chosen(page: Page) {
  const top = await page.locator("input[name=top]:checked").getAttribute("value");
  const count = page.locator(".count");
  const variant = (await count.count()) ? Number((await count.textContent())!.split("/")[0]) - 1 : 0;
  return { top, variant };
}

test("tables picked quickly are drawn in one worker, each once, and the last picked is what covers the table", async ({ table }) => {
  const [ana] = await table.sitDown("Crazy Eights");
  const page = ana!.page;
  await watchWorkers(page);
  await ana!.button("Settings").click();
  for (const top of ["Walnut", "Walnut", "Starry night", "Walnut", "Starry night", "Starry night", "Walnut", "Walnut"]) {
    await page.getByText(top).click();
  }
  for (let i = 0; i < 8; i++) await page.getByText(i % 3 ? "Starry night" : "Walnut").click();
  const last = await chosen(page);
  await expect.poll(async () => (await ana!.probe()).cover).toEqual(last);
  const { made, asked } = await workers(page);
  expect(made).toBe(1);
  expect(asked.length, `asked for ${asked.join(", ")}`).toBe(new Set(asked).size);
});

test("while a table is drawn the one before stays, and its picture says so; one drawn already shows at once", async ({ table }) => {
  const [ana] = await table.sitDown("Crazy Eights");
  const page = ana!.page;
  await watchWorkers(page, "stalled");
  await ana!.button("Settings").click();
  await page.getByText("Blue linen").click();
  await expect(page.locator(".count")).toHaveText("1/3");
  const sign = page.locator(".sample.linen .drawing");
  await expect(sign).toBeVisible();
  // Clear of the count.
  const [count, drawing] = [(await page.locator(".count").boundingBox())!, (await sign.boundingBox())!];
  expect(drawing.x >= count.x + count.width || drawing.y + drawing.height <= count.y).toBe(true);
  expect((await ana!.probe()).cover).toEqual({ top: "felt", variant: 0 });

  await page.getByText("Green felt").click();
  await expect(sign).toHaveCount(0);
  await expect(page.locator(".drawing")).toHaveCount(0);
  expect((await ana!.probe()).cover).toEqual({ top: "felt", variant: 0 });
  expect((await workers(page)).made).toBe(1);
});

test("with no worker to draw them, tables picked are drawn all the same", async ({ table }) => {
  const [ana] = await table.sitDown("Crazy Eights");
  const page = ana!.page;
  await watchWorkers(page, "none");
  await ana!.button("Settings").click();
  for (const top of ["Slate", "Slate", "Purple velvet"]) await page.getByText(top).click();
  await expect.poll(async () => (await ana!.probe()).cover).toEqual({ top: "velvet", variant: 0 });
  await page.getByText("Slate").click();
  await expect.poll(async () => (await ana!.probe()).cover).toEqual({ top: "slate", variant: 1 });
});
