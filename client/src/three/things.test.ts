// What's built: things that look alike share their shapes and materials, and
// nothing else does.

import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";
import type { Appearance } from "../lib/protocol";
import { type Art, build } from "./things.ts";

/** A table's art, with the images that have come in. */
const artWith = (images: Record<string, THREE.Texture> = {}): Art => ({
  image: (name) => images[name] ?? null,
  card: () => null,
  back: () => null,
  model: () => null,
  written: () => null,
});
const meshes = (a: Appearance, art: Art) => {
  const found: THREE.Mesh[] = [];
  build(a, { proto: null, value: null }, art).traverse((o) => {
    if (o instanceof THREE.Mesh) found.push(o);
  });
  return found;
};
const ringOf = (a: Appearance, art = artWith()) => meshes(a, art).find((m) => m.geometry.type === "TorusGeometry");
const colorOf = (mesh: THREE.Mesh) => `#${(mesh.material as THREE.MeshStandardMaterial).color.getHexString()}`;

const RED = { shape: "token", diameter: 4, height: 1, color: "#cc2222" } as const;

test("things that look alike share their shapes and materials", () => {
  const art = artWith();
  const [first, second] = [meshes(RED, art), meshes({ ...RED }, art)];
  assert.ok(first.length > 1);
  first.forEach((mesh, i) => {
    assert.notEqual(mesh, second[i]);
    assert.equal(mesh.geometry, second[i]!.geometry);
    assert.equal(mesh.material, second[i]!.material);
  });
});

test("another colour or size is another material or shape", () => {
  const art = artWith();
  const [red] = meshes(RED, art);
  const [blue] = meshes({ ...RED, color: "#2222cc" }, art);
  const [wide] = meshes({ ...RED, diameter: 6 }, art);
  assert.equal(red!.geometry, blue!.geometry);
  assert.notEqual(red!.material, blue!.material);
  assert.notEqual(red!.geometry, wide!.geometry);
  assert.equal(red!.material, wide!.material);
});

test("each table has its own, so that one that's gone isn't kept", () => {
  const [here] = meshes(RED, artWith());
  const [there] = meshes(RED, artWith());
  assert.notEqual(here!.geometry, there!.geometry);
  assert.notEqual(here!.material, there!.material);
});

test("a token's image is the right way up, even next to a plain one of its size", () => {
  const art = artWith({ star: new THREE.Texture() });
  const [plain] = meshes(RED, art);
  const [pictured] = meshes({ ...RED, image: "star" }, art);
  assert.notEqual(plain!.geometry, pictured!.geometry);
  // The far edge of its top (-Z) shows the image's top middle.
  const { position, uv } = pictured!.geometry.attributes;
  const cap = pictured!.geometry.groups[1]!;
  const corners = Array.from({ length: cap.count }, (_, i) => pictured!.geometry.index!.getX(cap.start + i));
  const far = corners.reduce((a, b) => (position!.getZ(b) < position!.getZ(a) ? b : a));
  assert.ok(Math.abs(uv!.getX(far) - 0.5) < 1e-6 && Math.abs(uv!.getY(far) - 1) < 1e-6);
  // And its right edge (+X) the image's right: it isn't mirrored.
  const right = corners.reduce((a, b) => (position!.getX(b) > position!.getX(a) ? b : a));
  assert.ok(Math.abs(uv!.getX(right) - 1) < 1e-6);
});

test("tokens with different images don't share a top", () => {
  const art = artWith({ star: new THREE.Texture(), moon: new THREE.Texture() });
  const top = (image: string) => (meshes({ ...RED, image }, art)[0]!.material as THREE.Material[])[1];
  assert.equal(top("star"), top("star"));
  assert.notEqual(top("star"), top("moon"));
});

test("a plain token has a ring, in the colour it asks for; one with an image never does", () => {
  assert.equal(colorOf(ringOf(RED)!), "#444444");
  assert.equal(colorOf(ringOf({ ...RED, ring: "#d8b13a" })!), "#d8b13a");
  assert.equal(ringOf({ ...RED, image: "star" }, artWith({ star: new THREE.Texture() })), undefined);
  // Nor while it's still loading.
  assert.equal(ringOf({ ...RED, image: "star" }), undefined);
});
