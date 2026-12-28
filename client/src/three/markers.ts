// The green marks on the table that show where a chosen or carried object may
// go, one per hint: the cell's shape on a grid, the held object's outline on
// a loose spot the pack turns, standing in front of the cell in an upright
// grid, and round what already lies on a wedge. Each knows its hint, so a click
// on one moves the object there.

import * as THREE from "three";
import { type Layout, isUpright, isWedge, wideEnd, yawOf } from "../lib/layout";
import { markerTurn } from "../lib/hints";
import type { Appearance, Location } from "../lib/protocol";

const LOOK = { color: "#8dffb0", transparent: true, opacity: 0.55, depthWrite: false } as const;
/** How wide the line round a wedge is, in cm. */
const EDGE = 0.32;

/** A triangle `w` wide at its foot, on +y or -y, its tip `d` away; `inset` from its edges. */
function triangle(w: number, d: number, foot: 1 | -1, inset = 0): THREE.Vector2[] {
  // How far the edges' moving in moves the corners: up its slope at the tip, and along its foot.
  const slope = Math.hypot(w / 2, d);
  const tip = (inset * slope) / (w / 2);
  const half = (w / 2) * (1 - (inset + tip) / d);
  return [
    new THREE.Vector2(-half, foot * (d / 2 - inset)),
    new THREE.Vector2(half, foot * (d / 2 - inset)),
    new THREE.Vector2(0, foot * (tip - d / 2)),
  ];
}

/** Lights up a wedge: all of it under what's there, and its edge over that. A click anywhere on its cell is on it. */
function wedgeMarker(w: number, d: number, cell: number, foot: 1 | -1, location: Location): THREE.Mesh {
  const marker = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape(triangle(w, d, foot))), new THREE.MeshBasicMaterial(LOOK));
  const line = new THREE.Shape(triangle(w, d, foot));
  line.holes.push(new THREE.Path(triangle(w, d, foot, EDGE)));
  const edge = new THREE.Mesh(new THREE.ShapeGeometry(line), new THREE.MeshBasicMaterial({ ...LOOK, depthTest: false }));
  edge.renderOrder = 1;
  const reach = new THREE.Mesh(new THREE.PlaneGeometry(cell, d), new THREE.MeshBasicMaterial({ visible: false }));
  for (const part of [edge, reach]) part.userData.location = location;
  marker.add(edge, reach);
  return marker;
}

/** Clears the markers, and lets their meshes go. */
export function clearMarkers(group: THREE.Group) {
  group.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      o.geometry.dispose();
      (o.material as THREE.Material).dispose();
    }
  });
  group.clear();
}

/** Draws a marker for each hint. `count`: how many things are at a hint already. */
export function drawMarkers(
  group: THREE.Group,
  hints: readonly Location[],
  layout: Layout,
  count: (location: Location) => number,
  held: Appearance | null,
) {
  clearMarkers(group);
  for (const hint of hints) {
    const anchor = layout.anchor(hint, count(hint));
    if (!anchor) continue;
    const [w, d] = layout.markerSize(hint, held);
    const zone = "cell" in hint ? layout.zone(hint.zone) : undefined;
    const hex = zone?.kind === "grid" && zone.shape === "hex";
    const marker =
      isWedge(zone) && "cell" in hint
        ? // Lying down, its +y is the zone's -Z.
          wedgeMarker(w, d, zone.cell, wideEnd(hint.cell.row) === 1 ? -1 : 1, hint)
        : new THREE.Mesh(
            // A hex cell's marker is a hexagon, corners toward ±Z like the cell.
            hex ? new THREE.CircleGeometry(w / Math.sqrt(3), 6, Math.PI / 6) : new THREE.PlaneGeometry(w, d),
            new THREE.MeshBasicMaterial(LOOK),
          );
    // In an upright grid, it stands in front of its cell; elsewhere it lies flat.
    if (isUpright(zone)) marker.position.z = 1;
    else marker.rotation.x = -Math.PI / 2;
    marker.userData.location = hint;
    const holder = new THREE.Group();
    holder.add(marker);
    holder.position.set(anchor[0], anchor[1] + 0.08, anchor[2]);
    holder.rotation.y = yawOf(markerTurn(hint, layout));
    group.add(holder);
  }
}

/** Shows the marker for `on` brighter than the others: the one under the mouse. */
export function lightMarker(group: THREE.Group, on: Location | null) {
  group.traverse((o) => {
    if (o instanceof THREE.Mesh) (o.material as THREE.MeshBasicMaterial).opacity = o.userData.location === on ? 0.95 : LOOK.opacity;
  });
}

/** The hint of the marker a ray meets first, if any. */
export function markerAt(ray: THREE.Raycaster, group: THREE.Group): Location | null {
  const hits = ray.intersectObjects(group.children, true);
  return (hits[0]?.object.userData.location as Location | undefined) ?? null;
}
