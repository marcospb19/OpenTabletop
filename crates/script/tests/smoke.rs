//! Each real pack written in TypeScript loads, and plays a little, in QuickJS.

use std::time::Instant;

use opentabletop_engine::{Action, Cell, Filter, Location, Room, RoomConfig, Rules, Verdict};
use opentabletop_script::{Limits, Pack};

const PACKS: [(&str, &str); 14] = [
    ("arcana", include_str!("packs/arcana.js")),
    ("backgammon", include_str!("packs/backgammon.js")),
    ("chess", include_str!("packs/chess.js")),
    ("crazy-eights", include_str!("packs/crazy-eights.js")),
    ("dominoes", include_str!("packs/dominoes.js")),
    ("fireworks", include_str!("packs/fireworks.js")),
    ("five-dice", include_str!("packs/five-dice.js")),
    ("four-walls", include_str!("packs/four-walls.js")),
    ("goofspiel", include_str!("packs/goofspiel.js")),
    ("hex", include_str!("packs/hex.js")),
    ("hexbugs", include_str!("packs/hexbugs.js")),
    ("loose-letters", include_str!("packs/loose-letters.js")),
    ("ludo", include_str!("packs/ludo.js")),
    ("risky-dice", include_str!("packs/risky-dice.js")),
];

fn room(name: &str) -> Room {
    let (_, js) = PACKS.iter().find(|(n, _)| *n == name).unwrap();
    let pack = Pack::load(js, Limits::default()).unwrap_or_else(|e| panic!("{name}: {e}"));
    let rules = pack.rules.map(|r| Box::new(r) as Box<dyn Rules>);
    Room::new(pack.manifest, rules, RoomConfig::default()).unwrap_or_else(|e| panic!("{name}: {e}"))
}

#[test]
fn every_pack_loads_and_sets_up() {
    for (name, _) in PACKS {
        let t = Instant::now();
        let room = room(name);
        let status = room.status(Some(&room.seats()[0])).unwrap();
        println!("{name}: {:?}, status {status:?}", t.elapsed());
        assert!(
            !room.ui(None).unwrap().is_empty() || !status.is_empty(),
            "{name}"
        );
    }
}

#[test]
fn chess_plays_e4_and_refuses_an_illegal_move() {
    let mut room = room("chess");
    let at = |room: &Room, c, r| {
        room.table()
            .grid_top("board", Cell::new(c, r))
            .unwrap()
            .unwrap()
            .id
    };
    let pawn = at(&room, 4, 1);
    let to = Location::cell("board", 4, 3);
    assert_eq!(
        room.act("white", Action::Move { object: pawn, to })
            .unwrap(),
        Verdict::Accepted
    );
    assert!(room.state()["turn"] == "black", "{}", room.state());
    let knight = at(&room, 1, 7);
    let verdict = room
        .act(
            "black",
            Action::Move {
                object: knight,
                to: Location::cell("board", 1, 5),
            },
        )
        .unwrap();
    assert!(matches!(verdict, Verdict::Rejected(_)), "{verdict:?}");
    assert_eq!(room.table().objects(&Filter::zone("board")).len(), 32);
    println!("{}", room.status(Some("white")).unwrap());
}
