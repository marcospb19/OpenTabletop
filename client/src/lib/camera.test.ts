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
  assert.equal(flat.mouthHeight, 0);
});

test("what hangs over a grid it falls into is on the screen, and so is what's in front", () => {
  const wall = layout("four-in-a-row");
  for (const [width, height] of [[1280, 800], [1920, 1080], [1024, 768], [844, 390], [390, 844]] as const) {
    const { position, target } = framing(wall, 0, width / height, screenOf(width, height));
    // How far up the screen a point on the middle line is: 1 the top edge, -1 the bottom.
    const up = (y: number, z: number) => {
      const pitch = Math.atan2(target[1] - position[1], position[2] - target[2]);
      const angle = Math.atan2(y - position[1], position[2] - z) - pitch;
      return Math.tan(angle) / Math.tan((19 * Math.PI) / 180);
    };
    // A disc's top edge, hanging over the frame at z = -4; the discs' areas reach z = 18.
    assert.ok(up(37 + 2.2, -4) < 0.9, `${width}x${height}: hangs at ${up(39.2, -4)}`);
    assert.ok(up(0, 18) > -1, `${width}x${height}: the front at ${up(0, 18)}`);
  }
});
