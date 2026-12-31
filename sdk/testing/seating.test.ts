import { test } from "node:test";
import assert from "node:assert/strict";
import type { Manifest } from "../src/manifest.ts";
import { laidBySeat, laidFor } from "../src/seating.ts";

/** Four seats round a square, each with a mat in front of it and a board on that: as the engine's test has them. */
function roundASquare(spread: boolean): Manifest {
  const sides = [["a", 0], ["b", 180], ["c", 90], ["d", 270]] as const;
  // Each one's at 20 from the middle, toward its seat.
  const at = (side: number): [number, number] => (({ 0: [0, 20], 180: [0, -20], 90: [-20, 0] }) as Record<number, [number, number]>)[side] ?? [20, 0];
  return {
    id: "test",
    name: "Test",
    version: "0.1.0",
    sdk: 0,
    spread,
    nearer: { 2: 5 },
    seats: sides.map(([id, side]) => ({ id, name: id, color: "#000", side, focus: { at: at(side), size: [10, 10], rotation: side } })),
    assets: {},
    prototypes: { board: { appearance: { shape: "board", size: [10, 10], thickness: 1, image: "x" }, fixed: true } },
    zones: Object.fromEntries(sides.map(([id, side]) => [`mat-${id}`, { kind: "area", at: at(side), rotation: side, size: [10, 10], seat: id }])),
    objects: sides.map(([id, side]) => ({ proto: "board", at: { free: [at(side)[0], 0, at(side)[1]], turn: side }, seat: id })),
  };
}

test("the seats taken spread evenly round the table, with what's theirs", () => {
  const all = roundASquare(true);
  const sides = (m: Manifest) => m.seats.map((s) => [s.id, s.side]);
  const mat = (m: Manifest, id: string) => {
    const zone = m.zones[`mat-${id}`];
    return zone && zone.kind !== "hand" ? [zone.at, zone.rotation] : null;
  };

  // Everyone: as written.
  assert.deepEqual(laidFor(all, ["a", "b", "c", "d"]), all);

  // Three, 120° apart, clockwise from the first: a, c, b.
  const three = laidFor(all, ["c", "a", "b"]);
  assert.deepEqual(sides(three), [["a", 0], ["b", 240], ["c", 120]]);
  assert.equal(three.objects!.length, 3);
  assert.equal(three.zones["mat-d"], undefined);
  assert.deepEqual(mat(three, "c"), [[-17.320508, -10], 120]);
  assert.deepEqual(three.objects![2]!.at, { free: [-17.320508, 0, -10], turn: 120 });
  assert.deepEqual(three.seats[2]!.focus, { at: [-17.320508, -10], size: [10, 10], rotation: 120 });

  // Two face each other, whichever they took, and come nearer.
  const two = laidFor(all, ["d", "c"]);
  assert.deepEqual(sides(two), [["c", 90], ["d", 270]]);
  assert.deepEqual(mat(two, "c"), [[-15, 0], 90]);
  assert.deepEqual(mat(two, "d"), [[15, 0], 270]);
  assert.deepEqual(mat(laidFor(all, ["a", "c"]), "c"), [[0, -15], 180]);

  // Without spread, what's an empty seat's is gone, and nothing moves.
  const still = laidFor(roundASquare(false), ["a", "c"]);
  assert.equal(still.seats.length, 4);
  assert.equal(still.objects!.length, 2);
  assert.deepEqual(mat(still, "c"), [[-20, 0], 90]);
});

test("a table that doesn't depend on who sits down is always the same", () => {
  const shared: Manifest = {
    ...roundASquare(false),
    zones: { mat: { kind: "area", at: [0, 0], size: [10, 10] } },
    objects: [{ proto: "board", at: { free: [0, 0, 0] } }],
  };
  assert.equal(laidBySeat(shared), false);
  assert.equal(laidFor(shared, ["a", "c"]), shared);
  assert.ok(laidBySeat(roundASquare(true)) && laidBySeat(roundASquare(false)));
});
