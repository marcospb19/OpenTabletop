// The page `write.ts` takes its pictures of: the room's own table, with a game
// on it and nothing else.

import "@fontsource-variable/figtree";
import type { ClientObject, Manifest, Pose } from "../src/lib/protocol";
import { TableScene } from "../src/three/scene";

export interface Shot {
  manifest: Manifest;
  /** Where the pack's art is, by asset name. */
  assets: Record<string, string>;
  objects: ClientObject[];
  viewer: string | null;
  /** Where thrown dice lie, by id. */
  poses: Record<string, Pose>;
  camera: { position: [number, number, number]; target: [number, number, number] };
}

declare global {
  interface Window {
    /** Puts a game on the table; done once everything on it is drawn. */
    show(shot: Shot): Promise<void>;
  }
}

// The cloth's fibres lie at random: the same way every time here, so that a
// cover only changes when something in it does.
let seed = 1;
Math.random = () => {
  seed = (seed * 48271) % 2147483647;
  return seed / 2147483647;
};

const frame = () => new Promise(requestAnimationFrame);

window.show = async ({ manifest, assets, objects, viewer, poses, camera }) => {
  const hooks = { hints: async () => [], move: async () => false, shift: async () => false, flip() {}, roll() {} };
  const scene = new TableScene(document.querySelector("#table")!, manifest, assets, hooks);
  scene.setView(objects, viewer, [], poses, false, 0, true);
  scene.pose(camera.position, camera.target);
  do await frame();
  while (scene.loading);
  // What came in last is drawn, and its shadow.
  for (let i = 0; i < 10; i++) await frame();
};
