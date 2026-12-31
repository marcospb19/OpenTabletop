import assert from "node:assert/strict";
import { test } from "node:test";
import { Queue } from "./queue.ts";

/** A queue whose worker answers only when told to, and which counts what each side draws. */
function queue({ away = true } = {}) {
  const made: string[] = [];
  const drawnHere: string[] = [];
  const asked: { key: string; answer(): void; fail(): void }[] = [];
  let workers = 0;
  let soon: (() => void)[] = [];
  const squares = new Queue<string>(
    (key) => (drawnHere.push(key), `${key} here`),
    () => {
      workers++;
      if (!away) throw new Error("no workers here");
      return (key) =>
        new Promise((resolve, reject) => {
          made.push(key);
          asked.push({ key, answer: () => resolve(`${key} away`), fail: () => reject(new Error("failed")) });
        });
    },
    () => new Promise((resolve) => soon.push(resolve)),
  );
  /** Answers the worker's oldest question, and lets whatever follows from it happen. */
  const answer = async () => {
    asked.shift()!.answer();
    await settled();
  };
  const fail = async () => {
    asked.shift()!.fail();
    await settled();
  };
  /** Lets the page show what was chosen, so that it may draw here. */
  const show = async () => {
    const waiting = soon;
    soon = [];
    for (const go of waiting) go();
    await settled();
  };
  return { squares, made, drawnHere, asked, answer, fail, show, workers: () => workers };
}

const settled = () => new Promise((resolve) => setTimeout(resolve));

test("what's drawn already is shown at once, and the worker isn't even made", () => {
  const { squares, workers } = queue();
  assert.equal(squares.now("walnut slab"), "walnut slab here");
  assert.equal(squares.want("walnut slab"), null);
  assert.equal(workers(), 0);
});

test("the last of many quick choices wins: one worker, and only the first and the last are drawn", async () => {
  const { squares, made, answer, workers } = queue();
  const keys = Array.from({ length: 20 }, (_, i) => `top ${i}`);
  const done = keys.map((key) => squares.want(key));
  squares.ahead("ahead 1");
  assert.equal(workers(), 1);
  assert.deepEqual(made, ["top 0"]);
  assert.equal(squares.wanted(), "top 19");
  // Those dropped say so at once, rather than hang.
  for (const drop of done.slice(1, -1)) assert.equal(await drop, null);
  await answer();
  // The first is kept, though no longer wanted.
  assert.equal(await done[0], "top 0 away");
  assert.equal(squares.drawn("top 0"), "top 0 away");
  assert.deepEqual(made, ["top 0", "top 19"]);
  await answer();
  assert.equal(await done[19], "top 19 away");
  assert.equal(squares.wanted(), null);
  // Only then what may be picked next.
  assert.deepEqual(made, ["top 0", "top 19", "ahead 1"]);
  await answer();
  assert.equal(workers(), 1);
  // A dropped one can be asked for again.
  const again = squares.want("top 5");
  await answer();
  assert.equal(await again, "top 5 away");
});

test("what the player waits for goes before what's drawn ahead, and only the last of each waits", async () => {
  const { squares, made, answer } = queue();
  const first = squares.want("slate riven");
  squares.ahead("slate honed");
  squares.ahead("slate tiles");
  const second = squares.want("marble pale-veins");
  await answer();
  await answer();
  assert.deepEqual(made, ["slate riven", "marble pale-veins", "slate tiles"]);
  assert.equal(await first, "slate riven away");
  assert.equal(await second, "marble pale-veins away");
  await answer();
  // Nothing's drawn ahead that is drawn already.
  squares.ahead("slate tiles");
  assert.deepEqual(made, ["slate riven", "marble pale-veins", "slate tiles"]);
});

test("one being drawn ahead and then chosen isn't drawn twice: the choice waits for it", async () => {
  const { squares, made, answer } = queue();
  squares.ahead("night nebula");
  const chosen = squares.want("night nebula");
  assert.equal(squares.wanted(), "night nebula");
  assert.equal(squares.want("night nebula"), chosen);
  await answer();
  assert.equal(await chosen, "night nebula away");
  assert.deepEqual(made, ["night nebula"]);
});

test("one being drawn and chosen again, after another, is waited for once more", async () => {
  const { squares, made, answer } = queue();
  const first = squares.want("night clear");
  const other = squares.want("night blue");
  const again = squares.want("night clear");
  assert.equal(await other, null);
  assert.equal(again, first);
  assert.equal(squares.wanted(), "night clear");
  await answer();
  assert.equal(await again, "night clear away");
  assert.deepEqual(made, ["night clear"]);
});

test("going back to one drawn already drops the choice waiting", async () => {
  const { squares, made, answer } = queue();
  squares.now("felt plain");
  void squares.want("walnut boards");
  const waiting = squares.want("walnut slab");
  assert.equal(squares.want("felt plain"), null);
  assert.equal(await waiting, null);
  assert.equal(squares.wanted(), null);
  await answer();
  assert.deepEqual(made, ["walnut boards"]);
});

test("who listens hears which square the player waits for", async () => {
  const { squares, answer } = queue();
  const heard: (string | null)[] = [];
  const stop = squares.listen((key) => heard.push(key));
  void squares.want("linen fine-weave");
  await answer();
  stop();
  void squares.want("linen herringbone");
  assert.deepEqual(heard, [null, "linen fine-weave", null]);
});

test("with no worker, squares are drawn on the page: only the latest choice, and nothing ahead", async () => {
  const { squares, drawnHere, show, workers } = queue({ away: false });
  const done = ["a 1", "a 2", "a 3", "a 4"].map((key) => squares.want(key));
  squares.ahead("b 1");
  await show();
  await show();
  assert.deepEqual(drawnHere, ["a 4"]);
  assert.deepEqual(await Promise.all(done), [null, null, null, "a 4 here"]);
  for (let i = 0; i < 5; i++) void squares.want(`c ${i}`);
  await show();
  await show();
  // It isn't tried again, however many are asked for.
  assert.equal(workers(), 1);
  assert.deepEqual(drawnHere, ["a 4", "c 4"]);
});

test("a worker that fails has what it was drawing drawn on the page, and isn't asked again", async () => {
  const { squares, made, drawnHere, fail, show, workers } = queue();
  const chosen = squares.want("velvet even");
  await fail();
  await show();
  assert.equal(await chosen, "velvet even here");
  const next = squares.want("velvet crushed");
  await show();
  assert.equal(await next, "velvet crushed here");
  assert.deepEqual(made, ["velvet even"]);
  assert.deepEqual(drawnHere, ["velvet even", "velvet crushed"]);
  assert.equal(workers(), 1);
});
