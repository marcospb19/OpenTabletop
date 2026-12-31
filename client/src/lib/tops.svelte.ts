// What this browser's player has their table covered with, kept for next time.
// It's theirs alone: everyone else at the table sees their own.

const KEY = "opentabletop.top";

/** What a table can be covered with, by what players call it. */
export const TOPS = {
  felt: "Green felt",
  walnut: "Walnut",
  leather: "Red leather",
  linen: "Blue linen",
  marble: "Black marble",
  slate: "Slate",
  night: "Starry night",
  velvet: "Purple velvet",
} as const;

export type Top = keyof typeof TOPS;

function saved(): Top {
  const top = localStorage.getItem(KEY);
  return top && Object.hasOwn(TOPS, top) ? (top as Top) : "felt";
}

let chosen = $state(saved());

export const topChosen = (): Top => chosen;

export function chooseTop(top: Top) {
  chosen = top;
  localStorage.setItem(KEY, top);
}
