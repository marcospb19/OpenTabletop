//! Arcana, the same game as `../../game.ts`, which has the rules. The deck is in
//! `cards.rs`, and the computer's thinking in `think.rs`.

mod cards;
mod think;

use opentabletop_sdk::{
    Action, BotCtx, Game, GameResult, HandleCtx, Intent, Location, Name, NoNames, Object, ObjectId,
    Panel, PanelPlace, Part, Rejection, SetupCtx, SpawnOptions, TableCell, Tone, UiNode, Value,
    ViewCtx, button, export_game, json, primary_button, row, text_in,
};
use serde::{Deserialize, Serialize};

use cards::{Card, Rank, Suit};
use think::{Level, Seen};

// ---------------------------------------------------------------- names

#[derive(Clone, Copy, Debug, PartialEq, Eq, Name)]
enum Seat {
    P1,
    P2,
    P3,
    P4,
}

impl Seat {
    fn name(self) -> &'static str {
        match self {
            Seat::P1 => "Player 1",
            Seat::P2 => "Player 2",
            Seat::P3 => "Player 3",
            Seat::P4 => "Player 4",
        }
    }

    /// Where it sits, in degrees.
    fn side(self) -> u32 {
        match self {
            Seat::P1 => 0,
            Seat::P2 => 180,
            Seat::P3 => 90,
            Seat::P4 => 270,
        }
    }
}

impl Part for Seat {
    fn describe(self) -> Value {
        let color = match self {
            Seat::P1 => "#c9382e",
            Seat::P2 => "#2b6cb8",
            Seat::P3 => "#28895a",
            Seat::P4 => "#d49b24",
        };
        json!({ "name": self.name(), "color": color, "side": self.side() })
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Name)]
enum Pile {
    Stock,
    Discard,
}

impl Part for Pile {
    fn describe(self) -> Value {
        match self {
            Pile::Stock => json!({ "at": [-5, 0], "faces": "down" }),
            Pile::Discard => json!({ "at": [5, 0], "faces": "up" }),
        }
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Name)]
enum Hand {
    #[name("hand-{0}")]
    Of(Seat),
}

impl Part for Hand {
    fn describe(self) -> Value {
        let Hand::Of(owner) = self;
        json!({ "owner": owner })
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Name)]
enum Stacking {
    Off,
    On,
}

#[derive(Deserialize)]
struct Options {
    stacking: Stacking,
    level: Level,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct State {
    turn: Seat,
    /// 1, or -1 once reversed.
    direction: i32,
    /// The suit named after playing a wild Major Arcana, until the next card is played.
    suit: Option<Suit>,
    /// True while the active player must name a suit for a wild card.
    choosing: bool,
    /// Penalty attached to the wild currently being resolved (4 for Death, 0 otherwise).
    choosing_draw: usize,
    /// Accumulated draw penalty when stacking is enabled.
    pending_draw: usize,
    /// A playable card just drawn this turn, which may be played or kept.
    drawn_card: Option<ObjectId>,
    /// Seat that called Arcana at 2 cards before playing down to 1.
    called: Option<Seat>,
    /// Seat sitting on 1 card who forgot to call Arcana (catchable for +2 until next action).
    vulnerable: Option<Seat>,
    /// Seats who called Arcana for the last card they hold (or held).
    announced: Vec<Seat>,
}

type SeenTable = opentabletop_sdk::SeenTable<Arcana>;
type Ctx = HandleCtx<Arcana>;

// ---------------------------------------------------------------- the table

/// Seated players ordered clockwise by table angle.
fn ring(seats: &[Seat]) -> Vec<Seat> {
    let mut order = seats.to_vec();
    order.sort_by_key(|s| s.side());
    order
}

fn step_seat(seats: &[Seat], from: Seat, direction: i32, steps: i32) -> Seat {
    let order = ring(seats);
    let at = order.iter().position(|&s| s == from).expect("it's seated") as i32;
    order[(at + direction * steps).rem_euclid(order.len() as i32) as usize]
}

/// The card on top of a pile, and what can be seen of it.
fn top_of(table: &SeenTable, pile: Pile) -> Option<Object<Arcana>> {
    table.pile(pile).pop()
}

fn cards_in(objects: Vec<Object<Arcana>>) -> Vec<Card> {
    objects.into_iter().filter_map(|c| c.proto).collect()
}

fn playable(table: &SeenTable, state: &State, card: Option<Card>) -> bool {
    let (Some(card), Some(top)) = (card, top_of(table, Pile::Discard).and_then(|c| c.proto)) else {
        return false;
    };
    card.fits(top, state.suit.or(top.suit()), state.pending_draw)
}

fn can_play(table: &SeenTable, state: &State, seat: Seat) -> bool {
    let hand = table.hand(Hand::Of(seat));
    hand.iter().any(|c| playable(table, state, c.proto))
}

/// Calling Arcana before playing down to one card: only with a card to play.
fn can_call_first(table: &SeenTable, state: &State, seat: Seat) -> bool {
    seat == state.turn
        && !state.choosing
        && state.called != Some(seat)
        && table.hand(Hand::Of(seat)).len() == 2
        && can_play(table, state, seat)
}

fn can_draw(table: &SeenTable) -> bool {
    !table.pile(Pile::Stock).is_empty() || table.pile(Pile::Discard).len() > 1
}

fn can_pass(table: &SeenTable, state: &State, seat: Seat) -> bool {
    !state.choosing
        && state.drawn_card.is_none()
        && state.pending_draw == 0
        && seat == state.turn
        && !can_play(table, state, seat)
        && !can_draw(table)
}

/// What `seat` knows on its turn.
fn seen_by(seat: Seat, ctx: &BotCtx<Arcana>) -> Seen {
    let (table, state) = (&ctx.table, &ctx.state);
    let hand = table.hand(Hand::Of(seat));
    let drawn = hand.iter().find(|c| Some(c.id) == state.drawn_card);
    let drawn = drawn.and_then(|c| c.proto);
    let others = (1..ctx.seats.len() as i32).map(|steps| {
        let other = step_seat(&ctx.seats, seat, state.direction, steps);
        table.hand(Hand::Of(other)).len()
    });
    let discard = cards_in(table.pile(Pile::Discard));
    let top = discard.last().and_then(|c| c.suit());
    Seen {
        hand: cards_in(hand),
        others: others.collect(),
        suit: state.suit.or(top).unwrap_or(Suit::Wands),
        discard,
        pending: state.pending_draw,
        stacking: ctx.options.stacking == Stacking::On,
        drawn,
    }
}

fn reshuffle_if_empty(ctx: &Ctx) {
    if !ctx.table.pile(Pile::Stock).is_empty() {
        return;
    }
    let mut old = ctx.table.pile(Pile::Discard);
    old.pop();
    if old.is_empty() {
        return;
    }
    for card in old {
        ctx.table.move_to(card.id, Location::pile(Pile::Stock));
    }
    ctx.table.shuffle(Pile::Stock);
    ctx.log("The discard pile is shuffled into a new stock");
}

fn say_drawn(ctx: &Ctx, seat: Seat, card: Card) {
    ctx.log_to(&[seat], format!("You drew {}", card.label()));
}

/// How many there were to draw, `count` at most.
fn draw_cards(ctx: &Ctx, seat: Seat, count: usize) -> usize {
    let mut drawn = 0;
    while drawn < count {
        reshuffle_if_empty(ctx);
        let Some(top) = top_of(&ctx.table, Pile::Stock) else {
            break;
        };
        let moved = ctx.table.move_to(top.id, Location::hand(Hand::Of(seat)));
        say_drawn(ctx, seat, face(&moved));
        drawn += 1;
    }
    reshuffle_if_empty(ctx);
    drawn
}

/// In `setup` and `handle` nothing is hidden.
fn face(card: &Object<Arcana>) -> Card {
    card.proto.expect("the rules see every card")
}

fn advance(ctx: &mut Ctx, steps: i32) {
    // A card just played may be what lets an empty stock be filled again.
    reshuffle_if_empty(ctx);
    ctx.state.turn = step_seat(&ctx.seats, ctx.state.turn, ctx.state.direction, steps);
    ctx.set_active(&[ctx.state.turn]);
}

/// The next player draws, and doesn't get to play.
fn penalize_next(ctx: &mut Ctx, count: usize) {
    let victim = step_seat(&ctx.seats, ctx.state.turn, ctx.state.direction, 1);
    let drawn = draw_cards(ctx, victim, count);
    let name = victim.name();
    ctx.log(format!("{name} draws {drawn} cards and loses their turn"));
    advance(ctx, 2);
}

fn finish_win(ctx: &Ctx, winner: Seat) {
    let others = ctx.seats.iter().filter(|&&s| s != winner);
    let held = others.flat_map(|&s| cards_in(ctx.table.hand(Hand::Of(s))));
    let points: u32 = held.map(Card::points).sum();
    ctx.set_active(&[]);
    ctx.end(GameResult {
        winners: vec![winner],
        reason: format!("{} played their last card ({points} pts).", winner.name()),
        points: vec![(winner, points.into())],
        next: None,
    });
}

// ---------------------------------------------------------------- what players do

fn press(button: &str, actor: Seat, ctx: &mut Ctx) -> Result<(), Rejection> {
    // Calling or catching Arcana can happen off-turn while someone sits vulnerable.
    match button {
        "call-arcana" => {
            if ctx.state.vulnerable == Some(actor) {
                ctx.state.vulnerable = None;
                ctx.state.announced.push(actor);
            } else if can_call_first(&ctx.table, &ctx.state, actor) {
                ctx.state.called = Some(actor);
            } else {
                return ctx.reject("You can call Arcana when playing down to your last card.");
            }
            ctx.log(format!("{} calls Arcana!", actor.name()));
            return Ok(());
        }
        "catch-arcana" => {
            let Some(victim) = ctx.state.vulnerable.filter(|&v| v != actor) else {
                return ctx.reject("Nobody forgot to call Arcana.");
            };
            ctx.state.vulnerable = None;
            let drawn = draw_cards(ctx, victim, 2);
            let (actor, victim) = (actor.name(), victim.name());
            ctx.log(format!("{actor} catches {victim} — draws {drawn} cards"));
            return Ok(());
        }
        _ => {}
    }

    let seat = ctx.state.turn;
    let name = seat.name();
    if actor != seat {
        return ctx.reject("It isn't your turn.");
    }
    if let Some(suit) = button.strip_prefix("suit:") {
        if !ctx.state.choosing {
            return ctx.reject("There is no suit to choose right now.");
        }
        let Some(suit) = Suit::from_id(suit) else {
            return ctx.reject("Unknown suit.");
        };
        ctx.state.suit = Some(suit);
        ctx.state.choosing = false;
        ctx.log(format!("{name} names {}", suit.label()));
        match std::mem::take(&mut ctx.state.choosing_draw) {
            0 => advance(ctx, 1),
            count => penalty(ctx, count),
        }
        return Ok(());
    }
    match button {
        "take-draw" => {
            if ctx.state.pending_draw == 0 {
                return ctx.reject("There is no draw penalty to take.");
            }
            ctx.state.vulnerable = None;
            let count = std::mem::take(&mut ctx.state.pending_draw);
            let drawn = draw_cards(ctx, seat, count);
            ctx.log(format!("{name} draws {drawn} cards"));
        }
        "keep" => {
            if ctx.state.drawn_card.take().is_none() {
                return ctx.reject("You haven't drawn a playable card.");
            }
            ctx.log(format!("{name} keeps the card"));
        }
        "pass" => {
            if !can_pass(&ctx.table, &ctx.state, seat) {
                return ctx.reject("You cannot pass right now.");
            }
            ctx.log(format!("{name} passes"));
        }
        _ => return ctx.reject("Unknown action."),
    }
    ctx.state.called = None;
    advance(ctx, 1);
    Ok(())
}

/// For the next player: to add to if that's allowed, or to draw at once.
fn penalty(ctx: &mut Ctx, count: usize) {
    match ctx.options.stacking {
        Stacking::On => {
            ctx.state.pending_draw += count;
            advance(ctx, 1);
        }
        Stacking::Off => penalize_next(ctx, count),
    }
}

fn play(card: Card, object: ObjectId, ctx: &mut Ctx) -> Result<(), Rejection> {
    let seat = ctx.state.turn;
    if ctx.state.drawn_card.is_some_and(|drawn| drawn != object) {
        return ctx.reject("Play the card you just drew, or keep it and pass.");
    }
    if !playable(&ctx.table, &ctx.state, Some(card)) {
        return ctx.reject(match ctx.state.pending_draw {
            0 => "Match the suit or rank, or play a wild Major Arcana.",
            _ => "Stack a matching draw card or take the penalty.",
        });
    }

    ctx.state.vulnerable = None;
    ctx.state.drawn_card = None;
    ctx.perform();
    ctx.log(format!("{} plays {}", seat.name(), card.label()));
    ctx.state.suit = None;

    let called = ctx.state.called.take() == Some(seat);
    match ctx.table.hand(Hand::Of(seat)).len() {
        0 => {
            finish_win(ctx, seat);
            return Ok(());
        }
        1 => {
            ctx.state.announced.retain(|&s| s != seat);
            match called {
                true => ctx.state.announced.push(seat),
                false => ctx.state.vulnerable = Some(seat),
            }
        }
        _ => {}
    }

    match card {
        Card::Wild | Card::Death => {
            ctx.state.choosing = true;
            ctx.state.choosing_draw = if card == Card::Death { 4 } else { 0 };
        }
        Card::Of(_, Rank::Skip) => {
            let skipped = step_seat(&ctx.seats, seat, ctx.state.direction, 1);
            ctx.log(format!("{} is skipped", skipped.name()));
            advance(ctx, 2);
        }
        Card::Of(_, Rank::Reverse) => {
            ctx.state.direction = -ctx.state.direction;
            if ctx.seats.len() == 2 {
                let skipped = step_seat(&ctx.seats, seat, ctx.state.direction, 1);
                let skipped = skipped.name();
                ctx.log(format!("The Wheel reverses — {skipped} is skipped"));
                advance(ctx, 2);
            } else {
                ctx.log("Direction reverses");
                advance(ctx, 1);
            }
        }
        Card::Of(_, Rank::DrawTwo) => penalty(ctx, 2),
        Card::Of(..) => advance(ctx, 1),
    }
    Ok(())
}

fn draw(card: Card, object: ObjectId, ctx: &mut Ctx) -> Result<(), Rejection> {
    let seat = ctx.state.turn;
    let name = seat.name();
    if ctx.state.drawn_card.is_some() {
        return ctx.reject("Play the card you just drew, or keep it and pass.");
    }
    ctx.state.vulnerable = None;
    ctx.state.called = None;

    let count = std::mem::take(&mut ctx.state.pending_draw);
    ctx.perform();
    if count > 0 {
        say_drawn(ctx, seat, card);
        reshuffle_if_empty(ctx);
        if count > 1 {
            draw_cards(ctx, seat, count - 1);
        }
        ctx.log(format!("{name} draws {count} cards"));
        advance(ctx, 1);
        return Ok(());
    }

    ctx.log(format!("{name} draws a card"));
    say_drawn(ctx, seat, card);
    reshuffle_if_empty(ctx);
    match playable(&ctx.table, &ctx.state, Some(card)) {
        true => ctx.state.drawn_card = Some(object),
        false => advance(ctx, 1),
    }
    Ok(())
}

// ---------------------------------------------------------------- the game

struct Arcana;

export_game!(Arcana);

impl Game for Arcana {
    type Seat = Seat;
    type Grid = NoNames;
    type Area = NoNames;
    type Pile = Pile;
    type Hand = Hand;
    type Proto = Card;
    type Look = NoNames;
    type Options = Options;
    type State = State;
    const COMPUTERS: bool = true;

    fn manifest() -> Value {
        json!({
            "id": "org.tabletop.arcana",
            "name": "Arcana",
            "about": "Tarot-themed shedding game, plays like Uno.",
            "version": "0.1.0",
            "sdk": 0,
            "minPlayers": 2,
            "options": {
                "stacking": { "label": "Draw stacking", "choices": Stacking::ALL, "default": Stacking::Off },
                "level": {
                    "label": "How well the computer plays",
                    "choices": Level::ALL,
                    "default": Level::Medium,
                },
            },
            "assets": {
                "faces": { "kind": "cardSheet", "path": "cards.webp", "cols": 9, "rows": 6, "count": 54, "back": "back" },
                "back": { "kind": "image", "path": "back.webp" },
                "cover": { "kind": "image", "path": "cover.webp" },
            },
        })
    }

    fn setup(ctx: &SetupCtx<Self>) -> State {
        let table = &ctx.table;
        let stock = Location::pile(Pile::Stock);
        let spawn = |card| table.spawn(card, stock, &SpawnOptions::default());
        for &suit in Suit::ALL {
            for &rank in Rank::ALL {
                spawn(Card::Of(suit, rank));
                if rank != Rank::Zero {
                    spawn(Card::Of(suit, rank));
                }
            }
        }
        for _ in 0..4 {
            spawn(Card::Wild);
            spawn(Card::Death);
        }
        table.shuffle(Pile::Stock);

        let deal = |to| {
            let top = top_of(table, Pile::Stock).expect("there are cards for everyone");
            table.move_to(top.id, to)
        };
        for _ in 0..7 {
            for &seat in &ctx.seats {
                deal(Location::hand(Hand::Of(seat)));
            }
        }

        // Turn up a starter; action and wild cards return into the stock at random.
        let mut starter = deal(Location::pile(Pile::Discard));
        while !face(&starter).is_number() {
            let size = table.pile(Pile::Stock).len();
            let index = Some(ctx.random.int(0, size as i64) as usize);
            let pile = Pile::Stock;
            table.move_to(starter.id, Location::Pile { pile, index });
            starter = deal(Location::pile(Pile::Discard));
        }

        let first = ring(&ctx.seats)[0];
        ctx.set_active(&[first]);
        State {
            turn: first,
            direction: 1,
            suit: None,
            choosing: false,
            choosing_draw: 0,
            pending_draw: 0,
            drawn_card: None,
            called: None,
            vulnerable: None,
            announced: vec![],
        }
    }

    fn handle(intent: &Intent<Self>, ctx: &mut Ctx) -> Result<(), Rejection> {
        let (actor, object, from, to) = match intent {
            Intent::Settled { .. } | Intent::Timeout { .. } => return Ok(()),
            Intent::Button { seat, button } => return press(button, *seat, ctx),
            Intent::Move {
                seat,
                object,
                from,
                to,
            } => (*seat, *object, from, to),
            // There's nothing in the manifest to do these with.
            Intent::Shift { seat, .. }
            | Intent::Flip { seat, .. }
            | Intent::Roll { seat, .. }
            | Intent::Write { seat, .. } => {
                return ctx.reject(match *seat == ctx.state.turn {
                    true => "Play a card or draw from the stock.",
                    false => "It isn't your turn.",
                });
            }
        };
        let seat = ctx.state.turn;
        if actor != seat {
            return ctx.reject("It isn't your turn.");
        }
        if ctx.state.choosing {
            return ctx.reject("Choose a suit first.");
        }
        let Some(card) = ctx.table.object(object) else {
            return ctx.reject("No such card.");
        };
        let card = face(&card);
        let hand = Some(Hand::Of(seat));
        if from.in_hand() == hand && to.in_pile() == Some(Pile::Discard) {
            play(card, object, ctx)
        } else if from.in_pile() == Some(Pile::Stock) && to.in_hand() == hand {
            draw(card, object, ctx)
        } else {
            ctx.reject("Play a card onto the discard pile, or draw from the stock.")
        }
    }

    fn hints(seat: Seat, object: ObjectId, ctx: &ViewCtx<Self>) -> Vec<Location<Self>> {
        let (table, state) = (&ctx.table, &ctx.state);
        if seat != state.turn || state.choosing {
            return vec![];
        }
        let Some(card) = table.object(object) else {
            return vec![];
        };
        let hand = Hand::Of(seat);
        let (may, to) = if let Some(drawn) = state.drawn_card {
            (drawn == card.id, Location::pile(Pile::Discard))
        } else if card.location.in_pile() == Some(Pile::Stock) {
            let top = top_of(table, Pile::Stock);
            (top.is_some_and(|t| t.id == card.id), Location::hand(hand))
        } else {
            let may = card.location.in_hand() == Some(hand) && playable(table, state, card.proto);
            (may, Location::pile(Pile::Discard))
        };
        may.then_some(to).into_iter().collect()
    }

    fn bot(seat: Seat, ctx: &BotCtx<Self>) -> Option<Action<Self>> {
        let (table, state, random) = (&ctx.table, &ctx.state, &ctx.random);
        let level = ctx.options.level;
        let press = |button: &str| {
            let button = button.into();
            Some(Action::Button { button })
        };
        // Its last chance to: playing or drawing lets them off.
        if state.vulnerable.is_some_and(|v| v != seat) && random.int(1, 100) <= level.catches() {
            return press("catch-arcana");
        }
        let seen = seen_by(seat, ctx);
        if state.choosing {
            let suit = think::choose_suit(&seen, level, random);
            return press(&format!("suit:{}", suit.id()));
        }

        // Having called Arcana, it plays.
        let may_draw = state.called != Some(seat)
            && (state.drawn_card.is_some() || state.pending_draw > 0 || can_draw(table));
        let Some(chosen) = think::choose_card(&seen, level, may_draw, random) else {
            if state.drawn_card.is_some() {
                return press("keep");
            }
            if state.pending_draw > 0 {
                return press("take-draw");
            }
            return match top_of(table, Pile::Stock) {
                Some(top) => Some(Action::Move {
                    object: top.id,
                    to: Location::hand(Hand::Of(seat)),
                }),
                None => press("pass"),
            };
        };
        if can_call_first(table, state, seat) && random.int(1, 100) <= level.calls() {
            return press("call-arcana");
        }
        let object = state.drawn_card.or_else(|| {
            let hand = table.hand(Hand::Of(seat));
            hand.iter().find(|c| c.proto == Some(chosen)).map(|c| c.id)
        })?;
        Some(Action::Move {
            object,
            to: Location::pile(Pile::Discard),
        })
    }

    fn status(seat: Option<Seat>, ctx: &ViewCtx<Self>) -> String {
        let (table, state) = (&ctx.table, &ctx.state);
        if let Some(result) = &ctx.result {
            return result.reason.clone();
        }
        let suit = state.suit.map(|s| format!(" · {}", s.name()));
        let suit = suit.unwrap_or_default();
        let turn = state.turn;
        if seat != Some(turn) {
            return format!("{} to play{suit}", turn.name());
        }
        if state.choosing {
            return match state.choosing_draw {
                0 => "Choose a suit".into(),
                _ => "Choose a suit for Death (+4)".into(),
            };
        }
        if state.drawn_card.is_some() {
            return "Play the drawn card, or keep it and pass".into();
        }
        let can_play = can_play(table, state, turn);
        match state.pending_draw {
            0 => {}
            count if can_play => return format!("Stack a draw card or draw {count}"),
            count => return format!("Draw {count} cards"),
        }
        match (can_play, can_draw(table)) {
            (true, true) => format!("Your turn: play a card or draw{suit}"),
            (true, false) => format!("Your turn: play a card{suit}"),
            (false, true) => format!("Draw a card from the stock{suit}"),
            (false, false) => "Pass".into(),
        }
    }

    fn ui(seat: Option<Seat>, ctx: &ViewCtx<Self>) -> Vec<Panel> {
        let (table, state) = (&ctx.table, &ctx.state);
        let playing = ctx.result.is_none();
        let line = |label: String, value: TableCell| vec![TableCell::Text(label), value];
        let words = |text: &str| TableCell::Text(text.into());
        let number = |n: usize| TableCell::Number(n as f64);

        let top = top_of(table, Pile::Discard).and_then(|c| c.proto);
        let suit = state.suit.or(top.and_then(Card::suit));
        let direction = match state.direction {
            1 => "Clockwise",
            _ => "Counter-clockwise",
        };
        let mut info = vec![
            line("Suit".into(), words(suit.map_or("—", Suit::label))),
            line("Direction".into(), words(direction)),
            line("Stock".into(), number(table.pile(Pile::Stock).len())),
        ];
        if state.pending_draw > 0 {
            let penalty = format!("+{}", state.pending_draw);
            info.push(line("Penalty".into(), words(&penalty)));
        }
        let hands = ring(&ctx.seats).into_iter().map(|s| {
            let count = table.hand(Hand::Of(s)).len();
            let mark = match playing {
                true if count == 1 && state.announced.contains(&s) => " (Arcana!)",
                true if s == state.turn => " *",
                _ => "",
            };
            line(format!("{}{mark}", s.name()), number(count))
        });
        let rows = |rows| UiNode::Table { head: vec![], rows };
        let mut panels = vec![Panel {
            id: "arcana".into(),
            title: Some("Arcana".into()),
            place: PanelPlace::Left,
            pinned: false,
            body: vec![
                rows(info),
                text_in(Tone::Muted, "Hands"),
                rows(hands.collect()),
            ],
        }];

        let Some(seat) = seat.filter(|s| playing && ctx.seats.contains(s)) else {
            return panels;
        };
        let mut actions = Vec::new();
        if state.vulnerable == Some(seat) || can_call_first(table, state, seat) {
            actions.push(primary_button("call-arcana", "Call Arcana!"));
        }
        if let Some(victim) = state.vulnerable.filter(|&v| v != seat) {
            let label = format!("Catch {} (+2)", victim.name());
            actions.push(primary_button("catch-arcana", label));
        }
        if seat == state.turn {
            if state.pending_draw > 0 {
                let label = format!("Draw {}", state.pending_draw);
                actions.push(button("take-draw", label));
            }
            if state.drawn_card.is_some() {
                actions.push(button("keep", "Keep & pass"));
            }
            if can_pass(table, state, seat) {
                actions.push(primary_button("pass", "Pass"));
            }
        }
        // At the bottom, where they're in sight on a phone too.
        if !actions.is_empty() {
            panels.push(Panel {
                id: "actions".into(),
                title: None,
                place: PanelPlace::Bottom,
                pinned: false,
                body: vec![row(actions)],
            });
        }
        if seat == state.turn && state.choosing {
            let suits = Suit::ALL.iter();
            let suits = suits.map(|s| primary_button(format!("suit:{}", s.id()), s.label()));
            panels.push(Panel {
                id: "choose-suit".into(),
                title: Some("Choose the next suit".into()),
                place: PanelPlace::Modal,
                pinned: false,
                body: suits.collect(),
            });
        }
        panels
    }
}
