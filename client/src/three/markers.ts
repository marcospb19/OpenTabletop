// The green marks on the table that show where a chosen or carried object may
// go, one per hint: the cell's shape on a grid, the held object's outline on
// a loose spot the pack turns, standing in front of the cell in an upright
// grid. Each knows its hint, so a click on one moves the object there.

import * as THREE from "three";
import { type Layout, isUpright, yawOf } from "../lib/layout";
import { markerTurn } from "../lib/hints";
import type { Appearance, Location } from "../lib/protocol";

const LOOK = { color: "#8dffb0", transparent: true, opacity: 0.55, depthWrite: false } as const;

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
    const marker = new THREE.Mesh(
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
