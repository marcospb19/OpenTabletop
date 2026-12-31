// The page's squares of table top, by top and variant: "walnut herringbone". Drawn
// here and now when nothing can wait (a table's first cover, the hero's felt), else
// in one worker shared by all, so that choosing another cover doesn't stop the page.

import { draw } from "./drawings";
import { type Away, Queue } from "./queue";
import type { Square } from "./square";

/** The worker, made when first needed. Once it fails, every square asked of it does. */
function worker(): Away<Square> {
  const drawer = new Worker(new URL("./drawer.ts", import.meta.url), { type: "module" });
  let waiting: { resolve: (square: Square) => void; reject: (why: unknown) => void } | null = null;
  let failed = false;
  drawer.addEventListener("message", ({ data }: MessageEvent<Square>) => {
    waiting?.resolve(data);
    waiting = null;
  });
  const fail = (why: Event) => {
    failed = true;
    drawer.terminate();
    waiting?.reject(why);
    waiting = null;
  };
  drawer.addEventListener("error", fail);
  drawer.addEventListener("messageerror", fail);
  return (key) =>
    new Promise((resolve, reject) => {
      if (failed) return reject(new Error("The worker that draws table tops failed"));
      waiting = { resolve, reject };
      drawer.postMessage(key);
    });
}

/** Once the page has drawn what was just chosen, before it stops to draw a square itself. */
const soon = () => new Promise<void>((resolve) => requestAnimationFrame(() => setTimeout(resolve)));

export const squares = new Queue<Square>(draw, worker, soon);
