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
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

  // games/dominoes/game.ts
  var game_exports = {};
  __export(game_exports, {
    default: () => game_default
  });

  // sdk/src/ui.ts
  var text = (text2, tone, short) => ({
    kind: "text",
    text: text2,
    ...tone === void 0 ? {} : { tone },
    ...short === void 0 ? {} : { short }
  });
  var button = (id, label2, opts = {}) => ({
    kind: "button",
    id,
    label: label2,
    ...opts
  });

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

  // games/dominoes/game.ts
  var TILES = [];
  for (let hi = 6; hi >= 0; hi--) for (let lo = hi; lo >= 0; lo--) TILES.push([hi, lo]);
  var tileName = ([hi, lo]) => `${hi}-${lo}`;
  var W = 3;
  var L = 2 * W;
  var THICK = 1;
  var GAP = 0.15;
  var HALF = [30, 20];
  var SEATS = [
    // Listed so that two players sit across from each other.
    { id: "p1", name: "Player 1", color: "#c0392b", side: 0 },
    { id: "p2", name: "Player 2", color: "#2c6fbb", side: 180 },
    { id: "p3", name: "Player 3", color: "#2a9d5c", side: 90 },
    { id: "p4", name: "Player 4", color: "#c98a1a", side: 270 }
  ];
  var hand = (seat) => `hand-${seat}`;
  var manifest = defineManifest({
    id: "org.tabletop.dominoes",
    name: "Dominoes",
    about: "The ones you used to line up and knock over, now with rules.",
    version: "0.1.0",
    sdk: 0,
    seats: SEATS,
    minPlayers: 2,
    options: {
      target: { label: "Play to", choices: [50, 100, 150], default: 100 }
    },
    assets: {
      cover: { kind: "image", path: "cover.webp" },
      faces: { kind: "cardSheet", path: "tiles.svg", cols: 7, rows: 4, back: "back" },
      back: { kind: "image", path: "back.svg" }
    },
    // Face up and unturned, a tile's higher half is toward -Z.
    prototypes: Object.fromEntries(
      TILES.map((t, i) => [
        tileName(t),
        { appearance: { shape: "card", size: [W, L], thickness: THICK, sheet: "faces", index: i }, physics: false }
      ])
    ),
    zones: {
      // Face down in a corner of the table, clear of the line, the hands and
      // the hands laid out at the end of a round.
      boneyard: { kind: "area", at: [-34, 33], size: [20, 15] },
      ...Object.fromEntries(SEATS.map((s) => [hand(s.id), { kind: "hand", owner: s.id }]))
    }
  });
  var halves = (tile) => tile.split("-").map(Number);
  var pips = (tile) => halves(tile)[0] + halves(tile)[1];
  var isDouble = (tile) => halves(tile)[0] === halves(tile)[1];
  var label = (tile) => halves(tile).join("|");
  var name = (seat) => manifest.seats.find((s) => s.id === seat).name;
  var turnToward = (vx, vz) => (Math.round(Math.atan2(vx, -vz) * 180 / Math.PI) % 360 + 360) % 360;
  var round2 = (n) => Math.round(n * 100) / 100 || 0;
  function box(x, z, turn) {
    const [w, d] = turn % 180 === 0 ? [W, L] : [L, W];
    return { x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2 };
  }
  function lineBoxes(table) {
    return table.objects().flatMap((o) => "free" in o.location ? [box(o.location.free[0], o.location.free[2], o.location.turn ?? 0)] : []);
  }
  function clear(b, line) {
    const inside = b.x0 >= -HALF[0] && b.x1 <= HALF[0] && b.z0 >= -HALF[1] && b.z1 <= HALF[1];
    const apart = (o) => Math.min(b.x1, o.x1) - Math.max(b.x0, o.x0) <= 0.05 || Math.min(b.z1, o.z1) - Math.max(b.z0, o.z0) <= 0.05;
    return inside && line.every(apart);
  }
  function ways(end, tile) {
    const [hi, lo] = halves(tile);
    const other = hi === end.pip ? lo : hi;
    const { x, z, dx, dz } = end;
    const top = (vx, vz) => hi === lo ? turnToward(vx, vz) % 180 : hi === end.pip ? turnToward(-vx, -vz) : turnToward(vx, vz);
    const ahead = (by) => ({ x: x + dx * by, z: z + dz * by });
    const straight = [];
    if (hi === lo) {
      straight.push({ ...ahead(GAP + W / 2), turn: (turnToward(dx, dz) + 90) % 180, next: { ...end, ...ahead(GAP + W) } });
    }
    straight.push({ ...ahead(GAP + L / 2), turn: top(dx, dz), next: { ...end, ...ahead(GAP + L), pip: other } });
    const round = (nx, nz) => {
      const cx = x + dx * (GAP + W / 2) + nx * (W / 2);
      const cz = z + dz * (GAP + W / 2) + nz * (W / 2);
      return { x: cx, z: cz, turn: top(nx, nz), next: { x: cx + nx * (L / 2), z: cz + nz * (L / 2), dx: nx, dz: nz, pip: other } };
    };
    return { straight, corner: round(dz, -dx), right: round(-dz, dx) };
  }
  function place(end, tile, line) {
    const { straight, corner, right } = ways(end, tile);
    const fits = (l) => clear(box(l.x, l.z, l.turn), line);
    const any = (e) => `${e.pip}-${e.pip === 0 ? 1 : 0}`;
    const turnable = (l) => {
      const c = ways(l.next, any(l.next)).corner;
      return fits(c) && fits(ways(c.next, any(c.next)).straight.at(-1));
    };
    const laid = straight.find((l) => fits(l) && turnable(l)) ?? [corner, ...straight, right].find(fits) ?? straight.at(-1);
    const r = (l) => ({ x: round2(l.x), z: round2(l.z) });
    return {
      at: { free: [r(laid).x, 0, r(laid).z], turn: laid.turn },
      next: { ...laid.next, x: round2(laid.next.x), z: round2(laid.next.z) }
    };
  }
  function opening(tile) {
    const [hi, lo] = halves(tile);
    const half = (isDouble(tile) ? W : L) / 2;
    return {
      at: { free: [0, 0, 0], turn: isDouble(tile) ? 0 : 270 },
      ends: [
        { x: -half, z: 0, dx: -1, dz: 0, pip: hi },
        { x: half, z: 0, dx: 1, dz: 0, pip: lo }
      ]
    };
  }
  function spots(table, state, tile) {
    if (state.ends.length === 0) return state.lead === null || state.lead === tile ? [{ at: opening(tile).at, next: null, end: -1 }] : [];
    const [hi, lo] = halves(tile);
    const line = lineBoxes(table);
    return state.ends.flatMap((e, i) => e.pip === hi || e.pip === lo ? [{ ...place(e, tile, line), end: i }] : []);
  }
  var held = (table, seat) => table.pile(hand(seat)).objects;
  var canPlay = (table, state, seat) => held(table, seat).some((t) => t.proto !== null && matches(state, t.proto));
  var matches = (state, tile) => state.ends.length === 0 ? state.lead === null || state.lead === tile : state.ends.some((e) => halves(tile).includes(e.pip));
  var boneyardEmpty = (table) => table.pile("boneyard").objects.length === 0;
  var handPips = (table, seat) => held(table, seat).reduce((n, t) => n + (t.proto ? pips(t.proto) : 0), 0);
  var nextSeat = (state, seat) => state.order[(state.order.indexOf(seat) + 1) % state.order.length];
  var carryOf = (ctx) => ctx.match.carry ?? { score: Object.fromEntries(ctx.seats.map((s) => [ctx.players[s], 0])), leader: null };
  var LAID_OUT = { across: HALF[1] + 4, beside: HALF[0] + 4 };
  function layOut(table, seat) {
    const side = manifest.seats.find((s) => s.id === seat).side;
    const tiles = [...held(table, seat)];
    const perRow = 10;
    const rad = side * Math.PI / 180;
    const [rx, rz] = [Math.cos(rad), -Math.sin(rad)];
    const [tx, tz] = [Math.sin(rad), Math.cos(rad)];
    const distance = side % 180 === 0 ? LAID_OUT.across : LAID_OUT.beside;
    tiles.forEach((t, i) => {
      const row2 = Math.floor(i / perRow);
      const inRow = Math.min(perRow, tiles.length - row2 * perRow);
      const along = (i % perRow - (inRow - 1) / 2) * (W + 0.4);
      const out = distance + row2 * (L + 0.4);
      const x = round2(rx * along + tx * out);
      const z = round2(rz * along + tz * out);
      table.flip(t.id, true);
      table.move(t.id, { free: [x, 0, z], turn: side });
    });
  }
  function finish(ctx, winner, how) {
    const { table, state } = ctx;
    const left = Object.fromEntries(state.order.map((s) => [s, handPips(table, s)]));
    const points = winner ? state.order.filter((s) => s !== winner).reduce((n, s) => n + left[s], 0) : 0;
    for (const seat of state.order) layOut(table, seat);
    const reason = winner ? `${how} ${name(winner)} scores ${points}.` : `${how} Nobody scores.`;
    ctx.log(reason);
    const carry = carryOf(ctx);
    const score = { ...carry.score };
    if (winner) score[ctx.players[winner]] = (score[ctx.players[winner]] ?? 0) + points;
    const target = ctx.options.target;
    const best = Math.max(...ctx.seats.map((s) => score[ctx.players[s]] ?? 0));
    if (best >= target) {
      const winners = ctx.seats.filter((s) => (score[ctx.players[s]] ?? 0) === best);
      const tally = ctx.seats.map((s) => `${name(s)} ${score[ctx.players[s]] ?? 0}`).join(", ");
      return ctx.end({
        winners,
        reason: `${reason} ${winners.map(name).join(" and ")} ${winners.length > 1 ? "reach" : "reaches"} ${target}: ${tally}.`,
        points: winner ? { [winner]: points } : {}
      });
    }
    state.over = { winner, reason, points, left };
    ctx.setActive(state.order);
  }
  function advance(ctx, seat) {
    const { table, state } = ctx;
    if (boneyardEmpty(table) && !state.order.some((s) => canPlay(table, state, s))) {
      const counts = state.order.map((s) => handPips(table, s));
      const least = Math.min(...counts);
      const lightest = state.order.filter((_, i) => counts[i] === least);
      const winner = lightest.length === 1 ? lightest[0] : null;
      const how = `The game is blocked; ${winner ? `${name(winner)} has the lightest hand.` : "the lightest hands tie."}`;
      return finish(ctx, winner, how);
    }
    state.turn = nextSeat(state, seat);
    ctx.setActive([state.turn]);
  }
  var game_default = defineGame(manifest, {
    setup({ table, seats, players, match, setActive }) {
      for (const t of TILES) table.spawn(tileName(t), { zone: "boneyard" }, { faceUp: false });
      table.shuffle("boneyard");
      const deal = seats.length === 2 ? 7 : 5;
      for (let i = 0; i < deal; i++)
        for (const seat of seats) table.move(table.pile("boneyard").top().id, { zone: hand(seat) });
      const side = (s) => manifest.seats.find((x) => x.id === s).side;
      const order = [...seats].sort((a, b) => side(a) - side(b));
      const leader = match.carry?.leader ?? null;
      const winner = seats.find((s) => players[s] === leader);
      if (winner) {
        setActive([winner]);
        return { order, turn: winner, lead: null, ends: [], over: null };
      }
      const dealt = seats.flatMap((s) => table.pile(hand(s)).objects.map((t) => ({ seat: s, tile: t.proto })));
      const weight = (t) => (isDouble(t) ? 100 : 0) + pips(t) * 10 + halves(t)[0];
      const first = dealt.reduce((a, b) => weight(b.tile) > weight(a.tile) ? b : a);
      setActive([first.seat]);
      return { order, turn: first.seat, lead: first.tile, ends: [], over: null };
    },
    handle(intent, ctx) {
      const { table, state } = ctx;
      if (intent.kind === "settled" || intent.kind === "timeout") return;
      if (state.over) {
        if (intent.kind === "button" && intent.button === "next") {
          const carry = carryOf(ctx);
          const { winner, reason, points } = state.over;
          const score = { ...carry.score };
          if (winner) score[ctx.players[winner]] = (score[ctx.players[winner]] ?? 0) + points;
          return ctx.end({
            winners: winner ? [winner] : [],
            reason,
            points: winner ? { [winner]: points } : {},
            next: { carry: { score, leader: winner ? ctx.players[winner] : null } }
          });
        }
        return ctx.reject("The round is over.");
      }
      const seat = state.turn;
      if (intent.kind === "flip") return ctx.reject("Tiles aren't turned over.");
      if (intent.seat !== seat) return ctx.reject("It isn't your turn.");
      if (intent.kind === "button") {
        ctx.log(`${name(seat)} can't play and passes`);
        return advance(ctx, seat);
      }
      if (intent.kind !== "move") return ctx.reject("Play a tile, or draw one.");
      const tile = table.object(intent.object).proto;
      const from = zoneOf(intent.from);
      const to = zoneOf(intent.to);
      if (from === "boneyard") {
        if (to !== hand(seat)) return ctx.reject("Draw tiles into your hand.");
        if (canPlay(table, state, seat)) return ctx.reject("You have a tile you can play.");
        ctx.perform();
        ctx.log(`${name(seat)} draws a tile`);
        ctx.log(`You drew ${label(tile)}`, { to: [seat] });
        return;
      }
      if (from !== hand(seat)) return ctx.reject(from === null ? "The line stays as it is." : "Play a tile from your hand.");
      if (!("free" in intent.to)) return ctx.reject("Play it on the line.");
      const options = spots(table, state, tile);
      if (options.length === 0) {
        if (state.ends.length === 0) return ctx.reject(`Open with the ${label(state.lead)}.`);
        return ctx.reject(`The ${label(tile)} doesn't match either end.`);
      }
      const [px, , pz] = intent.to.free;
      const distance = (at) => "free" in at ? Math.hypot(at.free[0] - px, at.free[2] - pz) : Infinity;
      const choice = options.reduce((a, b) => distance(b.at) < distance(a.at) ? b : a);
      ctx.perform();
      table.move(intent.object, choice.at);
      if (choice.next === null) {
        state.ends = opening(tile).ends;
        state.lead = null;
      } else {
        state.ends[choice.end] = choice.next;
      }
      ctx.log(`${name(seat)} plays ${label(tile)}`);
      if (held(table, seat).length === 0) return finish(ctx, seat, `${name(seat)} plays their last tile.`);
      advance(ctx, seat);
    },
    hints(seat, object, { table, state }) {
      const tile = table.object(object);
      if (!tile || state.over || seat !== state.turn) return [];
      const zone = zoneOf(tile.location);
      if (zone === "boneyard") return canPlay(table, state, seat) ? [] : [{ zone: hand(seat) }];
      if (zone === hand(seat) && tile.proto) return spots(table, state, tile.proto).map((s) => s.at);
      return [];
    },
    status(seat, { table, state, result }) {
      if (result) return result.winners.length ? `${result.winners.map(name).join(" and ")} ${result.winners.length > 1 ? "win" : "wins"}` : "Draw";
      if (state.over) return state.over.winner ? `${name(state.over.winner)} wins the round` : "Nobody wins the round";
      if (seat !== state.turn) return `${name(state.turn)} to play`;
      if (state.lead) return `Open with the ${label(state.lead)}`;
      if (state.ends.length === 0) return "Your lead: play any tile";
      if (canPlay(table, state, seat)) return "Your turn: play a tile";
      if (!boneyardEmpty(table)) return "You can't play: draw from the boneyard";
      return "You can't play or draw: pass";
    },
    ui(seat, ctx) {
      const { table, state, players, result } = ctx;
      const carry = carryOf(ctx);
      const score = (s) => (carry.score[players[s]] ?? 0) + (state.over?.winner === s ? state.over.points : 0);
      const panels = [
        {
          id: "score",
          title: `Play to ${ctx.options.target}`,
          place: "left",
          body: [
            {
              kind: "table",
              head: ["", "Tiles", "Score"],
              rows: state.order.map((s) => [
                { kind: "text", text: name(s), tone: s === state.turn && !state.over && !result ? "strong" : "normal" },
                table.pile(hand(s)).objects.length,
                score(s)
              ])
            }
          ]
        },
        {
          id: "how",
          title: "How to play",
          place: "right",
          body: [
            text("Play a tile from your hand on either end of the line: its matching half goes against the end. Doubles go crosswise."),
            text("Can't play? Draw from the boneyard until you can. When it's empty, pass."),
            text("Play your last tile to score the pips left in everyone else's hands. If nobody can play, the lightest hand scores."),
            text(manifest.about, "muted")
          ]
        }
      ];
      if (result) return panels;
      if (state.over && seat !== null) {
        const left = state.order.map((s) => `${name(s)}: ${state.over.left[s] ?? 0} left`).join(", ");
        panels.push({
          id: "round",
          title: "Round over",
          place: "bottom",
          body: [text(state.over.reason, "strong"), text(left, "muted"), button("next", "Next round", { primary: true })]
        });
      } else if (seat === state.turn && !state.over && state.ends.length > 0 && !canPlay(table, state, seat) && boneyardEmpty(table)) {
        panels.push({ id: "pass", place: "bottom", body: [button("pass", "Pass", { primary: true })] });
      }
      return panels;
    }
  });
  return __toCommonJS(game_exports);
})();
