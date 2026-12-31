// Plain HTTP: the games, and getting into a room.

import type { JoinError, JoinRefused, Joined, PackInfo, RoomInfo } from "./protocol";

export async function listPacks(): Promise<PackInfo[]> {
  const response = await fetch("/api/packs");
  if (!response.ok) throw new Error(`The server said ${response.status}`);
  return response.json();
}

export type JoinResult = { ok: true; joined: Joined } | { ok: false; error: JoinError | "offline" };

async function post(path: string, body: unknown): Promise<JoinResult> {
  try {
    const response = await fetch(path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    if (response.ok) return { ok: true, joined: await response.json() };
    const refused: JoinRefused = await response.json();
    return { ok: false, error: refused.error };
  } catch {
    return { ok: false, error: "offline" };
  }
}

/** A room for a game, or with `null`, one where the host chooses inside. */
export const openRoom = (pack: string | null, nickname: string) =>
  post("/api/rooms", pack ? { pack, nickname } : { nickname });

/** What's going on in a room, without joining: `null` if there's no such room. */
export async function peekRoom(code: string): Promise<RoomInfo | null | "offline"> {
  try {
    const response = await fetch(`/api/rooms/${encodeURIComponent(code)}`);
    if (response.status === 404) return null;
    if (!response.ok) return "offline";
    return await response.json();
  } catch {
    return "offline";
  }
}

export const joinRoom = (code: string, nickname: string) =>
  post(`/api/rooms/${encodeURIComponent(code)}/members`, { nickname });

export const JOIN_ERRORS: Record<JoinError | "offline", string> = {
  bad_nickname: "Use letters, digits and spaces for your name, up to 24.",
  nickname_taken: "Someone in that room already has that name.",
  no_such_room: "There's no room with that code.",
  no_such_pack: "This server doesn't have that game.",
  room_full: "That room is full.",
  server_full: "The server is full. Try again later.",
  too_fast: "That's a lot of rooms in a minute. Wait a moment and try again.",
  offline: "The server can't be reached.",
};
