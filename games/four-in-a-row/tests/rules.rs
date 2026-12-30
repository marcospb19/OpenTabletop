//! The rules, and the computer playing by them. Its thinking alone is tested in
//! `../src/think.rs`.

use std::sync::LazyLock;

use opentabletop_testing::{
    Action, Cell, Filter, Harness, Location, ObjectId, Program, RoomConfig, Seed, json, random,
    this_pack,
};

static PACK: LazyLock<Program> = LazyLock::new(|| this_pack!());

fn game() -> Harness {
    Harness::new(&PACK, RoomConfig::default())
}

fn turn(h: &Harness) -> String {
    h.state()["turn"].as_str().unwrap().into()
}

/// One of the discs `seat` has left.
fn spare(h: &Harness, seat: &str) -> ObjectId {
    h.objects(&format!("{seat}-discs"))[0].id
}

/// Drops one of `seat`'s discs onto the top hole of a column.
fn drop(h: &mut Harness, seat: &str, col: i32) -> Result<(), String> {
    h.move_to(seat, spare(h, seat), Location::cell("frame", col, 5))
}

/// Plays columns in turn, red first.
fn play(h: &mut Harness, cols: &[i32]) {
    for &col in cols {
        assert_eq!(drop(h, &turn(h), col), Ok(()), "column {col}");
    }
}

/// The disc in a hole, and whose it is.
fn at(h: &Harness, col: i32, row: i32) -> Option<(ObjectId, String)> {
    let cell = Cell::new(col, row);
    let disc = h.room.table().grid_top("frame", cell).unwrap()?;
    Some((disc.id, disc.owner.unwrap()))
}

fn whose(h: &Harness, col: i32, row: i32) -> Option<String> {
    at(h, col, row).map(|(_, owner)| owner)
}

#[test]
fn each_player_has_21_discs_and_red_goes_first() {
    let mut h = game();
    assert_eq!(h.objects("red-discs").len(), 21);
    assert_eq!(h.objects("yellow-discs").len(), 21);
    let refused = drop(&mut h, "yellow", 3);
    assert_eq!(refused.unwrap_err(), "It isn't your turn.");
    assert_eq!(h.status("red"), "Your move");
    assert_eq!(h.status("yellow"), "Red to move");
}

#[test]
fn a_disc_falls_to_the_bottom_of_its_column() {
    let mut h = game();
    play(&mut h, &[3]);
    assert_eq!(whose(&h, 3, 0).as_deref(), Some("red"));
    assert_eq!(whose(&h, 3, 5), None);
    // From wherever in the column it's let go.
    let disc = spare(&h, "yellow");
    assert_eq!(
        h.move_to("yellow", disc, Location::cell("frame", 3, 2)),
        Ok(())
    );
    assert_eq!(whose(&h, 3, 1).as_deref(), Some("yellow"));
    assert_eq!(
        h.room.log_for(None),
        [
            "Red drops a disc in column 4",
            "Yellow drops a disc in column 4"
        ]
    );
}

#[test]
fn hints_show_where_a_disc_would_land_in_each_column() {
    let mut h = game();
    play(&mut h, &[0, 0, 0, 0, 0, 0, 2]);
    let landings = [(1, 0), (2, 1), (3, 0), (4, 0), (5, 0), (6, 0)];
    assert_eq!(
        h.hints("yellow", spare(&h, "yellow")),
        landings.map(|(col, row)| Location::cell("frame", col, row))
    );
    assert_eq!(h.hints("red", spare(&h, "red")), [], "not red's turn");
}

#[test]
fn a_full_column_a_disc_on_the_frame_and_one_off_the_frame_are_refused() {
    let mut h = game();
    play(&mut h, &[0, 0, 0, 0, 0, 0]);
    assert_eq!(drop(&mut h, "red", 0).unwrap_err(), "That column is full.");

    let (mine, _) = at(&h, 0, 0).unwrap();
    let (theirs, _) = at(&h, 0, 1).unwrap();
    let there = Location::cell("frame", 4, 0);
    let refused = h.move_to("red", theirs, there.clone());
    assert_eq!(refused.unwrap_err(), "That isn't one of your discs.");
    let refused = h.move_to("red", mine, there);
    assert_eq!(refused.unwrap_err(), "A disc stays where it fell.");

    let disc = spare(&h, "red");
    let refused = h.move_to("red", disc, Location::free([0.0, 0.0, 25.0]));
    assert_eq!(
        refused.unwrap_err(),
        "Drop it into one of the frame's columns."
    );
    assert_eq!(turn(&h), "red");
}

#[test]
fn four_across_wins_and_the_line_lights_up() {
    let mut h = game();
    play(&mut h, &[0, 0, 1, 1, 2, 2]);
    assert_eq!(h.winners(), None);
    play(&mut h, &[3]);
    assert_eq!(h.winners().unwrap(), ["red"]);
    assert_eq!(h.room.result().unwrap().reason, "Red connects four.");
    assert_eq!(h.status("yellow"), "Red wins");

    let mut lit = h.room.table().objects(&Filter::zone("frame"));
    lit.retain(|disc| disc.state.as_deref() == Some("won"));
    let lit: Vec<_> = lit.into_iter().map(|disc| disc.location).collect();
    assert_eq!(
        lit,
        [0, 1, 2, 3].map(|col| Location::cell("frame", col, 0)),
        "red's four"
    );
    assert!(drop(&mut h, "yellow", 4).is_err(), "it's over");
}

#[test]
fn four_up_and_four_diagonally_win() {
    let mut up = game();
    play(&mut up, &[4, 5, 4, 5, 4, 5, 4]);
    assert_eq!(up.winners().unwrap(), ["red"]);

    // Red's go up from the left, on 0,0 1,1 2,2 and 3,3.
    let rising = [0, 1, 1, 2, 3, 2, 2, 3, 6, 3];
    let mut h = game();
    play(&mut h, &rising);
    assert_eq!(h.winners(), None);
    play(&mut h, &[3]);
    assert_eq!(h.winners().unwrap(), ["red"]);

    // The same, mirrored.
    let mut h = game();
    play(&mut h, &rising.map(|col| 6 - col));
    assert_eq!(h.winners(), None);
    play(&mut h, &[3]);
    assert_eq!(h.winners().unwrap(), ["red"]);
}

#[test]
fn a_full_frame_with_no_line_is_a_draw() {
    let mut h = game();
    // Columns filled in pairs, shifted so no four ever line up.
    for left in [0, 2, 4] {
        play(
            &mut h,
            &[0, 1, 0, 1, 0, 1, 1, 0, 1, 0, 1, 0].map(|col| left + col),
        );
    }
    play(&mut h, &[6; 6]);
    assert_eq!(h.winners().unwrap(), [""; 0]);
    assert_eq!(h.room.result().unwrap().reason, "The frame is full.");
    assert_eq!(h.status("red"), "Draw");
}

#[test]
fn the_rules_panel_gives_the_credit() {
    let h = game();
    let credit = "Plays like Connect Four, a game by Howard Wexler and Ned Strongin.";
    assert_eq!(h.room.manifest().about.as_deref(), Some(credit));
    assert!(json!(h.ui("red")).to_string().contains(credit));
}

/// Plays a whole game, with the computer in these seats and discs dropped anywhere
/// from the other. Who won.
fn whole_game(seed: u32, level: &str, computers: &[&str]) -> Option<String> {
    let mut h = Harness::new(
        &PACK,
        RoomConfig {
            seed: Seed::for_tests(seed),
            options: json!({ "level": level }).as_object().unwrap().clone(),
            ..RoomConfig::default()
        },
    );
    let mut random = random(seed);
    while h.winners().is_none() {
        let seat = turn(&h);
        let action = if computers.contains(&&seat[..]) {
            h.bot(&seat).unwrap()
        } else {
            let object = spare(&h, &seat);
            let to = random.pick(&h.hints(&seat, object)).clone();
            Action::Move { object, to }
        };
        assert_eq!(h.act(&seat, action), Ok(()));
    }
    h.winners().unwrap().first().cloned()
}

#[test]
fn the_computer_nearly_always_beats_someone_who_drops_discs_anywhere() {
    let games = (1..=10).flat_map(|seed| [(seed, "red"), (seed, "yellow")]);
    let won = games
        .filter(|&(seed, computer)| {
            whole_game(seed, "medium", &[computer]).as_deref() == Some(computer)
        })
        .count();
    assert!(won >= 19, "won {won} of 20");
}

#[test]
fn the_computer_plays_to_the_end_against_itself_at_every_level() {
    for level in ["easy", "medium", "hard"] {
        whole_game(1, level, &["red", "yellow"]);
    }
}

#[test]
fn the_computer_has_nothing_to_do_once_the_game_is_over() {
    let mut h = game();
    play(&mut h, &[0, 0, 1, 1, 2, 2, 3]);
    assert_eq!(h.bot("yellow"), None);
}
