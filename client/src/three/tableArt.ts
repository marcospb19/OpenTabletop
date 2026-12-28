// The table itself, drawn once: its light, the cloth, and the pack's zones on it
// (cells, points, piles, areas), with each seat's name at its edge. Nothing here
// moves, except the zone names and the sun, which the scene turns to whoever is looking.

import * as THREE from "three";
import { type Layout, isWedge, turn, wideEnd, yawOf } from "../lib/layout";
import { felt } from "./cloth";
import { label } from "./paint";

export interface TableArt {
  /** Zone names, to turn to face whoever is looking. */
  labels: THREE.Object3D[];
  /** Everything marked on the cloth: names (these and the seats') and the outlines of piles and areas. */
  marks: THREE.Object3D[];
  /** Grids' own squares and points, with the image of the board they lie on: hidden once that shows. */
  ownCells: { cells: THREE.Object3D; art: string }[];
  /** Frees the cloth, whose textures are large. */
  dispose(): void;
}

/** A sun that casts shadows across the whole table, for `shineFrom` to place. The rest of the light comes from the room (`surroundings`). */
export function light(scene: THREE.Scene, layout: Layout): THREE.DirectionalLight {
  const sun = new THREE.DirectionalLight("#fff4e0", 2.2);
  const r = layout.handDistance + 15;
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 1, far: r * 4 });
  sun.shadow.bias = -0.0005;
  scene.add(sun);
  return sun;
}

/**
 * Puts the sun behind the seat at `side`, over its right shoulder: it lights the
 * cards that player holds up. Everyone's own table is drawn for them alone, so
 * it's behind every player at once.
 */
export function shineFrom(sun: THREE.DirectionalLight, layout: Layout, side: number) {
  const r = layout.handDistance + 15;
  const [x, z] = turn([r * 0.4, r * 0.7], side);
  sun.position.set(x, r * 1.6, z);
}

/** The cloth, and every zone drawn on it. */
export function drawTable(scene: THREE.Scene, layout: Layout): TableArt {
  const manifest = layout.manifest;
  const size = layout.edge * 2;
  const cloth = felt(size);
  const art: TableArt = { labels: [], marks: [], ownCells: [], dispose: () => cloth.dispose() };
  const table = new THREE.Mesh(new THREE.BoxGeometry(size, 2, size), cloth);
  table.position.y = -1;
  table.receiveShadow = true;
  scene.add(table);
  const rim = new THREE.Mesh(new THREE.BoxGeometry(size + 6, 4, size + 6), new THREE.MeshStandardMaterial({ color: "#4a2e1b", roughness: 0.6 }));
  rim.position.y = -2.2;
  scene.add(rim);

  const flat = (w: number, d: number, color: THREE.ColorRepresentation, opacity = 1) => {
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(w, d),
      new THREE.MeshStandardMaterial({ color, roughness: 0.8, transparent: opacity < 1, opacity }),
    );
    mesh.rotation.x = -Math.PI / 2;
    mesh.receiveShadow = true;
    return mesh;
  };
  const place = (mesh: THREE.Object3D, x: number, z: number, rotation = 0, above = 0.02) => {
    const holder = new THREE.Group();
    holder.add(mesh);
    holder.position.set(x, layout.floor(x, z) + above, z);
    holder.rotation.y = yawOf(rotation);
    scene.add(holder);
    return holder;
  };
  const outline = (w: number, d: number) => {
    const shape = new THREE.Shape();
    shape.moveTo(-w / 2, -d / 2);
    shape.lineTo(w / 2, -d / 2);
    shape.lineTo(w / 2, d / 2);
    shape.lineTo(-w / 2, d / 2);
    shape.lineTo(-w / 2, -d / 2);
    const line = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(shape.getPoints()),
      new THREE.LineBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.35 }),
    );
    line.rotation.x = Math.PI / 2;
    return line;
  };
  const name = (text: string, x: number, z: number, rotation: number, width: number) => {
    const { texture, aspect } = label(text);
    const h = Math.min(1.6, width / aspect);
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(h * aspect, h),
      new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false }),
    );
    mesh.rotation.x = -Math.PI / 2;
    const written = place(mesh, x, z, rotation, 0.03);
    art.labels.push(written);
    art.marks.push(written);
  };
  /** Faint lines, for cells a pack draws no frame or board for. */
  const faint = (points: number[]) => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(points, 3));
    scene.add(new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.09, depthWrite: false })));
  };

  for (const [id, zone] of Object.entries(manifest.zones)) {
    switch (zone.kind) {
      case "grid": {
        if (zone.unmarked) break;
        if (zone.upright) {
          // The outlines of the cells standing in the wall.
          const points: number[] = [];
          const half = zone.cell / 2;
          const [rx, rz] = turn([1, 0], zone.rotation ?? 0);
          for (let col = 0; col < zone.cols; col++) {
            for (let row = 0; row < zone.rows; row++) {
              if (zone.mask?.[row]?.[col] === ".") continue;
              const [x, z] = layout.cellCentre(id, col, row);
              const y = (zone.elevation ?? 0) + (row + 0.5) * zone.cell;
              const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [x + rx * a! * half, y + b! * half, z + rz * a! * half]);
              for (let k = 0; k < 4; k++) points.push(...corners[k]!, ...corners[(k + 1) % 4]!);
            }
          }
          faint(points);
          break;
        }
        if (zone.shape === "hex") {
          // The outlines of the cells, so it's clear where a tile can go.
          const r = zone.cell / Math.sqrt(3);
          const points: number[] = [];
          for (let col = 0; col < zone.cols; col++) {
            for (let row = 0; row < zone.rows; row++) {
              if (zone.mask?.[row]?.[col] === ".") continue;
              const [x, z] = layout.cellCentre(id, col, row);
              for (let k = 0; k < 6; k++) {
                const a = (k * Math.PI) / 3 + yawOf(zone.rotation ?? 0);
                const b = a + Math.PI / 3;
                points.push(x + r * Math.sin(a), 0.03, z + r * Math.cos(a), x + r * Math.sin(b), 0.03, z + r * Math.cos(b));
              }
            }
          }
          faint(points);
          break;
        }
        // Squares and points of my own, until the board under them shows its art.
        const cells = new THREE.Group();
        scene.add(cells);
        const image = boardImageAt(layout, zone.at[0], zone.at[1]);
        if (image) art.ownCells.push({ cells, art: image });
        for (let col = 0; col < zone.cols; col++) {
          for (let row = 0; row < zone.rows; row++) {
            const usable = zone.mask?.[row]?.[col] !== ".";
            const [x, z] = layout.cellCentre(id, col, row);
            if (isWedge(zone)) {
              if (!usable) continue;
              const foot = (-wideEnd(row) * zone.length) / 2;
              const shape = new THREE.Shape();
              const half = zone.cell * 0.45;
              shape.moveTo(-half, foot);
              shape.lineTo(half, foot);
              shape.lineTo(0, -foot);
              const point = new THREE.Mesh(
                new THREE.ShapeGeometry(shape),
                new THREE.MeshStandardMaterial({
                  color: (col + row) % 2 ? "#e9dcc0" : "#8c2f23",
                  roughness: 0.8,
                  side: THREE.DoubleSide,
                }),
              );
              point.rotation.x = -Math.PI / 2;
              point.receiveShadow = true;
              cells.add(place(point, x, z, zone.rotation ?? 0));
            } else if (usable) {
              const dark = (col + row) % 2 === 0;
              cells.add(place(flat(zone.cell, zone.cell, dark ? "#6f4a30" : "#e8d5b0"), x, z, zone.rotation ?? 0));
            }
          }
        }
        break;
      }
      case "pile": {
        const [w, d] = layout.card;
        art.marks.push(place(outline(w, d), zone.at[0], zone.at[1], zone.rotation ?? 0));
        name(words(id), zone.at[0], zone.at[1] + d / 2 + 1.2, zone.rotation ?? 0, w * 1.4);
        break;
      }
      case "area": {
        const [w, d] = zone.size;
        if (zone.unmarked) break;
        for (const mark of [flat(w, d, "#ffffff", 0.06), outline(w, d)]) art.marks.push(place(mark, zone.at[0], zone.at[1], zone.rotation ?? 0));
        const [ox, oz] = turn([0, d / 2 + 1.2], zone.rotation ?? 0);
        name(words(id), zone.at[0] + ox, zone.at[1] + oz, zone.rotation ?? 0, w);
        break;
      }
      case "hand":
        break;
    }
  }
  // Each seat's name at its edge, in its colour; seats sharing an edge side by side.
  // With all of them at one edge, it would tell nobody where anyone sits.
  const around = new Set(manifest.seats.map((s) => s.side)).size > 1 || manifest.seats.length === 1;
  for (const seat of around ? manifest.seats : []) {
    const beside = manifest.seats.filter((s) => s.side === seat.side);
    const along = (beside.indexOf(seat) - (beside.length - 1) / 2) * 14;
    const [x, z] = turn([along, layout.handDistance + layout.card[1] * 0.75 + 1], seat.side);
    const { texture, aspect } = label(seat.name, seat.color);
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(2.4 * aspect, 2.4),
      new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false }),
    );
    mesh.rotation.x = -Math.PI / 2;
    art.marks.push(place(mesh, x, z, seat.side, 0.03));
  }
  return art;
}

/** The image of the board lying at a point, if it has one. */
function boardImageAt(layout: Layout, x: number, z: number): string | null {
  for (const spawn of layout.manifest.objects ?? []) {
    const look = layout.manifest.prototypes[spawn.proto]?.appearance;
    if (look?.shape !== "board" || !("free" in spawn.at)) continue;
    const [bx, , bz] = spawn.at.free;
    if (Math.abs(x - bx) <= look.size[0] / 2 && Math.abs(z - bz) <= look.size[1] / 2) return look.image;
  }
  return null;
}

/** A zone's name for the table: "taken-by-white" is "taken by white". */
const words = (id: string) => id.replace(/[-_]+/g, " ");
