import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { Layout, toward } from "./layout.ts";
import type { Appearance, ClientObject, Location, Manifest, Zone } from "./protocol";

const manifest = (pack: string): Manifest =>
  JSON.parse(readFileSync(new URL(`../../../crates/engine/tests/packs/${pack}.json`, import.meta.url), "utf8"));

const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} isn't ${b}`);

test("seats sit clockwise from the +Z edge", () => {
  const [x0, z0] = toward(0);
  near(x0, 0);
  near(z0, 1);
  const [x90, z90] = toward(90);
  near(x90, -1);
  near(z90, 0);
  const [x270] = toward(270);
  near(x270, 1);
});

test("a chess board: white's pieces are on the +Z side, the a-file on white's left", () => {
  const layout = new Layout(manifest("chess"));
  const [x, z] = layout.cellCentre("board", 0, 0);
  near(x, -17.5);
  near(z, 17.5);
  // The board is 1.5 thick, so pieces stand on it.
  near(layout.floor(x, z), 1.5);
  near(layout.floor(40, 40), 0);
});

test("a board that's turned is the floor where it lies", () => {
  const board = { appearance: { shape: "board", size: [20, 4], thickness: 1, image: "" } } as const;
  const at = (turn: number) =>
    new Layout({ ...manifest("chess"), zones: {}, prototypes: { board }, objects: [{ proto: "board", at: { free: [30, 0, 0], turn } }] });
  for (const [turn, x, z] of [[0, 39, 1], [180, 39, 1], [90, 31, 9], [270, 31, 9], [45, 36, 6]] as const) near(at(turn).floor(x, z), 1);
  for (const [turn, x, z] of [[0, 31, 9], [90, 39, 1], [45, 36, -6]] as const) near(at(turn).floor(x, z), 0);
});

test("pieces stand on the board, in their cells, and the board on the table", () => {
  const m = manifest("chess");
  const layout = new Layout(m);
  const piece = (id: string, proto: string, location: Location): ClientObject => ({
    id,
    proto,
    owner: null,
    state: null,
    faceUp: true,
    value: null,
    location,
  });
  const spots = layout.place(
    [
      piece("b", "board", { free: [0, 0, 0] }),
      piece("k", "white-king", { zone: "board", cell: { col: 4, row: 0 } }),
      piece("q", "black-queen", { zone: "board", cell: { col: 3, row: 7 } }),
    ],
    "white",
  );
  near(spots.get("b")!.y, 0);
  const king = spots.get("k")!;
  near(king.x, 2.5);
  near(king.z, 17.5);
  near(king.y, 1.5 + 2.5);
  const queen = spots.get("q")!;
  near(queen.x, -2.5);
  near(queen.z, -17.5);
});

test("a drop anywhere along a backgammon point is that point", () => {
  const layout = new Layout(manifest("backgammon"));
  // From tip to foot: 2.5 to 20 cm from the middle.
  for (const [z, row] of [[3, 0], [8, 0], [19.5, 0], [-3, 1], [-8, 1], [-19.5, 1]] as const) {
    assert.deepEqual(layout.locate(-24, z, "white", 0), { zone: "points", cell: { col: 0, row } }, `z ${z}`);
  }
  // Between the tips, and past the foot, is on none.
  for (const z of [1, -1, 21.5]) assert.ok(!("cell" in layout.locate(-24, z, "white", 0)), `z ${z}`);
});

test("every grid cell, pile and area is found again where it is drawn", () => {
  for (const pack of ["chess", "checkers", "backgammon", "crazy-eights", "five-dice", "goofspiel"]) {
    const m = manifest(pack);
    const layout = new Layout(m);
    for (const [id, zone] of Object.entries(m.zones)) {
      if (zone.kind === "grid") {
        for (let col = 0; col < zone.cols; col++) {
          for (let row = 0; row < zone.rows; row++) {
            if (zone.mask?.[row]?.[col] === ".") continue;
            const [x, z] = layout.cellCentre(id, col, row);
            assert.deepEqual(layout.locate(x, z, null, 0), { zone: id, cell: { col, row } }, `${pack} ${id}`);
          }
        }
      } else if (zone.kind !== "hand") {
        const at = layout.anchor({ zone: id })!;
        const found = layout.locate(at[0], at[2], null, 0);
        // Where dice are thrown is also where they line up: the grid wins.
        if ("cell" in found) continue;
        assert.deepEqual(found, { zone: id }, `${pack} ${id}`);
      }
    }
  }
});

test("goofspiel's piles are in front of their seats, and don't overlap", () => {
  const m = manifest("goofspiel");
  const layout = new Layout(m);
  const [x, , z] = layout.anchor({ zone: "bid-p3" })!;
  near(x, -20);
  near(z, 0);
  // Far apart enough for a card, whichever way it lies.
  const piles = Object.entries(m.zones).filter(([, zone]) => zone.kind === "pile");
  for (const [a] of piles) {
    for (const [b] of piles) {
      if (a >= b) continue;
      const pa = layout.anchor({ zone: a })!;
      const pb = layout.anchor({ zone: b })!;
      assert.ok(Math.hypot(pa[0] - pb[0], pa[2] - pb[2]) >= 6.3, `${a} and ${b}`);
    }
  }
});

test("a hand lies along its owner's edge; its owner can drop into it by position", () => {
  const m = manifest("crazy-eights");
  const layout = new Layout(m);
  const card = (id: string, location: Location): ClientObject => ({
    id,
    proto: "AS",
    owner: "p1",
    state: null,
    faceUp: true,
    value: null,
    location,
  });
  const hand = [0, 1, 2, 3, 4].map((i) => card(`v${i}`, { zone: "hand-p1", index: i }));
  const spots = layout.place(hand, "p1");
  const xs = hand.map((o) => spots.get(o.id)!.x);
  assert.deepEqual([...xs].sort((a, b) => a - b), xs, "left to right, in order");
  for (const o of hand) assert.ok(spots.get(o.id)!.z > layout.reach, "beyond the table's contents");
  const third = spots.get("v2")!;
  assert.deepEqual(layout.locate(third.x, third.z, "p1", 5), { zone: "hand-p1", index: 2 });
  // Not someone else's hand.
  assert.notEqual(layout.locate(third.x, third.z, "p2", 5).hasOwnProperty("index"), true);
  // p2 sits at the -Z edge.
  const theirs = layout.place([card("w", { zone: "hand-p2" })], "p1");
  assert.ok(theirs.get("w")!.z < -layout.reach);
});

test("objects in an area stay inside it", () => {
  // Five Dice's tray runs from x -9 to 9 and z -4 to 8.
  const m = manifest("five-dice");
  const layout = new Layout(m);
  const die = m.prototypes.die!.appearance;
  for (let i = 0; i < 5; i++) {
    const [x, , z] = layout.areaSpot("tray", i, die, 5);
    assert.ok(Math.abs(x) <= 9 && Math.abs(z - 2) <= 6, `${i}: ${x}, ${z}`);
  }
  // Two dice sit either side of the middle.
  const [a] = layout.areaSpot("tray", 0, die, 2);
  const [b] = layout.areaSpot("tray", 1, die, 2);
  near(a + b, 0);
  assert.ok(b > a);
});

test("a second layer in an area stands on the first, however few are in it", () => {
  const layout = new Layout(manifest("hex"));
  const stone = layout.manifest.prototypes["red-stone"]!.appearance;
  // Ten to a layer: the eleventh is on the first, not over the middle.
  const [x0, y0, z0] = layout.areaSpot("red-stones", 0, stone, 11);
  const [x1, y1, z1] = layout.areaSpot("red-stones", 10, stone, 11);
  near(x1, x0);
  near(z1, z0);
  near(y1 - y0, 0.8);
});

test("a backgammon point fills from its wide end, at the board's edge, and then a second layer", () => {
  const m = manifest("backgammon");
  const layout = new Layout(m);
  const checker = m.prototypes["white-checker"]!.appearance;
  const spots = (row: number) => Array.from({ length: 15 }, (_, i) => layout.stackSpot("points", 0, row, i, checker));
  for (const [row, side] of [[0, 1], [1, -1]] as const) {
    const at = spots(row);
    near(at[0]![2], side * (20 - 1.75));
    // Five side by side reach the tip, all on the board.
    for (let i = 1; i < 5; i++) near(at[i]![2], at[i - 1]![2] - side * 3.5);
    near(at[4]![2], side * (2.5 + 1.75));
    near(at[4]![1], at[0]![1]);
    // The sixth is on the first two, and the eleventh right over the first.
    near(at[5]![1] - at[0]![1], 0.85);
    near(at[5]![2], (at[0]![2] + at[1]![2]) / 2);
    near(at[10]![1] - at[0]![1], 1.7);
    near(at[10]![2], at[0]![2]);
  }
});

test("a square grid's stacks rise straight up", () => {
  const zones: Manifest["zones"] = { stacks: { kind: "grid", at: [0, 0], cols: 3, rows: 3, cell: 4, capacity: 5 } };
  const layout = new Layout({ ...manifest("checkers"), objects: [], zones });
  const man: Appearance = { shape: "token", diameter: 3, height: 0.8 };
  assert.deepEqual(layout.stackSpot("stacks", 0, 0, 2, man), [-4, 2, 4]);
});

test("a rack's things stand on edge, one against the next from its own side", () => {
  const m = manifest("backgammon");
  const layout = new Layout(m);
  for (const [seat, side] of [["white", 1], ["black", -1]] as const) {
    const objects = Array.from({ length: 15 }, (_, i) => ({
      id: `c${i}`,
      proto: `${seat}-checker`,
      owner: seat,
      state: null,
      value: null,
      faceUp: true,
      location: { zone: `off-${seat}`, index: i },
    })) as unknown as ClientObject[];
    const spots = [...layout.place(objects, seat).values()];
    const zone = m.zones[`off-${seat}`]!;
    assert.ok(zone.kind === "area");
    for (const [i, spot] of spots.entries()) {
      near(spot.tilt, Math.PI / 2);
      near(spot.x, zone.at[0]);
      near(spot.y, 0.5 + 1.75);
      assert.ok(Math.abs(spot.z - zone.at[1]) + 0.4 < zone.size[1] / 2, `${i}: in the rack`);
      if (i) near(spots[i - 1]!.z - spot.z, side * 0.85);
    }
  }
});

test("a drop near an area snaps into it, and one away from everything lies loose", () => {
  const area = (z: number): Zone => ({ kind: "area", at: [0, z], size: [30, 6] });
  const layout = new Layout({ ...manifest("five-dice"), zones: { tray: area(0), kept: area(12) } });
  // The kept area runs from x -15 to 15 and z 9 to 15.
  assert.deepEqual(layout.locate(16.5, 12, null, 0), { zone: "kept" });
  assert.deepEqual(layout.locate(0, 16.5, null, 0), { zone: "kept" });
  assert.deepEqual(layout.locate(40, 40, null, 0), { free: [40, 0, 40] });
  // Between two areas (the tray ends at z 3), the nearer wins.
  assert.deepEqual(layout.locate(0, 7, null, 0), { zone: "kept" });
  assert.deepEqual(layout.locate(0, 5, null, 0), { zone: "tray" });
  assert.deepEqual(layout.locate(0, 2, null, 0), { zone: "tray" });
});

test("a hex grid: rows interleave, every centre finds its own cell, and stacks rise straight up", () => {
  const layout = new Layout(manifest("hexbugs"));
  const [x0, z0] = layout.cellCentre("board", 7, 6);
  // A quarter of a cell left of the middle: odd rows sit half a cell right.
  near(x0, -1.05);
  near(z0, 0);
  // The next row is half a cell over and √3/2 of a cell away.
  const [x1, z1] = layout.cellCentre("board", 7, 7);
  near(x1 - x0, 2.1);
  near(z0 - z1, 4.2 * (Math.sqrt(3) / 2));
  for (const [col, row] of [[0, 0], [7, 6], [7, 7], [14, 12], [3, 9]] as const) {
    const [x, z] = layout.cellCentre("board", col, row);
    for (const [dx, dz] of [[0, 0], [1.6, 0], [-1, 1.4], [0, -2.2]] as const) {
      assert.deepEqual(layout.locate(x + dx, z + dz, "white", 0), { zone: "board", cell: { col, row } }, `${col},${row} +${dx},${dz}`);
    }
  }
  // Between the board's edge and the next cell out is nowhere.
  const [xe, ze] = layout.cellCentre("board", 0, 6);
  assert.ok(!("cell" in layout.locate(xe - 3, ze, "white", 0)));
  const tile = layout.manifest.prototypes["white-beetle"]!.appearance;
  const [, y0] = layout.stackSpot("board", 7, 6, 0, tile);
  const [sx, y1, sz] = layout.stackSpot("board", 7, 6, 1, tile);
  near(y1 - y0, 1.1);
  near(sx, x0);
  near(sz, z0);
});

test("an upright grid: discs stand in the wall, and a ray from in front finds their column", () => {
  const m = manifest("four-in-a-row");
  const layout = new Layout(m);
  const disc = (id: string, location: Location): ClientObject => ({
    id,
    proto: "red-disc",
    owner: "red",
    state: "disc",
    faceUp: true,
    value: null,
    location,
  });
  // The frame is 7 × 6 cells of 5 cm, standing at z = -4, its holes from 2 cm up.
  const spot = layout.place([disc("a", { zone: "frame", cell: { col: 3, row: 0 } }), disc("b", { zone: "frame", cell: { col: 0, row: 5 } })], "red");
  const a = spot.get("a")!;
  near(a.x, 0);
  near(a.z, -4);
  near(a.y, 2 + 2.5);
  near(a.tilt, Math.PI / 2);
  const b = spot.get("b")!;
  near(b.x, -15);
  near(b.y, 2 + 5.5 * 5);
  assert.deepEqual(layout.anchor({ zone: "frame", cell: { col: 3, row: 0 } }), [0, 4.5, -4]);
  assert.equal(layout.wallHeight, 32);
  // Discs fall in from just above their column, clear of the frame's 34 cm.
  assert.deepEqual(layout.mouth("frame", 3), [0, 37, -4]);
  assert.equal(layout.mouth("red-discs", 0), null);
  assert.equal(layout.mouthHeight, 37);

  // Level rays, from the players' side, straight at the frame.
  const ray = (x: number, y: number, dz = -1) => layout.onWall([x, y, 30], [0, 0, dz]);
  assert.deepEqual(ray(0, 4.5)?.location, { zone: "frame", cell: { col: 3, row: 0 } });
  assert.deepEqual(ray(-16, 20)?.location, { zone: "frame", cell: { col: 0, row: 3 } });
  const held = ray(7, 10)!;
  assert.deepEqual(held.location, { zone: "frame", cell: { col: 4, row: 1 } });
  near(held.point[2], -2);
  // Above the frame is the top of a column; too far above, beside it or from behind, nothing.
  assert.deepEqual(ray(0, 38)?.location, { zone: "frame", cell: { col: 3, row: 5 } });
  assert.equal(ray(0, 50), null);
  assert.equal(ray(20, 10), null);
  assert.equal(layout.onWall([0, 10, -30], [0, 0, 1]), null);
  // On the table, the frame's cells are never found: drops on it come from in front.
  assert.ok(!("cell" in layout.locate(0, -4, "red", 0)));
});

test("an outward hand faces away from its owner and spreads its cards side by side", () => {
  const m = manifest("crazy-eights");
  const outward: Manifest = {
    ...m,
    zones: {
      ...m.zones,
      "hand-p1": { kind: "hand", owner: "p1", visibility: "others" },
    },
  };
  const layout = new Layout(outward);
  const card = (id: string, location: Location): ClientObject => ({
    id,
    proto: "AS",
    owner: "p1",
    state: null,
    faceUp: true,
    value: null,
    location,
  });
  const hand = [0, 1, 2].map((i) => card(`c${i}`, { zone: "hand-p1", index: i }));
  const ownSpots = layout.place(hand, "p1");
  near(ownSpots.get("c0")!.yaw, 0);
  const ownGap = ownSpots.get("c1")!.x - ownSpots.get("c0")!.x;
  assert.ok(ownGap > 6.3, `own cards should not overlap: gap ${ownGap}`);
  const mid = ownSpots.get("c1")!;
  assert.deepEqual(layout.locate(mid.x, mid.z, "p1", 3), { zone: "hand-p1", index: 1 });

  const otherSpots = layout.place(hand, "p2");
  near(otherSpots.get("c0")!.yaw, -Math.PI);
  const otherGap = otherSpots.get("c1")!.x - otherSpots.get("c0")!.x;
  assert.ok(otherGap > 6.3, `other cards should not overlap: gap ${otherGap}`);
});

test("a wall stands on the board between two squares, turned as its grid is", () => {
  const m = manifest("four-walls");
  const layout = new Layout(m);
  const wall = (id: string, location: Location): ClientObject => ({ id, proto: "red-wall", owner: "red", state: null, faceUp: true, value: null, location });
  const spots = layout.place(
    [
      // Between A1 and B1 on the board's own rows: columns 0 and 1 of row 6.
      wall("along", { zone: "walls-along", cell: { col: 0, row: 0 } }),
      wall("across", { zone: "walls-across", cell: { col: 0, row: 0 } }),
      wall("spare", { zone: "red-tray" }),
      { ...wall("piece", { zone: "board", cell: { col: 0, row: 0 } }), proto: "red-square" },
    ],
    "red",
  );
  const mid = (a: [number, number], b: [number, number]) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] as const;
  const [ax, az] = mid(layout.cellCentre("board", 0, 6), layout.cellCentre("board", 1, 6));
  near(spots.get("along")!.x, ax);
  near(spots.get("along")!.z, az);
  near(Math.abs(spots.get("along")!.yaw), Math.PI / 2);
  const [cx, cz] = mid(layout.cellCentre("board", 0, 0), layout.cellCentre("board", 0, 1));
  near(spots.get("across")!.x, cx);
  near(spots.get("across")!.z, cz);
  near(spots.get("across")!.yaw, 0);
  // Boards are drawn from their underside: on the board, and on the table.
  near(spots.get("across")!.y, 1);
  near(spots.get("piece")!.y, 1);
  near(spots.get("spare")!.y, 0);
});

test("things sharing a cell stand side by side in it, clear of each other, and alone in the middle", () => {
  const pawn = { shape: "model", model: "pawn", scale: 0.5 } as const;
  const shared = new Layout({
    seats: [],
    assets: {},
    prototypes: { pawn: { appearance: pawn } },
    zones: { track: { kind: "grid", at: [0, 0], cols: 3, rows: 3, cell: 4, capacity: 16, share: true } },
  } as unknown as Manifest);
  const [cx, cz] = shared.cellCentre("track", 0, 0);
  for (let count = 1; count <= 8; count++) {
    const objects = Array.from({ length: count }, (_, i) => ({
      id: `p${i}`,
      proto: "pawn",
      owner: null,
      state: null,
      value: null,
      faceUp: true,
      location: { zone: "track", cell: { col: 0, row: 0 } },
    })) as unknown as ClientObject[];
    const spots = [...shared.place(objects, null).values()];
    if (count === 1) assert.deepEqual([spots[0]!.x, spots[0]!.z], [cx, cz]);
    for (const [i, a] of spots.entries()) {
      assert.equal(a.y, spots[0]!.y, "none on top of another");
      assert.ok(Math.hypot(a.x - cx, a.z - cz) < 2, "each is on the cell");
      // A pawn of this size is 2 cm wide.
      for (const b of spots.slice(0, i)) assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > (count <= 5 ? 1.95 : 1), `${count}: apart`);
    }
  }
  // A drop just outside the grid isn't on it.
  assert.ok("free" in shared.locate(cx, cz + 4, null, 0));
});

test("a table people sit close at: they move back as what lies loose on it spreads, and no further than its edge", () => {
  const dug = (table: object) =>
    new Layout({
      seats: [{ id: "me", name: "Me", color: "#fff", side: 0 }],
      assets: {},
      table,
      prototypes: { card: { appearance: { shape: "card", size: [8, 4], sheet: "s", index: 0 } } },
      zones: { hand: { kind: "hand", owner: "me" } },
    } as unknown as Manifest);
  const card = (location: Location) => ({ id: "a", proto: "card", owner: null, state: null, value: null, faceUp: true, location }) as unknown as ClientObject;
  const layout = dug({ size: [200, 200], close: true });
  const { reach: start, cloth } = layout;
  assert.equal(start, 17);
  assert.equal(layout.handDistance(0), 22);
  layout.sit([card({ free: [0, 0, 0], turn: 0 }), card({ zone: "hand", index: 0 })]);
  assert.equal(layout.handDistance(0), 22, "there's room for that");
  // Its far edge, and as much again as it's deep.
  assert.equal(layout.sit([card({ free: [30, 0, 0], turn: 0 })]), true);
  near(layout.reach, 30 + 4 + 4);
  assert.equal(layout.sit([card({ free: [30, 0, 0], turn: 180 })]), false, "turned round, it's no wider");
  // Only who sits there is any farther.
  near(layout.handDistance(270), 38 + 5);
  near(layout.handDistance(0), 22);
  near(layout.handDistance(90), 22);
  layout.sit([card({ free: [0, 0, 30], turn: 90 })]);
  near(layout.reach, 30 + 4 + 4);
  near(layout.place([card({ zone: "hand", index: 0 })], "me").get("a")!.z, 38 + 5);
  // What there is to see from a side: all that lies loose, and the hands on this side and the other.
  for (const side of [0, 90, 180, 270]) {
    const { at, size } = layout.inSight(side)!;
    const holds = (x: number, z: number) => Math.abs(x - at[0]) < size[0] / 2 && Math.abs(z - at[1]) < size[1] / 2;
    assert.ok(holds(0, 34) && holds(...toward(side).map((n) => n * layout.handDistance(side)) as [number, number]), `from ${side}`);
    assert.ok(!holds(...toward(side + 90).map((n) => n * 60) as [number, number]));
  }
  // The cloth stays as it is.
  near(layout.cloth, cloth);
  layout.sit([card({ free: [900, 0, 0], turn: 0 })]);
  near(layout.reach, 102);
  // And a new game starts close again.
  assert.equal(layout.sit([]), true);
  near(layout.reach, start);

  const usual = dug({ size: [200, 200] });
  near(usual.reach, 102);
  assert.equal(usual.sit([card({ free: [0, 0, 0] })]), false);
  near(usual.cloth, usual.edge);
  assert.equal(usual.inSight(0), undefined);
});
