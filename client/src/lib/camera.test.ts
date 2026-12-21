import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { framing, screenOf } from "./camera.ts";
import { Layout, toward } from "./layout.ts";
import type { Manifest } from "./protocol";

const layout = (pack: string) =>
  new Layout(JSON.parse(readFileSync(new URL(`../../../crates/engine/tests/packs/${pack}.json`, import.meta.url), "utf8")) as Manifest);

test("screens: a phone upright is tall, on its side short", () => {
  assert.equal(screenOf(390, 844), "tall");
  assert.equal(screenOf(844, 390), "short");
  assert.equal(screenOf(1280, 800), "usual");
  // Square enough isn't tall.
  assert.equal(screenOf(900, 1000), "usual");
});

test("the camera sits behind the viewer's seat, looking across", () => {
  const chess = layout("chess");
  for (const side of [0, 90, 180, 270]) {
    const { position, target } = framing(chess, side, 1.5, "usual");
    const [dx, dz] = toward(side);
    assert.ok(position[0] * dx + position[2] * dz > 50, `behind side ${side}`);
    assert.ok(position[1] > 40, "above the table");
    // Looking a little toward its own side of the middle.
    assert.ok(target[0] * dx + target[2] * dz >= 0);
  }
});

test("a tall screen backs off farther than a usual one, and a short one a little", () => {
  const cards = layout("crazy-eights");
  const distance = (aspect: number, screen: "tall" | "short" | "usual") => {
    const { position } = framing(cards, 0, aspect, screen);
    return Math.hypot(...position);
  };
  assert.ok(distance(0.46, "tall") > distance(1.6, "usual"));
  assert.ok(distance(2.2, "short") > distance(1.6, "usual"));
});

test("an upright grid is looked at from lower down, at its middle", () => {
  const wall = layout("four-in-a-row");
  const flat = layout("checkers");
  assert.ok(wall.wallHeight > 0);
  assert.ok(framing(wall, 0, 1.5, "usual").target[1] > 0);
  assert.equal(framing(flat, 0, 1.5, "usual").target[1], 0);
});
