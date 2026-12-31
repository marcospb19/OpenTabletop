import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { PerspectiveCamera, Vector3 } from "three";
import { FARTHEST, FIELD, type Framing, closeUp, focusOf, framing, nearest, screenOf, sharedFocus } from "./camera.ts";
import { Layout, toward, turn } from "./layout.ts";
import { laidFor } from "../../../sdk/src/seating.ts";
import type { Manifest } from "./protocol";

const layout = (pack: string) =>
  new Layout(JSON.parse(readFileSync(new URL(`../../../crates/engine/tests/packs/${pack}.json`, import.meta.url), "utf8")) as Manifest);

test("screens: a phone upright is tall, on its side short", () => {
  assert.equal(screenOf(390, 844), "tall");
  assert.equal(screenOf(844, 390), "short");
  assert.equal(screenOf(1280, 800), "usual");
  // A window isn't a phone, even one taller than wide.
  assert.equal(screenOf(900, 1000), "usual");
  assert.equal(screenOf(1000, 1115), "usual");
  assert.equal(screenOf(768, 1024), "usual");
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

test("a narrower window sees as much across: the camera backs off, never in jumps", () => {
  const dominoes = layout("dominoes");
  const distance = (aspect: number) => {
    const { position, target } = framing(dominoes, 0, aspect, "usual");
    return Math.hypot(position[0] - target[0], position[1] - target[1], position[2] - target[2]);
  };
  // Roomy windows all look from the same place.
  assert.equal(distance(1.3), distance(2));
  for (let aspect = 1.25; aspect > 0.6; aspect -= 0.01) {
    const [wider, narrower] = [distance(aspect), distance(aspect - 0.01)];
    assert.ok(narrower > wider && narrower < wider * 1.03, `at ${aspect}`);
    // What's across the middle of the view, half of it: the same, or near it.
    const across = (d: number, a: number) => d * a;
    assert.ok(Math.abs(across(narrower, aspect - 0.01) / across(distance(1.25), 1.25) - 1) < 0.03, `across at ${aspect}`);
  }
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
  for (const [width, height] of [[1280, 800], [1920, 1080], [1024, 768], [1000, 1115], [768, 1024], [844, 390], [390, 844]] as const) {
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

test("however far the camera goes, cards on each other are told apart, and nothing on the table is too near to be drawn", () => {
  for (const pack of ["arcana", "dominoes", "chess", "hexbugs"]) {
    const table = layout(pack);
    for (let distance = 1; distance <= FARTHEST; distance++) {
      const near = nearest(distance, table);
      const corner = table.edge * Math.SQRT2;
      assert.ok(near === 1 || near < distance - corner, `${pack} at ${distance}: drawn from ${near}`);
      // The step between depths at the far corner, in cm: a depth buffer has 24 bits.
      const step = (distance + corner) ** 2 / near / 2 ** 24;
      // Cards in a hand are 0.006 apart: see things.ts.
      assert.ok(step < 0.003, `${pack} at ${distance}: ${step} cm`);
    }
  }
});

test("a close look at a seat's own zone shows all of it, near the bottom, from behind the seat", () => {
  const seats = [0, 90, 180, 270].map((side, i) => ({ id: `p${i}`, name: "", color: "#000", side }));
  const mats = new Layout({
    id: "mats",
    name: "Mats",
    version: "0.0.0",
    sdk: 0,
    seats,
    assets: {},
    prototypes: {},
    zones: Object.fromEntries(
      seats.map(({ id, side }) => {
        const [x, z] = toward(side);
        return [id, { kind: "grid", at: [x * 47, z * 47], rotation: side, cols: 15, rows: 20, cell: 2.6 }];
      }),
    ),
  });
  for (const { id, side } of seats) {
    for (const [aspect, screen] of [[390 / 844, "tall"], [844 / 390, "short"], [1.6, "usual"], [1, "usual"]] as const) {
      const { position, target } = closeUp(mats, id, side, aspect, screen);
      const camera = new PerspectiveCamera(FIELD, aspect, 1, 1000);
      camera.position.set(...position);
      camera.lookAt(...target);
      camera.updateMatrixWorld();
      const seen = [[0, 0], [14, 0], [0, 19], [14, 19]].map(([col, row]) => {
        const [x, z] = mats.cellCentre(id, col!, row!);
        return new Vector3(x, 0, z).project(camera);
      });
      for (const { x, y } of seen) assert.ok(Math.abs(x) < 1 && y > -0.8 && y < 0.85, `${id}, ${screen}: ${x}, ${y}`);
      // Its first row at the bottom, its first column to the left.
      assert.ok(seen[0]!.y < seen[2]!.y && seen[0]!.x < seen[1]!.x);
      // No farther than it has to be: it fills the screen one way or the other.
      const [wide, high] = [seen[1]!.x - seen[0]!.x, seen[2]!.y - seen[0]!.y];
      assert.ok(wide > 1 || high > 1, `${id}, ${screen}: ${wide} by ${high}`);
    }
  }
});

test("a part of the table fits in what panels leave free, as large as it can be", () => {
  const dice = layout("five-dice");
  const focus = focusOf(dice.manifest, "p1");
  assert.ok(focus && typeof focus === "object");
  const [w, d] = focus.size;
  for (const [width, height, top, right, bottom] of [[1280, 800, 64, 302, 80], [390, 844, 92, 0, 340], [375, 640, 92, 0, 340], [844, 390, 48, 320, 110]] as const) {
    const name = `${width} by ${height}`;
    const covered = { top: top / height, right: right / width, bottom: bottom / height };
    const { position, target }: Framing = closeUp(dice, focus, 0, width / height, screenOf(width, height), covered);
    const camera = new PerspectiveCamera(FIELD, width / height, 1, 1000);
    camera.position.set(...position);
    camera.lookAt(...target);
    camera.updateMatrixWorld();
    // In pixels; the scene slides the picture half of what's covered to the left.
    const seen = [[-w / 2, -d / 2], [w / 2, -d / 2], [-w / 2, d / 2], [w / 2, d / 2]].map(([x, z]) => {
      const p: Vector3 = new Vector3(focus.at[0] + x!, 0, focus.at[1] + z!).project(camera);
      return { x: ((p.x + 1) * width) / 2 - right / 2, y: ((1 - p.y) * height) / 2 };
    });
    for (const { x, y } of seen) assert.ok(x > 0 && x < width - right && y > top && y < height - bottom, `${name}: ${x}, ${y}`);
    // Its near edge is at the bottom of that, but for a small gap.
    assert.ok(Math.abs(seen[2]!.y - (height * 0.975 - bottom)) < 1, `${name}: its near edge at ${seen[2]!.y}`);
    const wide = (seen[3]!.x - seen[2]!.x) / (width - right);
    const high = (seen[2]!.y - seen[0]!.y) / (height - top - bottom);
    assert.ok(wide > 0.9 || high > 0.85, `${name}: ${wide} by ${high} of what's free`);
  }
});

/** Risky Dice's table, laid for these seats. */
const riskyFor = (seats: readonly string[]) => new Layout(laidFor(layout("risky-dice").manifest, seats));
/** Two, three and four of them, wherever they sat. */
const RISKY = [["p1", "p2"], ["p3", "p4"], ["p1", "p3"], ["p1", "p2", "p3"], ["p2", "p3", "p4"], ["p1", "p2", "p3", "p4"]];

/** Where a point of the table is on the screen, looked at so: -1 to 1 each way. */
function onScreen({ position, target }: Framing, aspect: number, [x, y, z]: [number, number, number]) {
  const camera = new PerspectiveCamera(FIELD, aspect, 1, 1000);
  camera.position.set(...position);
  camera.lookAt(...target);
  camera.updateMatrixWorld();
  return new Vector3(x, y, z).project(camera);
}

/** The corners of what a seat's focus shows, turned as it is. */
function cornersOf(focus: { at: readonly [number, number]; size: readonly [number, number]; rotation?: number }): [number, number, number][] {
  const [w, d] = focus.size;
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => {
    const [x, z] = turn([(a! * w) / 2, (b! * d) / 2], focus.rotation ?? 0);
    return [focus.at[0] + x, 0, focus.at[1] + z];
  });
}

test("where the camera follows the turn, everyone looks at that seat's box from their own side", () => {
  for (const seats of RISKY) {
    const table = riskyFor(seats);
    const { manifest } = table;
    assert.equal(manifest.seats.length, seats.length);
    for (const { id: turn, side: theirs } of manifest.seats) {
      const tray = table.zone(`tray-${turn}`);
      assert.ok(tray?.kind === "area");
      assert.equal(tray.rotation, theirs);
      const [bx, bz] = tray.at;
      for (const seat of [...manifest.seats.map((s) => s.id), null]) {
        const focus = focusOf(manifest, seat, turn);
        assert.deepEqual(focus, manifest.seats.find((s) => s.id === turn)!.focus);
        assert.ok(focus && typeof focus === "object");
        const side = table.seatSide(seat);
        const look = closeUp(table, focus, side, 1.6, "usual");
        const { position, target } = look;
        const [dx, dz] = toward(side);
        const [out, along] = [(position[0] - target[0]) * dx + (position[2] - target[2]) * dz, (position[0] - target[0]) * dz - (position[2] - target[2]) * dx];
        assert.ok(out > 5 && Math.abs(along) < 1e-6, `${seats}: ${seat} looks at ${turn}'s from ${side}`);
        assert.ok(Math.hypot(target[0] - bx, target[2] - bz) < 15, `${seats}: ${seat} looks at ${turn}'s box, at ${theirs}`);
        // All of the box, however it's turned.
        for (const corner of cornersOf(focus)) {
          const { x, y } = onScreen(look, 1.6, corner);
          assert.ok(Math.abs(x) < 1 && Math.abs(y) < 1, `${seats}: ${seat} sees all of ${turn}'s box: ${x}, ${y}`);
        }
      }
    }
    assert.deepEqual(focusOf(manifest, seats[1]!), manifest.seats[1]!.focus, "before anyone's turn, one's own");
  }
});

test("on a phone upright, the box looked at is in the middle of the screen, or as near it as panels leave free", () => {
  const table = riskyFor(["p1", "p2"]);
  const [width, height] = [390, 844];
  for (const { focus } of table.manifest.seats) {
    assert.ok(focus && typeof focus === "object");
    for (const [top, bottom, middle] of [[92, 200, true], [92, 440, false]] as const) {
      const look: Framing = closeUp(table, focus, 0, width / height, "tall", { top: top / height, right: 0, bottom: bottom / height });
      const ups: number[] = cornersOf(focus).map((corner) => onScreen(look, width / height, corner).y);
      const [low, high] = [Math.min(...ups), Math.max(...ups)];
      if (middle) assert.ok(Math.abs(low + high) < 0.01, `from ${low} to ${high}`);
      else assert.ok(low + high > 0.01, `moved up, clear of the panels: from ${low} to ${high}`);
      assert.ok(low > (2 * bottom) / height - 1 && high < 1 - (2 * top) / height, `clear of the panels: from ${low} to ${high}`);
    }
  }
});

test("Risky Dice's whole table shows the boxes that are there, from every seat", () => {
  for (const seats of RISKY) {
    const table = riskyFor(seats);
    for (const { side } of table.manifest.seats) {
      const look = framing(table, side, 1.6, "usual");
      for (const { focus } of table.manifest.seats) {
        assert.ok(focus && typeof focus === "object");
        for (const corner of cornersOf(focus)) {
          const { x, y } = onScreen(look, 1.6, corner);
          assert.ok(Math.abs(x) < 1 && Math.abs(y) < 1, `${seats}: from ${side}, ${x}, ${y}`);
        }
      }
    }
  }
  // Two sit closer, and are looked at from closer.
  const away = (seats: string[]) => Math.hypot(...framing(riskyFor(seats), 0, 1.6, "usual").position);
  assert.ok(away(["p1", "p2"]) < away(["p1", "p2", "p3", "p4"]));
});

test("a spectator starts on what every seat starts on, if they all start on the same", () => {
  const [dice, letters, chess] = ["five-dice", "loose-letters", "chess"].map((p) => layout(p).manifest);
  assert.ok(sharedFocus(dice!) && !sharedFocus(letters!) && !sharedFocus(chess!));
  assert.deepEqual(focusOf(dice!, null), focusOf(dice!, "p2"));
  assert.equal(focusOf(letters!, null), undefined);
  assert.equal(focusOf(chess!, "white"), undefined);
});
