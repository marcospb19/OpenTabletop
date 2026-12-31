// What this browser's player has their table covered with, kept for next time.
// It's theirs alone: everyone else at the table sees their own.

const KEY = "opentabletop.top";
/** Which variant of each top was last chosen, by the top. */
const VARIANTS_KEY = "opentabletop.variants";

/**
 * What a table can be covered with, by what players call it, and the ways each can look.
 * A variant's name, with its dashes as spaces, is what a screen reader says for it.
 */
export const TOPS = {
  felt: { name: "Green felt", variants: ["plain"] },
  walnut: { name: "Walnut", variants: ["boards", "wide-planks", "herringbone", "slab"] },
  leather: { name: "Red leather", variants: ["pebbled", "oxblood", "stitched"] },
  linen: { name: "Blue linen", variants: ["plain-weave", "fine-weave", "herringbone"] },
  marble: { name: "Black marble", variants: ["pale-veins", "gold-veins", "white-veins"] },
  slate: { name: "Slate", variants: ["riven", "honed", "tiles"] },
  night: { name: "Starry night", variants: ["clear", "milky-way", "nebula", "blue"] },
  velvet: { name: "Purple velvet", variants: ["brushed", "even", "crushed"] },
} as const;

export type Top = keyof typeof TOPS;
export type Variant<T extends Top = Top> = (typeof TOPS)[T]["variants"][number];

/** A top, and which of its variants: counted from 0. */
export interface Cover {
  top: Top;
  variant: number;
}

function saved(): Top {
  const top = localStorage.getItem(KEY);
  return top && Object.hasOwn(TOPS, top) ? (top as Top) : "felt";
}

/** Those kept that are still variants of a top; anything else is forgotten. */
function savedVariants(): Partial<Record<Top, number>> {
  let kept: unknown;
  try {
    kept = JSON.parse(localStorage.getItem(VARIANTS_KEY) ?? "{}");
  } catch {
    return {};
  }
  if (typeof kept !== "object" || kept === null || Array.isArray(kept)) return {};
  const variants: Partial<Record<Top, number>> = {};
  for (const [top, variant] of Object.entries(kept)) {
    if (!Object.hasOwn(TOPS, top) || typeof variant !== "number" || !Number.isInteger(variant)) continue;
    if (variant >= 0 && variant < TOPS[top as Top].variants.length) variants[top as Top] = variant;
  }
  return variants;
}

let chosen = $state(saved());
let variants = $state(savedVariants());

export const topChosen = (): Top => chosen;

/** The variant `top` is shown in when chosen: the one last chosen for it. */
export const variantOf = (top: Top): number => variants[top] ?? 0;

export const coverChosen = (): Cover => ({ top: chosen, variant: variantOf(chosen) });

export function chooseTop(top: Top) {
  chosen = top;
  localStorage.setItem(KEY, top);
}

/** On to the chosen top's next variant, after the last back to the first. */
export function nextVariant() {
  const count = TOPS[chosen].variants.length;
  if (count < 2) return;
  variants[chosen] = (variantOf(chosen) + 1) % count;
  localStorage.setItem(VARIANTS_KEY, JSON.stringify(variants));
}
