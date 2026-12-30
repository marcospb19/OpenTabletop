// The packs written in Rust: in games/<name>, or in games/<name>/rust while there's
// a TypeScript version too. To compile them takes Rust, and
//   rustup target add wasm32-unknown-unknown

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { wasmGame } from "../sdk/testing/wasm.ts";

const games = new URL("../games/", import.meta.url);

/** Those there are in both. */
export const inBoth = readdirSync(games).filter((name) => existsSync(new URL(`${name}/rust/Cargo.toml`, games)));

/** A pack as the server loads it, compiled anew if it has changed. */
export function compiled(name: string) {
  execFileSync("cargo", ["build", "--quiet", "--release", "--locked", "--target", "wasm32-unknown-unknown", "-p", name], { cwd: fileURLToPath(games), stdio: "inherit" });
  return readFileSync(new URL(`target/wasm32-unknown-unknown/release/${name.replaceAll("-", "_")}.wasm`, games));
}

/** A pack as one for the harness. */
export const rustGame = (name: string) => wasmGame(compiled(name));
