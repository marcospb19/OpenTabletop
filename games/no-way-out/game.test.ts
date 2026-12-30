import { test } from "node:test";
import assert from "node:assert/strict";
import { buttonsIn, defineGame, type Location, type ObjectId } from "../../sdk/src/index.ts";
import { harness, seededRandom } from "../../sdk/testing/harness.ts";
import { DEAD_ENDS, SIDES, STARTS, TUNNELS, type Side } from "./cards.ts";
import game, { CARDS } from "./game.ts";
import { Dig, type Laid, squaresOf } from "./tunnels.ts";

type Names = keyof typeof CARDS;
type Card = Exclude<Names, keyof typeof STARTS>;
type Seat = "p1" | "p2" | "p3" | "p4";
type Table = ReturnType<typeof play>;

const play = (seats: Seat[], seed = 1, exits: 5 | 6 = 5) => harness(game, { seats, seed, options: { exits } });
const handOf = (h: Table, seat: Seat) => h.table.pile(`hand-${seat}`).objects;
const laid = (h: Table) => h.table.objects().filter((o) => "free" in o.location);
const buttons = (h: Table, seat: Seat) => buttonsIn(h.ui(seat)).map((b) => b.id);
const placing = (h: Table, seat: Seat) => buttons(h, seat).find((b) => b.startsWith("place:"))!;
const said = (h: Table, seat: Seat) => JSON.stringify(h.ui(seat).filter((p) => p.id === "turn"));

/** A game with these cards in hand and in the pile, and p1 to play. */
function deal(hands: Partial<Record<Seat, Card[]>>, pile: Card[], start: keyof typeof STARTS = "start-5", more: [Card, Location<never>][] = []): Table {
  const seats = Object.keys(hands) as Seat[];
  const dealt = defineGame(game.manifest, {
    ...game.rules!,
    setup({ table, setActive }) {
      table.spawn(start, { free: [0, 0, 0], turn: 0 });
      for (const [card, at] of more) table.spawn(card, at);
      for (const s of seats) for (const c of hands[s]!) table.spawn(c, { zone: `hand-${s}` }, { faceUp: true });
      setActive([seats[0]!]);
      return { order: seats, turn: seats[0]!, pile: [...pile], trial: null };
    },
  });
  return harness(dealt, { seats }) as Table;
}

/** Where the middle of a card so laid is. */
function middle(at: Laid): [number, number, number] {
  const [a, b] = squaresOf(at);
  return [((a.col + b.col - 1) / 2) * 4, 0, ((a.row + b.row) / 2) * 4];
}

/** Puts a card down so, and leaves it there. */
function lay(h: Table, seat: Seat, card: Card, at: Laid) {
  const id = handOf(h, seat).find((o) => o.proto === card)!.id;
  assert.ok(h.move(seat, id, { free: middle(at), turn: at.turn }).ok);
  assert.equal(placing(h, seat), `place:${at.col},${at.row},${at.turn}`);
  assert.ok(h.press(seat, placing(h, seat)).ok);
}

/** The card in the place it's in, turned half round. */
const flipped = (sides: readonly Side[]) => sides.map((s) => SIDES[(SIDES.indexOf(s) + 3) % 6]!);

test("the deck: 24 kinds of tunnel, two of each, and 7 dead ends, three of each, all different", () => {
  assert.equal(Object.keys(TUNNELS).length, 24);
  assert.equal(Object.keys(DEAD_ENDS).length, 7);
  const kinds = [...Object.values(TUNNELS), ...Object.values(DEAD_ENDS)];
  assert.equal(kinds.reduce((n, c) => n + c.copies, 0), 69);
  const looks = Object.values(CARDS).map(({ tunnels: [ends] }) => {
    const sides = ends!.filter((e): e is Side => e !== "guard" && e !== "den");
    const other = ends!.find((e) => e === "guard" || e === "den") ?? "";
    const ways = [sides, ...(other === "guard" ? [] : [flipped(sides)])].map((s) => [...s].sort().join());
    return `${other} ${ways.sort()[0]}`;
  });
  assert.equal(new Set(looks).size, 33);
});

test("everyone is dealt three cards that only they see, and nobody is shown the pile", () => {
  const h = play(["p1", "p2", "p3", "p4"]);
  assert.equal(h.state.pile.length, 69 - 12);
  assert.equal(laid(h)[0]!.proto, "start-5");
  assert.equal(play(["p1"], 1, 6).table.objects().find((o) => "free" in o.location)!.proto, "start-6");
  for (const viewer of ["p1", "p2", "p3", "p4", null] as const) {
    for (const o of h.view(viewer)) {
      if ("zone" in o.location) assert.equal(o.proto !== null, o.location.zone === `hand-${viewer}`);
    }
    // Only how many there are.
    assert.ok(!Object.keys(CARDS).some((c) => JSON.stringify([h.ui(viewer), h.status(viewer)]).includes(c)));
  }
});

test("a card lies where it's put down, as it was held, whether it fits or not", () => {
  const h = deal({ p1: ["tunnel-12", "guard-1", "tunnel-1"], p2: ["tunnel-2", "tunnel-2", "guard-7"] }, ["tunnel-3", "tunnel-4"]);
  const [straight, guard, bend] = handOf(h, "p1").map((o) => o.id) as [ObjectId, ObjectId, ObjectId];
  const lies = (id: ObjectId) => h.table.object(id)!.location;
  const free = () => !buttonsIn(h.ui("p1")).find((b) => b.id.startsWith("place:"))!.disabled;
  assert.ok(!h.move("p2", handOf(h, "p2")[0]!.id, { free: [-8, 0, 0], turn: 0 }).ok, "not on someone else's turn");
  assert.ok(!h.move("p1", guard, { free: [40, 0, 30], turn: 0 }).ok, "nowhere near the others");
  assert.equal(h.state.trial, null);

  // Let go a little off, and turned the least bit: on the nearest squares.
  assert.ok(h.move("p1", straight, { free: [-9.1, 0, 0.8], turn: 0 }).ok);
  assert.deepEqual(lies(straight), { free: [-8, 0, 0], turn: 0 });
  assert.ok(free());
  assert.deepEqual(buttons(h, "p1"), ["turn", "place:-2,0,0", "back"]);
  assert.deepEqual(buttons(h, "p2"), []);

  // It's not drawn from where it was put to somewhere it fits.
  assert.ok(h.move("p1", straight, { free: [1, 0, 4.6], turn: 0 }).ok);
  assert.deepEqual(lies(straight), { free: [0, 0, 4], turn: 0 });
  // Moved on, across the way out to the left: there it doesn't fit, but it lies there all the same.
  assert.ok(h.move("p1", straight, { free: [-6, 0, 2], turn: 90 }).ok);
  assert.deepEqual(lies(straight), { free: [-6, 0, 2], turn: 90 });
  assert.ok(!free());
  assert.match(said(h, "p1"), /doesn't fit/);
  assert.ok(!h.press("p1", placing(h, "p1")).ok);
  assert.ok(h.table.object(straight), "still being tried");

  // Another in its place, which goes back between the others.
  assert.ok(h.move("p1", bend, { free: [8, 0, 0], turn: 180 }).ok);
  assert.deepEqual(handOf(h, "p1").map((o) => o.id), [straight, guard]);
  assert.ok(h.press("p1", "back").ok);
  assert.deepEqual(handOf(h, "p1").map((o) => o.id), [straight, guard, bend]);

  // Or taken back by hand; and in hand, they can be put in another order.
  h.move("p1", guard, { free: [-8, 0, 0], turn: 0 });
  assert.ok(h.move("p1", guard, { zone: "hand-p1", index: 0 }).ok);
  assert.equal(h.state.trial, null);
  assert.ok(h.move("p1", guard, { zone: "hand-p1", index: 2 }).ok);
  assert.deepEqual(handOf(h, "p1").map((o) => o.id), [straight, bend, guard]);

  lay(h, "p1", "guard-1", { col: -2, row: 0, turn: 0 });
  assert.deepEqual(h.active, ["p2"]);
  assert.deepEqual(handOf(h, "p1").map((o) => o.proto).sort(), ["tunnel-1", "tunnel-12", "tunnel-3"]);
  assert.deepEqual(h.state.pile, ["tunnel-4"]);
  assert.ok(!h.move("p2", guard, { free: [10, 0, 0], turn: 0 }).ok, "what's laid stays");
});

test("turning goes a quarter at a time, about where the card was put down, and comes round again", () => {
  const h = deal({ p1: ["guard-1", "guard-2", "tunnel-1"] }, []);
  const id = handOf(h, "p1")[0]!.id;
  h.move("p1", id, { free: [-8, 0, 0], turn: 0 });
  const seen = [h.table.object(id)!.location];
  for (let i = 0; i < 4; i++) {
    assert.ok(h.press("p1", "turn").ok);
    seen.push(h.table.object(id)!.location);
  }
  assert.deepEqual(seen.map((l) => ("free" in l ? l.turn : null)), [0, 90, 180, 270, 0]);
  assert.deepEqual(seen[4], seen[0]);
  for (const l of seen) if ("free" in l) assert.ok(Math.hypot(l.free[0] + 8, l.free[2]) <= 6, "it stays about there");
});

test("a click on the end of a tunnel puts the card there some way it fits", () => {
  const h = deal({ p1: ["guard-1", "tunnel-1", "tunnel-12"], p2: ["guard-2"] }, []);
  const id = handOf(h, "p1")[0]!.id;
  const ends = h.hints("p1", id);
  assert.equal(ends.length, 5, "one place for each way out");
  assert.deepEqual(h.hints("p2", handOf(h, "p2")[0]!.id), []);
  for (const to of ends) {
    assert.ok(h.move("p1", id, to).ok);
    assert.doesNotMatch(said(h, "p1"), /doesn't fit/);
    assert.equal(h.hints("p1", id).length, 4, "but not where it is");
    // Over the one that's there, for another to take its place.
    assert.ok(h.hints("p1", handOf(h, "p1")[0]!.id).some((l) => "free" in l && l.free[1] > 0));
    h.press("p1", "back");
  }
});

test("close every tunnel, and everyone wins", () => {
  // The left, and then two bends round from the top to the bottom.
  const h = deal({ p1: ["guard-1", "tunnel-11"], p2: ["tunnel-11", "tunnel-5"] }, []);
  lay(h, "p1", "guard-1", { col: -2, row: 0, turn: 0 });
  // Over the den, its two ends down: over both of its ways up at once.
  lay(h, "p2", "tunnel-11", { col: 1, row: -1, turn: 180 });
  assert.equal(h.result, null);
  assert.match(h.status("p1"), /2 ways out/);
  lay(h, "p1", "tunnel-11", { col: 0, row: 1, turn: 0 });
  assert.deepEqual(h.result!.winners, ["p1", "p2"]);
  assert.match(h.result!.reason, /66 cards to spare/);
  assert.deepEqual(h.active, []);
});

test("a gap no card fits is warned of, and loses the game", () => {
  // To the right of the den one square is left, with cards beyond it and below; the last goes above.
  const h = deal({ p1: ["tunnel-6", "guard-1", "guard-2"] }, ["guard-1", "guard-2", "guard-3"], "start-6", [
    ["guard-1", { free: [12, 0, 0], turn: 0 }],
    ["tunnel-16", { free: [4, 0, 4], turn: 0 }],
  ]);
  const [bend] = handOf(h, "p1").map((o) => o.id) as [ObjectId];
  assert.ok(h.move("p1", bend, { free: [-6, 0, 0] }).ok);
  assert.doesNotMatch(said(h, "p1"), /no card left/, "elsewhere it does no harm");
  assert.match(said(h, "p1"), /ways out now/);
  h.press("p1", "back");
  assert.ok(h.move("p1", bend, { free: middle({ col: 1, row: -1, turn: 0 }), turn: 0 }).ok);
  assert.match(said(h, "p1"), /no card left/);
  assert.equal(h.result, null, "only once it's left there");
  assert.ok(h.press("p1", "place:1,-1,0").ok);
  assert.deepEqual(h.result!.winners, []);
  assert.match(h.result!.reason, /got away/);
});

test("when none of a hand fits, all of it goes under the pile, and so ends the turn", () => {
  // Only the way out to the left is open, and these can't go on from it without running into the card below.
  const h = deal({ p1: ["tunnel-20", "tunnel-20", "tunnel-11"], p2: ["guard-1"] }, ["guard-2", "guard-3", "guard-4", "guard-5"], "start-5", [
    ["tunnel-11", { free: middle({ col: 1, row: -1, turn: 180 }), turn: 180 }],
    ["tunnel-11", { free: middle({ col: 0, row: 1, turn: 0 }), turn: 0 }],
  ]);
  assert.deepEqual(handOf(h, "p1").flatMap((o) => h.hints("p1", o.id)), []);
  assert.match(h.status("p1"), /None of your cards fits/);
  assert.ok(!h.press("p2", "swap").ok);
  assert.ok(h.press("p1", "swap").ok);
  assert.deepEqual(handOf(h, "p1").map((o) => o.proto), ["guard-2", "guard-3", "guard-4"]);
  assert.deepEqual(h.state.pile, ["guard-5", "tunnel-20", "tunnel-20", "tunnel-11"]);
  assert.deepEqual(h.active, ["p2"]);
  assert.ok(!buttons(h, "p2").includes("swap"), "one of theirs fits");
});

test("with the pile empty, play goes on, and who can't lay a card is passed over", () => {
  // After p1, only the two ways down are open, too near each other for p2's cross.
  const h = deal({ p1: ["tunnel-11", "guard-1", "tunnel-11"], p2: ["guard-1"], p3: ["tunnel-11"] }, []);
  lay(h, "p1", "tunnel-11", { col: 1, row: -1, turn: 180 });
  assert.deepEqual(h.active, ["p2"]);
  assert.equal(handOf(h, "p1").length, 2, "nothing to draw");
  lay(h, "p2", "guard-1", { col: -2, row: 0, turn: 0 });
  assert.deepEqual(h.active, ["p3"]);
  lay(h, "p3", "tunnel-11", { col: 0, row: 1, turn: 0 });
  assert.equal(h.result!.winners.length, 3);

  // p2 has no cards left when it would be theirs again.
  const g = deal({ p1: ["guard-1", "tunnel-11"], p2: ["tunnel-12"], p3: ["tunnel-11", "guard-1"] }, [], "start-6");
  lay(g, "p1", "guard-1", { col: -2, row: 0, turn: 0 });
  lay(g, "p2", "tunnel-12", { col: 2, row: 0, turn: 0 });
  lay(g, "p3", "tunnel-11", { col: 1, row: -1, turn: 180 });
  lay(g, "p1", "tunnel-11", { col: 0, row: 1, turn: 0 });
  assert.deepEqual(g.active, ["p3"]);
  lay(g, "p3", "guard-1", { col: 5, row: 0, turn: 180 });
  assert.equal(g.result!.winners.length, 3);
});

/** What's on the table, checked from what's drawn on the cards alone. */
function check(h: Table) {
  const at = new Map<string, boolean>();
  const squares = new Set<string>();
  const UNIT: Record<Side, readonly [number, number]> = { topLeft: [-2, -2], topRight: [2, -2], right: [4, 0], bottomRight: [2, 2], bottomLeft: [-2, 2], left: [-4, 0] };
  for (const o of laid(h)) {
    const { free: [x, , z], turn = 0 } = o.location as Extract<Location, { free: unknown }>;
    const a = (turn * Math.PI) / 180;
    const spot = ([dx, dz]: readonly [number, number]) => `${Math.round(x + dx * Math.cos(a) - dz * Math.sin(a))},${Math.round(z + dx * Math.sin(a) + dz * Math.cos(a))}`;
    for (const half of [[-2, 0], [2, 0]] as const) {
      assert.ok(!squares.has(spot(half)), "no card on another");
      squares.add(spot(half));
    }
    for (const side of SIDES) {
      const open = CARDS[o.proto].tunnels.some((ends) => (ends as readonly string[]).includes(side));
      const edge = spot(UNIT[side]);
      if (at.has(edge)) assert.equal(at.get(edge), open, `${o.proto}: ${side} matches what's beside it`);
      at.set(edge, open);
    }
  }
}

test("whole games, alone and together: every card fits, none is lost, and each comes to an end", () => {
  let [won, lost] = [0, 0];
  for (let seed = 1; seed <= 12; seed++) {
    const seats = (["p1", "p2", "p3", "p4"] as const).slice(0, 1 + (seed % 4));
    const h = play([...seats], seed, seed % 3 ? 5 : 6);
    const random = seededRandom(seed, 7);
    for (let step = 0; !h.result; step++) {
      assert.ok(step < 600, `seed ${seed} goes on and on`);
      const seat = h.active[0]!;
      const moves = handOf(h, seat).flatMap((o) => h.hints(seat, o.id).map((to) => ({ id: o.id, to })));
      assert.equal(buttons(h, seat).includes("swap"), moves.length === 0, "all three are swapped when none fits, and only then");
      if (!moves.length) {
        const before = handOf(h, seat).map((o) => o.proto as Card);
        const pile = [...h.state.pile, ...before];
        assert.ok(h.press(seat, "swap").ok);
        assert.deepEqual([...h.table.objects({ zone: `hand-${seat}` }).map((o) => o.proto), ...h.state.pile], pile);
      } else {
        // As people would: what closes the most tunnels, of a few they look at.
        const looks = random.shuffle(moves).slice(0, 8).map((move) => {
          assert.ok(h.move(seat, move.id, move.to).ok);
          // Perhaps some other way round: on until it fits, at the latest as it did.
          for (let i = random.int(0, 3); i > 0 || /doesn't fit/.test(said(h, seat)); i--) assert.ok(i > -4 && h.press(seat, "turn").ok);
          const { free, turn } = h.table.object(move.id)!.location as Extract<Location, { free: unknown }>;
          const look = { id: move.id, to: { free, turn: turn! }, open: Number(/(\d+) with this card/.exec(said(h, seat))?.[1] ?? 99) };
          h.press(seat, "back");
          return look;
        });
        const best = looks.reduce((a, b) => (b.open < a.open ? b : a));
        h.move(seat, best.id, best.to);
        assert.ok(h.press(seat, placing(h, seat)).ok);
      }
      const inHand = seats.reduce((n, s) => n + handOf(h, s).length, 0);
      assert.equal(laid(h).length - 1 + inHand + h.state.pile.length, 69);
    }
    check(h);
    if (h.result.winners.length) won++;
    else lost++;
  }
  assert.ok(won > 0 && lost > 0, `${won} won, ${lost} lost`);
});

test("a card turned right round that looks the same isn't offered twice", () => {
  const dig = new Dig([[CARDS["start-5"], { col: 0, row: 0, turn: 0 }]]);
  const ways = dig.ways(CARDS["tunnel-12"], { col: -1, row: 0 });
  assert.equal(ways.length, 1);
  assert.ok(dig.hopeless([]), "with no cards left, any tunnel stays open");
  assert.deepEqual(squaresOf(ways[0]!).map((s) => s.col).sort((a, b) => a - b), [-2, -1]);
});
