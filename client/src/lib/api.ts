// Plain HTTP: the games, and getting into a room.

import type { JoinError, JoinRefused, Joined, PackInfo } from "./protocol";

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

export const openRoom = (pack: string, nickname: string) => post("/api/rooms", { pack, nickname });

export const joinRoom = (code: string, nickname: string) =>
  post(`/api/rooms/${encodeURIComponent(code)}/members`, { nickname });

export const JOIN_ERRORS: Record<JoinError | "offline", string> = {
  bad_nickname: "Use letters, digits and spaces for your name, up to 24.",
  nickname_taken: "Someone in that room already has that name.",
  no_such_room: "There's no room with that code.",
  no_such_pack: "This server doesn't have that game.",
  room_full: "That room is full.",
  server_full: "The server is full. Try again later.",
  offline: "The server can't be reached.",
};
