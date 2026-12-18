// Where things are on the table. The engine only knows logical places (a cell, a
// position in a pile, a hand); this turns them into centimetres, and back.
//
// The table is the XZ plane, +Y up, origin at its centre. A seat's `side` and a
// zone's `rotation` are degrees clockwise seen from above, 0 being the +Z edge,
// so a zone with its seat's side as rotation faces that seat. Seen from its own
// seat, a zone's local +X is to the right and local -Z is away.

import type { Appearance, ClientObject, Location, Manifest, Vec2, Zone } from "./protocol";

export interface Spot {
  x: number;
  y: number;
  z: number;
  /** Radians about +Y (three.js's sense). */
  yaw: number;
  /** Radians about the object's own X: a hand's cards lean toward their player. */
  tilt: number;
  faceUp: boolean;
}

const RAD = Math.PI / 180;

/** Turns a side or rotation (clockwise degrees) into a yaw about +Y. */
export const yawOf = (degrees: number) => -degrees * RAD;

/** Turns a local vector by a zone's rotation. */
/** How near an area something must be dropped to snap into it, in cm. */
export const SNAP = 2;

export function turn([x, z]: Vec2, degrees: number): [number, number] {
  const a = yawOf(degrees);
  return [x * Math.cos(a) + z * Math.sin(a), -x * Math.sin(a) + z * Math.cos(a)];
}

/** The unit vector from the centre toward a seat. */
export const toward = (side: number): [number, number] => turn([0, 1], side);

/** What an object looks like: its prototype, with its state's changes. */
export function appearanceOf(manifest: Manifest, object: Pick<ClientObject, "proto" | "state">): Appearance | null {
  if (object.proto === null) return null;
  const proto = manifest.prototypes[object.proto];
  if (!proto) return null;
  const change = object.state ? proto.states?.[object.state] : undefined;
  return { ...proto.appearance, ...change } as Appearance;
}

/** What a hidden object probably looks like: the pack's first card, if it has cards. */
export function hiddenAppearance(manifest: Manifest): Appearance {
  for (const proto of Object.values(manifest.prototypes)) {
    if (proto.appearance.shape === "card") return proto.appearance;
  }
  return { shape: "token", diameter: 3, height: 1, color: "#888" };
}

/** Width and depth on the table. */
export function footprint(a: Appearance): [number, number] {
  switch (a.shape) {
    case "card":
      return [a.size[0], a.size[1]];
    case "token":
      return [a.diameter, a.diameter];
    case "board":
      return [a.size[0], a.size[1]];
    case "die":
      return [a.size, a.size];
    case "model":
      return [4 * (a.scale ?? 1), 4 * (a.scale ?? 1)];
  }
}

/** How much higher the next object on a stack sits. */
export function thickness(a: Appearance): number {
  switch (a.shape) {
    case "card":
      return 0.06;
    case "token":
      return a.height;
    case "board":
      return a.thickness;
    case "die":
      return a.size;
    case "model":
      return 5 * (a.scale ?? 1);
  }
}

/** The pack's table, laid out: zones by name and the size of everything. */
export class Layout {
  readonly manifest: Manifest;
  /** Half the width of what's on the table, hands excluded. */
  readonly reach: number;
  /** A card's size, for hands and pile outlines. */
  readonly card: Vec2;
  /** Boards' tops, for what sits on them. */
  readonly #boards: { x: number; z: number; w: number; d: number; top: number }[] = [];

  constructor(manifest: Manifest) {
    this.manifest = manifest;
    const hidden = hiddenAppearance(manifest);
    this.card = hidden.shape === "card" ? hidden.size : [6.3, 8.8];
    let reach = 20;
    const grow = (x: number, z: number, w: number, d: number) => {
      reach = Math.max(reach, Math.abs(x) + w / 2, Math.abs(z) + d / 2);
    };
    for (const [id, zone] of Object.entries(manifest.zones)) {
      if (zone.kind === "hand") continue;
      const [w, d] = this.zoneSize(id);
      grow(zone.at[0], zone.at[1], w, d);
    }
    for (const spawn of manifest.objects ?? []) {
      const a = appearanceOf(manifest, { proto: spawn.proto, state: spawn.state ?? null });
      if (a?.shape === "board" && "free" in spawn.at) {
        const [x, , z] = spawn.at.free;
        this.#boards.push({ x, z, w: a.size[0], d: a.size[1], top: spawn.at.free[1] + a.thickness });
        grow(x, z, a.size[0], a.size[1]);
      }
    }
    if (manifest.table) reach = Math.max(reach, manifest.table.size[0] / 2, manifest.table.size[1] / 2);
    this.reach = reach + 2;
  }

  zone(id: string): Zone | undefined {
    return this.manifest.zones[id];
  }

  /** A zone's width and depth in its own frame (a pile: one card, a hand: none). */
  zoneSize(id: string): Vec2 {
    const zone = this.zone(id);
    switch (zone?.kind) {
      case "grid":
        return [zone.cols * zone.cell, zone.rows * zone.cell];
      case "area":
        return zone.size;
      case "pile": {
        const [w, d] = this.card;
        const [fx, fz] = zone.fan ?? [0, 0];
        return [w + Math.abs(fx) * 12, d + Math.abs(fz) * 12];
      }
      default:
        return [0, 0];
    }
  }

  /** How far from the centre hands are. */
  get handDistance(): number {
    return this.reach + this.card[1] / 2 + 3;
  }

  /** The height of the table at a point: a board's top, or 0. */
  floor(x: number, z: number): number {
    let top = 0;
    for (const b of this.#boards) {
      if (Math.abs(x - b.x) <= b.w / 2 && Math.abs(z - b.z) <= b.d / 2) top = Math.max(top, b.top);
    }
    return top;
  }

  seatSide(seat: string | null): number {
    return this.manifest.seats.find((s) => s.id === seat)?.side ?? 0;
  }

  /** The centre of a grid cell. */
  cellCentre(zoneId: string, col: number, row: number): [number, number] {
    const zone = this.zone(zoneId);
    if (zone?.kind !== "grid") return [0, 0];
    const local: Vec2 = [(col - (zone.cols - 1) / 2) * zone.cell, ((zone.rows - 1) / 2 - row) * zone.cell];
    const [x, z] = turn(local, zone.rotation ?? 0);
    return [zone.at[0] + x, zone.at[1] + z];
  }

  /** Where the `index`th object of a pile goes. */
  pileSpot(zoneId: string, index: number, a: Appearance): [number, number, number] {
    const zone = this.zone(zoneId);
    if (zone?.kind !== "pile") return [0, 0, 0];
    const [fx, fz] = turn(zone.fan ?? [0, 0], zone.rotation ?? 0);
    const x = zone.at[0] + fx * index;
    const z = zone.at[1] + fz * index;
    // A fanned pile still rises a little, so each card covers the one before.
    return [x, this.floor(x, z) + (index + 0.5) * thickness(a), z];
  }

  /** Where the `index`th of `count` objects in an area goes: rows, from its far left. */
  /**
   * The `index`th of `count` objects in an area: in rows from its middle out,
   * so that a pair of dice sits in the middle of the tray. A full area starts
   * another layer.
   */
  areaSpot(zoneId: string, index: number, a: Appearance, count = index + 1): [number, number, number] {
    const zone = this.zone(zoneId);
    if (zone?.kind !== "area") return [0, 0, 0];
    const [w, d] = zone.size;
    const [fw, fd] = footprint(a);
    const step = [fw * 1.25, fd * 1.25];
    const perRow = Math.max(1, Math.floor(w / step[0]!));
    const rows = Math.max(1, Math.floor(d / step[1]!));
    const perLayer = perRow * rows;
    const layer = Math.floor(index / perLayer);
    const i = index % perLayer;
    // How many share this layer, and this row of it.
    const inLayer = Math.min(perLayer, Math.max(count, index + 1) - layer * perLayer);
    const row = Math.floor(i / perRow);
    const inRow = Math.min(perRow, inLayer - row * perRow);
    const usedRows = Math.ceil(inLayer / perRow);
    const local: Vec2 = [step[0]! * ((i % perRow) - (inRow - 1) / 2), step[1]! * (row - (usedRows - 1) / 2)];
    const [x, z] = turn(local, zone.rotation ?? 0);
    const wx = zone.at[0] + x;
    const wz = zone.at[1] + z;
    return [wx, this.floor(wx, wz) + (layer + 0.5) * thickness(a), wz];
  }

  /**
   * How far a stacking grid's outer cells reach, from their inner edge
   * outward: a backgammon point, as long as four checkers.
   */
  pointLength(zoneId: string): number {
    const zone = this.zone(zoneId);
    return zone?.kind === "grid" ? zone.cell * 3.6 : 0;
  }

  /** A grid cell's `index`th object, when cells hold more than one. */
  stackSpot(zoneId: string, col: number, row: number, index: number, a: Appearance): [number, number, number] {
    const zone = this.zone(zoneId);
    const [cx, cz] = this.cellCentre(zoneId, col, row);
    if (zone?.kind !== "grid") return [cx, 0, cz];
    // Lines of four, running from the cell away from the grid's middle, as on a
    // backgammon point; then another layer on top.
    const [, d] = footprint(a);
    const away = row < (zone.rows - 1) / 2 ? 1 : row > (zone.rows - 1) / 2 ? -1 : 0;
    const along = index % 4;
    const layer = Math.floor(index / 4);
    const [ox, oz] = turn([0, away * (along + layer * 0.5) * d], zone.rotation ?? 0);
    const x = cx + ox;
    const z = cz + oz;
    return [x, this.floor(x, z) + (layer + 0.5) * thickness(a), z];
  }

  /**
   * Where each object goes. `objects` is in the viewer's order, which is all
   * that orders a hand someone else holds.
   */
  place(objects: readonly ClientObject[], viewer: string | null): Map<string, Spot> {
    const spots = new Map<string, Spot>();
    const look = (o: ClientObject) => appearanceOf(this.manifest, o) ?? hiddenAppearance(this.manifest);
    const inCell = new Map<string, number>();
    const inHand = new Map<string, ClientObject[]>();
    const inArea = new Map<string, number>();
    const areaCount = new Map<string, number>();
    for (const { location: l } of objects) {
      if ("zone" in l && this.zone(l.zone)?.kind === "area") {
        const n = "index" in l ? l.index + 1 : (areaCount.get(l.zone) ?? 0) + 1;
        areaCount.set(l.zone, Math.max(areaCount.get(l.zone) ?? 0, n));
      }
    }
    for (const o of objects) {
      const a = look(o);
      const loc = o.location;
      const lying = (x: number, y: number, z: number, degrees = 0): Spot => ({
        x,
        y,
        z,
        yaw: yawOf(degrees),
        tilt: 0,
        faceUp: o.faceUp,
      });
      if ("free" in loc) {
        const [x, y, z] = loc.free;
        // A board is the floor itself; anything else lies on whatever is there.
        const at = a.shape === "board" ? y : Math.max(y, this.floor(x, z)) + thickness(a) / 2;
        spots.set(o.id, lying(x, at, z));
        continue;
      }
      const zone = this.zone(loc.zone);
      if (!zone) continue;
      const rotation = zone.kind === "hand" ? 0 : (zone.rotation ?? 0);
      if (zone.kind === "hand") {
        inHand.set(loc.zone, [...(inHand.get(loc.zone) ?? []), o]);
      } else if ("cell" in loc) {
        const key = `${loc.zone} ${loc.cell.col} ${loc.cell.row}`;
        const n = inCell.get(key) ?? 0;
        inCell.set(key, n + 1);
        if (zone.kind === "grid" && (zone.capacity ?? 1) > 1) {
          const [x, y, z] = this.stackSpot(loc.zone, loc.cell.col, loc.cell.row, n, a);
          spots.set(o.id, lying(x, y, z, rotation));
        } else {
          const [x, z] = this.cellCentre(loc.zone, loc.cell.col, loc.cell.row);
          spots.set(o.id, lying(x, this.floor(x, z) + thickness(a) / 2, z, rotation));
        }
      } else if (zone.kind === "pile") {
        const index = "index" in loc ? loc.index : 0;
        const [x, y, z] = this.pileSpot(loc.zone, index, a);
        spots.set(o.id, lying(x, y, z, rotation));
      } else if (zone.kind === "area") {
        const index = "index" in loc ? loc.index : (inArea.get(loc.zone) ?? 0);
        inArea.set(loc.zone, Math.max(inArea.get(loc.zone) ?? 0, index + 1));
        const [x, y, z] = this.areaSpot(loc.zone, index, a, areaCount.get(loc.zone));
        spots.set(o.id, lying(x, y, z, rotation));
      }
    }
    for (const [zoneId, held] of inHand) {
      const zone = this.zone(zoneId);
      if (zone?.kind !== "hand") continue;
      // Whoever holds the hand sees it in their order; others in theirs.
      const ordered = held
        .map((o, i) => ({ o, i: "index" in o.location ? o.location.index : i }))
        .sort((a, b) => a.i - b.i)
        .map(({ o }) => o);
      const mine = zone.owner === viewer;
      ordered.forEach((o, i) => spots.set(o.id, this.handSpot(zoneId, i, ordered.length, mine)));
    }
    return spots;
  }

  /** A card in a hand: along its owner's edge, leaning toward them. */
  /**
   * A card held in a hand: standing on its edge, its face toward its owner
   * whether or not others can see it (a card nobody else knows shows its back
   * on both sides).
   */
  handSpot(zoneId: string, index: number, count: number, mine: boolean): Spot {
    const zone = this.zone(zoneId);
    const side = zone?.kind === "hand" ? this.seatSide(zone.owner) : 0;
    const [w, d] = this.card;
    const room = this.reach * 1.6;
    const gap = Math.min(w * (mine ? 0.8 : 0.45), room / Math.max(count, 1));
    const offset = (index - (count - 1) / 2) * gap;
    const tilt = mine ? 1.05 : 0.5;
    const [x, z] = turn([offset, this.handDistance], side);
    return {
      x,
      // Leaning cards stand on their bottom edge; each a little above the last,
      // so they overlap left to right.
      y: (Math.sin(tilt) * d) / 2 + 0.2 + index * 0.01,
      z,
      yaw: yawOf(side),
      tilt,
      faceUp: true,
    };
  }

  /** Where something dropped at `location` would go: for showing hints. */
  anchor(location: Location, count = 0): [number, number, number] | null {
    if ("free" in location) return [...location.free];
    const zone = this.zone(location.zone);
    if (!zone) return null;
    if ("cell" in location) {
      const [x, z] = this.cellCentre(location.zone, location.cell.col, location.cell.row);
      return [x, this.floor(x, z), z];
    }
    switch (zone.kind) {
      case "pile": {
        const [fx, fz] = turn(zone.fan ?? [0, 0], zone.rotation ?? 0);
        const n = "index" in location ? location.index : count;
        const x = zone.at[0] + fx * n;
        const z = zone.at[1] + fz * n;
        return [x, this.floor(x, z), z];
      }
      case "area":
        return [zone.at[0], this.floor(zone.at[0], zone.at[1]), zone.at[1]];
      case "hand": {
        const [x, z] = turn([0, this.handDistance], this.seatSide(zone.owner));
        return [x, 0, z];
      }
      case "grid":
        return null;
    }
  }

  /** The size of a hint's marker. */
  markerSize(location: Location): Vec2 {
    if ("free" in location) return [3, 3];
    const zone = this.zone(location.zone);
    switch (zone?.kind) {
      case "grid":
        return [zone.cell * 0.9, zone.cell * 0.9];
      case "area":
        return zone.size;
      case "pile":
        return this.card;
      case "hand":
        return [this.reach, this.card[1]];
      default:
        return [3, 3];
    }
  }

  /**
   * The place a drop at this point means, without hints: a grid cell, a pile, an
   * area, the dropper's own hand, or else the bare table.
   */
  locate(x: number, z: number, viewer: string | null, handCount: number): Location {
    // The viewer's own hand: along their edge.
    for (const [id, zone] of Object.entries(this.manifest.zones)) {
      if (zone.kind !== "hand" || zone.owner !== viewer) continue;
      const side = this.seatSide(zone.owner);
      const [lx, lz] = turn([x, z], -side);
      if (lz > this.handDistance - this.card[1] * 0.8) {
        const [w] = this.card;
        const gap = Math.min(w * 0.8, (this.reach * 1.6) / Math.max(handCount, 1));
        const index = Math.round(lx / gap + (handCount - 1) / 2);
        return { zone: id, index: Math.min(Math.max(index, 0), Math.max(handCount - 1, 0)) };
      }
    }
    let best: { location: Location; distance: number } | null = null;
    const consider = (location: Location, distance: number) => {
      if (!best || distance < best.distance) best = { location, distance };
    };
    for (const [id, zone] of Object.entries(this.manifest.zones)) {
      if (zone.kind === "hand") continue;
      const [lx, lz] = turn([x - zone.at[0], z - zone.at[1]], -(zone.rotation ?? 0));
      if (zone.kind === "grid") {
        const col = Math.floor(lx / zone.cell + zone.cols / 2);
        let row = Math.floor(zone.rows / 2 - lz / zone.cell);
        // A stacking grid's outer cells run on along their points.
        if ((zone.capacity ?? 1) > 1) {
          const beyond = this.pointLength(id) - zone.cell;
          const edge = (zone.rows / 2) * zone.cell;
          if (row < 0 && lz <= edge + beyond) row = 0;
          if (row >= zone.rows && lz >= -edge - beyond) row = zone.rows - 1;
        }
        const usable = zone.mask?.[row]?.[col] !== ".";
        if (col >= 0 && col < zone.cols && row >= 0 && row < zone.rows && usable) {
          consider({ zone: id, cell: { col, row } }, 0);
        }
      } else if (zone.kind === "area") {
        // Dropped near an area is close enough: it snaps in.
        const [ex, ez] = [Math.abs(lx) - zone.size[0] / 2, Math.abs(lz) - zone.size[1] / 2];
        if (ex <= SNAP && ez <= SNAP) consider({ zone: id }, 1 + Math.max(ex, ez, 0) / 100);
      } else {
        const [w, d] = this.card;
        // A pile is a card's size, drawn out along its fan.
        const [fx, fz] = zone.fan ?? [0, 0];
        const length = fx * fx + fz * fz;
        const t = length ? Math.max(0, Math.min(12, (lx * fx + lz * fz) / length)) : 0;
        const dx = Math.abs(lx - fx * t);
        const dz = Math.abs(lz - fz * t);
        // Where two piles meet, the one whose foot is nearer wins.
        if (dx <= w * 0.6 && dz <= d * 0.6) consider({ zone: id }, 0.5 + Math.hypot(dx, dz) / 100 + t / 1000);
      }
    }
    return best ? (best as { location: Location }).location : { free: [x, 0, z] };
  }
}
