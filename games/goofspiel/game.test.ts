import { test } from "node:test";
import assert from "node:assert/strict";
import { harness } from "../../sdk/testing/harness.ts";
import game, { PAUSE } from "./game.ts";

type Seat = "p1" | "p2" | "p3";
type H = ReturnType<typeof newGame>;

const newGame = (seats: Seat[] = ["p1", "p2"], options: { ties?: "is set aside" | "carries over" } = {}, seed = 3) =>
  harness(game, { seats, seed, options });

const id = (h: H, card: string) => h.table.objects({ proto: card as never })[0]!.id;
const bid = (h: H, seat: Seat, card: string) => h.move(seat, id(h, card), { zone: `bid-${seat}` });
const reason = (v: { ok: boolean }) => (v as { reason?: string }).reason ?? "";
const prize = (h: H) => h.table.pile("prize").objects.map((c) => c.proto);
const value = (card: string) => ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"].indexOf(card.slice(0, -1)) + 1;

test("the deal: a suit each, a prize turned up, everyone to bid", () => {
  const h = newGame(["p1", "p2", "p3"]);
  assert.deepEqual(
    h.table.pile("hand-p2").objects.map((c) => c.proto),
    ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"].map((r) => `${r}H`),
  );
  assert.equal(h.table.pile("prizes").objects.length, 12);
  assert.equal(prize(h).length, 1);
  assert.match(prize(h)[0]!, /D$/);
  assert.deepEqual(h.active, ["p1", "p2", "p3"]);
  assert.match(h.status("p1"), /^Bid for the \w+♦$/);
});

test("bids are secret until everyone has bid", () => {
  const h = newGame(["p1", "p2", "p3"]);
  assert.ok(bid(h, "p1", "QS").ok);
  assert.deepEqual(h.active, ["p2", "p3"], "only those still to bid");

  const mine = h.view("p1").find((o) => "zone" in o.location && o.location.zone === "bid-p1")!;
  assert.equal(mine.proto, "QS", "the bidder sees their own bid");
  for (const viewer of ["p2", "p3", null] as const) {
    const theirs = h.view(viewer).find((o) => "zone" in o.location && o.location.zone === "bid-p1")!;
    assert.equal(theirs.proto, null, `${viewer} can't see it`);
  }
  assert.match(h.status("p1"), /^Waiting for Hearts and Clubs\. You can still change your bid\.$/);
  assert.deepEqual(h.ui("p2")[0]!.body[0], {
    kind: "table",
    rows: [
      ["Spades", 0, "bid in"],
      ["Hearts", 0, "thinking"],
      ["Clubs", 0, "thinking"],
    ],
  });
  assert.deepEqual(h.log, ["Spades bids"]);
});

test("an opponent can't tell which card was bid, or how a hand is ordered", () => {
  // What p2 can work out about p1's bid: where the card they saw go into the bid
  // pile was before. If that depended on the card, it would give the card away:
  // a hand is dealt in rank order.
  const whereFrom = (card: string) => {
    const h = newGame();
    const before = new Map(h.view("p2").map((o) => [o.id, o.location]));
    assert.ok(bid(h, "p1", card).ok);
    const moved = h.view("p2").find((o) => "zone" in o.location && o.location.zone === "bid-p1")!;
    return before.get(moved.id);
  };
  assert.deepEqual(whereFrom("AS"), whereFrom("KS"));

  // Sorting your own hand changes nothing anyone else sees.
  const h = newGame();
  const seen = (v: "p2" | null) => JSON.stringify(h.view(v));
  const [p2, spectator] = [seen("p2"), seen(null)];
  assert.ok(h.move("p1", id(h, "KS"), { zone: "hand-p1", index: 0 }).ok);
  assert.equal(h.table.pile("hand-p1").objects[0]!.proto, "KS");
  assert.equal(seen("p2"), p2);
  assert.equal(seen(null), spectator);
});

test("a bid can be changed or taken back until the last one is in", () => {
  const h = newGame();
  assert.ok(bid(h, "p1", "2S").ok);
  assert.ok(bid(h, "p1", "9S").ok, "a new bid replaces the old");
  assert.deepEqual(h.table.pile("bid-p1").objects.map((c) => c.proto), ["9S"]);
  assert.ok(h.table.pile("hand-p1").objects.some((c) => c.proto === "2S"), "the old one is back in hand");

  assert.ok(h.move("p1", id(h, "9S"), { zone: "hand-p1" }).ok, "taken back");
  assert.deepEqual(h.active, ["p1", "p2"]);
  assert.deepEqual(h.log, ["Spades bids", "Spades changes their bid", "Spades takes their bid back"]);
});

test("the reveal: all bids shown at once, the highest takes the prize, then a pause", () => {
  const h = newGame();
  const [p] = prize(h);
  assert.ok(bid(h, "p1", "JS").ok);
  assert.ok(bid(h, "p2", "4H").ok);

  assert.deepEqual(h.table.pile("spent-p1").objects.map((c) => c.proto), ["JS"]);
  assert.deepEqual(h.view("p2").find((o) => o.proto === "JS")?.location, { zone: "spent-p1", index: 0 }, "public now");
  assert.deepEqual(h.table.pile("won-p1").objects.map((c) => c.proto), [p]);
  assert.equal(h.state.score.p1, value(p!));
  assert.deepEqual(h.active, [], "no one acts during the pause");
  assert.match(h.status("p2"), /^Spades J♠, Hearts 4♥: Spades takes \d+ points?\.$/);
  assert.match(reason(bid(h, "p2", "5H")), /Wait for the next prize/);

  h.clock(PAUSE - 1);
  assert.equal(h.state.phase, "showing");
  h.clock(1);
  assert.equal(h.state.phase, "bidding");
  assert.equal(h.state.round, 2);
  assert.deepEqual(h.active, ["p1", "p2"]);
  assert.equal(prize(h).length, 1);
  assert.equal(h.state.outcome, null);
});

test("a tie takes nothing; with the option, the prize carries over", () => {
  const aside = newGame();
  assert.ok(bid(aside, "p1", "7S").ok);
  assert.ok(bid(aside, "p2", "7H").ok);
  assert.equal(aside.table.pile("unclaimed").objects.length, 1);
  assert.match(aside.status("p1"), /a tie, no one takes the prize\.$/);
  aside.clock(PAUSE);
  assert.equal(prize(aside).length, 1);

  const carry = newGame(["p1", "p2"], { ties: "carries over" });
  const [first] = prize(carry);
  assert.ok(bid(carry, "p1", "7S").ok);
  assert.ok(bid(carry, "p2", "7H").ok);
  carry.clock(PAUSE);
  assert.equal(prize(carry).length, 2, "two prizes to play for");
  const [, second] = prize(carry);
  assert.match(carry.status("p1"), /^Bid for the .+♦ and the? ?.+♦$|^Bid for the .+♦ and .+♦$/);
  assert.ok(bid(carry, "p1", "KS").ok);
  assert.ok(bid(carry, "p2", "QH").ok);
  assert.equal(carry.state.score.p1, value(first!) + value(second!));
});

test("refusals", () => {
  const h = newGame();
  assert.match(reason(h.move("p2", id(h, "QS"), { zone: "bid-p2" })), /someone else's hand/, "the engine guards hands");
  assert.ok(bid(h, "p1", "QS").ok);
  assert.match(reason(h.move("p2", id(h, "QS"), { zone: "hand-p2" })), /isn't your card/);
  assert.match(reason(h.move("p1", id(h, "3S"), { zone: "won-p1" })), /Bid by dragging/);
  assert.match(reason(h.move("p1", id(h, "3S"), { zone: "bid-p2" })), /Bid by dragging/);
  assert.match(reason(h.press("p1", "anything")), /no "anything" button/);
});

test("thirteen rounds, then the most points wins", () => {
  const h = newGame();
  // Spades bids their highest card, Hearts their second highest: Spades takes
  // every prize but the last, where their ace meets Hearts' king.
  let last = "";
  for (let r = 0; r < 13; r++) {
    last = prize(h)[0]!;
    const hearts = h.table.pile("hand-p2").objects;
    assert.ok(bid(h, "p1", h.table.pile("hand-p1").objects.at(-1)!.proto).ok);
    assert.ok(bid(h, "p2", hearts.at(hearts.length > 1 ? -2 : -1)!.proto).ok);
    h.clock(PAUSE);
  }
  const [spades, hearts] = [91 - value(last), value(last)];
  assert.deepEqual(h.result?.winners, ["p1"]);
  assert.equal(h.result?.reason, `Spades wins: Spades ${spades}, Hearts ${hearts}.`);
  assert.deepEqual(h.result?.points, { p1: spades, p2: hearts });
  assert.match(reason(bid(h, "p1", "AS")), /over/i);
});

test("hints: from hand to bid and back, only while bidding", () => {
  const h = newGame();
  assert.deepEqual(h.hints("p1", id(h, "5S")), [{ zone: "bid-p1" }]);
  assert.deepEqual(h.hints("p1", id(h, "5H")), [], "not your card");
  assert.ok(bid(h, "p1", "5S").ok);
  assert.deepEqual(h.hints("p1", id(h, "5S")), [{ zone: "hand-p1" }]);
  assert.ok(bid(h, "p2", "5H").ok);
  assert.deepEqual(h.hints("p1", id(h, "6S")), [], "during the pause");
});
