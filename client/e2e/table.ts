// What browser tests do at a table: open a room for a game, sit players down,
// and pick up, drag and drop things on the 3D table with the mouse, as people
// do. Where things are on the page comes from the table itself (`probe`, in
// development builds), so a press lands on the piece even if another stands
// in front of part of it.

import { type Browser, type BrowserContext, type Locator, type Page, test as base, expect } from "@playwright/test";
import type { Location } from "../src/lib/protocol";
import type { PagePoint, Probe } from "../src/three/scene";

export type Thing = Probe["objects"][number];

/** One player, in a browser of their own. */
export class Player {
  constructor(
    readonly page: Page,
    readonly name: string,
  ) {}

  // ------------------------------------------------------------ the page around the table

  /** The line at the top that says whose turn it is. */
  get status(): Locator {
    return this.page.locator(".status").first();
  }

  /** A short message that comes and goes, such as a refused move. */
  get notice(): Locator {
    return this.page.locator(".notice");
  }

  /** The game log's lines. */
  get log(): Locator {
    return this.page.locator(".log li");
  }

  button(name: string | RegExp): Locator {
    return this.page.getByRole("button", { name, exact: typeof name === "string" });
  }

  /** Presses a button that asks first, and again once a second press counts. */
  async confirm(name: string, yes: string): Promise<void> {
    await this.button(name).click();
    await expect(this.button(yes)).toBeVisible();
    await this.page.waitForTimeout(500);
    await this.button(yes).click();
  }

  async myTurn(): Promise<boolean> {
    return (await this.page.locator(".status.mine").count()) > 0;
  }

  // ------------------------------------------------------------ the table

  probe(): Promise<Probe> {
    return this.page.evaluate(() => window.table!.probe());
  }

  async things(): Promise<Thing[]> {
    return (await this.probe()).objects;
  }

  async thing(id: string): Promise<Thing> {
    const found = (await this.things()).find((t) => t.id === id);
    expect(found, `${id} on ${this.name}'s table`).toBeTruthy();
    return found!;
  }

  /** The places the green markers show. */
  async markers(): Promise<Probe["markers"]> {
    return (await this.probe()).markers;
  }

  /**
   * Waits until nothing on the table moves: things glide to where the server puts them.
   * Between two looks the page has to draw, or on a busy machine a thing about to glide
   * seems to lie still.
   */
  async settle() {
    let last = "";
    await expect
      .poll(
        async () => {
          await this.#drawn();
          const now = JSON.stringify((await this.things()).map((t) => t.at.map(Math.round)));
          const still = now === last;
          last = now;
          return still;
        },
        { intervals: [150], timeout: 15_000, message: "the table to stop moving" },
      )
      .toBe(true);
  }

  /** Waits until the page has drawn once more, and moved what glides. */
  async #drawn() {
    await this.page.evaluate(() => new Promise((done) => requestAnimationFrame(done)));
  }

  /** Where on the page a press picks `id` up. */
  async pointAt(id: string): Promise<PagePoint> {
    let point: PagePoint | null = null;
    await expect
      .poll(async () => (point = await this.page.evaluate((id) => window.table!.pointAt(id), id)), {
        message: `a point that picks up ${id}`,
      })
      .not.toBeNull();
    return point!;
  }

  /** Like `pointAt`, but at once: null if all of it is covered. */
  canPick(id: string): Promise<boolean> {
    return this.page.evaluate((id) => window.table!.pointAt(id) !== null, id);
  }

  /** Where on the page something put at `location` would go. */
  async spotAt(location: Location): Promise<PagePoint> {
    const point = await this.page.evaluate((l) => window.table!.spotAt(l), location);
    expect(point, `where ${JSON.stringify(location)} is`).not.toBeNull();
    return point!;
  }

  /** Clicks a thing on the table: it's chosen, and the markers show where it may go. */
  async choose(id: string) {
    await this.settle();
    const [x, y] = await this.pointAt(id);
    await this.page.mouse.click(x, y);
  }

  /** Chooses a thing and waits for the markers; none may come, if it can't move. */
  async markersFor(id: string, wait = 1500): Promise<Probe["markers"]> {
    await this.choose(id);
    try {
      await expect.poll(async () => (await this.markers()).length, { timeout: wait }).toBeGreaterThan(0);
    } catch {
      // Nothing marked: it has nowhere to go.
    }
    return this.markers();
  }

  /** Clicks a marker. */
  async clickMarker(marker: Probe["markers"][number]) {
    await this.page.mouse.click(...marker.at);
  }

  /** Presses on a thing, carries it to a point on the page, and lets go. */
  async drag(id: string, to: PagePoint) {
    await this.settle();
    const [x, y] = await this.pointAt(id);
    const mouse = this.page.mouse;
    await mouse.move(x, y);
    await mouse.down();
    await mouse.move(x + 12, y + 12, { steps: 3 });
    await mouse.move(...to, { steps: 12 });
    // Long enough for the markers under it to turn it, as a hand would linger.
    await this.page.waitForTimeout(150);
    await mouse.up();
  }

  /** Drags a thing to where something put at `location` would go. */
  async dragTo(id: string, location: Location) {
    await this.drag(id, await this.spotAt(location));
  }

  /** Fingers on the page: down (one, or one more), along, all up. Playwright's own touch only taps. */
  async finger(): Promise<{ down(...at: PagePoint[]): Promise<void>; move(to: PagePoint): Promise<void>; up(): Promise<void> }> {
    const cdp = await this.page.context().newCDPSession(this.page);
    const send = async (type: "touchStart" | "touchMove" | "touchEnd", at: PagePoint[]) => {
      await cdp.send("Input.dispatchTouchEvent", { type, touchPoints: at.map(([x, y], id) => ({ x, y, id })) });
    };
    return { down: (...at) => send("touchStart", at), move: (to) => send("touchMove", [to]), up: () => send("touchEnd", []) };
  }

  /** The first of `ids` that has somewhere to go, with the markers that show it. */
  async firstMovable(ids: readonly string[]): Promise<{ id: string; markers: Probe["markers"] }> {
    await this.settle();
    for (const id of ids) {
      // Under others in a heap: not one to try.
      if (!(await this.canPick(id))) continue;
      const markers = await this.markersFor(id);
      if (markers.length) return { id, markers };
      await this.page.keyboard.press("Escape");
    }
    throw new Error(`nothing of ${ids.length} things can move for ${this.name}`);
  }
}

/** Whether a thing now at `at` went where a move to `to` asked. */
export function landed(at: Location, to: Location): boolean {
  if ("free" in to) return "free" in at && Math.hypot(at.free[0] - to.free[0], at.free[2] - to.free[2]) < 0.5;
  if (!("zone" in at) || at.zone !== to.zone) return false;
  if ("cell" in to) return "cell" in at && at.cell.col === to.cell.col && at.cell.row === to.cell.row;
  return true;
}

export const sameAt = (a: Location, b: Location) => JSON.stringify(a) === JSON.stringify(b);

/**
 * The test's own browsers. Every test gets one: `table.sitDown(...)`. A test
 * fails if any page logs an error.
 */
export class Table {
  readonly errors: string[] = [];
  readonly #contexts: BrowserContext[] = [];

  constructor(readonly browser: Browser) {}

  /** A new browser of its own, with nobody in it yet. */
  async newPage(name: string, options: Parameters<Browser["newContext"]>[0] = {}): Promise<Page> {
    const context = await this.browser.newContext(options);
    this.#contexts.push(context);
    const page = await context.newPage();
    page.on("pageerror", (e) => this.errors.push(`${name}: ${e.message}`));
    page.on("console", (m) => {
      // A failed request is told below, with its address.
      if (m.type() === "error" && !m.text().startsWith("Failed to load resource")) this.errors.push(`${name}: ${m.text()}`);
    });
    page.on("response", (r) => {
      if (r.status() >= 400) this.errors.push(`${name}: ${r.status()} for ${new URL(r.url()).pathname}`);
    });
    return page;
  }

  /**
   * Opens a room for `game` with `players` people in it, each in a browser of
   * their own and seated in turn, and starts the game. The first is the host.
   */
  async sitDown(game: string, players = 2, { start = true, phone = false } = {}): Promise<Player[]> {
    const names = ["Ana", "Ben", "Cleo", "Dev", "Eva", "Finn", "Gus", "Hana"].slice(0, players);
    const seated: Player[] = [];
    const device = phone ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } : {};
    for (const [i, name] of names.entries()) {
      const page = await this.newPage(name, device);
      if (i === 0) {
        await page.goto("/");
        await page.getByPlaceholder("What should we call you?").fill(name);
        const card = page.locator("li.game").filter({ has: page.getByRole("heading", { name: game, exact: true }) });
        await card.getByRole("button", { name: "Open a room" }).click();
      } else {
        await page.goto(`/${new URL(seated[0]!.page.url()).hash}`);
        await page.getByPlaceholder("What should we call you?").fill(name);
        await page.getByRole("button", { name: "Join the room" }).click();
      }
      await page.getByRole("button", { name: /^Play as / }).first().click();
      await expect(page.getByRole("button", { name: "Spectate instead" })).toBeVisible();
      seated.push(new Player(page, name));
    }
    if (start) await begin(seated[0]!);
    return seated;
  }

  async close() {
    for (const context of this.#contexts) await context.close();
  }
}

export const test = base.extend<{ table: Table }>({
  table: async ({ browser }, use) => {
    const table = new Table(browser);
    await use(table);
    const errors = [...table.errors];
    await table.close();
    expect(errors, "errors in the browser console").toEqual([]);
  },
});

export { expect };

/**
 * The host starts the game; waits for the table. On a busy machine the server may give
 * up on setting a game up, having taken too long: as a person would, the host tries again.
 */
export async function begin(host: Player) {
  const failed = host.notice.filter({ hasText: "The game failed" });
  for (let tries = 3; ; tries--) {
    await host.button("Start the game").click();
    let why: string | null = null;
    await expect
      .poll(
        async () => {
          if (await host.page.evaluate(() => (window.table?.probe().objects.length ?? 0) > 0)) return true;
          why = (await failed.allTextContents())[0] ?? null;
          return why !== null;
        },
        { timeout: 30_000, message: "the game to start" },
      )
      .toBe(true);
    if (why === null) return;
    if (tries === 1 || !/took longer than/.test(why)) throw new Error(`the game didn't start: ${why}`);
    // Gone before the next try, so as not to be taken for its answer.
    await expect(failed).toHaveCount(0);
  }
}

/** Whoever's turn it is; waits for the server to say. */
export async function whoseTurn(players: readonly Player[]): Promise<Player> {
  let found: Player | undefined;
  await expect
    .poll(async () => {
      for (const p of players) if (await p.myTurn()) return (found = p) && true;
      return false;
    })
    .toBe(true);
  return found!;
}

/** The other one of two. */
export const other = (players: readonly Player[], one: Player) => players.find((p) => p !== one)!;

/** Things in a zone, in order. */
export function inZone(things: readonly Thing[], zone: string): Thing[] {
  return things
    .filter((t) => "zone" in t.location && t.location.zone === zone)
    .sort((a, b) => index(a.location) - index(b.location));
}

const index = (l: Location) => ("index" in l ? l.index : 0);
