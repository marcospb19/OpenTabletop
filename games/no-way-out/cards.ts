// The cards: which of their sides a tunnel comes out at, and which of those are joined.
//
// A card is two squares, side by side as it's written down here, so there are six
// places a tunnel can come out: the top and the bottom of each square, and the card's
// two ends.
//
//          topLeft   topRight
//         ┌────┴────┬────┴────┐
//   left ─┤         │         ├─ right
//         └────┬────┴────┬────┘
//         bottomLeft  bottomRight

export const SIDES = ["topLeft", "topRight", "right", "bottomRight", "bottomLeft", "left"] as const;
export type Side = (typeof SIDES)[number];

/**
 * Somewhere a tunnel goes: out at a side, to a guard with a lantern in the middle of
 * the left square, or to the den in the middle of the card, where they all start.
 */
export type End = Side | "guard" | "den";

export interface TunnelCard {
  /** The tunnels on it, each as everywhere it goes. */
  readonly tunnels: readonly (readonly End[])[];
  /** How many of it there are. */
  readonly copies: number;
}

/** The one the game starts from, with as many ways out as its players choose. */
export const STARTS = {
  "start-5": { tunnels: [["den", "topLeft", "topRight", "bottomRight", "bottomLeft", "left"]], copies: 1 },
  "start-6": { tunnels: [["den", ...SIDES]], copies: 1 },
} as const satisfies Record<string, TunnelCard>;

/** Those with a guard, who lets nobody past: one for every way to leave the right square. */
export const DEAD_ENDS = {
  "guard-1": { tunnels: [["guard", "right"]], copies: 3 },
  "guard-2": { tunnels: [["guard", "topRight"]], copies: 3 },
  "guard-3": { tunnels: [["guard", "bottomRight"]], copies: 3 },
  "guard-4": { tunnels: [["guard", "topRight", "right"]], copies: 3 },
  "guard-5": { tunnels: [["guard", "right", "bottomRight"]], copies: 3 },
  "guard-6": { tunnels: [["guard", "topRight", "bottomRight"]], copies: 3 },
  "guard-7": { tunnels: [["guard", "topRight", "right", "bottomRight"]], copies: 3 },
} as const satisfies Record<string, TunnelCard>;

/** The rest: one tunnel each, for every way to join two, three or four sides that aren't all of one square. */
export const TUNNELS = {
  "tunnel-1": { tunnels: [["left", "bottomRight"]], copies: 2 },
  "tunnel-2": { tunnels: [["left", "bottomLeft", "topRight"]], copies: 2 },
  "tunnel-3": { tunnels: [["left", "topLeft", "right", "bottomRight"]], copies: 2 },
  "tunnel-4": { tunnels: [["bottomLeft", "topRight"]], copies: 2 },
  "tunnel-5": { tunnels: [["left", "right", "bottomRight"]], copies: 2 },
  "tunnel-6": { tunnels: [["bottomLeft", "right"]], copies: 2 },
  "tunnel-7": { tunnels: [["topLeft", "right", "bottomRight"]], copies: 2 },
  "tunnel-8": { tunnels: [["left", "bottomLeft", "topRight", "right"]], copies: 2 },
  "tunnel-9": { tunnels: [["topLeft", "bottomRight"]], copies: 2 },
  "tunnel-10": { tunnels: [["left", "topRight", "right"]], copies: 2 },
  "tunnel-11": { tunnels: [["topLeft", "topRight"]], copies: 2 },
  "tunnel-12": { tunnels: [["right", "left"]], copies: 2 },
  "tunnel-13": { tunnels: [["topLeft", "topRight", "right"]], copies: 2 },
  "tunnel-14": { tunnels: [["topLeft", "topRight", "bottomRight"]], copies: 2 },
  "tunnel-15": { tunnels: [["topLeft", "topRight", "bottomLeft"]], copies: 2 },
  "tunnel-16": { tunnels: [["topLeft", "right", "bottomLeft"]], copies: 2 },
  "tunnel-17": { tunnels: [["topLeft", "topRight", "left"]], copies: 2 },
  "tunnel-18": { tunnels: [["topLeft", "topRight", "right", "bottomRight"]], copies: 2 },
  "tunnel-19": { tunnels: [["topLeft", "topRight", "right", "bottomLeft"]], copies: 2 },
  "tunnel-20": { tunnels: [["topLeft", "topRight", "bottomRight", "bottomLeft"]], copies: 2 },
  "tunnel-21": { tunnels: [["topLeft", "topRight", "bottomRight", "left"]], copies: 2 },
  "tunnel-22": { tunnels: [["topLeft", "topRight", "bottomLeft", "left"]], copies: 2 },
  "tunnel-23": { tunnels: [["topLeft", "topRight", "right", "left"]], copies: 2 },
  "tunnel-24": { tunnels: [["topLeft", "right", "bottomLeft", "left"]], copies: 2 },
} as const satisfies Record<string, TunnelCard>;
