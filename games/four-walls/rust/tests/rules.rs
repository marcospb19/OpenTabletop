//! The rules, and the computer playing by them. Its thinking alone is tested in
//! `../src/think.rs`, and where walls go in `../src/board.rs`.
//!
//! Squares go by their names on the board: columns from A, rows from 1 at the top.

use std::collections::BTreeSet;
use std::sync::LazyLock;

use opentabletop_testing::{
    Action, Cell, Filter, Harness, Location, ObjectId, ObjectView, PanelPlace, Program, RoomConfig,
    Seed, SpawnOptions, Value, json, random, this_pack,
};

static PACK: LazyLock<Program> = LazyLock::new(|| this_pack!());

const TWO: &[&str] = &["red", "blue"];
const THREE: &[&str] = &["red", "blue", "yellow"];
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

// ---------------------------------------------------------------- the board

fn at(name: &str) -> Cell {
    let name = name.as_bytes();
    Cell::new((name[0] - b'A').into(), (b'7' - name[1]).into())
}

fn name_of(cell: Cell) -> String {
    format!("{}{}", (b'A' + cell.col as u8) as char, 7 - cell.row)
}

fn square_of(object: &ObjectView) -> String {
    match object.location {
        Location::Cell { cell, .. } => name_of(cell),
        _ => panic!("it isn't on the board"),
    }
}

fn on(name: &str) -> Location {
    let Cell { col, row } = at(name);
    Location::cell("board", col, row)
}

/// Where the wall between two squares goes.
fn between(a: &str, b: &str) -> Location {
    let (a, b) = (at(a), at(b));
    match a.col == b.col {
        true => Location::cell("walls-across", a.col, a.row.min(b.row)),
        false => Location::cell("walls-along", 6 - a.row, a.col.min(b.col)),
    }
}

/// The squares beside one.
fn beside(name: &str) -> Vec<String> {
    let steps = [(1, 0), (-1, 0), (0, 1), (0, -1)];
    let next = steps.map(|(col, row)| at(name).shifted(Cell::new(col, row)));
    let on_board = |c: &Cell| (0..7).contains(&c.col) && (0..7).contains(&c.row);
    next.into_iter().filter(on_board).map(name_of).collect()
}

/// Walls between these squares: "A1B1 A2B2".
fn walls(pairs: &str) -> Vec<(String, String)> {
    let pairs = pairs.split_whitespace();
    pairs.map(|p| (p[..2].into(), p[2..].into())).collect()
}

/// Walls all round a square, but not toward `open`.
fn around(name: &str, open: &[&str]) -> Vec<(String, String)> {
    let mut next = beside(name);
    next.retain(|n| !open.contains(&n.as_str()));
    next.into_iter().map(|n| (name.into(), n)).collect()
}

// ---------------------------------------------------------------- playing

fn turn(h: &Harness) -> String {
    h.state()["turn"].as_str().unwrap().into()
}

fn phase(h: &Harness) -> &str {
    h.state()["phase"].as_str().unwrap()
}

/// The seats in the order they play in.
fn order(h: &Harness) -> Vec<String> {
    let seats = h.state()["order"].as_array().unwrap().iter();
    seats.map(|s| s.as_str().unwrap().into()).collect()
}

fn tray(seat: &str) -> String {
    format!("{seat}-tray")
}

/// What's first in a seat's tray: a piece to place, or a wall.
fn in_hand(h: &Harness, seat: &str) -> ObjectId {
    h.objects(&tray(seat))[0].id
}

fn piece(h: &Harness, name: &str) -> ObjectView {
    let piece = h.room.table().grid_top("board", at(name)).unwrap();
    piece.unwrap_or_else(|| panic!("nothing is on {name}"))
}

/// Where the piece on a square can go.
fn goes(h: &Harness, name: &str) -> Vec<String> {
    let piece = piece(h, name);
    let mut squares: Vec<_> = h
        .hints(&piece.owner.unwrap(), piece.id)
        .into_iter()
        .map(|to| match to {
            Location::Cell { cell, .. } => name_of(cell),
            _ => panic!("it's to a square"),
        })
        .collect();
    squares.sort();
    squares
}

/// Whoever's turn it is places a piece.
fn place(h: &mut Harness, to: &str) -> Result<(), String> {
    let seat = turn(h);
    h.move_to(&seat, in_hand(h, &seat), on(to))
}

fn go(h: &mut Harness, from: &str, to: &str) -> Result<(), String> {
    h.move_to(&turn(h), piece(h, from).id, on(to))
}

fn build(h: &mut Harness, a: &str, b: &str) -> Result<(), String> {
    let seat = turn(h);
    h.move_to(&seat, in_hand(h, &seat), between(a, b))
}

/// A whole turn: a move, and a wall toward `side`.
fn play(h: &mut Harness, from: &str, to: &str, side: &str) {
    go(h, from, to).unwrap();
    build(h, to, side).unwrap();
}

/// Places whatever is left to place on the first empty squares.
fn place_all(h: &mut Harness) {
    while phase(h) == "place" {
        let seat = turn(h);
        let piece = in_hand(h, &seat);
        let to = h.hints(&seat, piece)[0].clone();
        h.move_to(&seat, piece, to).unwrap();
    }
}

fn all_walls(h: &Harness) -> Vec<ObjectView> {
    let table = h.room.table();
    let mut walls = table.objects(&Filter::zone("walls-across"));
    walls.extend(table.objects(&Filter::zone("walls-along")));
    walls
}

fn has_wall(h: &Harness, a: &str, b: &str) -> bool {
    all_walls(h).iter().any(|w| w.location == between(a, b))
}

/// A game with only these pieces and walls on the board, and the first of its seats
/// to move. A piece is "red-square", say, and its square.
fn position(
    seats: &[&str],
    options: Value,
    pieces: &[(&str, &str)],
    built: &[(String, String)],
) -> Harness {
    let mut h = game(seats, options, 1);
    place_all(&mut h);
    h.room.edit(|table, state| {
        for object in table.ids().collect::<Vec<_>>() {
            if !table.is_fixed(object) {
                table.remove(object).unwrap();
            }
        }
        let mut put = |proto: &str, to: Location| {
            let options = SpawnOptions {
                owner: proto.split('-').next().map(Into::into),
                ..Default::default()
            };
            table.spawn(proto, &to, &options).unwrap();
        };
        for (proto, square) in pieces {
            put(proto, on(square));
        }
        for (a, b) in built {
            put("red-wall", between(a, b));
        }
        state["order"] = json!(seats);
        state["turn"] = json!(seats[0]);
    });
    h
}

/// Nobody may break a wall any more.
fn no_breaks(h: &mut Harness) {
    let none = json!({ "red": 0, "blue": 0, "yellow": 0 });
    h.room.edit(|_, state| state["breaks"] = none);
}

/// The buttons there are for the turn itself, by what they say.
fn choices(h: &Harness, seat: &str) -> Vec<(String, String)> {
    let mut panels = h.ui(seat);
    panels.retain(|p| p.place == PanelPlace::Bottom);
    let nodes = panels.iter().flat_map(|p| &p.body);
    nodes
        .filter_map(|node| {
            let node = json!(node);
            let text = |key: &str| Some(node.get(key)?.as_str()?.to_owned());
            Some((text("label")?, text("id")?))
        })
        .collect()
}

fn reason(h: &Harness) -> &str {
    &h.room.result().expect("the game is over").reason
}

fn logged(h: &Harness, line: &str) -> bool {
    h.room.log_for(None).contains(&line)
}

// ---------------------------------------------------------------- setting up

#[test]
fn two_players_have_two_of_each_and_place_the_squares_in_the_order_1_2_2_1() {
    let mut h = game(TWO, json!({}), 1);
    let [first, second] = &order(&h)[..] else {
        panic!("two play")
    };
    for (seat, squares) in [(first, ["B2", "F6"]), (second, ["F2", "B6"])] {
        let rounds = Filter::proto(&format!("{seat}-round"));
        let rounds = h.room.table().objects(&rounds);
        assert_eq!(rounds.iter().map(square_of).collect::<Vec<_>>(), squares);
    }
    let mut turns = vec![];
    while phase(&h) == "place" {
        let seat = turn(&h);
        assert_eq!(h.room.active(), [seat.clone()]);
        let piece = h.objects(&tray(&seat))[0].clone();
        assert_eq!(piece.proto, Some(format!("{seat}-square")));
        let to = h.hints(&seat, piece.id);
        assert_eq!(to.len(), 49 - 4 - turns.len());
        h.move_to(&seat, piece.id, to[0].clone()).unwrap();
        turns.push(seat);
    }
    assert_eq!(
        turns.iter().collect::<Vec<_>>(),
        [first, second, second, first]
    );
    assert_eq!(turn(&h), *first);
    assert_eq!(phase(&h), "move");
    assert_eq!(h.room.table().objects(&Filter::zone("board")).len(), 8);
}

#[test]
fn three_players_have_one_of_each_and_place_them_in_the_order_1_2_3_3_2_1() {
    let mut h = game(THREE, json!({}), 1);
    let [a, b, c] = &order(&h)[..] else {
        panic!("three play")
    };
    assert_eq!(turn(&h), *a);
    assert_eq!(h.state()["toPlace"], json!([b, c, c, b, a]));
    let pieces = h.objects(&tray(a));
    let protos: Vec<_> = pieces.iter().filter_map(|o| o.proto.clone()).collect();
    assert_eq!(protos, [format!("{a}-square"), format!("{a}-round")]);
    // Either of them first.
    h.move_to(a, pieces[1].id, on("D4")).unwrap();
    assert_eq!(turn(&h), *b);
    // A lone piece doesn't have the whole board yet.
    let land = json!(h.ui("red").iter().find(|p| p.id == "land"));
    for row in land["body"][0]["rows"].as_array().unwrap() {
        assert_eq!(row[1].as_f64(), Some(0.0));
    }
    place_all(&mut h);
    assert_eq!(turn(&h), *a);
    assert_eq!(h.room.table().objects(&Filter::zone("board")).len(), 6);
}

#[test]
fn any_two_seats_can_play_and_who_goes_first_is_drawn() {
    let mut firsts = BTreeSet::new();
    for seed in 1..=10 {
        let mut h = game(&["blue", "yellow"], json!({}), seed);
        firsts.insert(turn(&h));
        place_all(&mut h);
        let objects = h.room.table().objects(&Filter::default());
        assert!(objects.iter().all(|o| o.owner.as_deref() != Some("red")));
    }
    assert_eq!(firsts.len(), 2);
}

#[test]
fn a_piece_is_placed_on_an_empty_square_in_turn_and_nothing_moves_yet() {
    let mut h = game(TWO, json!({}), 1);
    let (first, second) = (order(&h).remove(0), order(&h).remove(1));
    let not_empty = "Place it on an empty square.";
    assert_eq!(build(&mut h, "A1", "A2").unwrap_err(), not_empty);
    assert_eq!(place(&mut h, "B2").unwrap_err(), not_empty);
    let theirs = in_hand(&h, &second);
    let refused = h.move_to(&first, theirs, on("D4"));
    assert_eq!(refused.unwrap_err(), "That isn't yours.");
    let refused = h.move_to(&second, theirs, on("D4"));
    assert_eq!(refused.unwrap_err(), "It isn't your turn.");
    place(&mut h, "A1").unwrap();
    place(&mut h, "D4").unwrap();
    let refused = go(&mut h, "D4", "D5");
    assert_eq!(refused.unwrap_err(), "First everyone places their pieces.");
}

// ---------------------------------------------------------------- moving

#[test]
fn a_square_goes_one_or_two_straight_on_and_a_round_one_or_round_a_corner() {
    let pieces = [
        ("red-square", "D4"),
        ("red-round", "A1"),
        ("blue-square", "G7"),
    ];
    let mut h = position(TWO, json!({}), &pieces, &[]);
    assert_eq!(
        goes(&h, "D4"),
        ["B4", "C4", "D2", "D3", "D5", "D6", "E4", "F4"]
    );
    assert_eq!(goes(&h, "A1"), ["A2", "B1", "B2"]);
    assert!(goes(&h, "G7").is_empty(), "not their turn");
    // Staying put isn't a move either.
    for to in ["E5", "G4", "D4"] {
        let refused = go(&mut h, "D4", to).unwrap_err();
        assert!(refused.contains("straight line"), "{refused}");
    }
    let refused = go(&mut h, "A1", "A3").unwrap_err();
    assert!(refused.contains("right angle"), "{refused}");
}

#[test]
fn pieces_and_walls_are_in_the_way_of_a_second_step_too() {
    let pieces = [
        ("red-square", "D4"),
        ("red-round", "B2"),
        ("blue-square", "E4"),
        ("blue-round", "A2"),
    ];
    let h = position(TWO, json!({}), &pieces, &walls("D4D3 C4B4 B2B1 B3C3"));
    assert_eq!(goes(&h, "D4"), ["C4", "D5", "D6"]);
    // C1 by way of C2, and A3 by way of B3; not A1.
    assert_eq!(goes(&h, "B2"), ["A3", "B3", "C1", "C2", "C3"]);
}

#[test]
fn having_moved_you_build_one_wall_beside_that_piece() {
    let pieces = [
        ("red-square", "D4"),
        ("red-round", "A1"),
        ("blue-square", "G7"),
    ];
    let mut h = position(TWO, json!({}), &pieces, &walls("D6E6"));
    go(&mut h, "D4", "D6").unwrap();
    assert_eq!(phase(&h), "build");
    assert!(h.status("red").starts_with("Build a wall"));
    assert!(h.status("blue").starts_with("Red to build a wall"));
    let refused = go(&mut h, "D6", "D5");
    assert_eq!(refused.unwrap_err(), "You have moved: now build a wall.");
    let elsewhere = "Build on a free side of the piece you moved.";
    assert_eq!(build(&mut h, "A1", "A2").unwrap_err(), elsewhere);
    assert_eq!(
        build(&mut h, "D6", "E6").unwrap_err(),
        elsewhere,
        "there's one"
    );
    assert_eq!(place(&mut h, "D5").unwrap_err(), elsewhere);

    let sides = h.hints("red", in_hand(&h, "red"));
    assert_eq!(sides.len(), 3);
    for side in ["C6", "D7", "D5"] {
        assert!(sides.contains(&between("D6", side)), "{side}");
    }
    build(&mut h, "D6", "D7").unwrap();
    assert!(has_wall(&h, "D6", "D7"));
    assert!(h.objects("red-tray").is_empty());
    assert_eq!((turn(&h).as_str(), phase(&h)), ("blue", "move"));
}

#[test]
fn the_edge_isnt_a_side_to_build_on_and_walls_stay_where_they_are() {
    let pieces = [("red-square", "A2"), ("blue-square", "G7")];
    let mut h = position(TWO, json!({}), &pieces, &[]);
    go(&mut h, "A2", "A1").unwrap();
    assert_eq!(h.hints("red", in_hand(&h, "red")).len(), 2);
    build(&mut h, "A1", "B1").unwrap();
    play(&mut h, "G7", "G5", "G4");
    let walls = all_walls(&h);
    let wall = walls.iter().find(|w| w.location == between("A1", "B1"));
    let wall = wall.unwrap().id;
    assert!(h.hints("red", wall).is_empty());
    let refused = h.move_to("red", wall, between("A1", "A2"));
    assert_eq!(refused.unwrap_err(), "A wall stays where it was built.");
}

#[test]
fn nothing_can_be_turned_over() {
    let mut h = game(TWO, json!({}), 1);
    let (first, second) = (order(&h).remove(0), order(&h).remove(1));
    let mut flip = |seat: &str| {
        let object = in_hand(&h, seat);
        h.act(seat, Action::Flip { object }).unwrap_err()
    };
    assert_eq!(flip(&first), "Move your pieces, and build walls.");
    assert_eq!(flip(&second), "It isn't your turn.");
}

// ---------------------------------------------------------------- breaking walls

#[test]
fn two_players_cant_break_walls() {
    let pieces = [("red-square", "D4"), ("blue-square", "G7")];
    let mut h = position(TWO, json!({}), &pieces, &walls("D4D3"));
    assert!(choices(&h, "red").is_empty());
    assert!(h.press("red", "break").is_err());
}

#[test]
fn with_three_a_move_breaks_a_wall_once_a_game_and_a_wall_is_still_built() {
    let pieces = [
        ("red-square", "D4"),
        ("blue-square", "G7"),
        ("yellow-square", "A7"),
    ];
    let mut h = position(THREE, json!({}), &pieces, &walls("D4D3 C4B4 D4E4"));
    let without = ["C4", "D5", "D6"];
    assert_eq!(goes(&h, "D4"), without);
    // Not without saying so.
    assert!(go(&mut h, "D4", "E4").is_err());
    assert!(choices(&h, "blue").is_empty());
    h.press("red", "break").unwrap();
    assert_eq!(goes(&h, "D4"), ["B4", "D2", "D3", "E4", "F4"]);
    assert_eq!(
        go(&mut h, "D4", "D5").unwrap_err(),
        "This move has to go through exactly one wall."
    );
    // Changing their mind, and back.
    h.press("red", "break").unwrap();
    assert_eq!(goes(&h, "D4"), without);
    h.press("red", "break").unwrap();

    go(&mut h, "D4", "F4").unwrap();
    assert!(!has_wall(&h, "D4", "E4"));
    assert_eq!(all_walls(&h).len(), 2);
    assert_eq!(phase(&h), "build");
    let breaks = json!({ "red": 0, "blue": 1, "yellow": 1 });
    assert_eq!(h.state()["breaks"], breaks);
    assert!(logged(&h, "Red breaks the wall between D4 and E4"));
    build(&mut h, "F4", "G4").unwrap();
    play(&mut h, "G7", "G6", "F6");
    play(&mut h, "A7", "A6", "B6");
    assert_eq!(turn(&h), "red");
    assert!(choices(&h, "red").is_empty(), "it's used");
}

#[test]
fn a_move_goes_through_one_wall_and_not_two() {
    let pieces = [
        ("red-square", "D4"),
        ("blue-square", "G7"),
        ("yellow-square", "A7"),
    ];
    let mut h = position(THREE, json!({}), &pieces, &walls("D4D3 D3D2"));
    h.press("red", "break").unwrap();
    assert_eq!(goes(&h, "D4"), ["D3"]);
}

/// Red's ○ goes from D4 to E3, with a wall in the way round either corner.
fn round_a_corner() -> Harness {
    let pieces = [
        ("red-round", "D4"),
        ("blue-square", "G7"),
        ("yellow-square", "A7"),
    ];
    let seats = ["yellow", "red", "blue"];
    let mut h = position(&seats, json!({}), &pieces, &walls("D4E4 D3E3"));
    play(&mut h, "A7", "A6", "A5");
    h.press("red", "break").unwrap();
    go(&mut h, "D4", "E3").unwrap();
    assert_eq!(phase(&h), "choose");
    assert_eq!(all_walls(&h).len(), 3, "neither is broken yet");
    h
}

#[test]
fn with_a_wall_round_either_corner_the_player_chooses_which_to_break() {
    let mut h = round_a_corner();
    let mut offered = choices(&h, "red");
    offered.sort();
    let labels: Vec<_> = offered.iter().map(|(label, _)| label).collect();
    assert_eq!(labels, ["Between D3 and E3", "Between D4 and E4"]);
    let refused = go(&mut h, "E3", "E2");
    assert_eq!(refused.unwrap_err(), "First choose which wall to break.");
    h.press("red", &offered[0].1).unwrap();
    assert!(!has_wall(&h, "D3", "E3") && has_wall(&h, "D4", "E4"));
    assert_eq!(phase(&h), "build");
    assert_eq!(h.state()["breaks"]["red"], 0);
}

#[test]
fn when_time_runs_out_choosing_one_of_the_walls_is_broken_and_another_built() {
    let mut h = round_a_corner();
    h.wait(90_000);
    assert_eq!(turn(&h), "blue");
    assert_eq!(all_walls(&h).len(), 3);
    assert_eq!(h.state()["breaks"]["red"], 0);
}

// ---------------------------------------------------------------- the end

#[test]
fn a_player_who_cant_move_is_passed_over() {
    // Both of blue's pieces are shut in.
    let pieces = [
        ("red-square", "D4"),
        ("blue-square", "A1"),
        ("yellow-round", "G7"),
        ("blue-round", "F1"),
    ];
    let shut = [around("A1", &[]), around("F1", &[])].concat();
    let mut h = position(THREE, json!({}), &pieces, &shut);
    no_breaks(&mut h);
    play(&mut h, "D4", "D5", "D6");
    assert_eq!(turn(&h), "yellow");
    assert!(logged(&h, "Blue can't move, and is passed over"));
}

/// Blue is walled in, and may still break a wall.
fn walled_in() -> Harness {
    let pieces = [
        ("red-square", "D4"),
        ("blue-square", "A1"),
        ("yellow-round", "G7"),
    ];
    let mut h = position(THREE, json!({}), &pieces, &around("A1", &[]));
    play(&mut h, "D4", "D5", "D6");
    assert_eq!(turn(&h), "blue");
    assert_eq!(h.state()["breaking"], true);
    h
}

#[test]
fn walled_in_with_a_wall_left_to_break_you_must_break_it() {
    let h = walled_in();
    assert!(choices(&h, "blue").is_empty(), "there's nothing to decide");
    assert_eq!(goes(&h, "A1"), ["A2", "A3", "B1", "C1"]);
}

/// A wall across the board between rows 3 and 4, but for the last square: 21 squares
/// on one side, 28 on the other.
const ACROSS: &str = "A3A4 B3B4 C3C4 D3D4 E3E4 F3F4";

#[test]
fn the_game_ends_when_no_area_has_two_players_in_it_and_the_most_squares_win() {
    let pieces = [
        ("red-square", "G2"),
        ("blue-square", "D6"),
        ("blue-round", "A7"),
    ];
    let mut h = position(TWO, json!({}), &pieces, &walls(ACROSS));
    play(&mut h, "G2", "G3", "G4");
    assert_eq!(h.winners().unwrap(), ["blue"]);
    assert_eq!(reason(&h), "Everyone is walled off. Blue 28, Red 21.");
    assert_eq!(
        json!(h.room.result().unwrap().points),
        json!({ "blue": 1.0 })
    );
    assert_eq!(h.status("red"), "Blue wins");
    assert!(go(&mut h, "D6", "D5").is_err(), "it's over");
}

#[test]
fn shared_areas_count_for_nobody_and_a_tie_is_shared() {
    // Red's last move shuts it in at A1; blue is shut in at G7; both share C1 to D1.
    let pieces = [
        ("red-square", "A2"),
        ("blue-square", "G7"),
        ("red-round", "C1"),
        ("blue-round", "D1"),
    ];
    let built = [walls("A1B1 C1B1 C1C2 D1E1 D1D2"), around("G7", &[])].concat();
    let mut h = position(TWO, json!({}), &pieces, &built);
    play(&mut h, "A2", "A1", "A2");
    assert_eq!(h.winners().unwrap(), ["red", "blue"]);
    assert_eq!(
        reason(&h),
        "Everyone is walled off or stuck. Red 1, Blue 1."
    );
    assert_eq!(h.status("red"), "Red and Blue win");
}

#[test]
fn two_pieces_shut_in_together_dont_hold_up_the_end() {
    // From a real game: only E6 and E7 are shared, and neither piece can move.
    let built = "B1B2 C1C2 F1F2 A2A3 C2C3 F2F3 G2G3 A3A4 B3B4 C3C4 E3E4 A4A5 E4E5 F4F5 \
                 C5C6 D5D6 E5E6 A6A7 B6B7 C1D1 B2C2 B3C3 B4C4 A3B3 E3F3 F3G3 D4E4 D5E5 \
                 F5G5 D6E6 F6G6 E6F6 D7E7 E7F7 A7B7 B7C7";
    let pieces = [
        ("red-round", "C2"),
        ("red-round", "G2"),
        ("red-square", "A6"),
        ("red-square", "E6"),
        ("blue-round", "C1"),
        ("blue-square", "G3"),
        ("blue-square", "A7"),
        ("blue-round", "E7"),
    ];
    let mut h = position(TWO, json!({}), &pieces, &walls(built));
    assert!(goes(&h, "E6").is_empty());
    play(&mut h, "A6", "B6", "A6");
    assert_eq!(h.winners().unwrap(), ["red"]);
    assert_eq!(
        reason(&h),
        "Everyone is walled off or stuck. Red 26, Blue 19."
    );
}

#[test]
fn a_shared_area_where_someone_can_move_goes_on_and_one_a_wallbreak_could_open() {
    // Column E from 5 to 7, walled off. Red's piece has room in it.
    let room = walls("E7D7 E7F7 E6D6 E6F6 E5D5 E5F5 E5E4");
    let mut pieces = vec![
        ("red-square", "E6"),
        ("blue-round", "E7"),
        ("red-round", "A1"),
    ];
    let mut open = position(TWO, json!({}), &pieces, &room);
    play(&mut open, "A1", "A2", "A3");
    assert_eq!(open.winners(), None);

    // Now nobody in it can move.
    pieces.push(("yellow-round", "E5"));
    let mut h = position(THREE, json!({}), &pieces, &room);
    play(&mut h, "A1", "A2", "A3");
    assert_eq!(h.winners(), None, "there are walls to break yet");

    let mut spent = position(THREE, json!({}), &pieces, &room);
    no_breaks(&mut spent);
    play(&mut spent, "A1", "A2", "A3");
    assert!(reason(&spent).starts_with("Everyone is walled off or stuck."));
}

#[test]
fn with_as_many_squares_the_largest_single_area_wins() {
    // Red: A1, A2 and G1. Blue: A7, B7 and C7, all in one. The rest is nobody's.
    let pieces = [
        ("red-square", "A2"),
        ("red-round", "G1"),
        ("blue-square", "A7"),
        ("blue-round", "C7"),
    ];
    let built = walls("A2B2 A2A3 A7A6 B7B6 C7C6 C7D7");
    let built = [built, around("G1", &[])].concat();
    let mut h = position(TWO, json!({}), &pieces, &built);
    play(&mut h, "A2", "A1", "B1");
    assert_eq!(h.winners().unwrap(), ["blue"]);
    assert_eq!(
        reason(&h),
        "Everyone is walled off. Blue 3, Red 3. The largest single area, of 3, decides it."
    );
}

// ---------------------------------------------------------------- time

#[test]
fn the_first_piece_isnt_timed_and_then_there_are_90_seconds() {
    let mut h = game(TWO, json!({}), 1);
    h.wait(300_000);
    let left = |h: &Harness| h.state()["toPlace"].as_array().unwrap().len();
    assert_eq!(left(&h), 3);
    let first = turn(&h);
    place(&mut h, "D4").unwrap();
    let second = turn(&h);
    assert_eq!(h.status(&second), "Place a piece · 90 s");
    h.wait(1500);
    assert_eq!(h.status(&second), "Place a piece · 89 s");
    assert!(h.status(&first).ends_with("to place a piece · 89 s"));
    h.wait(88_499);
    assert_eq!(left(&h), 2);
    h.wait(1);
    assert_eq!(left(&h), 1, "placed for them");
    let log = h.room.log_for(None);
    assert!(log.iter().any(|line| line.ends_with("ran out of time")));
    place_all(&mut h);
    assert_eq!(h.status(&first), "Move a piece · 90 s");
}

#[test]
fn moving_and_building_share_the_90_seconds_and_then_a_wall_is_built_at_random() {
    let pieces = [("red-square", "D4"), ("blue-square", "G7")];
    let mut h = position(TWO, json!({}), &pieces, &[]);
    h.wait(30_000);
    go(&mut h, "D4", "D5").unwrap();
    assert_eq!(h.status("red"), "Build a wall beside it · 60 s");
    h.wait(59_999);
    assert_eq!(phase(&h), "build");
    h.wait(1);
    assert_eq!(turn(&h), "blue");
    assert_eq!(all_walls(&h).len(), 1);
    assert!(beside("D5").iter().any(|side| has_wall(&h, "D5", side)));
    assert_eq!(h.status("blue"), "Move a piece · 90 s");
}

#[test]
fn a_random_move_doesnt_break_a_wall_if_theres_another_way() {
    let pieces = [
        ("red-square", "D4"),
        ("blue-square", "G7"),
        ("yellow-square", "A7"),
    ];
    for after in [0, 1000, 2000, 3000, 4000] {
        let mut h = position(THREE, json!({}), &pieces, &around("D4", &["D5"]));
        h.wait(after);
        h.press("red", "break").unwrap();
        h.wait(90_000 - after);
        assert_eq!(turn(&h), "blue");
        assert_eq!(h.state()["breaks"]["red"], 1);
        assert_eq!(h.state()["breaking"], false);
        assert_eq!(all_walls(&h).len(), 4);
    }
}

#[test]
fn with_no_limit_nothing_happens_however_long_it_takes() {
    let pieces = [("red-square", "D4"), ("blue-square", "G7")];
    let mut h = position(TWO, json!({ "turnTime": "none" }), &pieces, &[]);
    h.wait(3_600_000);
    assert_eq!(h.status("red"), "Move a piece");
    go(&mut h, "D4", "D5").unwrap();
    h.wait(3_600_000);
    assert_eq!(h.status("red"), "Build a wall beside it");
}

#[test]
fn whenever_time_runs_out_the_wall_is_beside_the_piece_that_moved() {
    for seed in 1..=20 {
        let seats = if seed % 2 == 0 { THREE } else { TWO };
        let mut h = game(seats, json!({}), seed);
        place(&mut h, "D4").unwrap();
        for turns in 0.. {
            assert!(turns < 90, "seed {seed}: it never ends");
            let on_board = Filter::zone("board");
            let (pieces, walls) = (h.room.table().objects(&on_board), all_walls(&h));
            let (seat, placing) = (turn(&h), phase(&h) == "place");
            // Half the time the player moves, and only the wall is left to chance.
            if turns % 2 == 1 && !placing {
                let mut mine = pieces.iter().filter(|o| o.owner.as_ref() == Some(&seat));
                let moved = mine.find_map(|o| Some((o.id, h.hints(&seat, o.id).pop()?)));
                if let Some((piece, to)) = moved {
                    h.move_to(&seat, piece, to).unwrap();
                }
            }
            h.wait(90_000);
            if !placing {
                let mut moved = h.room.table().objects(&on_board);
                moved.retain(|o| !pieces.contains(o));
                let mut built = all_walls(&h);
                built.retain(|o| !walls.contains(o));
                let ([moved], [built]) = (&moved[..], &built[..]) else {
                    panic!("seed {seed}, turn {turns}: one of each")
                };
                let at = square_of(moved);
                let mut sides = beside(&at).into_iter();
                let side = sides.find(|side| between(&at, side) == built.location);
                assert!(side.is_some(), "seed {seed}, turn {turns}: not beside {at}");
            }
            if h.winners().is_some() {
                break;
            }
        }
    }
}

// ---------------------------------------------------------------- resigning

#[test]
fn of_two_players_either_may_resign_in_anyones_turn_and_the_other_wins() {
    for (seat, name, other) in [("red", "Red", "blue"), ("blue", "Blue", "red")] {
        let mut h = game(TWO, json!({}), 1);
        place_all(&mut h);
        h.press(seat, "resign").unwrap();
        assert_eq!(h.winners().unwrap(), [other]);
        assert_eq!(reason(&h), format!("{name} resigned."));
        h.wait(200_000);
    }
}

const ROUNDS: [(&str, &str); 3] = [
    ("red-round", "A1"),
    ("blue-round", "D4"),
    ("yellow-round", "G7"),
];

#[test]
fn whoever_resigns_with_a_wall_to_build_is_out_and_the_others_play_on() {
    let mut h = position(THREE, json!({}), &ROUNDS, &[]);
    go(&mut h, "A1", "A2").unwrap();
    h.press("red", "resign").unwrap();
    assert_eq!(h.winners(), None);
    let left = h.room.table().objects(&Filter::default());
    assert!(left.iter().all(|o| o.owner.as_deref() != Some("red")));
    assert_eq!((turn(&h).as_str(), phase(&h)), ("blue", "move"));
    play(&mut h, "D4", "D5", "D6");
    assert_eq!(turn(&h), "yellow");
    assert!(h.press("red", "resign").is_err(), "only once");
}

#[test]
fn when_someone_else_resigns_you_still_finish_your_turn() {
    let mut h = position(THREE, json!({}), &ROUNDS, &[]);
    go(&mut h, "A1", "A2").unwrap();
    h.press("blue", "resign").unwrap();
    assert_eq!((turn(&h).as_str(), phase(&h)), ("red", "build"));
    build(&mut h, "A2", "A3").unwrap();
    assert_eq!(turn(&h), "yellow");
    assert!(has_wall(&h, "A2", "A3"));
    h.press("yellow", "resign").unwrap();
    assert_eq!(h.winners().unwrap(), ["red"]);
}

#[test]
fn resigning_can_leave_the_others_walled_off_from_each_other() {
    let mut h = position(THREE, json!({}), &ROUNDS, &around("G7", &[]));
    h.press("blue", "resign").unwrap();
    assert_eq!(reason(&h), "Everyone is walled off. Red 48, Yellow 1.");
}

#[test]
fn when_someone_resigns_before_the_pieces_are_down_the_others_place_theirs() {
    for who in 0..3 {
        let mut h = game(THREE, json!({}), 1);
        let seat = order(&h).remove(who);
        h.press(&seat, "resign").unwrap();
        place_all(&mut h);
        assert_eq!(phase(&h), "move");
        assert_eq!(h.room.table().objects(&Filter::zone("board")).len(), 4);
        assert!(order(&h).len() == 2 && !order(&h).contains(&seat));
    }
}

// ---------------------------------------------------------------- the computer

/// The computer does whatever is left of a turn. What it did, a step at a time.
fn finish_turn(h: &mut Harness) -> Vec<&'static str> {
    let seat = turn(h);
    let mut did = vec![];
    loop {
        let building = phase(h) == "build";
        let step = h.bot(&seat).expect("there's something to do");
        did.push(match step {
            Action::Button { .. } => "break",
            _ if building => "build",
            _ => "move",
        });
        h.act(&seat, step).unwrap();
        if building {
            return did;
        }
    }
}

#[test]
fn the_computer_breaks_a_wall_when_it_pays() {
    // Red's □ is in a room of two squares and its ○ is shut in; the others have the
    // rest of the board.
    let pieces = [
        ("red-square", "A1"),
        ("red-round", "G7"),
        ("blue-square", "F4"),
        ("blue-round", "F2"),
        ("yellow-square", "E6"),
        ("yellow-round", "G4"),
    ];
    let built = [walls("A1B1 A2B2 A2A3"), around("G7", &[])].concat();
    for level in ["medium", "hard"] {
        let seats = ["yellow", "red", "blue"];
        let mut h = position(&seats, json!({ "level": level }), &pieces, &built);
        play(&mut h, "E6", "E7", "D7");
        assert_eq!(finish_turn(&mut h), ["break", "move", "build"], "{level}");
        assert_eq!(h.state()["breaks"]["red"], 0);
        assert_eq!(all_walls(&h).len(), 6, "one broken, one built");
        assert_eq!(turn(&h), "blue");
        assert_eq!(finish_turn(&mut h), ["move", "build"], "{level}");
    }
}

#[test]
fn walled_in_the_computer_breaks_a_wall_without_being_asked() {
    let mut h = walled_in();
    assert_eq!(finish_turn(&mut h), ["move", "build"]);
    assert_eq!(h.state()["breaks"]["blue"], 0);
    assert_eq!(turn(&h), "yellow");
}

#[test]
fn with_a_wall_round_either_corner_the_computer_says_which_it_breaks() {
    let mut h = round_a_corner();
    assert_eq!(finish_turn(&mut h), ["break", "build"]);
    assert_eq!(all_walls(&h).len(), 3);
    assert_eq!(turn(&h), "blue");
}

/// Plays a whole game, and says who won. In each seat is a level, or "anyhow" for
/// someone who does anything that's allowed. The level is the table's, so each has a
/// table of its own to think at: they're dealt alike and kept the same. `quits`
/// resigns after a few turns.
fn play_game(
    players: &[(&str, &str)],
    turn_time: Value,
    seed: u32,
    quits: Option<&str>,
) -> Harness {
    let mut random = random(seed);
    let seats: Vec<&str> = players.iter().map(|&(seat, _)| seat).collect();
    let mut tables: Vec<Harness> = players
        .iter()
        .map(|&(_, level)| {
            let level = if level == "anyhow" { "easy" } else { level };
            game(
                &seats,
                json!({ "level": level, "turnTime": turn_time }),
                seed,
            )
        })
        .collect();
    for steps in 0.. {
        assert!(steps < 1000, "seed {seed}: it never ends");
        if let (20, Some(seat)) = (steps, quits) {
            for table in &mut tables {
                table.press(seat, "resign").unwrap();
            }
        }
        let seat = turn(&tables[0]);
        let who = seats.iter().position(|&s| s == seat).unwrap();
        let table = &mut tables[who];
        let step = if players[who].1 == "anyhow" {
            let owned = table.room.table().objects(&Filter::default());
            let mut steps: Vec<Action> = vec![];
            for object in owned.iter().map(|o| o.id) {
                let to = table.hints(&seat, object).into_iter();
                steps.extend(to.map(|to| Action::Move { object, to }));
            }
            if steps.is_empty() {
                let buttons = choices(table, &seat).into_iter();
                steps.extend(buttons.map(|(_, button)| Action::Button { button }));
            }
            random.pick(&steps).clone()
        } else {
            table.bot(&seat).expect("there's something to do")
        };
        for table in &mut tables {
            table.act(&seat, step.clone()).unwrap();
        }
        if tables[0].winners().is_some() {
            break;
        }
    }
    let mut played = tables.swap_remove(0);
    for seat in seats {
        assert!(played.bot(seat).is_none(), "it's over");
    }
    played
}

/// `one` in a seat, and `others` in the rest.
fn against<'a>(
    seats: &[&'a str],
    seat: &str,
    one: &'a str,
    others: &'a str,
) -> Vec<(&'a str, &'a str)> {
    let who = |s: &'a str| (s, if s == seat { one } else { others });
    seats.iter().map(|&s| who(s)).collect()
}

/// How often `one` wins on its own in a seat, of a game in each seat for each seed.
fn wins(seats: &[&str], one: &str, others: &str, seeds: u32) -> usize {
    // Who goes first is drawn, so the seeds see to that.
    let games = (1..=seeds).flat_map(|seed| seats.iter().map(move |&seat| (seed, seat)));
    games
        .filter(|&(seed, seat)| {
            let players = against(seats, seat, one, others);
            let h = play_game(&players, json!("none"), seed, None);
            h.winners().unwrap() == [seat]
        })
        .count()
}

#[test]
fn computers_play_each_other_to_the_end() {
    for level in LEVELS {
        for seats in [TWO, THREE] {
            for (seed, time) in [(1, json!("none")), (2, json!(90))] {
                let h = play_game(&against(seats, "", "", level), time, seed, None);
                let ends = ["Everyone is walled off", "Nobody can move"];
                assert!(ends.iter().any(|end| reason(&h).starts_with(end)));
            }
        }
    }
}

#[test]
fn when_one_of_three_resigns_the_computers_play_on() {
    for (seed, seat) in [(1, "red"), (2, "blue"), (3, "yellow")] {
        let players = against(THREE, "", "", "medium");
        let h = play_game(&players, json!(90), seed, Some(seat));
        assert_eq!(h.state()["resigned"], json!([seat]));
        assert!(!h.winners().unwrap().iter().any(|s| s == seat));
    }
}

#[test]
fn every_level_beats_someone_who_does_anything_thats_allowed() {
    for level in LEVELS {
        for seats in [TWO, THREE] {
            assert_eq!(wins(seats, level, "anyhow", 1), seats.len(), "{level}");
        }
    }
}

#[test]
fn of_two_each_level_mostly_beats_the_one_below_it() {
    for (better, worse) in [("medium", "easy"), ("hard", "medium")] {
        let won = wins(TWO, better, worse, 5);
        assert!(won >= 8, "{better} won {won} of 10 against {worse}");
    }
}

/// Where a third would be its share.
#[test]
fn of_three_a_level_wins_half_the_time_against_two_of_the_one_below() {
    for (better, worse) in [("medium", "easy"), ("hard", "medium")] {
        let won = wins(THREE, better, worse, 8);
        assert!(won >= 12, "{better} won {won} of 24 against two at {worse}");
    }
}
