import assert from "node:assert/strict";
import { test } from "node:test";
import { canFold, onlyWords } from "./panels.ts";
import type { Panel, UiNode } from "./protocol";

const panel = (title: string | undefined, ...body: UiNode[]): Panel => ({ id: "p", place: "right", body, ...(title ? { title } : {}) });
const words: UiNode = { kind: "text", text: "Take turns." };
const button: UiNode = { kind: "button", id: "done", label: "Done" };
const field: UiNode = { kind: "field", id: "clue", label: "Your clue", max: 30, send: "Give clue" };

test("a panel folds if it has a title and nothing to press", () => {
  assert.equal(canFold(panel("How to play", words)), true);
  assert.equal(canFold(panel("Score", { kind: "table", rows: [["Ana", 3]] })), true);
  assert.equal(canFold(panel(undefined, words)), false);
  assert.equal(canFold(panel("Turn", words, button)), false);
  assert.equal(canFold(panel("Turn", words, field)), false);
  // However deep the button is: a score sheet's boxes, say.
  assert.equal(canFold(panel("Sheet", { kind: "table", rows: [["Ones", { kind: "row", children: [button] }]] })), false);
});

test("only words is only text: a table may keep score", () => {
  assert.equal(onlyWords(panel("How to play", words, words)), true);
  assert.equal(onlyWords(panel("Score", words, { kind: "table", rows: [["Ana", 3]] })), false);
});
