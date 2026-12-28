// When the table is drawn: only while something moves, or once it may have changed.

import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { Frames } from "./frames.ts";

/** A page's frames, given one at a time; its clock is moved by hand. */
let asked = new Map<number, () => void>();
let ids = 0;
let now = 0;

function frame(ms = 16) {
  now += ms;
  const due = asked;
  asked = new Map();
  for (const draw of due.values()) draw();
}

beforeEach(() => {
  asked = new Map();
  now = 1000;
  performance.now = () => now;
  globalThis.requestAnimationFrame = (draw) => (asked.set(++ids, () => draw(now)), ids);
  globalThis.cancelAnimationFrame = (id) => void asked.delete(id);
});

test("asleep until something changes, and again once all of it lies still", () => {
  let left = 0;
  const frames = new Frames(() => --left > 0);
  assert.equal(asked.size, 0);
  left = 3;
  frames.wake();
  frames.wake();
  assert.equal(asked.size, 1, "asked twice, drawn once");
  for (let i = 0; i < 10; i++) frame();
  assert.equal(frames.drawn, 3);
  assert.equal(asked.size, 0);
  frames.wake();
  frame();
  assert.equal(frames.drawn, 4);
});

test("time asleep doesn't count, and a hitch counts for little", () => {
  const steps: number[] = [];
  const frames = new Frames((dt) => steps.push(dt) < 3);
  now += 60_000;
  frames.wake();
  frame(16);
  frame(20);
  frame(5000);
  assert.deepEqual(steps, [0.016, 0.02, 0.1]);
});

test("a frame that fails isn't the last", () => {
  let fails = true;
  const frames = new Frames(() => {
    if (fails) throw new Error("no");
    return false;
  });
  frames.wake();
  assert.throws(() => frame());
  fails = false;
  frame();
  assert.equal(frames.drawn, 2);
  assert.equal(asked.size, 0);
});

test("once stopped, nothing wakes it", () => {
  const frames = new Frames(() => true);
  frames.wake();
  frame();
  frames.stop();
  frames.wake();
  frame();
  assert.equal(frames.drawn, 1);
});
