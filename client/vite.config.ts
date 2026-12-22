import { svelte } from "@sveltejs/vite-plugin-svelte";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { defineConfig, type Plugin } from "vite";

const server = process.env.OPENTABLETOP_SERVER ?? "http://127.0.0.1:8080";

/** Puts a compressed copy next to every file worth compressing. The server sends those. */
function compressed(): Plugin {
  return {
    name: "compressed",
    apply: "build",
    async closeBundle() {
      const files = await readdir("dist", { recursive: true });
      const worth = files.filter((file) => /\.(html|js|css|svg|json)$/.test(file));
      await Promise.all(
        worth.map(async (file) => {
          const path = join("dist", file);
          await writeFile(`${path}.gz`, gzipSync(await readFile(path), { level: 9 }));
        }),
      );
    },
  };
}

export default defineConfig({
  plugins: [svelte(), compressed()],
  build: { target: "es2022", chunkSizeWarningLimit: 900 },
  server: {
    // Browser tests read the console themselves.
    forwardConsole: !process.env.OPENTABLETOP_E2E,
    proxy: {
      "/api": { target: server },
      "/ws": { target: server, ws: true },
    },
  },
});
