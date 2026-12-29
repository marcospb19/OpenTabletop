//! What changed among the objects makes the new ones out of the old, whatever
//! the change.

use opentabletop_engine::Cell;
use opentabletop_protocol::{ClientObject, Location, ObjectsChange};

fn object(id: &str, col: i32) -> ClientObject {
    ClientObject {
        id: id.into(),
        proto: Some("tile".into()),
        owner: None,
        state: None,
        face_up: true,
        value: None,
        text: None,
        location: Location::Cell {
            zone: "board".into(),
            cell: Cell::new(col, 0),
        },
    }
}

fn many(range: std::ops::Range<i32>) -> Vec<ClientObject> {
    range.map(|i| object(&format!("{i:03}"), i)).collect()
}

#[test]
fn one_move_among_many_sends_one_object() {
    let old = many(0..144);
    let mut new = old.clone();
    new[70] = object("070", 500);
    let change = ObjectsChange::between(&old, &new).expect("much shorter than all of them");
    assert_eq!((change.gone.len(), change.now.len()), (0, 1));
    assert_eq!(change.apply(&old), new);
}

#[test]
fn objects_with_new_names_go_and_come() {
    let old = many(10..60);
    let mut new = old.clone();
    new.remove(3);
    new.push(object("005", 1));
    new.push(object("999", 2));
    new.push(object("0305", 3));
    new.sort_by(|a, b| a.id.cmp(&b.id));
    let change = ObjectsChange::between(&old, &new).unwrap();
    assert_eq!((change.gone.len(), change.now.len()), (1, 3));
    assert_eq!(change.apply(&old), new);
}

#[test]
fn a_new_order_or_mostly_new_objects_are_sent_whole() {
    let old = many(0..10);
    let mut swapped = old.clone();
    swapped.swap(2, 3);
    assert_eq!(ObjectsChange::between(&old, &swapped), None);
    assert_eq!(ObjectsChange::between(&old, &many(8..20)), None);
}
