import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fallHeight, fallTime, landing, nextToDrop } from "./drop.ts";
import { Layout } from "./layout.ts";
import type { ClientObject, Location, Manifest } from "./protocol";

const manifest = (pack: string): Manifest =>
  JSON.parse(readFileSync(new URL(`../../../crates/engine/tests/packs/${pack}.json`, import.meta.url), "utf8"));
const disc = (id: string, location: Location): ClientObject => ({
  id,
  proto: "red-disc",
  owner: "red",
  state: "disc",
  faceUp: true,
  value: null,
  location,
});

test("a player's next disc is the last of their own, while they have any", () => {
  const layout = new Layout(manifest("four-in-a-row"));
  const objects = [
    // What's in an area has no index: it's laid out in this order.
    disc("r0", { zone: "red-discs" }),
    disc("r1", { zone: "red-discs" }),
    disc("r2", { zone: "red-discs" }),
    disc("y9", { zone: "yellow-discs" }),
    disc("in", { zone: "frame", cell: { col: 0, row: 0 } }),
  ];
  assert.deepEqual(nextToDrop(layout, objects, "red"), { alias: "r2", grid: "frame" });
  assert.deepEqual(nextToDrop(layout, objects, "yellow"), { alias: "y9", grid: "frame" });
  assert.equal(nextToDrop(layout, objects.slice(3), "red"), null);
  assert.equal(nextToDrop(layout, objects, "nobody"), null);
});

test("from a pile, it's the top one, whatever order they come in", () => {
  const m = structuredClone(manifest("four-in-a-row")) as { zones: Record<string, unknown> };
  m.zones["red-discs"] = { kind: "pile", at: [-10, 12] };
  const pile = [2, 0, 1].map((index) => disc(`r${index}`, { zone: "red-discs", index }));
  assert.deepEqual(nextToDrop(new Layout(m as unknown as Manifest), pile, "red"), { alias: "r2", grid: "frame" });
});

test("games with nothing that falls have no next thing to drop", () => {
  const chess = new Layout(manifest("chess"));
  assert.equal(nextToDrop(chess, [disc("p", { zone: "board", cell: { col: 0, row: 0 } })], "white"), null);
});

test("something let go over a column lands on the cell marked in it; over a full one, nowhere", () => {
  const hints: Location[] = [
    { zone: "frame", cell: { col: 2, row: 0 } },
    { zone: "frame", cell: { col: 3, row: 4 } },
  ];
  assert.deepEqual(landing(hints, { zone: "frame", cell: { col: 3, row: 0 } }), hints[1]);
  assert.equal(landing(hints, { zone: "frame", cell: { col: 4, row: 0 } }), null);
  assert.equal(landing(hints, { zone: "other", cell: { col: 3, row: 0 } }), null);
  assert.equal(landing(hints, { free: [0, 0, 0] }), null);
});

test("a fall starts at the top, speeds up, bounces a little and ends where it lands", () => {
  const height = 32;
  const end = fallTime(height);
  const at = (t: number) => fallHeight(t, height);
  assert.equal(at(0), height);
  assert.equal(at(end + 0.001), 0);
  // Never through the bottom, nor above where it was let go, nor in jumps.
  for (let t = 0; t < end; t += 0.001) {
    assert.ok(at(t) >= -1e-9 && at(t) <= height, `at ${t}: ${at(t)}`);
    assert.ok(Math.abs(at(t + 0.001) - at(t)) < 0.2, `a jump at ${t}`);
  }
  // Each bit of the way down is quicker than the last.
  assert.ok(at(0) - at(0.1) < at(0.1) - at(0.2));
  // It comes back up, but not far.
  const down = Math.sqrt((2 * height) / 450);
  const bounce = Math.max(...Array.from({ length: 100 }, (_, i) => at(down + 0.001 + (i / 100) * (end - down))));
  assert.ok(bounce > 1 && bounce < height * 0.12, `bounced ${bounce}`);
});

test("a longer fall takes longer, and none takes long", () => {
  assert.ok(fallTime(32) > fallTime(7));
  assert.ok(fallTime(32) < 1);
  assert.equal(fallTime(0), 0);
  assert.equal(fallHeight(0.1, 0), 0);
});
