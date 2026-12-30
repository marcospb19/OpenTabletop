"use strict";
var pack = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __export = (target, all) => {
    for (var name2 in all)
      __defProp(target, name2, { get: all[name2], enumerable: true });
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key2 of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key2) && key2 !== except)
          __defProp(to, key2, { get: () => from[key2], enumerable: !(desc = __getOwnPropDesc(from, key2)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

  // games/no-way-out/game.ts
  var game_exports = {};
  __export(game_exports, {
    CARDS: () => CARDS,
    SHEET_COLS: () => SHEET_COLS,
    default: () => game_default
  });

  // sdk/src/ui.ts
  var text = (text2, tone, short) => ({
    kind: "text",
    text: text2,
    ...tone === void 0 ? {} : { tone },
    ...short === void 0 ? {} : { short }
  });
  var button = (id, label, opts = {}) => ({
    kind: "button",
    id,
    label,
    ...opts
  });
  var row = (...children) => ({ kind: "row", children });

  // sdk/src/index.ts
  function defineManifest(manifest2) {
    return manifest2;
  }
  function defineGame(manifest2, rules) {
    return rules ? { manifest: manifest2, rules } : { manifest: manifest2 };
  }
  function zoneOf(loc) {
    return "zone" in loc ? loc.zone : null;
  }

  // games/no-way-out/cards.ts
  var SIDES = ["topLeft", "topRight", "right", "bottomRight", "bottomLeft", "left"];
  var STARTS = {
    "start-5": { tunnels: [["den", "topLeft", "topRight", "bottomRight", "bottomLeft", "left"]], copies: 1 },
    "start-6": { tunnels: [["den", ...SIDES]], copies: 1 }
  };
  var DEAD_ENDS = {
    "guard-1": { tunnels: [["guard", "right"]], copies: 3 },
    "guard-2": { tunnels: [["guard", "topRight"]], copies: 3 },
    "guard-3": { tunnels: [["guard", "bottomRight"]], copies: 3 },
    "guard-4": { tunnels: [["guard", "topRight", "right"]], copies: 3 },
    "guard-5": { tunnels: [["guard", "right", "bottomRight"]], copies: 3 },
    "guard-6": { tunnels: [["guard", "topRight", "bottomRight"]], copies: 3 },
    "guard-7": { tunnels: [["guard", "topRight", "right", "bottomRight"]], copies: 3 }
  };
  var TUNNELS = {
    "tunnel-1": { tunnels: [["left", "bottomRight"]], copies: 2 },
    "tunnel-2": { tunnels: [["left", "bottomLeft", "topRight"]], copies: 2 },
    "tunnel-3": { tunnels: [["left", "topLeft", "right", "bottomRight"]], copies: 2 },
    "tunnel-4": { tunnels: [["bottomLeft", "topRight"]], copies: 2 },
    "tunnel-5": { tunnels: [["left", "right", "bottomRight"]], copies: 2 },
    "tunnel-6": { tunnels: [["bottomLeft", "right"]], copies: 2 },
    "tunnel-7": { tunnels: [["topLeft", "right", "bottomRight"]], copies: 2 },
    "tunnel-8": { tunnels: [["left", "bottomLeft", "topRight", "right"]], copies: 2 },
    "tunnel-9": { tunnels: [["topLeft", "bottomRight"]], copies: 2 },
    "tunnel-10": { tunnels: [["left", "topRight", "right"]], copies: 2 },
    "tunnel-11": { tunnels: [["topLeft", "topRight"]], copies: 2 },
    "tunnel-12": { tunnels: [["right", "left"]], copies: 2 },
    "tunnel-13": { tunnels: [["topLeft", "topRight", "right"]], copies: 2 },
    "tunnel-14": { tunnels: [["topLeft", "topRight", "bottomRight"]], copies: 2 },
    "tunnel-15": { tunnels: [["topLeft", "topRight", "bottomLeft"]], copies: 2 },
    "tunnel-16": { tunnels: [["topLeft", "right", "bottomLeft"]], copies: 2 },
    "tunnel-17": { tunnels: [["topLeft", "topRight", "left"]], copies: 2 },
    "tunnel-18": { tunnels: [["topLeft", "topRight", "right", "bottomRight"]], copies: 2 },
    "tunnel-19": { tunnels: [["topLeft", "topRight", "right", "bottomLeft"]], copies: 2 },
    "tunnel-20": { tunnels: [["topLeft", "topRight", "bottomRight", "bottomLeft"]], copies: 2 },
    "tunnel-21": { tunnels: [["topLeft", "topRight", "bottomRight", "left"]], copies: 2 },
    "tunnel-22": { tunnels: [["topLeft", "topRight", "bottomLeft", "left"]], copies: 2 },
    "tunnel-23": { tunnels: [["topLeft", "topRight", "right", "left"]], copies: 2 },
    "tunnel-24": { tunnels: [["topLeft", "right", "bottomLeft", "left"]], copies: 2 }
  };

  // games/no-way-out/tunnels.ts
  var TURNS = [0, 90, 180, 270];
  var STEPS = [[0, -1], [1, 0], [0, 1], [-1, 0]];
  var FACING = {
    topLeft: [0, 0],
    topRight: [1, 0],
    right: [1, 1],
    bottomRight: [1, 2],
    bottomLeft: [0, 2],
    left: [0, 3]
  };
  var REACH = 25;
  var onTable = ({ col, row: row2 }) => col > -REACH && col <= REACH && Math.abs(row2) < REACH;
  var key = (s) => `${s.col},${s.row}`;
  var beside = (s, step) => ({ col: s.col + STEPS[step][0], row: s.row + STEPS[step][1] });
  var squaresOf = (at) => [{ col: at.col, row: at.row }, beside(at, (at.turn / 90 + 1) % 4)];
  function sidesOf(card, at) {
    const squares = squaresOf(at);
    return SIDES.map((side) => {
      const [square, step] = FACING[side];
      return { on: squares[square], step: (step + at.turn / 90) % 4, open: card.tunnels.some((ends) => ends.includes(side)) };
    });
  }
  var Dig = class {
    /** For each square that's taken, whether each way out of it is open; none between a card's own two. */
    #taken = /* @__PURE__ */ new Map();
    constructor(cards = []) {
      for (const [card, at] of cards) this.lay(card, at);
    }
    lay(card, at) {
      for (const square of squaresOf(at)) this.#taken.set(key(square), [null, null, null, null]);
      for (const { on, step, open } of sidesOf(card, at)) this.#taken.get(key(on))[step] = open;
    }
    /** Every opening that nothing has been laid against: the empty square it leads to. */
    open() {
      const out = [];
      for (const [at, ways] of this.#taken) {
        const [col, row2] = at.split(",").map(Number);
        ways.forEach((open, step) => {
          const next2 = beside({ col, row: row2 }, step);
          if (open && !this.#taken.has(key(next2))) out.push(next2);
        });
      }
      return out;
    }
    /** The empty squares that open tunnels lead to, each once. */
    ends() {
      return [...new Map(this.open().map((s) => [key(s), s])).values()];
    }
    /** Whether a card can lie there: on empty squares of the table, every side that touches a card's the same as that one's. */
    fits(card, at) {
      if (squaresOf(at).some((s) => this.#taken.has(key(s)) || !onTable(s))) return false;
      return sidesOf(card, at).every(({ on, step, open }) => {
        const next2 = this.#taken.get(key(beside(on, step)));
        return !next2 || next2[(step + 2) % 4] === open;
      });
    }
    /** Whether a card can be laid there: it fits, and at least one tunnel goes on in it. */
    goes(card, at) {
      const squares = squaresOf(at).map(key);
      return this.fits(card, at) && this.open().some((end) => squares.includes(key(end)));
    }
    /** Whether a card would lie on empty squares there, right beside another, whether it fits or not. */
    beside(at) {
      const squares = squaresOf(at);
      return squares.every((s) => onTable(s) && !this.#taken.has(key(s))) && squares.some((s) => STEPS.some((_, step) => this.#taken.has(key(beside(s, step)))));
    }
    /** The ways a card can go on the end of a tunnel, going round clockwise. */
    ways(card, end) {
      const seen = /* @__PURE__ */ new Set();
      return TURNS.flatMap((turn) => {
        const back = beside(end, (turn / 90 + 3) % 4);
        return [{ ...end, turn }, { ...back, turn }];
      }).filter((at) => {
        if (!this.fits(card, at)) return false;
        const looks = sidesOf(card, at).map(({ on, step, open }) => `${key(on)} ${step} ${open}`).sort().join();
        if (seen.has(looks)) return false;
        seen.add(looks);
        return true;
      });
    }
    /** The end of a tunnel that none of these cards can go on, if there is one: whatever's laid later, none ever will. */
    hopeless(cards) {
      return this.ends().find((end) => !cards.some((card) => this.ways(card, end).length));
    }
  };

  // games/no-way-out/game.ts
  var DECK = { ...TUNNELS, ...DEAD_ENDS };
  var CARDS = { ...STARTS, ...DECK };
  var NAMES = Object.keys(CARDS);
  var SHEET_COLS = 4;
  var SQUARE = 4;
  var THICK = 0.3;
  var HAND = 3;
  var SEATS = [
    // Listed so that two players sit across from each other.
    { id: "p1", name: "Player 1", color: "#c0392b", side: 0 },
    { id: "p2", name: "Player 2", color: "#2c6fbb", side: 180 },
    { id: "p3", name: "Player 3", color: "#2a9d5c", side: 90 },
    { id: "p4", name: "Player 4", color: "#c98a1a", side: 270 }
  ];
  var hand = (seat) => `hand-${seat}`;
  var manifest = defineManifest({
    id: "org.tabletop.no-way-out",
    name: "No Way Out",
    about: "Plays like Bandido, a game by Martin Nedergaard Andersen.",
    version: "0.1.0",
    sdk: 0,
    seats: SEATS,
    minPlayers: 1,
    together: true,
    // As far as the tunnels may go; everyone sits closer until they do.
    table: { size: [2 * REACH * SQUARE, 2 * REACH * SQUARE], close: true },
    options: {
      exits: { label: "Ways out of the den", choices: [5, 6], default: 5 }
    },
    assets: {
      cover: { kind: "image", path: "cover.webp" },
      cards: { kind: "cardSheet", path: "cards.svg", cols: SHEET_COLS, rows: Math.ceil(NAMES.length / SHEET_COLS), count: NAMES.length, back: "back" },
      back: { kind: "image", path: "back.svg" }
    },
    prototypes: Object.fromEntries(
      NAMES.map((name2, index) => [
        name2,
        {
          appearance: { shape: "card", size: [2 * SQUARE, SQUARE], thickness: THICK, sheet: "cards", index },
          physics: false,
          freehand: 90,
          ...name2 in STARTS ? { fixed: true } : {}
        }
      ])
    ),
    zones: Object.fromEntries(SEATS.map((s) => [hand(s.id), { kind: "hand", owner: s.id }]))
  });
  var name = (seat) => manifest.seats.find((s) => s.id === seat).name;
  var plural = (n, thing, things = `${thing}s`) => `${n} ${n === 1 ? thing : things}`;
  var middleOf = ({ col, row: row2 }) => [(col - 0.5) * SQUARE, row2 * SQUARE];
  function centreOf(at) {
    const [[ax, az], [bx, bz]] = squaresOf(at).map(middleOf);
    return [(ax + bx) / 2, (az + bz) / 2];
  }
  function placeOf(at) {
    const [x, z] = centreOf(at);
    return { free: [x, 0, z], turn: at.turn };
  }
  function laidAt(place) {
    if (!("free" in place)) return null;
    const turn = place.turn ?? 0;
    const across = turn % 180 === 0;
    const toLeft = turn === 0 || turn === 90 ? -0.5 : 0.5;
    const [x, , z] = place.free;
    return { col: Math.round(x / SQUARE + 0.5 + (across ? toLeft : 0)), row: Math.round(z / SQUARE + (across ? 0 : toLeft)), turn };
  }
  function digOf(table, state) {
    const dig = new Dig();
    for (const o of table.objects()) {
      const at = laidAt(o.location);
      if (at && o.proto && o.id !== state.trial?.id) dig.lay(CARDS[o.proto], at);
    }
    return dig;
  }
  var held = (table, seat) => table.pile(hand(seat)).objects;
  var endsFor = (dig, card) => dig.ends().filter((end) => dig.ways(DECK[card], end).length);
  var canLay = (table, dig, seat) => held(table, seat).some((o) => o.proto && dig.ends().some((end) => dig.ways(DECK[o.proto], end).length));
  function cardsLeft(table) {
    const laid = table.objects().filter((o) => "free" in o.location);
    return Object.keys(DECK).flatMap((card) => Array(DECK[card].copies - laid.filter((o) => o.proto === card).length).fill(DECK[card]));
  }
  function trialOf(table, state, dig) {
    if (!state.trial) return null;
    const { proto, location } = table.object(state.trial.id);
    const card = DECK[proto];
    const at = laidAt(location);
    return { card, at, goes: dig.goes(card, at) };
  }
  function comesToLie(dig, card, [x, z], turn) {
    const under = laidAt({ free: [x, 0, z], turn });
    let best = null;
    for (let col = under.col - 2; col <= under.col + 2; col++) {
      for (let row2 = under.row - 2; row2 <= under.row + 2; row2++) {
        const at = { col, row: row2, turn };
        if (!dig.beside(at)) continue;
        const [mx, mz] = centreOf(at);
        const away = Math.hypot(mx - x, mz - z);
        if (away > SQUARE * 1.5) continue;
        const far = away - (dig.goes(card, at) ? SQUARE / 4 : 0);
        if (!best || far < best.far) best = { at, far };
      }
    }
    return best?.at ?? null;
  }
  var placeId = ({ col, row: row2, turn }) => `place:${col},${row2},${turn}`;
  function takeBack({ table, state }) {
    if (!state.trial) return;
    table.move(state.trial.id, { zone: hand(state.turn), index: state.trial.slot });
    state.trial = null;
  }
  function draw({ table, state }, count) {
    for (const card of state.pile.splice(0, count)) table.spawn(card, { zone: hand(state.turn) }, { faceUp: true });
  }
  function next(ctx) {
    const { table, state, seats } = ctx;
    const dig = digOf(table, state);
    const left = cardsLeft(table);
    if (!dig.open().length) {
      ctx.setActive([]);
      return ctx.end({ winners: seats, reason: `Every tunnel is closed, with ${plural(left.length, "card")} to spare. The raccoon isn't going anywhere.` });
    }
    if (dig.hopeless(left)) {
      ctx.setActive([]);
      const why = left.length ? "There's a tunnel that none of the cards left can go on" : "The cards have run out";
      return ctx.end({ winners: [], reason: `${why}, with ${plural(dig.open().length, "way")} out still open. The raccoon got away!` });
    }
    do {
      state.turn = state.order[(state.order.indexOf(state.turn) + 1) % state.order.length];
      if (state.pile.length || canLay(table, dig, state.turn)) break;
      if (held(table, state.turn).length) ctx.log(`${name(state.turn)} has no card that fits, and is passed over`);
    } while (true);
    ctx.setActive([state.turn]);
  }
  function tryOut(ctx, id, { free: [x, , z], turn }) {
    const { table, state } = ctx;
    const dig = digOf(table, state);
    const card = DECK[table.object(id).proto];
    let at;
    if (turn === void 0) {
      const end = dig.ends().find((e) => middleOf(e)[0] === x && middleOf(e)[1] === z);
      at = end && dig.ways(card, end)[0];
    } else at = comesToLie(dig, card, [x, z], Math.round(turn / 90) * 90 % 360);
    if (!at) return ctx.reject("Put it beside the cards on the table.");
    if (state.trial?.id !== id) takeBack(ctx);
    const slot = state.trial?.slot ?? held(table, state.turn).findIndex((o) => o.id === id);
    ctx.perform();
    table.move(id, placeOf(at));
    state.trial = { id, slot, about: centreOf(at) };
  }
  function turnTrial({ table, state }, dig, { card, at }) {
    for (const by of [90, 180, 270]) {
      const next2 = comesToLie(dig, card, state.trial.about, (at.turn + by) % 360);
      if (next2) return table.move(state.trial.id, placeOf(next2));
    }
  }
  var game_default = defineGame(manifest, {
    setup({ table, seats, options, random, setActive }) {
      table.spawn(`start-${options.exits}`, placeOf({ col: 0, row: 0, turn: 0 }));
      const cards = Object.keys(DECK).flatMap((card) => Array(DECK[card].copies).fill(card));
      const pile = random.shuffle(cards);
      for (const seat of seats) for (const card of pile.splice(0, HAND)) table.spawn(card, { zone: hand(seat) }, { faceUp: true });
      const side = (s) => SEATS.find((x) => x.id === s).side;
      const order = [...seats].sort((a, b) => side(a) - side(b));
      const turn = random.pick(order);
      setActive([turn]);
      return { order, turn, pile, trial: null };
    },
    handle(intent, ctx) {
      const { table, state } = ctx;
      if (intent.kind === "settled" || intent.kind === "timeout") return;
      if (intent.seat !== state.turn) return ctx.reject("It isn't your turn.");
      if (intent.kind === "button") {
        const dig = digOf(table, state);
        if (intent.button === "swap") {
          const mine = held(table, state.turn);
          state.pile.push(...mine.map((o) => o.proto));
          for (const { id } of mine) table.remove(id);
          draw(ctx, HAND);
          ctx.log(`${name(state.turn)} has no card that fits, and swaps all three`);
          return next(ctx);
        }
        if (intent.button === "back") return takeBack(ctx);
        if (intent.button === "turn") return turnTrial(ctx, dig, trialOf(table, state, dig));
        state.trial = null;
        ctx.log(`${name(state.turn)} lays a card`);
        draw(ctx, 1);
        return next(ctx);
      }
      if (intent.kind !== "move") return ctx.reject("Choose a card, and then a tunnel for it.");
      const trying = state.trial?.id === intent.object;
      if (zoneOf(intent.from) !== hand(state.turn) && !trying) {
        return ctx.reject(zoneOf(intent.from) === null ? "What's laid stays where it is." : "That's someone else's card.");
      }
      if ("free" in intent.to) return tryOut(ctx, intent.object, intent.to);
      if (zoneOf(intent.to) !== hand(state.turn)) return ctx.reject("That's someone else's hand.");
      ctx.perform();
      if (trying) state.trial = null;
    },
    hints(seat, object, { table, state, active }) {
      const o = table.object(object);
      if (!o?.proto || !active.includes(seat)) return [];
      const trying = state.trial?.id === object;
      if (!trying && zoneOf(o.location) !== hand(seat)) return [];
      const dig = digOf(table, state);
      const trial = trialOf(table, state, dig);
      const under = trial ? squaresOf(trial.at) : [];
      return endsFor(dig, o.proto).flatMap((end) => {
        const covered = under.some((s) => s.col === end.col && s.row === end.row);
        if (covered && trying) return [];
        const [x, z] = middleOf(end);
        return [{ free: [x, covered ? THICK : 0, z] }];
      });
    },
    status(seat, { table, state, active, result }) {
      if (result) return result.winners.length ? "No way out!" : "The raccoon got away";
      const open = `${plural(digOf(table, state).open().length, "way")} out`;
      if (seat === null || !active.includes(seat)) return `${name(state.turn)}'s turn · ${open}`;
      const trial = trialOf(table, state, digOf(table, state));
      if (trial) return trial.goes ? "Turn it, move it, or confirm" : "It doesn't fit like this: turn it or move it";
      return canLay(table, digOf(table, state), seat) ? `Your turn: lay a card · ${open}` : "None of your cards fits";
    },
    ui(seat, { table, state, active, result }) {
      const dig = digOf(table, state);
      const panels = [];
      if (!result && seat !== null && active.includes(seat)) {
        const trial = trialOf(table, state, dig);
        const body = [];
        if (trial) {
          const { card, at, goes } = trial;
          const after = digOf(table, state);
          after.lay(card, at);
          const bad = goes && after.hopeless(cardsLeft(table));
          body.push(
            !goes ? text("It doesn't fit like this. Turn it, or drag it elsewhere.", "bad") : bad ? text("Careful: this leaves a tunnel that no card left can go on. You'd lose.", "bad") : text(`${plural(dig.open().length, "way")} out now, ${after.open().length} with this card`, "muted"),
            row(
              button("turn", "Turn it"),
              // With how it lies in its name, so that it's never left another way than it was seen.
              button(placeId(at), "Confirm", { primary: !bad, disabled: !goes }),
              button("back", "Take it back")
            )
          );
        } else if (!canLay(table, dig, seat)) {
          body.push(text("None of your cards fits. They go under the pile, and you draw others."), button("swap", "Swap all my cards", { primary: true }));
        }
        if (body.length) panels.push({ id: "turn", place: "bottom", body });
      }
      panels.push(
        {
          id: "tunnels",
          title: "The dig",
          place: "left",
          body: [
            {
              kind: "table",
              rows: [
                ["Ways out", dig.open().length],
                ["Cards in the pile", state.pile.length]
              ]
            }
          ]
        },
        {
          id: "how",
          title: "How to play",
          place: "right",
          body: [
            text("Work together to close every tunnel before the cards run out."),
            text("Drag a card to where you want it. Turn it or drag it on until you like it, then confirm."),
            text("With a keyboard, Q and E turn a card while you hold it."),
            text("Every side that touches another card has to match: tunnel to tunnel, earth to earth."),
            text("Beware of gaps that no card fits: a tunnel that can't be closed loses the game."),
            text("If none of your cards fits, you swap them all."),
            text(manifest.about, "muted")
          ]
        }
      );
      return panels;
    }
  });
  return __toCommonJS(game_exports);
})();
