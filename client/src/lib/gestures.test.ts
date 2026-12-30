import assert from "node:assert/strict";
import { test } from "node:test";
import { DOUBLE_TAP_MS, FINGER, Gestures, type PointerInput, around, turned } from "./gestures.ts";

const mouse = (x: number, y: number, at = 0): PointerInput => ({ id: 1, touch: false, x, y, at });
const finger = (x: number, y: number, at = 0, id = 7): PointerInput => ({ id, touch: true, x, y, at });

test("a press that doesn't move is a tap, and chooses", () => {
  const g = new Gestures();
  g.press("card", mouse(100, 100));
  assert.equal(g.move(mouse(103, 101)), null);
  assert.equal(g.dragging, false);
  assert.deepEqual(g.release(mouse(103, 101)), { kind: "tap", alias: "card" });
  assert.equal(g.pressed, null);
});

test("a press that moves far enough is a drag, and drops", () => {
  const g = new Gestures();
  g.press("pawn", mouse(100, 100));
  assert.equal(g.move(mouse(106, 100)), "drag");
  assert.equal(g.dragging, true);
  // Once dragging, every move carries, even back where it started.
  assert.equal(g.move(mouse(100, 100)), "drag");
  assert.deepEqual(g.release(mouse(100, 100)), { kind: "drop", alias: "pawn", back: true });
});

test("something carried off and let go about where it was picked up is put back", () => {
  const g = new Gestures();
  const dropAt = (x: number, y: number) => {
    g.press("king", mouse(100, 100));
    g.move(mouse(200, 150));
    return g.release(mouse(x, y));
  };
  assert.deepEqual(dropAt(100, 100), { kind: "drop", alias: "king", back: true });
  assert.deepEqual(dropAt(106, 108), { kind: "drop", alias: "king", back: true });
  assert.deepEqual(dropAt(100, 115), { kind: "drop", alias: "king", back: false });
});

test("a finger may wobble more than a mouse before it drags", () => {
  const g = new Gestures();
  g.press("tile", finger(100, 100));
  assert.equal(g.move(finger(108, 100)), null);
  assert.equal(g.move(finger(111, 100)), "drag");
});

test("with nothing pressed, a mouse hovers and a finger does nothing", () => {
  const g = new Gestures();
  assert.equal(g.move(mouse(10, 10)), "hover");
  assert.equal(g.move(finger(10, 10)), null);
});

test("only the pointer that pressed counts; a second finger is the camera's", () => {
  const g = new Gestures();
  assert.equal(g.canPress(0, true), true);
  g.press("die", finger(50, 50, 0, 1));
  assert.equal(g.canPress(0, true), false);
  assert.equal(g.canPress(0, false), false);
  assert.equal(g.move(finger(200, 200, 10, 2)), null);
  assert.equal(g.release(finger(200, 200, 20, 2)), null);
  assert.equal(g.pressed, "die");
  // The right button turns the camera.
  assert.equal(new Gestures().canPress(2, true), false);
});

test("two quick taps on the same thing are a double tap; slow or different ones aren't", () => {
  const g = new Gestures();
  g.press("card", finger(0, 0, 0));
  assert.equal(g.release(finger(0, 0, 50))?.kind, "tap");
  g.press("card", finger(0, 0, 150));
  assert.deepEqual(g.release(finger(0, 0, 50 + DOUBLE_TAP_MS - 1)), { kind: "double", alias: "card" });
  // A third tap starts over.
  g.press("card", finger(0, 0, 500));
  assert.equal(g.release(finger(0, 0, 520))?.kind, "tap");
  // Too slow.
  g.press("card", finger(0, 0, 900));
  assert.equal(g.release(finger(0, 0, 520 + DOUBLE_TAP_MS))?.kind, "tap");
  // Something else.
  g.press("other", finger(0, 0, 1000));
  assert.equal(g.release(finger(0, 0, 1010))?.kind, "tap");
});

test("a mouse doesn't double tap: it double clicks", () => {
  const g = new Gestures();
  g.press("card", mouse(0, 0));
  g.release(mouse(0, 0, 10));
  g.press("card", mouse(0, 0));
  assert.equal(g.release(mouse(0, 0, 20))?.kind, "tap");
});

test("a double click just after a finger left is the browser's echo of a double tap", () => {
  const g = new Gestures();
  assert.equal(g.doubleClick(0), true);
  g.press("card", finger(0, 0, 0));
  g.release(finger(0, 0, 5000));
  assert.equal(g.doubleClick(5500), false);
  assert.equal(g.doubleClick(6000), true);
});

test("a cancelled press gives back what was pressed on", () => {
  const g = new Gestures();
  g.press("tile", finger(0, 0, 0, 3));
  assert.equal(g.cancel(4), null);
  assert.equal(g.cancel(3), "tile");
  assert.equal(g.pressed, null);
  assert.equal(g.release(finger(0, 0, 10, 3)), null);
});

test("a finger looks around itself; a mouse only right under it", () => {
  assert.deepEqual(around(false), [[0, 0]]);
  const spots = around(true);
  assert.deepEqual(spots[0], [0, 0]);
  assert.ok(spots.some(([dx, dy]) => dx === FINGER && dy === 0));
});

test("Q and E turn a step either way, round the circle", () => {
  assert.equal(turned(0, "e"), 15);
  assert.equal(turned(0, "Q"), 345);
  assert.equal(turned(350, "E"), 5);
  assert.equal(turned(90, "x"), null);
  assert.equal(turned(270, "e", 90), 0);
});
