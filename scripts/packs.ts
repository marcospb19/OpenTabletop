// Every pack in games/, by folder name, and the files the Rust crates' tests read:
// each manifest as `manifest.json` would have it, and each pack as the server will
// load it: bundled into one script, or compiled if it's written in Rust.

import { existsSync } from "node:fs";
import { buildSync } from "esbuild";
import arcana from "../games/arcana/game.ts";
import backgammon from "../games/backgammon/game.ts";
import borrowedWords from "../games/borrowed-words/game.ts";
import chess from "../games/chess/game.ts";
import crazyEights from "../games/crazy-eights/game.ts";
import dominoes from "../games/dominoes/game.ts";
import doubleMeaning from "../games/double-meaning/game.ts";
import fireworks from "../games/fireworks/game.ts";
import fiveDice from "../games/five-dice/game.ts";
import fourWalls from "../games/four-walls/game.ts";
import goofspiel from "../games/goofspiel/game.ts";
import hex from "../games/hex/game.ts";
import hexbugs from "../games/hexbugs/game.ts";
import looseLetters from "../games/loose-letters/game.ts";
import ludo from "../games/ludo/game.ts";
import noWayOut from "../games/no-way-out/game.ts";
import riskyDice from "../games/risky-dice/game.ts";
import { rustGame } from "./rust.ts";

export const packs = {
  arcana,
  backgammon,
  "borrowed-words": borrowedWords,
  checkers: rustGame("checkers"),
  chess,
  "crazy-eights": crazyEights,
  dominoes,
  "double-meaning": doubleMeaning,
  fireworks,
  "five-dice": fiveDice,
  "four-in-a-row": rustGame("four-in-a-row"),
  "four-walls": fourWalls,
  goofspiel,
  hex,
  hexbugs,
  "loose-letters": looseLetters,
  ludo,
  "no-way-out": noWayOut,
  "risky-dice": riskyDice,
};

export type PackName = keyof typeof packs;
export const packNames = Object.keys(packs) as PackName[];

/** Where the engine's tests read the manifests from. */
export const manifests = new URL("../crates/engine/tests/packs/", import.meta.url);
/** Whether a pack is written in Rust alone. */
export const onlyInRust = (name: PackName) => !existsSync(new URL(`../games/${name}/game.ts`, import.meta.url));

/** Where the script host's tests read the bundles from, and the server the compiled packs too. */
export const bundles = new URL("../crates/script/tests/packs/", import.meta.url);

/** A pack's assets folder: its manifest's paths are relative to it. */
export const assetsOf = (name: PackName) => new URL(`../games/${name}/assets/`, import.meta.url);

/** Every file a pack's manifest names, by path. */
export const assetPaths = (name: PackName): string[] =>
  [...new Set(Object.values(packs[name].manifest.assets).map((a) => a.path))].sort();

export const manifestJson = (name: PackName) => JSON.stringify(packs[name].manifest, null, 2) + "\n";

/**
 * The pack as one plain script: running it sets `globalThis.pack` to the entry
 * module's exports, whose `default` is the game. Not minified, so a pack's errors
 * point at readable code.
 */
export function bundle(name: PackName): string {
  const out = buildSync({
    entryPoints: [new URL(`../games/${name}/game.ts`, import.meta.url).pathname],
    bundle: true,
    write: false,
    format: "iife",
    globalName: "pack",
    platform: "neutral",
    target: "es2023",
    charset: "utf8",
    legalComments: "none",
  });
  return out.outputFiles[0]!.text;
}
