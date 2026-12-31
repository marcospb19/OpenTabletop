// Browser tests: two players in two browsers, at a real table. Starts its own
// game server and Vite on ports of their own, so it runs beside `npm run dev`.
//
//   npm --prefix client run e2e            all of them
//   npm --prefix client run e2e -- chess   the ones whose file or name says chess
//
// (`--bypass-lock`: Vite otherwise refuses a second dev server in one folder.)
//
// The games written in Rust are served as `npm run fixtures` last compiled them, and
// aren't in git: run that first.
//
// It uses the Chrome installed on the machine. Without one, run
// `npx playwright install chromium` once and set E2E_BROWSER=chromium.

import { defineConfig } from "@playwright/test";

const SERVER = 8181;
const CLIENT = 5181;

export default defineConfig({
  testDir: "e2e",
  // Each test opens rooms of its own, so they can run side by side.
  fullyParallel: true,
  workers: process.env.CI ? 2 : 4,
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : [["list"]],
  use: {
    baseURL: `http://127.0.0.1:${CLIENT}`,
    channel: process.env.E2E_BROWSER === "chromium" ? undefined : "chrome",
    viewport: { width: 1280, height: 800 },
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: [
    {
      // Every test opens rooms from the one address, many a minute.
      command: [
        `cargo run -p opentabletop-server -- --listen 127.0.0.1:${SERVER} --packs crates/script/tests/packs`,
        "--rooms-per-minute-per-address 10000 --joins-per-minute-per-address 10000 --connections-per-address 10000",
      ].join(" "),
      cwd: "..",
      url: `http://127.0.0.1:${SERVER}/api/health`,
      // A first build of the server takes a while.
      timeout: 600_000,
      reuseExistingServer: !process.env.CI,
      stdout: "ignore",
    },
    {
      command: `npx vite --host 127.0.0.1 --port ${CLIENT} --strictPort --bypass-lock`,
      env: { OPENTABLETOP_SERVER: `http://127.0.0.1:${SERVER}`, OPENTABLETOP_E2E: "1" },
      url: `http://127.0.0.1:${CLIENT}`,
      timeout: 60_000,
      reuseExistingServer: !process.env.CI,
    },
  ],
});
