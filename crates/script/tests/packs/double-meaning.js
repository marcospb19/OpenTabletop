"use strict";
var pack = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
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

  // games/double-meaning/game.ts
  var game_exports = {};
  __export(game_exports, {
    default: () => game_default,
    internals: () => internals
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
  var field = (id, label, opts) => ({ kind: "field", id, label, ...opts });

  // sdk/src/index.ts
  function defineManifest(manifest2) {
    return manifest2;
  }
  function defineGame(manifest2, rules) {
    return rules ? { manifest: manifest2, rules } : { manifest: manifest2 };
  }

  // games/double-meaning/words.ts
  var list = (words) => words.trim().split(/\s+/);
  var WORDS = [
    // Animals and what grows
    ...list(`ANT BAT BEAR BEE BUFFALO BUG BULL CAMEL CAT CHICKEN COW CRAB CRANE CRICKET CROW DOVE DUCK
    EAGLE ELEPHANT FLY FOX FROG GOOSE HAWK HOG HORSE JAGUAR KID KITE LION MOLE MOUSE OCTOPUS OWL PARROT
    PENGUIN PIG PONY RABBIT RAM RAT RAVEN ROBIN SALMON SEAL SHARK SHEEP SLUG SNAIL SNAKE SPIDER SQUID
    SWALLOW SWAN SWIFT TIGER TOAD TURKEY TURTLE WHALE WOLF WORM ZEBRA
    BARK BERRY BUD BULB CACTUS CORN FERN GRASS HAY IVY LEAF LILY MOSS NUT OAK PALM PLANT REED ROOT ROSE
    SEED STEM THORN TREE TRUNK TULIP WILLOW`),
    // Food and the kitchen
    ...list(`APPLE BACON BAR BATTER BEAN BEEF BISCUIT BOWL BREAD BUTTER CAKE CANDY CARROT CHEESE CHERRY CHIP
    CHOCOLATE COCKTAIL COFFEE COOKIE CREAM CURRY DATE DISH EGG FIG FORK GINGER GRAPE HAM HONEY ICE JAM
    JELLY KETTLE LEMON LIME MEDIUM MELON MINT MUSTARD NOODLE OLIVE ONION ORANGE OVEN PAN PASTA PEACH
    PEAR PEPPER PICKLE PIE PITCHER PIZZA PLATE PLUM POT PUMPKIN ROLL SALAD SALT SANDWICH SAUCE SODA
    SPICE SPOON SQUASH STEAK STRAW SUGAR TART TEA TOAST WAFFLE`),
    // Things about the house, and to wear
    ...list(`BASKET BATH BED BELL BELT BLANKET BLIND BOOT BOTTLE BOW BOX BRUSH BUCKET BUTTON CABINET CANDLE CAP
    CHAIR CHEST CLOAK CLOCK COAT COLLAR COMB CROWN CUSHION DESK DIAMOND DRAWER DRESS FAN FENCE GARAGE GLASS
    GLOVE HAMMER HANGER HAT HOOD HOSE IRON JACKET JEWEL KEY LACE LADDER LAMP LAUNDRY LOCK MASK MATCH MIRROR
    MUG NAIL NEEDLE PAINT PATCH PILLOW PIN PIPE PLUG POCKET PURSE RAZOR RING ROPE RUG RULER SAW SCALE SCARF
    SCREW SHED SHOE SHOWER SINK SLEEVE SOAP SOCK SPONGE STAPLE SUIT TANK TAP TIE TOWEL TRAY UMBRELLA VASE
    VEIL WINDOW WIRE ZIPPER`),
    // Places, the land and the sky
    ...list(`ALLEY AVALANCHE BANK BAY BEACH BLOCK BRIDGE CANAL CASTLE CAVE CHURCH CLIFF CLOUD COAST COMET
    COURT CRATER DAM DESERT DUST EARTH ECHO FARM FIELD FIRE FLOOD FOG FOREST FROST GARDEN GATE GLACIER GULF
    HARBOR HILL HOTEL ISLAND JUNGLE LAKE LANE LAVA LIBRARY LIGHTNING MARS MERCURY MILL MINE MOON MOUNTAIN
    MUSEUM NILE OASIS PARIS PARK PATH PLANET PLOT POLE POOL PORT PRISON PYRAMID RAINBOW RANGE RIVER ROCK
    SAND SATELLITE SCHOOL SHADOW SHORE SKY SNOW SPACE SPRING SQUARE STABLE STAR STATION STORM STREAM STREET
    SUN SWAMP TEMPLE THEATER THUNDER TIDE TOWER TUNNEL VALLEY VOLCANO WAVE WELL WIND YARD ZOO`),
    // People, and what they do
    ...list(`ACTOR ANGEL ARTIST BABY BAKER BOSS BOXER BUTCHER CAPTAIN CHEF CLOWN COACH CREW DENTIST DOCTOR DRIVER DWARF
    FARMER GENIUS GHOST GIANT GUARD HERO JOKER JUDGE KING KNIGHT LAWYER MAGICIAN MINER MODEL MONK MUMMY NINJA
    NURSE PILOT PIRATE POET PRINCESS QUEEN SAILOR SCOUT SOLDIER TAILOR TEACHER THIEF TWIN VAMPIRE WAITER WITCH
    WIZARD`),
    // The body
    ...list(`ANKLE ARM BACK BEARD BLOOD BONE BRAIN CALF CHIN EAR EYE FACE FINGER FOOT HAIR HAND HEART HEEL KNEE LAP LASH
    LEG LIP MOUTH MUSCLE NECK NOSE SKIN STOMACH THUMB TOOTH TONGUE`),
    // Games, music, travel and the rest
    ...list(`ANCHOR ARROW BALL BALLOON BAND BASS BATTERY BEAT BIKE BLADE BOARD BOAT BOMB BOND BOOK BOOM BRICK BUBBLE BUS
    CABLE CAMERA CANNON CARD CASE CAST CHAIN CHANGE CHARGE CHECK CHORD CIRCLE CLUB CODE COIN COLD COPY COTTON
    CRASH CROSS CURRENT CYCLE DANCE DECK DEGREE DIARY DICE DRAFT DRAGON DRILL DRUM ENGINE FALL FIGURE FILE FILM
    FLAG FLUTE FRAME GEAR GOLD GOLF GUITAR HOOK HORN JACK JET LASER LEAD LETTER LIFT LINE LOG MAGNET MAIL MAP
    MARBLE MARCH MASS MEDAL MOTOR NET NIGHT NOTE NOVEL NUMBER OIL OPERA ORGAN PAGE PAPER PASS PAWN PEN PERIOD
    PHOENIX PIANO PITCH POINT POST PRESS PUNCH PUPPET PUZZLE RACKET RADIO RECORD RIFLE ROBOT ROCKET ROW SADDLE
    SAIL SCREEN SCRIPT SENTENCE SET SHELL SHIP SHOT SIGN SILK SLIDE SMOKE SOUND SPELL SPIKE SPOT SPY STAGE STAMP
    STEEL STICK STITCH STOCK STRIKE STRING SWING SWITCH SWORD TABLE TABLET TAG TAPE TEAM TELESCOPE TENT TICKET TIME TIRE
    TRACK TRAIN TRIANGLE TRIP TRUCK TRUMPET TURN UNICORN VIOLIN WAGON WATCH WATER WEB WHEEL WHIP WHISTLE WING WOOL`)
  ];

  // games/double-meaning/game.ts
  var TEAMS = ["red", "blue"];
  var NAME = { red: "Red", blue: "Blue" };
  var INK = "#ffffff";
  var CELL = 8;
  var SIZE = 5;
  var FACES = ["new", "red", "blue", "plain", "black", "red-left", "blue-left", "black-left"];
  var KEY = ["red", "blue", "plain", "black"];
  var seat = (id, name, color, needed) => ({ id, name, color, side: 0, needed, focus: { at: [0, 0.6], size: [41, 54] } });
  var mount = (kind) => ({ appearance: { shape: "card", size: [7.8, 7.8], sheet: "key", index: KEY.indexOf(kind) }, fixed: true });
  var look = (face, ink) => ({ index: FACES.indexOf(face), ...ink ? { ink } : {} });
  var manifest = defineManifest({
    id: "org.tabletop.double-meaning",
    name: "Double Meaning",
    about: "Plays like Codenames, a game by Vlaada Chvátil.",
    version: "0.1.0",
    sdk: 0,
    seats: [
      seat("red-clue", "Red clue-giver", "#c23b32", true),
      seat("blue-clue", "Blue clue-giver", "#2c62b8", true),
      seat("red-1", "Red guesser", "#c23b32", true),
      seat("blue-1", "Blue guesser", "#2c62b8", true),
      seat("red-2", "Red guesser 2", "#c23b32", false),
      seat("blue-2", "Blue guesser 2", "#2c62b8", false),
      seat("red-3", "Red guesser 3", "#c23b32", false),
      seat("blue-3", "Blue guesser 3", "#2c62b8", false)
    ],
    minPlayers: 4,
    assets: {
      cover: { kind: "image", path: "cover.webp" },
      words: { kind: "cardSheet", path: "words.svg", cols: 4, rows: 2, back: "word-back" },
      "word-back": { kind: "image", path: "word-back.svg" },
      key: { kind: "cardSheet", path: "key.svg", cols: 4, rows: 1, back: "key-back" },
      "key-back": { kind: "image", path: "key-back.svg" }
    },
    prototypes: {
      // Before the words, as what's hidden is taken for a pack's first kind of card.
      "key-red": mount("red"),
      "key-blue": mount("blue"),
      "key-plain": mount("plain"),
      "key-black": mount("black"),
      word: {
        appearance: { shape: "card", size: [7.3, 5], sheet: "words", index: 0, thickness: 0.36 },
        quick: true,
        states: {
          new: look("new"),
          red: look("red", INK),
          blue: look("blue", INK),
          plain: look("plain", "#6d6250"),
          black: look("black", INK),
          // At the end, those that nobody found.
          "red-left": look("red-left", "#a32a2e"),
          "blue-left": look("blue-left", "#24539c"),
          "black-left": look("black-left")
        }
      }
    },
    zones: {
      words: { kind: "grid", at: [0, 0], cols: SIZE, rows: SIZE, cell: CELL, unmarked: true },
      key: { kind: "grid", at: [0, 0], cols: SIZE, rows: SIZE, cell: CELL, unmarked: true, visibility: ["red-clue", "blue-clue"] },
      guess: { kind: "grid", at: [0, 24.5], cols: 1, rows: 1, cell: CELL, unmarked: true }
    }
  });
  var other = (team) => team === "red" ? "blue" : "red";
  var teamOf = (seat2) => seat2.split("-")[0];
  var givesClues = (seat2) => seat2.endsWith("-clue");
  var SLOT = { zone: "guess", cell: { col: 0, row: 0 } };
  var guessesLeft = ({ number, guesses }) => number === 0 ? Infinity : number + 1 - guesses.length;
  var said = (clue) => `${clue.word} ${clue.number}`;
  var pluralsOf = (word) => [
    `${word}S`,
    .../(S|X|Z|CH|SH|O)$/.test(word) ? [`${word}ES`] : [],
    .../[^AEIOU]Y$/.test(word) ? [`${word.slice(0, -1)}IES`] : []
  ];
  var alike = (a, b) => a === b || pluralsOf(a).includes(b) || pluralsOf(b).includes(a);
  var WORD = /^(?=.*[\p{L}\p{N}])[\p{L}\p{M}\p{N}\p{P}]+$/u;
  var NUMBERS = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"];
  var pointed = (table) => table.grid("guess").top(SLOT.cell);
  var gap = (table) => table.grid("words").cells().find((c) => !table.grid("words").top(c));
  var isNew = (o) => o.proto === "word" && o.state === "new";
  var guessers = (ctx, team) => ctx.seats.filter((s) => teamOf(s) === team && !givesClues(s));
  function putBack({ table }) {
    const word = pointed(table);
    if (word) table.move(word.id, { zone: "words", cell: gap(table) });
  }
  function endTurn(ctx) {
    const { state } = ctx;
    putBack(ctx);
    state.turn = other(state.turn);
    state.guessing = false;
    ctx.setActive([`${state.turn}-clue`]);
  }
  var kindAt = ({ table }, cell) => table.grid("key").top(cell).proto.replace("key-", "");
  function win(ctx, team, reason) {
    const words = ctx.table.grid("words");
    for (const cell of words.cells()) {
      const kind = kindAt(ctx, cell);
      if (kind !== "plain" && isNew(words.top(cell))) ctx.table.setState(words.top(cell).id, `${kind}-left`);
    }
    ctx.setActive([]);
    ctx.end({ winners: ctx.seats.filter((s) => teamOf(s) === team), reason });
  }
  function guess(ctx) {
    const { state, table } = ctx;
    const { turn } = state;
    const clue = state.clues.at(-1);
    const { id, text: word = "" } = pointed(table);
    const cell = gap(table);
    const was = kindAt(ctx, cell);
    table.setState(id, was);
    table.move(id, { zone: "words", cell });
    clue.guesses.push({ word, was });
    ctx.log(`${NAME[turn]} guess ${word}: ${WAS[was]}.`);
    if (was === "black") return win(ctx, other(turn), `${NAME[turn]} guessed the black word, ${word}.`);
    if (was !== "plain" && --state.left[was] === 0) return win(ctx, was, `All ${NAME[was]} words are found.`);
    if (was !== turn || !guessesLeft(clue)) endTurn(ctx);
  }
  var WAS = { red: "it's Red's", blue: "it's Blue's", plain: "it's nobody's", black: "the black word" };
  var game_default = defineGame(manifest, {
    setup({ table, random, setActive }) {
      const turn = random.pick(TEAMS);
      const kinds = random.shuffle([
        ...Array(9).fill(turn),
        ...Array(8).fill(other(turn)),
        ...Array(7).fill("plain"),
        "black"
      ]);
      const words = random.shuffle(WORDS);
      table.grid("words").cells().forEach((cell, i) => {
        table.spawn(`key-${kinds[i]}`, { zone: "key", cell });
        table.spawn("word", { zone: "words", cell }, { text: words[i] });
      });
      setActive([`${turn}-clue`]);
      return { turn, guessing: false, left: { red: 8, blue: 8, [turn]: 9 }, clues: [] };
    },
    handle(intent, ctx) {
      const { state, table } = ctx;
      const { turn } = state;
      switch (intent.kind) {
        // Only whose turn it is has the field and the buttons: see `ui`.
        case "write": {
          if (!WORD.test(intent.text)) return ctx.reject("A clue is one word. The number goes beside it.");
          const clue = { team: turn, word: intent.text.toUpperCase(), number: Number(intent.choice), guesses: [] };
          const bare = clue.word.replace(/\p{P}/gu, "");
          const same = table.objects({ zone: "words" }).find((o) => isNew(o) && alike(o.text, bare));
          if (same) return ctx.reject(`${same.text} is still on the table.`);
          state.clues.push(clue);
          state.guessing = true;
          ctx.setActive(guessers(ctx, turn));
          return ctx.log(`${NAME[turn]}'s clue: ${said(clue)}.`);
        }
        case "button":
          if (intent.button !== "end") return guess(ctx);
          ctx.log(`${NAME[turn]} end their turn.`);
          return endTurn(ctx);
        case "move": {
          const { seat: seat2, object, to } = intent;
          if (givesClues(seat2)) return ctx.reject("Your team does the guessing.");
          if (!ctx.active.includes(seat2)) return ctx.reject(teamOf(seat2) === turn ? "Wait for your clue." : "It's the other team's turn.");
          if (!isNew(table.object(object))) return ctx.reject("That one is known already.");
          if (!("zone" in to) || to.zone === "key") return ctx.reject("Click a word to point at it.");
          const back = pointed(table)?.id === object && to.zone === "words";
          if (to.zone !== "guess" && !back) return ctx.reject("Click a word to point at it.");
          return putBack(ctx);
        }
        default:
          return ctx.reject("The words stay as they are.");
      }
    },
    hints(seat2, object, { table, active }) {
      const o = table.object(object);
      if (!o || !isNew(o) || !active.includes(seat2) || givesClues(seat2)) return [];
      return [pointed(table)?.id === object ? { zone: "words", cell: gap(table) } : SLOT];
    },
    status(seat2, { table, state, active, result }) {
      if (result) return result.reason;
      const mine = seat2 !== null && active.includes(seat2);
      if (!state.guessing) return mine ? "Give your team a clue" : `${NAME[state.turn]} are waiting for a clue`;
      const clue = state.clues.at(-1);
      const left = guessesLeft(clue);
      const more = left === Infinity ? "any number of guesses" : left === 1 ? "1 guess left" : `${left} guesses left`;
      if (mine) return `${said(clue)}: ${pointed(table) ? "is that it?" : "click a word"} · ${more}`;
      return `${NAME[state.turn]} have the clue ${said(clue)} · ${more}`;
    },
    ui(seat2, { table, state, active, result }) {
      const panels = [];
      if (!result && seat2 !== null && active.includes(seat2)) {
        const body = [];
        if (!state.guessing) {
          body.push(field("clue", "One word, and how many it's for", { max: 20, send: "Give clue", example: "ocean", choice: { label: "How many words", from: NUMBERS } }));
        } else {
          const word = pointed(table)?.text;
          if (word) body.push(button(`guess:${word}`, `Guess ${word}`, { primary: true }));
          if (state.clues.at(-1).guesses.length) body.push(button("end", "End turn"));
        }
        if (body.length) panels.push({ id: state.guessing ? "guess" : "clue", place: "bottom", body: state.guessing ? [{ kind: "row", children: body }] : body });
      }
      panels.push({
        id: "left",
        title: "Words to find",
        place: "left",
        body: [{ kind: "table", rows: TEAMS.map((t) => [NAME[t], state.left[t]]) }]
      });
      if (state.clues.length) {
        const guesses = (clue) => clue.guesses.map(({ word, was }) => `${word} ${was === clue.team ? "✓" : "✗"}`).join(", ");
        panels.push({
          id: "clues",
          title: "Clues",
          place: "left",
          body: [{ kind: "table", rows: state.clues.map((c) => [NAME[c.team], said(c), guesses(c)]).reverse() }]
        });
      }
      panels.push({
        id: "rules",
        title: "How to play",
        place: "right",
        body: [
          text("Find all your team's words before the other team finds theirs."),
          text("Only the clue-givers see whose each word is. A clue is one word, and how many words it's for."),
          text("Guessers get one guess more than that. Another team's word, or nobody's, ends the turn."),
          text("Guess the black word and you lose at once."),
          text("After a 0, guess as often as you like."),
          text(manifest.about, "muted")
        ]
      });
      return panels;
    }
  });
  var internals = { alike };
  return __toCommonJS(game_exports);
})();
