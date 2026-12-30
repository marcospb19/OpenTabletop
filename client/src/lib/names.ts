// Players' names in what a game says. Packs only know seats, so many of them write
// "Player 1 draws a card"; whoever reads it would rather see who that is.
//
// Only seats called "Player" and a number are renamed. One with a name that means
// something in the game, like White or Red, keeps it: it tells whose pieces are whose.

import type { Panel, SeatDef, UiNode } from "./protocol";

const PLACEHOLDER = /\bPlayer \d+\b/g;

/** Seats, with their players' names (by seat id) for those that have no real name of their own. */
export const nameSeats = (seats: readonly SeatDef[], players: Readonly<Record<string, string>>): SeatDef[] =>
  seats.map((s) => (/^Player \d+$/.test(s.name) ? { ...s, name: players[s.id] ?? s.name } : s));

/** Puts players' names in a text. All at once, so that someone who calls themselves "Player 2" isn't renamed again. */
export function naming(seats: readonly SeatDef[], players: Readonly<Record<string, string>>): (text: string) => string {
  const named = nameSeats(seats, players);
  const by = new Map(seats.map((s, i) => [s.name, named[i]!.name]));
  return (text) => text.replace(PLACEHOLDER, (name) => by.get(name) ?? name);
}

/** A panel with every text it shows put through `named`; ids stay, since the server knows them. */
export function renamePanel(panel: Panel, named: (text: string) => string): Panel {
  const cell = (content: string | number | UiNode) =>
    typeof content === "string" ? named(content) : typeof content === "number" ? content : node(content);
  const node = (n: UiNode): UiNode => {
    switch (n.kind) {
      case "text":
        return { ...n, text: named(n.text), ...(n.short === undefined ? {} : { short: named(n.short) }) };
      case "button":
        return { ...n, label: named(n.label), ...(n.confirm === undefined ? {} : { confirm: named(n.confirm) }) };
      case "field":
        // Not its choices: what's chosen is sent back as it's shown.
        return { ...n, label: named(n.label), send: named(n.send) };
      case "player":
        return typeof n.note === "string" ? { ...n, note: named(n.note) } : n;
      case "row":
        return { ...n, children: n.children.map(node) };
      case "table":
        return { ...n, ...(n.head ? { head: n.head.map(cell) } : {}), rows: n.rows.map((r) => r.map(cell)) };
      case "die":
        return n;
    }
  };
  return { ...panel, ...(panel.title === undefined ? {} : { title: named(panel.title) }), body: panel.body.map(node) };
}
