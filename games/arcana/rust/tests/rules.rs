//! The rules, and the computer playing by them. How it picks a card is tested in
//! `../src/think.rs` too.
//!
//! Cards go by their ids in the manifest: a suit (W, C, S or P) and a rank, as in
//! `W_5`, `C_SKIP`, `S_REV` and `P_D2`; `WILD` is The Fool and `W4` is Death.

use std::sync::LazyLock;

use opentabletop_testing::{
    Action, Harness, Location, ObjectId, PanelPlace, Program, RoomConfig, Seed, SpawnOptions,
    Value, json, random, this_pack,
};

static PACK: LazyLock<Program> = LazyLock::new(|| this_pack!());

const TWO: &[&str] = &["p1", "p2"];
const THREE: &[&str] = &["p1", "p2", "p3"];
const FOUR: &[&str] = &["p1", "p2", "p3", "p4"];
const LEVELS: [&str; 3] = ["easy", "medium", "hard"];

fn game(seats: &[&str], options: Value, seed: u32) -> Harness {
    let config = RoomConfig {
        seats: Some(seats.iter().map(|&s| s.into()).collect()),
        seed: Seed::for_tests(seed),
        options: options.as_object().unwrap().clone(),
        ..RoomConfig::default()
    };
    Harness::new(&PACK, config)
}

/// Which cards are in each zone, from the bottom up.
type Cards<'a> = [(&'a str, &'a [&'a str])];

/// A game at p1's turn, with these cards and no others.
fn rigged(seats: &[&str], options: Value, cards: &Cards) -> Harness {
    let mut h = game(seats, options, 1);
    assert_eq!(h.state()["turn"], "p1");
    h.room.edit(|table, _| {
        for card in table.ids().collect::<Vec<_>>() {
            table.remove(card).unwrap();
        }
        for (zone, protos) in cards {
            for proto in *protos {
                let zone = Location::zone_of(*zone);
                table.spawn(proto, &zone, &SpawnOptions::default()).unwrap();
            }
        }
    });
    h
}

fn hand(seat: &str) -> String {
    format!("hand-{seat}")
}

/// How many cards `seat` holds.
fn held(h: &Harness, seat: &str) -> usize {
    h.objects(&hand(seat)).len()
}

/// A card in `seat`'s hand.
fn card(h: &Harness, seat: &str, proto: &str) -> ObjectId {
    let cards = h.objects(&hand(seat));
    let card = cards.iter().find(|c| c.proto.as_deref() == Some(proto));
    card.unwrap_or_else(|| panic!("{seat} doesn't have {proto}"))
        .id
}

fn play(h: &mut Harness, seat: &str, proto: &str) -> Result<(), String> {
    h.move_to(seat, card(h, seat, proto), Location::zone_of("discard"))
}

fn draw(h: &mut Harness, seat: &str) -> Result<(), String> {
    let top = h.top("stock").unwrap().id;
    h.move_to(seat, top, Location::zone_of(hand(seat)))
}

fn offered(h: &Harness, seat: &str, button: &str) -> bool {
    h.buttons(seat).iter().any(|b| b == button)
}

// ---------------------------------------------------------------- the rules

#[test]
fn everyone_is_dealt_7_of_the_108_cards_and_sees_no_one_elses() {
    for seats in [TWO, THREE, FOUR] {
        let h = game(seats, json!({}), 3);
        assert_eq!(h.room.table().objects(&Default::default()).len(), 108);
        assert_eq!(h.objects("stock").len(), 108 - seats.len() * 7 - 1);

        let discard = h.objects("discard");
        assert_eq!(discard.len(), 1);
        let starter = discard[0].proto.as_deref().unwrap();
        let rank = starter.split_once('_').unwrap().1;
        assert!(rank.parse::<u32>().is_ok(), "{starter} isn't a number card");

        for seat in seats {
            assert_eq!(held(&h, seat), 7);
            for viewer in seats {
                let mut seen = h.room.view(Some(viewer));
                seen.retain(|c| c.location.zone() == Some(&hand(seat)));
                assert_eq!(seen.len(), 7);
                let faces = seen.iter().filter(|c| c.proto.is_some()).count();
                assert_eq!(faces, if viewer == seat { 7 } else { 0 });
            }
        }
    }
}

#[test]
fn cards_match_by_suit_or_rank_and_the_special_ones_do_what_they_say() {
    let mut h = rigged(
        TWO,
        json!({}),
        &[
            ("discard", &["W_5"]),
            ("hand-p1", &["W_SKIP", "W_REV", "W_D2", "C_1"]),
            ("hand-p2", &["S_2"]),
            ("stock", &["P_3", "P_4"]),
        ],
    );
    assert!(play(&mut h, "p1", "C_1").is_err(), "it matches nothing");
    assert_eq!(play(&mut h, "p1", "W_SKIP"), Ok(()));
    assert_eq!(h.state()["turn"], "p1");
    // With two players, a reverse skips the other one too.
    assert_eq!(play(&mut h, "p1", "W_REV"), Ok(()));
    assert_eq!(h.state()["direction"], -1);
    assert_eq!(h.state()["turn"], "p1");
    assert_eq!(play(&mut h, "p1", "W_D2"), Ok(()));
    assert_eq!(held(&h, "p2"), 3);
    assert_eq!(h.state()["turn"], "p1");
    assert_eq!(h.state()["vulnerable"], "p1", "they forgot to call Arcana");

    // Clockwise, three players sit in the order p1, p3, p2.
    let mut h = rigged(
        THREE,
        json!({}),
        &[
            ("discard", &["C_4"]),
            ("hand-p1", &["C_REV", "S_1"]),
            ("hand-p2", &["S_2"]),
            ("hand-p3", &["S_3"]),
        ],
    );
    assert_eq!(play(&mut h, "p1", "C_REV"), Ok(()));
    assert_eq!(h.state()["direction"], -1);
    assert_eq!(h.state()["turn"], "p2");
}

#[test]
fn the_fool_and_death_have_their_player_name_a_suit() {
    let mut h = rigged(
        TWO,
        json!({}),
        &[
            ("discard", &["W_3"]),
            ("hand-p1", &["WILD", "P_1"]),
            ("hand-p2", &["W4", "C_2"]),
            ("stock", &["S_5", "S_5", "S_6", "S_6"]),
        ],
    );
    assert_eq!(play(&mut h, "p1", "WILD"), Ok(()));
    assert_eq!(h.state()["choosing"], true);
    assert!(offered(&h, "p1", "suit:C"));
    assert_eq!(h.press("p1", "suit:C"), Ok(()));
    assert_eq!(h.state()["suit"], "C");
    assert_eq!(h.state()["turn"], "p2");

    assert_eq!(play(&mut h, "p2", "W4"), Ok(()));
    assert_eq!(h.state()["choosingDraw"], 4);
    assert_eq!(h.press("p2", "suit:P"), Ok(()));
    assert_eq!(held(&h, "p1"), 5, "one and the four they drew");
    assert_eq!(h.state()["turn"], "p2", "p1 lost their turn");
    assert_eq!(h.state()["suit"], "P");
}

#[test]
fn a_card_just_drawn_can_be_played_or_kept_if_it_fits_and_ends_the_turn_if_not() {
    let mut h = rigged(
        TWO,
        json!({}),
        &[
            ("discard", &["W_5"]),
            ("hand-p1", &["C_1"]),
            ("hand-p2", &["S_2"]),
            ("stock", &["W_2", "C_9"]),
        ],
    );
    assert_eq!(draw(&mut h, "p1"), Ok(()));
    assert_eq!(h.state()["drawnCard"], Value::Null);
    assert_eq!(h.state()["turn"], "p2");

    assert_eq!(draw(&mut h, "p2"), Ok(()));
    let (drawn, other) = (card(&h, "p2", "W_2"), card(&h, "p2", "S_2"));
    assert_eq!(h.state()["drawnCard"], json!(drawn));
    assert_eq!(h.state()["turn"], "p2");
    assert!(play(&mut h, "p2", "S_2").is_err());
    assert_eq!(h.hints("p2", other), []);
    assert_eq!(h.hints("p2", drawn), [Location::zone_of("discard")]);
    assert_eq!(h.press("p2", "keep"), Ok(()));
    assert_eq!(h.state()["drawnCard"], Value::Null);
    assert_eq!(h.state()["turn"], "p1");
}

#[test]
fn someone_who_could_play_may_draw_instead_but_only_once() {
    let mut h = rigged(
        TWO,
        json!({}),
        &[
            ("discard", &["W_5"]),
            ("hand-p1", &["W4", "C_1", "S_2"]),
            ("hand-p2", &["W_1", "C_3"]),
            ("stock", &["S_9", "W_2", "C_9"]),
        ],
    );
    let next = |h: &Harness| h.top("stock").unwrap().id;
    assert_eq!(h.status("p1"), "Your turn: play a card or draw");
    assert_eq!(h.hints("p1", next(&h)), [Location::zone_of("hand-p1")]);
    assert_eq!(draw(&mut h, "p1"), Ok(()));
    assert_eq!(held(&h, "p1"), 4, "the wild is still there");
    assert_eq!(h.state()["turn"], "p2");

    // The card drawn fits: it's that one or none.
    assert_eq!(draw(&mut h, "p2"), Ok(()));
    assert_eq!(h.state()["turn"], "p2");
    assert!(play(&mut h, "p2", "W_1").is_err());
    assert_eq!(h.hints("p2", next(&h)), []);
    assert!(draw(&mut h, "p2").is_err());
    assert_eq!(play(&mut h, "p2", "W_2"), Ok(()));
    assert_eq!(h.state()["turn"], "p1");
}

#[test]
fn an_empty_stock_is_filled_again_as_soon_as_a_card_is_played() {
    let mut h = rigged(
        TWO,
        json!({}),
        &[
            ("discard", &["W_5"]),
            ("hand-p1", &["W_1", "C_2", "C_3"]),
            ("hand-p2", &["P_7", "S_8"]),
        ],
    );
    assert_eq!(h.status("p1"), "Your turn: play a card", "nothing to draw");
    assert_eq!(play(&mut h, "p1", "W_1"), Ok(()));
    let top = h.top("stock").unwrap();
    assert_eq!(h.hints("p2", top.id), [Location::zone_of("hand-p2")]);
    assert_eq!(draw(&mut h, "p2"), Ok(()));
}

/// Nearly every card has to be in someone's hand, so it hardly ever comes up.
#[test]
fn someone_with_nothing_to_play_or_draw_passes() {
    let mut h = rigged(
        TWO,
        json!({}),
        &[
            ("discard", &["W_5"]),
            ("hand-p1", &["C_1", "C_2"]),
            ("hand-p2", &["W_7", "S_8"]),
        ],
    );
    assert!(offered(&h, "p1", "pass"));
    assert!(!offered(&h, "p2", "pass"));
    assert_eq!(h.press("p1", "pass"), Ok(()));
    assert_eq!(h.room.log_for(None).last(), Some(&"Player 1 passes"));
    assert_eq!(h.state()["turn"], "p2");
    assert!(!offered(&h, "p2", "pass"), "they can play");
}

#[test]
fn penalties_add_up_when_stacking_is_on() {
    let mut h = rigged(
        THREE,
        json!({ "stacking": "on" }),
        &[
            ("discard", &["W_3"]),
            ("hand-p1", &["W_D2", "W_9"]),
            ("hand-p2", &["C_D2", "C_1"]),
            ("hand-p3", &["W4", "S_1"]),
            ("stock", &["P_2"; 8]),
        ],
    );
    assert_eq!(play(&mut h, "p1", "W_D2"), Ok(()));
    assert_eq!(h.state()["pendingDraw"], 2);
    assert_eq!(h.state()["turn"], "p3");
    assert!(play(&mut h, "p3", "S_1").is_err(), "it adds nothing");
    assert_eq!(play(&mut h, "p3", "W4"), Ok(()));
    assert_eq!(h.press("p3", "suit:C"), Ok(()));
    assert_eq!(h.state()["pendingDraw"], 6);
    assert_eq!(h.state()["turn"], "p2");
    assert!(play(&mut h, "p2", "C_D2").is_err(), "not on Death");
    assert_eq!(h.press("p2", "take-draw"), Ok(()));
    assert_eq!(h.state()["pendingDraw"], 0);
    assert_eq!(held(&h, "p2"), 8);
    assert_eq!(h.state()["turn"], "p1");
}

#[test]
fn someone_who_forgets_to_call_arcana_can_be_caught() {
    let mut h = rigged(
        TWO,
        json!({}),
        &[
            ("discard", &["W_1"]),
            ("hand-p1", &["W_2", "C_9"]),
            ("hand-p2", &["W_3", "S_8"]),
            ("stock", &["P_1", "P_2"]),
        ],
    );
    assert_eq!(play(&mut h, "p1", "W_2"), Ok(()));
    assert_eq!(h.state()["vulnerable"], "p1");
    assert!(offered(&h, "p2", "catch-arcana"));
    assert_eq!(h.press("p2", "catch-arcana"), Ok(()));
    assert_eq!(h.state()["vulnerable"], Value::Null);
    assert_eq!(held(&h, "p1"), 3, "one and the two they drew");

    // Called in time, there's nothing to catch.
    assert_eq!(h.press("p2", "call-arcana"), Ok(()));
    assert_eq!(play(&mut h, "p2", "W_3"), Ok(()));
    assert_eq!(h.state()["vulnerable"], Value::Null);
}

#[test]
fn arcana_can_be_called_at_two_cards_only_with_one_to_play() {
    let mut h = rigged(
        TWO,
        json!({}),
        &[
            ("discard", &["S_2"]),
            ("hand-p1", &["P_5", "C_7"]),
            ("hand-p2", &["S_5", "C_8"]),
            ("stock", &["W_9", "P_9"]),
        ],
    );
    assert!(!offered(&h, "p1", "call-arcana"));
    assert!(h.press("p1", "call-arcana").is_err());
    assert_eq!(draw(&mut h, "p1"), Ok(()));
    assert!(offered(&h, "p2", "call-arcana"));
    assert_eq!(h.press("p2", "call-arcana"), Ok(()));
    assert_eq!(h.state()["called"], "p2");
    // Drawing after all takes the call back.
    assert_eq!(draw(&mut h, "p2"), Ok(()));
    assert_eq!(h.state()["turn"], "p1");
    assert_eq!(h.state()["called"], Value::Null);
}

#[test]
fn the_panel_says_arcana_only_of_those_who_called_and_buttons_are_at_the_bottom() {
    let mut h = rigged(
        TWO,
        json!({}),
        &[
            ("discard", &["W_1"]),
            ("hand-p1", &["W_2", "C_9"]),
            ("hand-p2", &["W_3", "S_8"]),
        ],
    );
    let panels = |h: &Harness, place| {
        let mut panels = h.ui("p2");
        panels.retain(|p| p.place == place);
        json!(panels).to_string()
    };
    assert_eq!(play(&mut h, "p1", "W_2"), Ok(()));
    let left = panels(&h, PanelPlace::Left);
    assert!(!left.contains("Arcana!"), "p1 hasn't called: {left}");
    assert!(!left.contains("button"), "{left}");
    let bottom = panels(&h, PanelPlace::Bottom);
    assert!(bottom.contains("catch-arcana"), "{bottom}");

    // Late, but before anyone catches them.
    assert_eq!(h.press("p1", "call-arcana"), Ok(()));
    let left = panels(&h, PanelPlace::Left);
    assert!(left.contains("Player 1 (Arcana!)"), "{left}");

    assert_eq!(h.press("p2", "call-arcana"), Ok(()));
    assert_eq!(play(&mut h, "p2", "W_3"), Ok(()));
    let left = panels(&h, PanelPlace::Left);
    assert!(left.contains("Player 2 (Arcana!)"), "{left}");
}

#[test]
fn a_wild_as_the_last_card_wins_at_once_and_scores_what_the_others_hold() {
    let mut h = rigged(
        TWO,
        json!({}),
        &[
            ("discard", &["W_1"]),
            ("hand-p1", &["W4"]),
            ("hand-p2", &["C_5", "C_SKIP", "WILD"]),
        ],
    );
    assert_eq!(play(&mut h, "p1", "W4"), Ok(()));
    assert_eq!(h.state()["choosing"], false);
    assert_eq!(h.winners().unwrap(), ["p1"]);
    let points = h.room.result().unwrap().points.as_ref().unwrap();
    assert_eq!(points["p1"], 5.0 + 20.0 + 50.0);
}

// ---------------------------------------------------------------- the computer

/// A game at p1's turn, with these cards, some more to draw, and the computer at `level`.
fn against(level: &str, cards: &Cards) -> Harness {
    let stock = [
        "W_0", "C_1", "S_2", "P_3", "W_4", "C_5", "S_6", "P_7", "W_8",
    ];
    let cards = [cards, &[("stock", &stock)]].concat();
    rigged(TWO, json!({ "level": level }), &cards)
}

/// What the computer in `seat` does, in short: the card it plays, "draw", or a button.
fn does(h: &mut Harness, seat: &str) -> Option<String> {
    match h.bot(seat)? {
        Action::Button { button } => Some(button),
        Action::Move { object, to } if to == Location::zone_of("discard") => {
            h.room.table().object(object).unwrap().proto
        }
        Action::Move { to, .. } if to == Location::zone_of(hand(seat)) => Some("draw".into()),
        other => panic!("{other:?}"),
    }
}

#[test]
fn the_computer_plays_its_last_card_and_calls_arcana_before_its_second_to_last() {
    for level in LEVELS {
        let mut h = against(
            level,
            &[
                ("discard", &["W_5"]),
                ("hand-p1", &["W_7"]),
                ("hand-p2", &["C_1", "C_2"]),
            ],
        );
        assert_eq!(does(&mut h, "p1").as_deref(), Some("W_7"), "{level}");
    }
    let mut h = against(
        "hard",
        &[
            ("discard", &["W_5"]),
            ("hand-p1", &["W_7", "C_7"]),
            ("hand-p2", &["C_1", "C_2", "P_4"]),
        ],
    );
    assert_eq!(does(&mut h, "p1").as_deref(), Some("call-arcana"));
    assert_eq!(h.press("p1", "call-arcana"), Ok(()));
    assert_eq!(does(&mut h, "p1").as_deref(), Some("W_7"), "it calls once");
}

#[test]
fn the_computer_catches_someone_who_forgot_to_call_but_only_on_its_turn() {
    let forgot = |seat: &str| {
        let mut h = against(
            "hard",
            &[
                ("discard", &["W_5"]),
                ("hand-p1", &["W_7", "C_7", "S_1"]),
                ("hand-p2", &["C_1"]),
            ],
        );
        h.room.edit(|_, state| state["vulnerable"] = seat.into());
        h
    };
    let mut h = forgot("p2");
    assert_eq!(does(&mut h, "p2"), None);
    assert_eq!(does(&mut h, "p1").as_deref(), Some("catch-arcana"));
    let itself = does(&mut forgot("p1"), "p1");
    assert_ne!(itself.as_deref(), Some("catch-arcana"));
}

#[test]
fn the_computer_names_a_suit_it_holds_and_stops_a_player_who_is_nearly_out() {
    for level in ["medium", "hard"] {
        let mut h = against(
            level,
            &[
                ("discard", &["W_5", "WILD"]),
                ("hand-p1", &["P_7", "P_2", "P_9", "C_1"]),
                ("hand-p2", &["C_1", "C_2", "C_3"]),
            ],
        );
        h.room.edit(|_, state| state["choosing"] = true.into());
        assert_eq!(does(&mut h, "p1").as_deref(), Some("suit:P"), "{level}");

        let mut h = against(
            level,
            &[
                ("discard", &["W_5"]),
                ("hand-p1", &["W_7", "W_3", "W_D2", "C_1"]),
                ("hand-p2", &["C_4"]),
            ],
        );
        assert_eq!(does(&mut h, "p1").as_deref(), Some("W_D2"), "{level}");
    }
}

#[test]
fn the_computer_draws_or_takes_a_penalty_when_it_has_nothing_to_play() {
    for level in LEVELS {
        let hands = [
            ("hand-p1", &["C_7", "S_1", "P_3"][..]),
            ("hand-p2", &["C_1", "C_2"]),
        ];
        let mut h = against(level, &[&[("discard", &["W_5"][..])], &hands[..]].concat());
        assert_eq!(does(&mut h, "p1").as_deref(), Some("draw"), "{level}");

        let mut h = against(level, &[&[("discard", &["W_D2"][..])], &hands[..]].concat());
        h.room.edit(|_, state| state["pendingDraw"] = 2.into());
        assert_eq!(does(&mut h, "p1").as_deref(), Some("take-draw"), "{level}");
    }
}

#[test]
fn the_computer_cannot_tell_what_the_others_hold_or_what_is_next_in_the_stock() {
    let choice = |level, theirs: &[&str], next| {
        let mut h = against(
            level,
            &[
                ("discard", &["W_5"]),
                ("hand-p1", &["W_7", "C_5", "S_5", "WILD", "P_2"]),
                ("hand-p2", theirs),
            ],
        );
        h.room.edit(|table, _| {
            let stock = Location::zone_of("stock");
            table.spawn(next, &stock, &SpawnOptions::default()).unwrap();
        });
        h.bot("p1")
    };
    for level in ["medium", "hard"] {
        assert_eq!(
            choice(level, &["W_1", "W_2", "W4"], "W_1"),
            choice(level, &["C_1", "S_9", "P_REV"], "C_9"),
            "{level}"
        );
    }
}

/// Plays a whole game, with the computer in these seats and anything that's allowed
/// from the others. Who won.
fn whole_game(seed: u32, seats: &[&str], options: Value, computers: &[&str]) -> String {
    let mut h = game(seats, options, seed);
    let mut random = random(seed);
    for _ in 0..2000 {
        if let Some(winners) = h.winners() {
            return winners[0].clone();
        }
        let seat = h.room.active()[0].clone();
        let action = if computers.contains(&&seat[..]) {
            h.bot(&seat)
                .unwrap_or_else(|| panic!("{seat} has nothing to do: {}", h.state()))
        } else {
            let mut cards = h.objects(&hand(&seat));
            cards.extend(h.top("stock"));
            let moves = cards.iter().flat_map(|card| {
                let object = card.id;
                let places = h.hints(&seat, object).into_iter();
                places.map(move |to| Action::Move { object, to })
            });
            let moves: Vec<_> = moves.collect();
            let buttons = h.buttons(&seat);
            if !moves.is_empty() && (buttons.is_empty() || random.int(0, 1) == 1) {
                random.pick(&moves).clone()
            } else {
                let button = random.pick(&buttons).clone();
                Action::Button { button }
            }
        };
        assert_eq!(h.act(&seat, action.clone()), Ok(()), "{seat}: {action:?}");
    }
    panic!("it goes on for ever");
}

#[test]
fn the_computer_plays_to_the_end_against_itself_at_every_level_and_size_of_table() {
    for level in LEVELS {
        for stacking in ["off", "on"] {
            for seats in [TWO, THREE, FOUR] {
                for seed in [1, 2, 3] {
                    let options = json!({ "level": level, "stacking": stacking });
                    whole_game(seed, seats, options, seats);
                }
            }
        }
    }
}

#[test]
fn the_computer_nearly_always_beats_someone_who_plays_anything() {
    for level in ["medium", "hard"] {
        let won = (1..=20).filter(|&seed| {
            let computer = TWO[seed as usize % 2];
            whole_game(seed, TWO, json!({ "level": level }), &[computer]) == computer
        });
        let won = won.count();
        assert!(won >= 17, "{level} won {won} of 20");
    }
}
