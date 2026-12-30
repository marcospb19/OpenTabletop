//! The rules, and the computer playing by them. Its thinking alone is tested in
//! `../src/think.rs`.

use std::sync::LazyLock;

use opentabletop_testing::{
    Action, Cell, Filter, Harness, Location, ObjectId, ObjectView, Program, Rng, RoomConfig, Seed,
    SpawnOptions, json, random, this_pack,
};

static PACK: LazyLock<Program> = LazyLock::new(|| this_pack!());

const LEVELS: [&str; 3] = ["easy", "medium", "hard"];

fn game() -> Harness {
    Harness::new(&PACK, RoomConfig::default())
}

// ---------------------------------------------------------------- the board

/// A square by its name: "c3".
fn at(name: &str) -> Cell {
    let name = name.as_bytes();
    Cell::new((name[0] - b'a').into(), (name[1] - b'1').into())
}

fn on(name: &str) -> Location {
    let Cell { col, row } = at(name);
    Location::cell("board", col, row)
}

fn top(h: &Harness, name: &str) -> Option<ObjectView> {
    h.room.table().grid_top("board", at(name)).unwrap()
}

fn piece(h: &Harness, name: &str) -> ObjectId {
    let piece = top(h, name).unwrap_or_else(|| panic!("nothing is on {name}"));
    piece.id
}

fn on_board(h: &Harness) -> Vec<ObjectView> {
    h.room.table().objects(&Filter::zone("board"))
}

/// A game with only these pieces on the board, and black to move. A piece is
/// "black man" or "red king", say, and its square.
fn position(pieces: &[(&str, &str)]) -> Harness {
    let mut h = game();
    let all = on_board(&h);
    h.room.edit(|table, _| {
        for piece in all {
            table.remove(piece.id).unwrap();
        }
        for (piece, square) in pieces {
            let (seat, state) = piece.split_once(' ').unwrap();
            let options = SpawnOptions {
                owner: Some(seat.into()),
                state: Some(state.into()),
                ..Default::default()
            };
            let proto = format!("{seat}-piece");
            table.spawn(&proto, &on(square), &options).unwrap();
        }
    });
    h
}

// ---------------------------------------------------------------- playing

fn turn(h: &Harness) -> String {
    h.state()["turn"].as_str().unwrap().into()
}

fn go(h: &mut Harness, seat: &str, from: &str, to: &str) -> Result<(), String> {
    h.move_to(seat, piece(h, from), on(to))
}

fn reason(h: &Harness) -> &str {
    &h.room.result().expect("the game is over").reason
}

fn set_history(h: &mut Harness, names: Vec<String>) {
    h.room.edit(|_, state| state["history"] = json!(names));
}

fn history(h: &Harness) -> usize {
    h.state()["history"].as_array().unwrap().len()
}

#[test]
fn opening_moves() {
    let mut h = game();
    assert_eq!(on_board(&h).len(), 24);
    let refused = go(&mut h, "red", "b6", "a5");
    assert_eq!(refused.unwrap_err(), "It isn't your turn.");
    // Straight on is a light square, which the engine refuses.
    assert!(go(&mut h, "black", "c3", "c4").is_err());
    assert_eq!(go(&mut h, "black", "c3", "d4"), Ok(()));
    assert_eq!(turn(&h), "red");
    assert!(go(&mut h, "red", "b6", "b5").is_err());
    let backwards = go(&mut h, "red", "b6", "c7");
    assert_eq!(
        backwards.unwrap_err(),
        "Pieces move one square diagonally forward; kings move both ways."
    );
    assert_eq!(h.room.log_for(None), ["Black c3–d4"]);
    assert_eq!(h.status("red"), "Your move");
    assert_eq!(h.status("black"), "Red to move");
}

#[test]
fn the_board_itself_cant_be_picked_up() {
    let mut h = game();
    let board = h.room.table().objects(&Filter::proto("board"))[0].id;
    let refused = h.move_to("black", board, Location::free([5.0, 0.0, 5.0]));
    assert!(refused.unwrap_err().contains("can't be picked up"));
}

#[test]
fn captures_are_compulsory() {
    let mut h = position(&[
        ("black man", "c3"),
        ("black man", "g3"),
        ("red man", "d4"),
        ("red man", "h8"),
    ]);
    let quiet = go(&mut h, "black", "g3", "h4");
    assert_eq!(
        quiet.unwrap_err(),
        "A capture is available, so you must take it."
    );
    assert_eq!(h.hints("black", piece(&h, "c3")), [on("e5")]);
    assert_eq!(h.hints("black", piece(&h, "g3")), []);
    assert_eq!(go(&mut h, "black", "c3", "e5"), Ok(()));
    assert_eq!(h.objects("taken-by-black").len(), 1);
}

#[test]
fn a_multi_jump_keeps_the_turn_until_it_ends() {
    let mut h = position(&[
        ("black man", "a1"),
        ("black man", "h2"),
        ("red man", "b2"),
        ("red man", "d4"),
        ("red man", "h8"),
    ]);
    go(&mut h, "black", "a1", "c3").unwrap();
    assert_eq!(turn(&h), "black");
    assert_eq!(h.status("black"), "Keep jumping");
    let another = go(&mut h, "black", "h2", "g3");
    assert_eq!(
        another.unwrap_err(),
        "You must keep jumping with the same piece."
    );
    go(&mut h, "black", "c3", "e5").unwrap();
    assert_eq!(turn(&h), "red");
    assert!(h.state()["jumping"].is_null());
}

#[test]
fn being_crowned_ends_the_turn_even_with_a_jump_available() {
    // As a king on d8, the piece could jump e7 next; crowning stops it.
    let mut h = position(&[
        ("black man", "b6"),
        ("red man", "c7"),
        ("red man", "e7"),
        ("red man", "a7"),
    ]);
    go(&mut h, "black", "b6", "d8").unwrap();
    assert_eq!(top(&h, "d8").unwrap().state.as_deref(), Some("king"));
    assert_eq!(turn(&h), "red");
    assert_eq!(h.room.log_for(None), ["Black b6×d8 (crowned)"]);
}

#[test]
fn a_player_with_no_legal_move_loses() {
    // Black on a1 is boxed in by b2 and c3.
    let mut h = position(&[
        ("black man", "a1"),
        ("red man", "b2"),
        ("red man", "c3"),
        ("red man", "h8"),
    ]);
    h.room.edit(|_, state| state["turn"] = json!("red"));
    go(&mut h, "red", "h8", "g7").unwrap();
    assert_eq!(h.winners().unwrap(), ["red"]);
    assert_eq!(reason(&h), "Black has no legal move.");
    assert_eq!(h.status("black"), "Red wins");
    assert!(go(&mut h, "red", "g7", "f6").is_err(), "it's over");
}

// ---------------------------------------------------------------- draws

/// Two kings each going to and fro in a corner of their own.
fn to_and_fro(h: &mut Harness, moves: usize) {
    for i in 0..moves {
        let seat = turn(h);
        let (corner, beside) = match &seat[..] {
            "black" => ("a1", "b2"),
            _ => ("h8", "g7"),
        };
        let (from, to) = match i / 2 % 2 {
            0 => (corner, beside),
            _ => (beside, corner),
        };
        go(h, &seat, from, to).unwrap();
    }
}

#[test]
fn the_same_position_for_the_third_time_is_a_draw() {
    let mut h = position(&[("black king", "a1"), ("red king", "h8")]);
    // The first time it's counted is after black's first move.
    to_and_fro(&mut h, 8);
    assert_eq!(h.winners(), None);
    go(&mut h, "black", "a1", "b2").unwrap();
    assert_eq!(h.winners().unwrap(), [""; 0]);
    assert_eq!(reason(&h), "The same position, three times.");
    assert_eq!(h.status("black"), "Draw");
}

#[test]
fn forty_moves_each_without_a_capture_or_a_man_moved_are_a_draw() {
    let mut h = position(&[
        ("black king", "a1"),
        ("red king", "h8"),
        ("black man", "h2"),
    ]);
    set_history(&mut h, (0..79).map(|i| i.to_string()).collect());
    go(&mut h, "black", "a1", "b2").unwrap();
    assert_eq!(history(&h), 80);
    assert_eq!(h.winners(), None);
    go(&mut h, "red", "h8", "g7").unwrap();
    assert_eq!(h.winners().unwrap(), [""; 0]);
    assert_eq!(
        reason(&h),
        "40 moves each without a capture or a man moved."
    );
}

#[test]
fn a_mans_move_or_a_capture_starts_the_count_again() {
    let mut h = position(&[
        ("black king", "a1"),
        ("red king", "h8"),
        ("black man", "h2"),
        ("red man", "c3"),
    ]);
    let before = || ["a", "b", "c"].map(Into::into).to_vec();
    set_history(&mut h, before());
    go(&mut h, "black", "h2", "g3").unwrap();
    assert_eq!(history(&h), 1);
    go(&mut h, "red", "c3", "b2").unwrap();
    set_history(&mut h, before());
    go(&mut h, "black", "a1", "c3").unwrap();
    assert_eq!(history(&h), 1);
}

// ---------------------------------------------------------------- the computer

/// Any move that's allowed.
fn any_move(h: &Harness, seat: &str, random: &mut Rng) -> Action {
    let mut all = vec![];
    for ObjectView { id: object, .. } in on_board(h) {
        let places = h.hints(seat, object).into_iter();
        all.extend(places.map(|to| Action::Move { object, to }));
    }
    random.pick(&all).clone()
}

/// Plays a whole game: black and red are each the computer at a level, or make any
/// move at all (`None`). Who won, if anyone.
fn whole_game(seed: u32, black: Option<&str>, red: Option<&str>) -> Option<String> {
    let mut random = random(seed);
    // The level is the table's, so each player's computer has a table of its own to
    // think at. The same moves are made on both.
    let mut tables = [black, red].map(|level| {
        let options = json!({ "level": level.unwrap_or("easy") });
        let config = RoomConfig {
            seed: Seed::for_tests(seed),
            options: options.as_object().unwrap().clone(),
            ..RoomConfig::default()
        };
        Harness::new(&PACK, config)
    });
    while tables[0].winners().is_none() {
        let seat = turn(&tables[0]);
        let (level, h) = match &seat[..] {
            "black" => (black, &mut tables[0]),
            _ => (red, &mut tables[1]),
        };
        let action = match level {
            Some(_) => h.bot(&seat).unwrap(),
            None => any_move(h, &seat, &mut random),
        };
        for h in &mut tables {
            assert_eq!(h.act(&seat, action.clone()), Ok(()));
        }
    }
    tables[0].winners().unwrap().first().cloned()
}

#[test]
fn every_level_beats_someone_who_makes_any_move_at_all_on_either_side() {
    for level in LEVELS {
        let mut won = 0;
        for seed in 1..=3 {
            if whole_game(seed, Some(level), None).as_deref() == Some("black") {
                won += 1;
            }
            if whole_game(seed, None, Some(level)).as_deref() == Some("red") {
                won += 1;
            }
        }
        let least = if level == "easy" { 4 } else { 6 };
        assert!(won >= least, "{level} won {won} of 6");
    }
}

#[test]
fn each_level_mostly_beats_the_one_below_it_and_seldom_loses() {
    for (better, worse) in [("medium", "easy"), ("hard", "medium")] {
        let (mut won, mut lost) = (0, 0);
        for seed in 1..=5 {
            for (seat, black, red) in [("black", better, worse), ("red", worse, better)] {
                match whole_game(seed, Some(black), Some(red)) {
                    Some(winner) if winner == seat => won += 1,
                    Some(_) => lost += 1,
                    // Good play often ends in a draw.
                    None => {}
                }
            }
        }
        assert!(
            won - lost >= 4 && lost <= 1,
            "{better} won {won} and lost {lost} of 10 against {worse}"
        );
    }
}

#[test]
fn the_computer_has_nothing_to_do_once_the_game_is_over() {
    let mut h = position(&[("black king", "a1"), ("red king", "h8")]);
    to_and_fro(&mut h, 9);
    assert!(h.winners().is_some());
    assert_eq!(h.bot("red"), None);
}
