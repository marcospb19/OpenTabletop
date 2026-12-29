// Where the table is darkened under things: once under a pile, less under what's
// lifted, and not under what leans or is up in the air.

import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";
import { Contacts, footprint } from "./contacts.ts";

const token = { shape: "token", diameter: 4, height: 1 } as const;
const body = () => new THREE.Mesh(new THREE.CylinderGeometry(2, 2, 1, 40));
const foot = footprint(body(), token);

/** How dark each patch is, with tokens at these places on a table 0.1 high. */
function patches(places: { at: [number, number, number]; lean?: number }[]): number[] {
  const contacts = new Contacts();
  for (const { at, lean = 0 } of places) {
    const root = new THREE.Group();
    root.position.set(...at);
    root.rotation.x = lean;
    contacts.add(root, foot, () => 0.1);
  }
  contacts.draw();
  const mesh = contacts.group.children[0] as THREE.InstancedMesh;
  const dark = mesh.geometry.getAttribute("dark");
  return Array.from({ length: mesh.count }, (_, i) => dark.getX(i));
}

test("what stands on the table has a disc for a foot", () => {
  assert.equal(foot.round, 1);
  assert.ok(Math.abs(foot.half.x - 2) < 0.01 && foot.half.y === 0.5);
});

test("each thing darkens the table under it; a pile, once", () => {
  assert.equal(patches([{ at: [0, 0.6, 0] }, { at: [10, 0.6, 0] }]).length, 2);
  const pile = [3.6, 0.6, 2.6, 1.6].map((y) => ({ at: [0, y, 0] as [number, number, number] }));
  assert.deepEqual(patches(pile), patches([{ at: [0, 0.6, 0] }]));
});

test("the higher it's lifted the less, and none up in the air", () => {
  const [down] = patches([{ at: [0, 0.6, 0] }]);
  const [up] = patches([{ at: [0, 1.4, 0] }]);
  assert.ok(up! > 0 && up! < down! / 2);
  assert.deepEqual(patches([{ at: [0, 3.6, 0] }]), []);
});

test("nothing under what leans, like a card held up", () => {
  assert.deepEqual(patches([{ at: [0, 2, 0], lean: 0.9 }]), []);
});
