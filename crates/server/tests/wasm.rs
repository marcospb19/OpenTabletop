//! A pack written in Rust and compiled to WebAssembly, played on the server like
//! any other.

mod common;
#[path = "../../script/tests/common/mod.rs"]
mod modules;

use common::{Client, TestServer, packs_folder, settings};
use opentabletop_protocol::{Location, ServerMessage, Stage};
use opentabletop_server::Packs;

const ID: &str = "org.tabletop.four-in-a-row";

/// Opens a room, and plays a game in it against the computer.
async fn play(server: &TestServer) -> Vec<String> {
    let mut room = server.room(ID, &["Ana"]).await;
    let ana = &mut room[0];
    assert!(ana.other.iter().any(|m| matches!(
        m,
        ServerMessage::Game {
            computers: true,
            ..
        }
    )));
    assert_eq!(ana.sit(Some("red")).await, Ok(()));
    assert_eq!(ana.set_computer("yellow", true).await, Ok(()));
    assert_eq!(ana.start().await, Ok(()));
    loop {
        let mine = |c: &Client| c.game.as_ref().is_some_and(|g| g.active == ["red"]);
        let over = |c: &Client| c.game.as_ref().is_some_and(|g| g.result.is_some());
        ana.until(|c| mine(c) || over(c)).await;
        if over(ana) {
            break;
        }
        let zone = "red-discs".into();
        let disc = ana.at(&Location::Zone { zone }).id.clone();
        let to = ana.hints(&disc).await.unwrap()[0].clone();
        assert_eq!(ana.drag(&disc, to).await, Ok(()));
    }
    ana.until(|c| c.stage == Some(Stage::Finished)).await;
    ana.log.clone()
}

#[tokio::test]
async fn a_folder_with_a_compiled_pack_is_served_and_played_in_two_rooms_at_once() {
    let folder = std::env::temp_dir().join(format!("opentabletop-wasm-{}", std::process::id()));
    std::fs::create_dir_all(folder.join("four-in-a-row")).unwrap();
    std::fs::write(
        folder.join("four-in-a-row.wasm"),
        modules::game("four-in-a-row"),
    )
    .unwrap();
    let red = "four-in-a-row/red.svg";
    std::fs::copy(packs_folder().join(red), folder.join(red)).unwrap();
    let packs = Packs::from_folder(&folder, settings().script).unwrap();
    std::fs::remove_dir_all(&folder).unwrap();

    let pack = packs.get(ID).unwrap();
    assert!(pack.computers);
    assert!(pack.assets.contains_key("red"), "{:?}", pack.assets);

    let server = TestServer::serving(settings(), packs).await;
    let listed = server.get("/api/packs").await;
    assert_eq!(listed[0]["name"], "Four in a Row");
    let (one, other) = tokio::join!(play(&server), play(&server));
    for log in [one, other] {
        assert!(log.iter().any(|l| l.starts_with("Yellow drops")), "{log:?}");
    }
}
