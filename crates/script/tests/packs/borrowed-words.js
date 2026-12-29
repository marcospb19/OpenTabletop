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

  // games/borrowed-words/game.ts
  var game_exports = {};
  __export(game_exports, {
    PAUSE: () => PAUSE,
    default: () => game_default,
    internals: () => internals,
    makeWay: () => makeWay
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
  var player = (seat2, note) => note === void 0 ? { kind: "player", seat: seat2 } : { kind: "player", seat: seat2, note };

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

  // games/borrowed-words/words.ts
  var list = (words) => words.trim().split(/\s+/);
  var THINGS = [
    // Outdoors
    ...list(`AIR BEACH CLOUD COAST DESERT DUST EARTH FIELD FIRE FLOOD FLOWER FOREST GARDEN GRASS HILL ICE ISLAND
    LEAF MOON MOUNTAIN MUD OCEAN PLANET RAIN RAINBOW RIVER ROCK SAND SHADOW SKY SMOKE SNOW SPACE STAR STONE STORM
    SUN THUNDER TREE VALLEY WATER WAVE WIND`),
    // Animals
    ...list(`ANIMAL BEAR BEE BIRD CAT CHICKEN COW DOG DRAGON EGG ELEPHANT FEATHER FISH FROG HORSE INSECT LION MONKEY
    MOUSE NEST OWL PENGUIN PIG RABBIT SHARK SHEEP SNAIL SNAKE SPIDER TAIL TIGER WHALE WING WOLF`),
    // Food
    ...list(`APPLE BANANA BREAD BUTTER CAKE CHEESE CHOCOLATE COFFEE COOKIE DINNER FRUIT HONEY JUICE LEMON MEAL MILK
    PEPPER PIZZA POTATO SALT SANDWICH SOUP SPOON SUGAR TEA`),
    // About the house
    ...list(`BALLOON BASKET BATH BED BELL BLANKET BOTTLE BOWL BOX BUTTON CANDLE CHAIR CLOCK CUP CURTAIN DOLL DOOR
    FENCE FLOOR FRIDGE GLASS HAMMER HOUSE KEY KITCHEN KNIFE LADDER LAMP MIRROR NEEDLE PAPER PENCIL PILLOW PIPE
    ROOF ROOM ROPE SHELF SOAP STAIRS TABLE TOOL TOWEL TOY UMBRELLA WALL WHEEL WINDOW WIRE`),
    // The body, and what's worn
    ...list(`BELT BLOOD BONE BOOT BRAIN COAT DRESS EAR EYE FACE FINGER FOOT GLOVE HAIR HAND HAT HEAD HEART MOUTH
    NOSE POCKET RING SHIRT SHOE SKIN SOCK TOOTH VOICE`),
    // People
    ...list(`ARTIST BABY BOSS CHEF CHILD CROWD DOCTOR FAMILY FARMER FRIEND GHOST GIANT HERO KING MONSTER MOTHER
    NEIGHBOR PIRATE POLICE PRINCESS QUEEN ROBOT SOLDIER STRANGER STUDENT TEACHER TEAM THIEF WITCH WIZARD`),
    // Places, and ways to get about
    ...list(`AIRPLANE BANK BICYCLE BOAT BRIDGE BUS CAMP CAR CASTLE CAVE CHURCH CITY CORNER ENGINE FARM HOSPITAL HOTEL
    JAIL LIBRARY MARKET MUSEUM PARK ROAD ROCKET SCHOOL SHIP SHOP STREET TENT TOWER TRAIN TUNNEL VILLAGE ZOO`),
    // Things done, made and thought of
    ...list(`ALARM BALL BIRTHDAY BOOK CAMERA CHESS CIRCLE COLOR COMPUTER CROWN DANGER DOLLAR DREAM DRUM END FEAR
    FILM FLAG GAME GIFT GOLD GUITAR HOLE HOLIDAY IDEA JOB JOKE LANGUAGE LAW LETTER LIE LINE LOVE LUCK MACHINE MAGIC
    MAP MATCH MEDICINE METAL MONEY MUSIC NAME NEWS NIGHTMARE NOISE NUMBER PARTY PEACE PHOTO PICTURE PIECE POWER PRICE
    PRIZE PUZZLE QUESTION RACE SCIENCE SECRET SIGN SONG SPEECH STORY SUMMER SURPRISE TICKET TIME TREASURE TRICK
    TROPHY TRUTH VACATION WAR WEDDING WINTER WORD WORLD`),
    // Times, amounts and parts
    ...list(`BACK CENTER DAY EDGE GROUP HOME HOUR INSIDE LIFE MORNING NIGHT PLACE POINT SIDE STICK TOMORROW TOP WAY
    WEEKEND YEAR`)
  ];
  var DOING = list(`ARRIVE ASK BEAT BEGIN BITE BLOW BOUNCE BREAK BRING BUILD BURN BUY CALL
  CARRY CATCH CHASE CHOOSE CLEAN CLIMB COOK COUNT COVER CRASH CRY CUT DANCE DIG DRAW DRINK DRIVE DROP EAT ESCAPE
  EXPLODE FALL FEEL FIGHT FIND FLOAT FLY FOLLOW FORGET GIVE GROW HEAR HELP HIDE HIT HOLD HUNT JUMP KICK KISS KNOW
  LAUGH LEAVE LIFT LISTEN LOOK LOSE MAKE MEET MELT MOVE OPEN PAINT PLAY PULL PUSH READ REMEMBER REST RIDE ROLL RUN
  SAVE SEARCH SEE SELL SEND SHAKE SHINE SHOUT SING SIT SLEEP SLIDE SMELL SMILE SPEAK SPIN STAND STEAL STOP SWIM
  SWING TAKE TASTE THINK THROW TIE TOUCH TRAVEL TURN WAIT WAKE WALK WANT WASH WATCH WEAR WIN WORK WRITE`);
  var DESCRIBING = list(`ALONE ANCIENT ANGRY ASLEEP BAD BEAUTIFUL BEST BIG BITTER BLACK BLUE
  BORING BRAVE BRIGHT BROKEN BUSY CHEAP CLEVER CLOSED COLD CRAZY CURLY DARK DEAD DEEP DIRTY DRY EASY ELECTRIC EMPTY
  EVIL EXPENSIVE FAMOUS FAR FAST FINAL FLAT FREE FRESH FRIENDLY FULL FUNNY GENTLE GOOD GRAY GREEN HAPPY HARD
  HEAVY HIDDEN HIGH HOLLOW HOT HUGE HUNGRY INVISIBLE KIND LAZY LIGHT LITTLE LONG LOST LOUD LOW MAD MODERN
  NARROW NATURAL NEW OLD ORANGE PERFECT PINK PLASTIC POOR PRETTY QUICK QUIET RED RICH ROUND ROYAL SAD SAFE SCARY
  SHARP SHORT SICK SLOW SMALL SOFT SOUR SQUARE STICKY STRANGE STRONG SWEET TALL THICK THIN TINY TIRED UGLY WARM WEAK
  WET WHITE WIDE WILD WISE WOODEN WRONG YELLOW YOUNG`);
  var JOINING = list(`ABOVE AFTER AGAIN ALL ALMOST ALWAYS AND AROUND BEFORE BEHIND BETWEEN
  DOWN EVERY FOR FROM IN INTO LESS LIKE MANY MORE MY NEVER NO NOT OF ON ONE ONLY OR OTHER OUT OVER SAME SOME THAN THE
  THROUGH TO TOO TWO UNDER UP VERY WHERE WHO WITH WITHOUT YES YOU YOUR`);

  // games/borrowed-words/game.ts
  var PLAYERS = [
    ["p1", "Red", "#c8372d"],
    ["p2", "Blue", "#2f6fc4"],
    ["p3", "Green", "#2f9a55"],
    ["p4", "Yellow", "#e0ac1b"],
    ["p5", "Purple", "#8450b8"],
    ["p6", "Orange", "#e2711d"],
    ["p7", "Pink", "#dd6aa6"],
    ["p8", "Teal", "#1d9c9c"]
  ];
  var HAND = [
    [THINGS, 6],
    [DESCRIBING, 4],
    [DOING, 3],
    [JOINING, 2]
  ];
  var FEWEST = 2;
  var PAUSE = 7e3;
  var NEEDED = 6;
  var DESK = [44, 55.4];
  var APART = [48, 59];
  var deskAt = (seat2) => {
    const i = PLAYERS.findIndex(([id]) => id === seat2);
    const col = [1, 2, 0, 3][i % 4];
    return [(col - 1.5) * APART[0], (i < 4 ? 0.5 : -0.5) * APART[1]];
  };
  var on = (seat2, x, z) => {
    const [dx, dz] = deskAt(seat2);
    return [dx + x, dz + z];
  };
  var CELL = 2;
  var COLS = 21;
  var LINE = 3;
  var WIDE = 4;
  var STEP = 2;
  var TRAY = 3;
  var SHEET = 4;
  var LINES = TRAY + SHEET;
  var GAP = 1;
  var ROWS = LINES * LINE + GAP;
  var FIRST = 2;
  var LAST = FIRST + 4 * WIDE;
  var FULL = 5;
  var BEYOND = 7.6;
  var seat = ([id, name2, color]) => ({ id, name: name2, color, side: 0, focus: { at: on(id, 0, -BEYOND / 2), size: [DESK[0], DESK[1] + BEYOND] } });
  var perSeat = (prefix, zone) => Object.fromEntries(PLAYERS.map(([s]) => [`${prefix}-${s}`, zone(s)]));
  var lines = (s) => ({ kind: "grid", at: on(s, 0, 4.2), cols: COLS, rows: ROWS, cell: CELL, unmarked: true });
  var CHOICES = { cols: 18, rows: 5, cell: 2.25 };
  var choiceAt = (n) => ({ col: n % 2 ? 13 : 4, row: n < 2 ? 4 : 0 });
  var BESIDE = [0, -1, 1, -2, 2, -3, 3];
  var FOUR = [0, 1, 2, 3];
  var books = (looks) => Object.fromEntries(
    Object.entries(looks).flatMap(([look, ink], i) => FOUR.map((n) => [`${look}-${n}`, { index: i * FOUR.length + n, ink }]))
  );
  var PALE = "#fff8e6";
  var manifest = defineManifest({
    id: "org.tabletop.borrowed-words",
    name: "Borrowed Words",
    about: "Plays like Haiclue, a game by Will Leaf.",
    version: "0.1.0",
    sdk: 0,
    seats: PLAYERS.map(seat),
    minPlayers: 2,
    assets: {
      cover: { kind: "image", path: "cover.webp" },
      tile: { kind: "cardSheet", path: "tile.svg", cols: 1, rows: 1, back: "tile-back" },
      "tile-back": { kind: "image", path: "tile-back.svg" },
      books: { kind: "cardSheet", path: "books.svg", cols: 4, rows: 2, back: "tile-back" },
      choices: { kind: "cardSheet", path: "choices.svg", cols: 4, rows: 2, back: "tile-back" },
      answers: { kind: "cardSheet", path: "answers.svg", cols: 4, rows: 2, back: "tile-back" },
      desk: { kind: "cardSheet", path: "desk.svg", cols: 1, rows: 1, back: "tile-back" }
    },
    prototypes: {
      // First, as what's hidden is taken for a pack's first kind of card.
      tile: { appearance: { shape: "card", size: [7.7, 5.5], sheet: "tile", index: 0, thickness: 0.4 }, quick: true },
      /** One of a clue that's being read. */
      read: { appearance: { shape: "card", size: [7.7, 5.5], sheet: "tile", index: 0, thickness: 0.4 }, fixed: true },
      /** One of the four words, while clues are made; its player's own has a ribbon. */
      book: {
        appearance: { shape: "card", size: [9.6, 7.4], sheet: "books", index: 0, thickness: 0.5 },
        fixed: true,
        states: books({ plain: PALE, mine: PALE })
      },
      /** One of them, while a clue is read: to be clicked. */
      choice: {
        appearance: { shape: "card", size: [19.6, 8.5], sheet: "choices", index: 0, thickness: 0.3 },
        quick: true,
        states: books({ plain: PALE, chosen: PALE })
      },
      /** The same, once all have guessed. */
      answer: {
        appearance: { shape: "card", size: [19.6, 8.5], sheet: "answers", index: 0, thickness: 0.3 },
        fixed: true,
        states: books({ right: PALE, wrong: "#857c6b" })
      },
      desk: { appearance: { shape: "card", size: DESK, sheet: "desk", index: 0 }, fixed: true },
      guess: {
        appearance: { shape: "token", diameter: 2.1, height: 0.9 },
        fixed: true,
        states: Object.fromEntries(PLAYERS.map(([id, , color]) => [id, { color }]))
      }
    },
    zones: {
      ...perSeat("tiles", (s) => ({ ...lines(s), visibility: "owner" })),
      ...perSeat("clue", (s) => lines(s)),
      // Only for whoever's desk it is to see, for what's marked on them: their own word, and their guess.
      ...perSeat("books", (s) => ({ kind: "grid", at: on(s, 0, -22.4), cols: FOUR.length, rows: 1, cell: 10.2, unmarked: true, visibility: "owner" })),
      ...perSeat("choices", (s) => ({ kind: "grid", at: on(s, 0, 17.2), ...CHOICES, unmarked: true, visibility: "owner" })),
      ...perSeat("guesses", (s) => ({ kind: "grid", at: on(s, 0, 20.2), ...CHOICES, unmarked: true })),
      ...perSeat("desk", (s) => ({ kind: "area", at: on(s, 0, 0), size: DESK, unmarked: true }))
    }
  });
  var name = (s) => PLAYERS.find(([id]) => id === s)[1];
  var list2 = (names) => names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
  var those = (seats) => seats.length > 2 ? `${seats.length} players` : list2(seats.map(name));
  var points = (n) => `${n} point${n === 1 ? "" : "s"}`;
  var together = (seats) => seats.length === 2;
  var roundsFor = (seats) => together(seats) || seats.length > 5 ? 4 : 6;
  var total = (state) => Object.values(state.score).reduce((a, b) => a + b, 0);
  function said(clue) {
    const rows = [...new Set(clue.map((t) => t.row))].sort((a, b) => b - a);
    return rows.map((r) => clue.filter((t) => t.row === r).sort((a, b) => a.col - b.col).map((t) => t.word).join(" ")).join(" / ");
  }
  var rowOf = (line) => line * LINE + 1 + (line < TRAY ? 0 : GAP);
  var lineAt = (r) => r < TRAY * LINE ? Math.floor(r / LINE) : Math.max(TRAY, Math.floor((r - GAP) / LINE));
  var lying = (table, s) => table.objects({ zone: `tiles-${s}` }).flatMap((o) => "cell" in o.location ? [{ id: o.id, ...o.location.cell }] : []);
  var onSheet = (tiles) => tiles.filter((t) => lineAt(t.row) >= TRAY);
  var inLine = (tiles, line) => tiles.filter((t) => t.row === rowOf(line)).sort((a, b) => a.col - b.col);
  function makeWay(others, at) {
    const step = Math.round((at - FIRST) / STEP) * STEP + FIRST;
    const before = others.filter((c) => c < step).length;
    const cols = [...others.slice(0, before), step, ...others.slice(before)];
    const last = cols.length - 1;
    cols[before] = Math.min(Math.max(step, FIRST + before * WIDE), LAST - (last - before) * WIDE);
    for (let i = before - 1; i >= 0; i--) cols[i] = Math.min(cols[i], cols[i + 1] - WIDE);
    for (let i = before + 1; i <= last; i++) cols[i] = Math.max(cols[i], cols[i - 1] + WIDE);
    return { at: cols[before], others: cols.filter((_, i) => i !== before) };
  }
  function clickedTo(tiles, tile) {
    const others = tiles.filter((t) => t.id !== tile.id);
    if (lineAt(tile.row) >= TRAY) {
      for (let line = TRAY - 1; line >= 0; line--) {
        const there = inLine(others, line);
        for (let col = FIRST; col <= LAST; col += WIDE) {
          if (there.every((t) => Math.abs(t.col - col) >= WIDE)) return { col, row: rowOf(line) };
        }
      }
      return null;
    }
    const sheet = onSheet(others);
    const lowest = sheet.length ? Math.min(...sheet.map((t) => lineAt(t.row))) : LINES - 1;
    const down = Array.from({ length: SHEET }, (_, i) => LINES - 1 - i);
    for (const line of [...down.filter((l) => l <= lowest), ...down.filter((l) => l > lowest)]) {
      const end = inLine(others, line).at(-1);
      const col = end ? end.col + WIDE : FIRST;
      if (col <= LAST) return { col, row: rowOf(line) };
    }
    return null;
  }
  function putDown({ table }, s, id, from, to) {
    const zone = `tiles-${s}`;
    const line = lineAt(to.row);
    const there = inLine(lying(table, s).filter((t) => t.id !== id), line);
    const move = (tile, cell) => table.move(tile, { zone, cell });
    if (there.length === FULL) {
      const nearest = there.reduce((a, b) => Math.abs(b.col - to.col) < Math.abs(a.col - to.col) ? b : a);
      move(id, { col: nearest.col, row: nearest.row });
      move(nearest.id, from);
      return;
    }
    const { at, others } = makeWay(there.map((t) => t.col), to.col);
    there.forEach((t, i) => t.col !== others[i] && move(t.id, { col: others[i], row: t.row }));
    move(id, { col: at, row: rowOf(line) });
  }
  function clear({ table, seats }) {
    for (const s of seats) for (const zone of ["tiles", "clue", "books", "choices", "guesses"]) for (const o of table.objects({ zone: `${zone}-${s}` })) table.remove(o.id);
  }
  function deal(ctx, used) {
    const { table, seats, random } = ctx;
    const words = random.shuffle(THINGS.filter((w) => !used.includes(w))).slice(0, FOUR.length);
    const decks = HAND.map(([from]) => random.shuffle(from.filter((w) => !words.includes(w))));
    const target = Object.fromEntries(seats.map((s) => [s, random.int(0, FOUR.length - 1)]));
    clear(ctx);
    seats.forEach((s, n) => {
      FOUR.forEach((i) => table.spawn("book", { zone: `books-${s}`, cell: { col: i, row: 0 } }, { owner: s, state: `${target[s] === i ? "mine" : "plain"}-${i}`, text: words[i] }));
      const hand = random.shuffle(HAND.flatMap(([, count], k) => decks[k].slice(n * count, (n + 1) * count)));
      hand.forEach((word, i) => {
        const cell = { col: FIRST + i % FULL * WIDE, row: rowOf(TRAY - 1 - Math.floor(i / FULL)) };
        table.spawn("tile", { zone: `tiles-${s}`, cell }, { owner: s, text: word });
      });
    });
    ctx.setActive(seats);
    return { words, target };
  }
  function read(ctx) {
    const { table, state, seats } = ctx;
    for (const s of seats) {
      state.clues[s] = table.objects({ zone: `tiles-${s}` }).flatMap((o) => "cell" in o.location && lineAt(o.location.cell.row) >= TRAY ? [{ word: o.text, ...o.location.cell }] : []);
    }
    const first = (state.round - 1) % seats.length;
    state.reading = [...seats.slice(first), ...seats.slice(0, first)];
    layOut(ctx);
  }
  function layOut(ctx) {
    const { table, state, seats } = ctx;
    const author = state.reading[0];
    clear(ctx);
    for (const s of seats) FOUR.forEach((i) => table.spawn("choice", { zone: `choices-${s}`, cell: choiceAt(i) }, { owner: s, state: `plain-${i}`, text: state.words[i] }));
    for (const s of seats) for (const { word, col, row: row2 } of state.clues[author]) table.spawn("read", { zone: `clue-${s}`, cell: { col, row: row2 } }, { text: word });
    state.phase = "guessing";
    state.guesses = {};
    state.outcome = null;
    ctx.setActive(seats.filter((s) => s !== author));
  }
  function show(ctx) {
    const { table, state, seats } = ctx;
    const author = state.reading[0];
    const target = state.target[author];
    const guessers = seats.filter((s) => s !== author);
    const right = guessers.filter((s) => state.guesses[s] === target);
    const add = (s, n) => state.score[s] = (state.score[s] ?? 0) + n;
    for (const s of right) add(s, 1);
    if (!together(seats)) add(author, right.length);
    for (const desk of seats) {
      for (const o of table.objects({ zone: `choices-${desk}` })) table.remove(o.id);
      FOUR.forEach((i) => {
        table.spawn("answer", { zone: `choices-${desk}`, cell: choiceAt(i) }, { owner: desk, state: `${i === target ? "right" : "wrong"}-${i}`, text: state.words[i] });
        guessers.filter((s) => state.guesses[s] === i).forEach((s, n) => {
          const { col, row: row2 } = choiceAt(i);
          table.spawn("guess", { zone: `guesses-${desk}`, cell: { col: col + BESIDE[n], row: row2 } }, { state: s });
        });
      });
    }
    const word = state.words[target];
    const who = right.length ? list2(right.map(name)) : "nobody";
    state.outcome = `It was ${word}: ${guessers.length > 1 ? `${right.length ? `${right.length} of ${guessers.length}` : "nobody"} got it` : right.length ? "right!" : "not this time"}`;
    ctx.log(`${name(author)}'s clue for ${word}: ${said(state.clues[author])}. Got it: ${who}.`);
    state.phase = "shown";
    ctx.setActive([]);
    ctx.timer("next", PAUSE);
  }
  function next(ctx) {
    const { state, seats } = ctx;
    state.reading.shift();
    if (state.reading.length) return layOut(ctx);
    if (state.round === roundsFor(seats)) return finish(ctx);
    state.used.push(...state.words);
    Object.assign(state, { round: state.round + 1, phase: "making", done: [], clues: {}, guesses: {}, outcome: null }, deal(ctx, state.used));
  }
  function finish(ctx) {
    const { state, seats } = ctx;
    if (together(seats)) {
      const right = total(state);
      const won = right >= NEEDED;
      return ctx.end({
        winners: won ? [...seats] : [],
        reason: `You got ${right} of ${2 * roundsFor(seats)} right${won ? "." : `: ${NEEDED} would have won.`}`
      });
    }
    const most = Math.max(...seats.map((s) => state.score[s]));
    const winners = seats.filter((s) => state.score[s] === most);
    ctx.end({
      winners,
      reason: `${list2(winners.map(name))} ${winners.length > 1 ? "win together" : "wins"} with ${points(most)}.`,
      points: { ...state.score }
    });
  }
  var guessed = (table, s, object) => FOUR.findIndex((i) => table.grid(`choices-${s}`).top(choiceAt(i))?.id === object);
  var canGuess = (state, s) => state.phase === "guessing" && s !== state.reading[0];
  function guess(ctx, { seat: seat2, object }) {
    const { table, state, seats } = ctx;
    const i = guessed(table, seat2, object);
    if (i < 0) return ctx.reject("Those are on someone else's desk.");
    if (!canGuess(state, seat2)) return ctx.reject("It's your own clue: the others guess.");
    ctx.perform();
    table.move(object, { zone: `choices-${seat2}`, cell: choiceAt(i) });
    state.guesses[seat2] = i;
    for (const n of FOUR) table.setState(table.grid(`choices-${seat2}`).top(choiceAt(n)).id, `${n === i ? "chosen" : "plain"}-${n}`);
    const waiting = seats.filter((s) => canGuess(state, s) && state.guesses[s] === void 0);
    return waiting.length ? ctx.setActive(waiting) : show(ctx);
  }
  var game_default = defineGame(manifest, {
    setup(ctx) {
      const { table, seats } = ctx;
      for (const s of seats) table.spawn("desk", { zone: `desk-${s}` });
      return {
        round: 1,
        phase: "making",
        used: [],
        done: [],
        clues: {},
        reading: [],
        guesses: {},
        score: Object.fromEntries(seats.map((s) => [s, 0])),
        outcome: null,
        ...deal(ctx, [])
      };
    },
    handle(intent, ctx) {
      const { state, seats } = ctx;
      switch (intent.kind) {
        case "timeout":
          return next(ctx);
        // The buttons are only there for whoever may press them: see `ui`.
        case "button": {
          const { seat: seat2 } = intent;
          state.done = intent.button === "done" ? [...state.done, seat2] : state.done.filter((s) => s !== seat2);
          const waiting = seats.filter((s) => !state.done.includes(s));
          return waiting.length ? ctx.setActive(waiting) : read(ctx);
        }
        case "move": {
          const { seat: seat2, object, from, to } = intent;
          if (state.phase !== "making") return guess(ctx, intent);
          const mine = `tiles-${seat2}`;
          if (zoneOf(from) !== mine || !("cell" in from)) return ctx.reject("Those are someone else's words.");
          if (state.done.includes(seat2)) return ctx.reject("You've finished your clue. Take it back to change it.");
          if (zoneOf(to) !== mine || !("cell" in to)) return ctx.reject("Put your words on the sheet, or back in the tray.");
          ctx.perform();
          return putDown(ctx, seat2, object, from.cell, to.cell);
        }
        default:
          return ctx.reject("The words stay as they are.");
      }
    },
    hints(seat2, object, { table, state }) {
      if (state.phase === "guessing") return guessed(table, seat2, object) >= 0 && canGuess(state, seat2) ? [table.object(object).location] : [];
      if (state.phase !== "making" || state.done.includes(seat2)) return [];
      const tiles = lying(table, seat2);
      const tile = tiles.find((t) => t.id === object);
      const cell = tile && clickedTo(tiles, tile);
      return cell ? [{ zone: `tiles-${seat2}`, cell }] : [];
    },
    status(seat2, { state, active, result }) {
      if (result) return result.reason;
      if (state.phase === "shown") return state.outcome;
      if (state.phase === "making") {
        if (seat2 !== null && active.includes(seat2)) return `Make a clue for ${state.words[state.target[seat2]]}`;
        return `Waiting for ${those(active)}`;
      }
      const author = state.reading[0];
      if (seat2 !== null && active.includes(seat2)) return `Which word is ${name(author)}'s clue for?`;
      const mine = seat2 === null ? void 0 : state.guesses[seat2];
      const what = seat2 === author ? "Your clue" : mine === void 0 ? `${name(author)}'s clue` : `You say ${state.words[mine]}`;
      return `${what} · waiting for ${those(active)}`;
    },
    ui(seat2, { table, state, seats, active, result }) {
      const panels = [];
      const author = state.phase === "making" ? null : state.reading[0];
      if (!result) {
        const body = seat2 === null ? forSpectators() : forPlayer(seat2);
        if (body.length) panels.push({ id: state.phase, place: "bottom", body });
      }
      function forPlayer(seat3) {
        if (state.phase !== "making") return [];
        if (state.done.includes(seat3)) return [button("change", "Change my clue")];
        const enough = onSheet(lying(table, seat3)).length >= FEWEST;
        return [button("done", enough ? "My clue is ready" : "Tap two words or more", { primary: true, disabled: !enough })];
      }
      function forSpectators() {
        if (author === null) return [];
        return [text(said(state.clues[author]), "strong"), text(state.outcome ?? `For ${state.words.slice(0, -1).join(", ")} or ${state.words.at(-1)}?`, "muted")];
      }
      const doing = (s) => {
        if (result) return "";
        if (state.phase === "making") return state.done.includes(s) ? "ready" : "writing";
        if (s === author) return "their clue";
        if (state.phase === "shown") return state.words[state.guesses[s]];
        return state.guesses[s] === void 0 ? "guessing" : "guessed";
      };
      panels.push({
        id: "score",
        title: `Round ${state.round} of ${roundsFor(seats)}`,
        place: "left",
        body: [
          ...together(seats) ? [text(`${total(state)} right so far. ${NEEDED} of ${2 * roundsFor(seats)} win.`, "strong")] : [],
          { kind: "table", rows: seats.map((s) => [player(s), name(s), doing(s), ...together(seats) ? [] : [state.score[s]]]) }
        ]
      });
      panels.push({
        id: "how",
        title: "How to play",
        place: "right",
        body: [
          text("One of the four books is yours, in secret: it has a ribbon. Hint at its word with two or more of your tiles."),
          text("Tap a tile to use it or put it back. Drag it to lay your clue out as you like, in lines: everyone will see it just so."),
          text("When all are ready, the clues are read one by one, and everyone else taps the one of the four they think each is for."),
          text(
            together(seats) ? `You're on the same side: get ${NEEDED} of ${2 * roundsFor(seats)} right to win.` : "A right guess is a point for whoever made it, and one for whose clue it is."
          ),
          text(manifest.about, "muted")
        ]
      });
      return panels;
    }
  });
  var internals = { lineAt, rowOf, roundsFor, FIRST, LAST, WIDE, TRAY, LINES };
  return __toCommonJS(game_exports);
})();
