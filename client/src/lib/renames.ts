// Where an object that just appeared should glide from, so that it doesn't pop
// into place. Only for looks.
//
// The server gives each viewer ids of their own, and gives an object a new one
// when its face is hidden from them, when it's shuffled, or when something joins
// it in someone else's hand: otherwise they could follow a card they once saw. So
// ids vanish and others appear, though on the table things only moved. This pairs
// them up again by where they are, the only thing there is to go by: a guess at
// what looks right, never a claim that it's the same card.

import { sameLocation, sameZone } from "./hints.ts";
import type { Location } from "./protocol";

interface Named {
  id: string;
  /** Null when its face is hidden. */
  proto: string | null;
  location: Location;
}

/**
 * Which of `before`'s vanished objects each of `now`'s new ones carries on from,
 * by id: new → old. Each is taken once, and the best matches go first. What's
 * left out is new to the table, or came from a place nobody can tell.
 */
export function renames(before: readonly Named[], now: readonly Named[]): Map<string, string> {
  const ids = (objects: readonly Named[]) => new Set(objects.map((o) => o.id));
  const [then, still] = [ids(before), ids(now)];
  const lost = before.filter((o) => !still.has(o.id));
  let fresh = now.filter((o) => !then.has(o.id));
  const found = new Map<string, string>();
  const pair = (fits: (old: Named, object: Named) => boolean) => {
    fresh = fresh.filter((object) => {
      const i = lost.findIndex((old) => fits(old, object));
      if (i < 0) return true;
      found.set(object.id, lost.splice(i, 1)[0]!.id);
      return false;
    });
  };

  // Turned face down where it was.
  pair((old, object) => sameLocation(old.location, object.location));
  // A hand making room, a pile shuffled.
  pair((old, object) => sameZone(old.location, object.location));
  // A card drawn, or put back. With several places it could have come from or
  // gone to, it would only be a guess, and could show a move that never happened.
  // Between two objects in plain view it's no move at all: one went, one came.
  if (inOnePlace(lost) && inOnePlace(fresh)) pair((old, object) => old.proto === null || object.proto === null);
  return found;
}

/** Whether these are all in one zone, or all on the bare table. */
function inOnePlace(objects: readonly Named[]): boolean {
  const zone = (o: Named) => ("zone" in o.location ? o.location.zone : null);
  return objects.every((o) => zone(o) === zone(objects[0]!));
}
