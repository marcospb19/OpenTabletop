// Where this browser has a seat: the token for each room it joined, so that a
// reload or a link back gets the same member.

import type { Joined } from "./protocol";

const KEY = "opentabletop.rooms";

function all(): Record<string, Joined> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "{}");
  } catch {
    return {};
  }
}

export function keepSeat(joined: Joined) {
  localStorage.setItem(KEY, JSON.stringify({ ...all(), [joined.code]: joined }));
}

export function savedSeat(code: string): Joined | null {
  return all()[code] ?? null;
}

export function forgetSeat(code: string) {
  const rooms = all();
  delete rooms[code];
  localStorage.setItem(KEY, JSON.stringify(rooms));
}

const NAME = "opentabletop.nickname";
export const lastNickname = () => localStorage.getItem(NAME) ?? "";
export const keepNickname = (name: string) => localStorage.setItem(NAME, name);

/**
 * A code as someone typed it, as the server writes it: `MIRU-KAFO`. Or the one in a
 * room's link, whatever its address: one server can have many (localhost, an IP).
 */
export function tidyCode(typed: string): string | null {
  const code = typed.slice(typed.lastIndexOf("#") + 1);
  const letters = code.toUpperCase().replace(/[\s-]/g, "");
  return /^[A-Z]{8}$/.test(letters) ? `${letters.slice(0, 4)}-${letters.slice(4)}` : null;
}
