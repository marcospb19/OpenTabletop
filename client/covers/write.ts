// Takes the packs' covers: plays each game to the moment its cover.ts asks for,
// draws it with the client's own 3D table, and writes assets/cover.webp.
//
//   npm run covers                  all of them
//   npm run covers -- chess ludo    only these
//
// Then `npm run fixtures`. Run it when the table's looks change, or a game's.
// No test compares the pictures: another computer draws them a little differently.
//
// Like the browser tests, it uses the Chrome installed on the machine, or with
// E2E_BROWSER=chromium the one from `npx playwright install chromium`.

import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { Quaternion, Vector3 } from "three";
import { createServer } from "vite";
import { type PackName, assetsOf, packNames, packs } from "../../scripts/packs.ts";
import type { ClientObject, Pose } from "../../sdk/client/protocol.ts";
import { type Manifest, laidFor } from "../../sdk/src/index.ts";
import type { Cover } from "../../sdk/testing/cover.ts";
import type { Shot } from "./stage.ts";

/** In CSS pixels, drawn at twice that: the shape of the home screen's tiles. Wider ones cut off its top and bottom. */
const SIZE = { width: 400, height: 250 };
/** How steeply every cover is looked down at, in degrees. */
const STEEP = 42;
const QUALITY = 0.86;

const root = fileURLToPath(new URL("../..", import.meta.url));
const recipe = (name: PackName) => new URL(`../../games/${name}/cover.ts`, import.meta.url);

const having = packNames.filter((name) => existsSync(recipe(name)));
const wanted = process.argv.slice(2);
const unknown = wanted.filter((name) => !having.includes(name as PackName));
if (unknown.length) {
  console.error(`no cover.ts for ${unknown.join(", ")}: only for ${having.join(", ")}`);
  process.exit(1);
}

/** Which way each side of a die faces when it isn't turned (see Pose). */
const SIDES = [[0, 1, 0], [1, 0, 0], [0, 0, 1], [0, 0, -1], [-1, 0, 0], [0, -1, 0]] as const;
const UP = new Vector3(0, 1, 0);

/** The dice where the cover says they lie, showing what they show. */
function thrown(name: PackName, objects: readonly ClientObject[], dice: NonNullable<Cover["dice"]>): Record<string, Pose> {
  const { prototypes }: Manifest = packs[name].manifest;
  const theirs = objects.flatMap(({ id, proto, value }) => {
    const look = proto === null ? undefined : prototypes[proto]?.appearance;
    return look?.shape === "die" && value !== null ? [{ id, value, size: look.size }] : [];
  });
  return Object.fromEntries(
    dice.slice(0, theirs.length).map(({ x, y = 0, z, turn }, i) => {
      const { id, value, size } = theirs[i]!;
      const lying = new Quaternion().setFromAxisAngle(UP, (turn * Math.PI) / 180).multiply(new Quaternion().setFromUnitVectors(new Vector3(...SIDES[value - 1]!), UP));
      return [id, [x, y + size / 2, z, ...lying.toArray()] as Pose];
    }),
  );
}

/** A pack's cover, as the page is to show it. */
async function shotOf(name: PackName): Promise<Shot> {
  const { default: cover } = (await import(recipe(name).href)) as { default: Cover };
  const { at, distance, side = 0 } = cover.camera;
  const [steep, turn] = [(STEEP * Math.PI) / 180, (side * Math.PI) / 180];
  const out = distance * Math.cos(steep);
  const viewer = cover.viewer ?? null;
  const played = cover.play();
  const objects = played.view(viewer);
  // As the table is laid for the seats in play.
  const manifest = laidFor(packs[name].manifest as Manifest, Object.keys(played.players));
  return {
    manifest,
    assets: Object.fromEntries(Object.entries(manifest.assets).map(([key, { path }]) => [key, `/@fs${fileURLToPath(new URL(path, assetsOf(name)))}`])),
    objects,
    viewer,
    poses: thrown(name, objects, cover.dice ?? []),
    camera: { target: [...at], position: [at[0] + out * Math.sin(turn), at[1] + distance * Math.sin(steep), at[2] + out * Math.cos(turn)] },
  };
}

const vite = await createServer({
  root: `${root}/client`,
  logLevel: "error",
  server: { port: 0, host: "127.0.0.1", hmr: false, fs: { allow: [root] } },
  cacheDir: `${root}/client/node_modules/.vite-covers`,
});
await vite.listen();
const browser = await chromium.launch(process.env.E2E_BROWSER === "chromium" ? {} : { channel: "chrome" });
try {
  for (const name of having.filter((name) => !wanted.length || wanted.includes(name))) {
    const page = await browser.newPage({ viewport: SIZE, deviceScaleFactor: 2 });
    page.on("pageerror", (error) => console.error(`${name}: ${error.message}`));
    page.on("console", (m) => m.type() === "error" && console.error(`${name}: ${m.text()}`));
    await page.goto(`${vite.resolvedUrls!.local[0]}covers/index.html`);
    await page.waitForFunction(() => "show" in window);
    await page.evaluate((shot) => window.show(shot), await shotOf(name));
    const png = (await page.screenshot()).toString("base64");
    // Chrome makes the WebP too.
    const webp = await page.evaluate(
      async ({ png, quality }) => {
        const image = new Image();
        image.src = `data:image/png;base64,${png}`;
        await image.decode();
        const canvas = document.createElement("canvas");
        [canvas.width, canvas.height] = [image.naturalWidth, image.naturalHeight];
        canvas.getContext("2d")!.drawImage(image, 0, 0);
        return canvas.toDataURL("image/webp", quality).split(",")[1]!;
      },
      { png, quality: QUALITY },
    );
    const file = Buffer.from(webp, "base64");
    mkdirSync(assetsOf(name), { recursive: true });
    writeFileSync(new URL("cover.webp", assetsOf(name)), file);
    console.log(`wrote ${name}: ${Math.round(file.length / 1024)} KB`);
    await page.close();
  }
} finally {
  await browser.close();
  await vite.close();
}
