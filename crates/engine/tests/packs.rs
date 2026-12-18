//! The real packs' manifests, written by `npm run manifests` from games/: the
//! engine must read every one, and play it as a sandbox.

use std::sync::Arc;

use opentabletop_engine::manifest::{TakeBy, Zone};
use opentabletop_engine::{
    Action, Cell, Filter, Location, Manifest, Room, RoomConfig, SpawnOptions, Verdict,
};

const PACKS: [(&str, &str); 6] = [
    ("backgammon", include_str!("packs/backgammon.json")),
    ("checkers", include_str!("packs/checkers.json")),
    ("chess", include_str!("packs/chess.json")),
    ("crazy-eights", include_str!("packs/crazy-eights.json")),
    ("five-dice", include_str!("packs/five-dice.json")),
    ("goofspiel", include_str!("packs/goofspiel.json")),
];

fn pack(name: &str) -> Arc<Manifest> {
    let (_, json) = PACKS.iter().find(|(n, _)| *n == name).unwrap();
    Arc::new(Manifest::from_json(json).unwrap())
}

#[test]
fn every_pack_reads_and_opens_as_a_sandbox() {
    for (name, json) in PACKS {
        let m = Arc::new(Manifest::from_json(json).unwrap_or_else(|e| panic!("{name}: {e}")));
        let room = Room::new(m.clone(), None, RoomConfig::default())
            .unwrap_or_else(|e| panic!("{name}: {e}"));
        assert_eq!(room.seats().len(), m.seats.len(), "{name}");
        assert_eq!(
            room.table().objects(&Filter::default()).len(),
            m.objects.len(),
            "{name}"
        );
    }
}

#[test]
fn details_the_engine_relies_on_survive_the_trip() {
    let checkers = pack("checkers");
    let man = checkers
        .prototypes
        .keys()
        .find(|p| p.contains("black"))
        .unwrap();
    assert_eq!(
        checkers.prototypes[man].states.keys().next().unwrap(),
        "man",
        "the first state is the default"
    );

    let backgammon = pack("backgammon");
    let Zone::Grid(points) = &backgammon.zones["points"] else {
        panic!("points is a grid")
    };
    assert_eq!(points.capacity(), 15);
    assert!(!points.usable(Cell::new(6, 0)), "the bar column is masked");
    assert_eq!(backgammon.options["matchLength"].default, 1);

    let eights = pack("crazy-eights");
    let Zone::Hand(hand) = &eights.zones["hand-p1"] else {
        panic!("a hand")
    };
    assert_eq!((hand.owner.as_str(), hand.take_by), ("p1", TakeBy::Owner));
    assert_eq!(eights.prototypes.len(), 52);

    let chess = pack("chess");
    assert_eq!(chess.options["clock"].choices.len(), 4);
}

#[test]
fn a_sandbox_chess_set_plays_by_the_engine_rules_only() {
    let mut room = Room::new(pack("chess"), None, RoomConfig::default()).unwrap();
    room.edit(|t, _| {
        t.spawn(
            "white-queen",
            &Location::cell("board", 3, 0),
            &SpawnOptions::default(),
        )
        .unwrap();
    });
    let queen = room.table().objects(&Filter::proto("white-queen"))[0].id;
    let board = room.table().objects(&Filter::proto("board"))[0].id;
    let to = |c, r| Action::Move {
        object: queen,
        to: Location::cell("board", c, r),
    };
    assert_eq!(
        room.act("black", to(7, 7)).unwrap(),
        Verdict::Accepted,
        "no rules: any seat, any square"
    );
    assert_eq!(
        room.act(
            "white",
            Action::Move {
                object: board,
                to: Location::zone_of("taken-by-white")
            }
        )
        .unwrap(),
        Verdict::Rejected("That can't be picked up.".into())
    );
    assert!(room.can_undo("black"));
}
