// What the client works out about a pack's panels from what's in them, so that
// packs don't have to say.

import type { Panel, UiNode } from "./protocol";

const hasControl = (node: UiNode | string | number): boolean => {
  if (typeof node !== "object") return false;
  if (node.kind === "button" || node.kind === "field") return true;
  if (node.kind === "row") return node.children.some(hasControl);
  return node.kind === "table" && node.rows.some((row) => row.some(hasControl));
};

/** Whether a panel can be folded down to its title: not without one, nor with buttons to press or fields to write in. */
export const canFold = (panel: Panel): boolean => !!panel.title && !panel.body.some(hasControl);

/** Whether a panel is only there to be read, such as how to play: words, and nothing that keeps score. */
export const onlyWords = (panel: Panel): boolean => panel.body.every((node) => node.kind === "text");
