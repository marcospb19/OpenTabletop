// Which panels this browser's player folded or unfolded, kept for next time.

const KEY = "opentabletop.folds";

function saved(): Record<string, boolean> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "{}");
  } catch {
    return {};
  }
}

const chosen = $state(saved());

/** Whether a panel is folded, if the player ever said. */
export const folded = (name: string): boolean | undefined => chosen[name];

export function fold(name: string, shut: boolean) {
  chosen[name] = shut;
  localStorage.setItem(KEY, JSON.stringify(chosen));
}
