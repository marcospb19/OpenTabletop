//! Rooms end to end: HTTP to open and join, then WebSockets, with real packs
//! running in QuickJS, and some in Wasmtime.

mod common;

use common::{Client, PATIENCE, TestServer, settings};
use opentabletop_physics::d6_face;
use opentabletop_protocol::{
    ClientAction, ClientMessage, JoinError, Location, Refusal, ServerMessage, Stage, close,
};
use opentabletop_script::Program;
use opentabletop_server::{ASSETS_PATH, Packs, PacksError, Settings};
use std::collections::HashMap;
use std::time::Duration;

fn cell(col: i32, row: i32) -> Location {
    Location::cell("board", col, row)
}

fn zone(zone: &str) -> Location {
    Location::Zone { zone: zone.into() }
}

#[tokio::test]
async fn the_server_lists_its_packs() {
    let server = TestServer::start().await;
    let packs = server.get("/api/packs").await;
    let ids: Vec<&str> = packs
        .as_array()
        .unwrap()
        .iter()
        .map(|p| p["id"].as_str().unwrap())
        .collect();
    assert_eq!(ids.len(), 16);
    assert!(ids.contains(&"org.tabletop.fireworks"), "{ids:?}");
    assert!(ids.contains(&"org.tabletop.arcana"), "{ids:?}");
    assert!(ids.contains(&"org.tabletop.goofspiel"), "{ids:?}");
    // A pack's line about where its game comes from goes out with it.
    let hexbugs = packs
        .as_array()
        .unwrap()
        .iter()
        .find(|p| p["name"] == "Hexbugs")
        .unwrap();
    assert_eq!(hexbugs["about"], "Plays like Hive, a game by John Yianni.");
    let goofspiel = packs
        .as_array()
        .unwrap()
        .iter()
        .find(|p| p["name"] == "Goofspiel")
        .unwrap();
    assert_eq!(goofspiel["minPlayers"], 2);
    assert_eq!(goofspiel["seats"][2]["name"], "Clubs");
    assert_eq!(goofspiel["options"]["ties"]["default"], "is set aside");
}

#[tokio::test]
async fn joining_is_refused_with_a_reason() {
    let server = TestServer::start().await;
    let refused = |r: Result<_, opentabletop_protocol::JoinRefused>| r.unwrap_err().error;
    assert_eq!(
        refused(server.open("org.tabletop.nope", "Ana").await),
        JoinError::NoSuchPack
    );
    assert_eq!(
        refused(server.open("org.tabletop.chess", " ").await),
        JoinError::BadNickname
    );
    let room = server.open("org.tabletop.chess", "Ana").await.unwrap();
    assert_eq!(room.code.len(), 9);
    assert_eq!(
        refused(server.join(&room.code, "ana").await),
        JoinError::NicknameTaken
    );
    assert_eq!(
        refused(server.join("BOGU-SKOD", "Ben").await),
        JoinError::NoSuchRoom
    );
    // Codes can be typed any way.
    let typed = room.code.to_lowercase().replace('-', " ");
    assert_eq!(server.join(&typed, "Ben").await.unwrap().you, 2);
}

#[tokio::test]
async fn from_the_lobby_to_a_game_of_chess() {
    let server = TestServer::start().await;
    let mut room = server
        .room("org.tabletop.chess", &["Ana", "Ben", "Cy"])
        .await;
    let [ana, ben, cy] = &mut room[..] else {
        unreachable!()
    };
    ana.until(|c| c.members.len() == 3 && c.members.iter().all(|m| m.here))
        .await;
    assert_eq!(ana.stage, Some(Stage::Lobby));
    assert_eq!(ana.host, 1);
    assert!(ana.members.iter().all(|m| m.seat.is_none()));
    assert_eq!(ana.manifest["name"], "Chess");

    // Seats, and who may start.
    assert_eq!(ana.sit(Some("white")).await, Ok(()));
    assert_eq!(ben.sit(Some("white")).await, Err(Refusal::SeatTaken));
    assert_eq!(ben.sit(Some("red")).await, Err(Refusal::NoSuchSeat));
    assert_eq!(ana.start().await, Err(Refusal::NotEnoughPlayers));
    assert_eq!(ben.sit(Some("black")).await, Ok(()));
    assert_eq!(ben.start().await, Err(Refusal::NotHost));
    let options = serde_json::json!({ "clock": "nonsense" });
    let set = |id| ClientMessage::SetOptions {
        id,
        options: options.as_object().unwrap().clone(),
    };
    assert!(matches!(
        ana.request(set).await,
        Err(Refusal::BadOptions { .. })
    ));
    assert_eq!(ana.start().await, Ok(()));
    assert_eq!(ana.start().await, Err(Refusal::NotNow));
    for c in [&mut *ana, &mut *ben, &mut *cy] {
        c.until(|c| c.game.is_some() && c.stage == Some(Stage::Playing))
            .await;
    }

    // Everyone sees the board, from their own seat, under their own names.
    let game = ana.game.clone().unwrap();
    assert_eq!((game.game, game.seat.as_deref()), (1, Some("white")));
    assert_eq!(game.active, ["white"]);
    assert_eq!(ana.objects().len(), 33);
    assert_eq!(ben.game.as_ref().unwrap().seat.as_deref(), Some("black"));
    assert_eq!(cy.game.as_ref().unwrap().seat, None);
    assert_eq!(cy.objects().len(), 33);
    assert_eq!(ana.players()["white"], "Ana");
    assert_eq!(ana.players()["black"], "Ben");
    assert!(!ana.status().is_empty());

    // A move, with hints first, by the alias Ana knows the pawn by.
    let pawn = ana.at(&cell(4, 1)).id.clone();
    let hints = ana.hints(&pawn).await.unwrap();
    assert!(hints.contains(&cell(4, 3)), "{hints:?}");
    assert_eq!(ana.drag(&pawn, cell(4, 3)).await, Ok(()));
    for c in [&mut *ana, &mut *ben, &mut *cy] {
        c.until(|c| c.game.as_ref().unwrap().active == ["black"])
            .await;
    }
    assert_eq!(ben.at(&cell(4, 3)).proto.as_deref(), Some("white-pawn"));
    assert!(ben.log.iter().any(|l| l.contains("e4")), "{:?}", ben.log);
    assert_eq!(ben.log, cy.log);

    // Refusals change nothing, and send no update.
    let sent = ben.updates.len();
    let knight = ben.at(&cell(1, 7)).id.clone();
    assert!(matches!(
        ben.drag(&knight, cell(1, 4)).await,
        Err(Refusal::Rules { .. })
    ));
    assert_eq!(
        ben.drag("nope", cell(1, 5)).await,
        Err(Refusal::NoSuchObject)
    );
    // Ana's alias for the knight means nothing to Ben, or names another piece.
    let game = ben.game_number();
    let stale = |id| ClientMessage::Act {
        id,
        game: game + 1,
        action: ClientAction::Flip {
            object: knight.clone(),
        },
    };
    assert_eq!(ben.request(stale).await, Err(Refusal::StaleGame));
    assert_eq!(cy.drag(&knight, cell(2, 5)).await, Err(Refusal::NotSeated));
    assert!(matches!(ana.undo().await, Err(Refusal::Rules { .. })));
    assert!(matches!(
        ben.ask(|id| ClientMessage::Ping { id }).await,
        ServerMessage::Pong { now: Some(_), .. }
    ));
    assert_eq!(ben.updates.len(), sent);

    assert_eq!(ben.drag(&knight, cell(2, 5)).await, Ok(()));
    ana.until(|c| c.game.as_ref().unwrap().active == ["white"])
        .await;
    // Only what changed comes again: the players haven't.
    let last = ana.updates.last().copied().unwrap();
    assert!(last < ana.updates[0], "{:?}", ana.updates);
}

#[tokio::test]
async fn goofspiel_bids_stay_secret_until_the_reveal() {
    let server = TestServer::start().await;
    let mut room = server
        .playing("org.tabletop.goofspiel", &[("Ana", "p1"), ("Ben", "p2")])
        .await;
    let [ana, ben] = &mut room[..] else {
        unreachable!()
    };
    let both = |c: &Client| c.game.as_ref().unwrap().active.len();
    assert_eq!(both(ana), 2);

    // Ben sees Ana's hand, but not its order or faces.
    let hand = ben.in_zone("hand-p1");
    assert_eq!(hand.len(), 13);
    assert!(
        hand.iter()
            .all(|o| o.proto.is_none() && o.location == zone("hand-p1"))
    );

    let king = ana
        .in_zone("hand-p1")
        .into_iter()
        .find(|o| o.proto.as_deref() == Some("KS"))
        .unwrap()
        .id
        .clone();
    assert_eq!(ana.drag(&king, zone("bid-p1")).await, Ok(()));
    ben.until(|c| c.in_zone("bid-p1").len() == 1).await;
    assert_eq!(ben.in_zone("bid-p1")[0].proto, None);
    assert_eq!(ana.in_zone("bid-p1")[0].proto.as_deref(), Some("KS"));
    assert_eq!(ben.game.as_ref().unwrap().active, ["p2"]);

    let two = ben
        .in_zone("hand-p2")
        .into_iter()
        .find(|o| o.proto.as_deref() == Some("2H"))
        .unwrap()
        .id
        .clone();
    assert_eq!(ben.drag(&two, zone("bid-p2")).await, Ok(()));
    // Both bids are shown at once; nobody may move while they are.
    ben.until(|c| c.in_zone("spent-p1").len() == 1).await;
    assert_eq!(ben.in_zone("spent-p1")[0].proto.as_deref(), Some("KS"));
    assert!(ben.game.as_ref().unwrap().active.is_empty());
    // The pause runs out on the server's clock, and the next prize is turned up.
    ana.until(|c| c.game.as_ref().unwrap().active.len() == 2)
        .await;
    assert_eq!(ana.in_zone("won-p1").len(), 1);
    assert!(
        ana.log.iter().any(|l| l.contains("Spades")),
        "{:?}",
        ana.log
    );
}

#[tokio::test]
async fn dice_land_on_their_own_and_moves_can_be_taken_back() {
    let server = TestServer::start().await;
    let mut room = server
        .playing(
            "org.tabletop.backgammon",
            &[("Ana", "white"), ("Ben", "black")],
        )
        .await;
    let [ana, ben] = &mut room[..] else {
        unreachable!()
    };
    let active = ana.game.as_ref().unwrap().active.clone();
    let (player, other) = if active[0] == "white" {
        (ana, ben)
    } else {
        (ben, ana)
    };
    assert_eq!(player.press("roll").await, Ok(()));
    // Each player's die is in the air for everyone, a throw of its own, then lands.
    let rolling = |c: &Client| c.game.as_ref().unwrap().rolling.clone().unwrap_or_default();
    player.until(|c| rolling(c).len() == 2).await;
    for throw in rolling(player) {
        assert_eq!((throw.dice.len(), throw.paths.len()), (1, 1));
        assert!(throw.paths[0].len() > 5);
    }
    // Where each die's last path ended. A tied opening roll is thrown again as it
    // lands: follow it to the last.
    let mut landed = HashMap::new();
    loop {
        let throws = rolling(player);
        if throws.is_empty() {
            break;
        }
        for throw in &throws {
            landed.insert(throw.dice[0].clone(), *throw.paths[0].last().unwrap());
        }
        let now: Vec<_> = throws.iter().map(|t| t.start).collect();
        player
            .until(|c| rolling(c).iter().map(|t| t.start).ne(now.iter().copied()))
            .await;
    }
    // Each shows the value it landed on, in the row of whoever starts.
    let starter = player.game.as_ref().unwrap().active[0].clone();
    let row = format!("row-{starter}");
    let dice: Vec<_> = player.in_zone(&row).into_iter().cloned().collect();
    assert_eq!(dice.len(), 2, "{dice:?}");
    for die in &dice {
        assert_eq!(Some(d6_face(&landed[&die.id])), die.value, "{}", die.id);
    }
    other
        .until(|c| rolling(c).is_empty() && c.in_zone(&row).len() == 2)
        .await;
    let player = if player.game.as_ref().unwrap().seat.as_deref() == Some(&starter) {
        player
    } else {
        other
    };

    // Some checker can move: move it, and take that back.
    let mut moved = None;
    for object in player.objects().to_vec() {
        if let Ok(hints) = player.hints(&object.id).await
            && let Some(to) = hints.first()
        {
            assert_eq!(player.drag(&object.id, to.clone()).await, Ok(()));
            moved = Some(object);
            break;
        }
    }
    let Some(moved) = moved else {
        // Rarely, a roll has no moves at all.
        return;
    };
    player.until(|c| c.game.as_ref().unwrap().can_undo).await;
    assert_eq!(player.undo().await, Ok(()));
    player
        .until(|c| {
            c.objects()
                .iter()
                .any(|o| o.id == moved.id && o.location == moved.location)
        })
        .await;
}

#[tokio::test]
async fn reconnecting_gets_everything_again() {
    let server = TestServer::start().await;
    let mut room = server
        .playing("org.tabletop.chess", &[("Ana", "white"), ("Ben", "black")])
        .await;
    let pawn = room[0].at(&cell(3, 1)).id.clone();
    room[0].drag(&pawn, cell(3, 3)).await.unwrap();

    // A second connection with the same token takes over.
    let joined = room[1].joined.clone();
    let mut again = Client::connect(&server, joined).await;
    assert_eq!(room[1].closed().await, Some(close::REPLACED));
    again.until(|c| c.game.is_some()).await;
    again
        .until(|c| c.log.iter().any(|l| l.contains("d4")))
        .await;
    assert_eq!(again.objects().len(), 33);
    assert_eq!(again.at(&cell(3, 3)).proto.as_deref(), Some("white-pawn"));
}

#[tokio::test]
async fn strangers_and_nonsense_are_turned_away() {
    let server = TestServer::start().await;
    let mut room = server.room("org.tabletop.chess", &["Ana"]).await;

    // A token that isn't the room's.
    let mut joined = room[0].joined.clone();
    joined.token.0 = "0".repeat(48);
    let mut socket = Client::socket(&server).await;
    let hello = ClientMessage::Hello {
        code: joined.code.clone(),
        token: joined.token.clone(),
    };
    let text = serde_json::to_string(&hello).unwrap();
    use futures_util::{SinkExt, StreamExt};
    use tokio_tungstenite::tungstenite::Message;
    socket.send(Message::Text(text.into())).await.unwrap();
    let close = loop {
        match socket.next().await {
            Some(Ok(Message::Close(frame))) => break frame.map(|f| u16::from(f.code)),
            Some(Ok(_)) => continue,
            _ => break None,
        }
    };
    assert_eq!(close, Some(close::NO_ENTRY));

    // A message that isn't one is refused, by its number if it has one.
    let ana = &mut room[0];
    ana.send_raw(r#"{"type": "dance", "id": 7}"#).await;
    ana.until(|c| {
        c.other.iter().any(|m| {
            *m == ServerMessage::Refused {
                id: Some(7),
                reason: Refusal::Malformed,
            }
        })
    })
    .await;
    // Hello twice isn't allowed.
    ana.send(&hello).await;
    ana.until(|c| {
        c.other.iter().any(|m| {
            matches!(
                m,
                ServerMessage::Refused {
                    id: None,
                    reason: Refusal::NotNow
                }
            )
        })
    })
    .await;
}

#[tokio::test]
async fn the_host_can_leave_and_the_last_one_out_closes_the_room() {
    let server = TestServer::start().await;
    let mut room = server.room("org.tabletop.goofspiel", &["Ana", "Ben"]).await;
    let code = room[0].joined.code.clone();
    room[0].send(&ClientMessage::Leave).await;
    assert_eq!(room[0].closed().await, Some(close::LEFT));
    room[1].until(|c| c.members.len() == 1).await;
    assert_eq!(room[1].host, 2);
    assert_eq!(room[1].sit(Some("p1")).await, Ok(()));
    room[1].send(&ClientMessage::Leave).await;
    assert_eq!(room[1].closed().await, Some(close::LEFT));
    tokio::time::sleep(Duration::from_millis(50)).await;
    let refused = server.join(&code, "Cy").await.unwrap_err();
    assert_eq!(refused.error, JoinError::NoSuchRoom);
}

#[tokio::test]
async fn whoever_takes_over_a_seat_plays_under_their_own_name() {
    let server = TestServer::start().await;
    let mut room = server
        .room("org.tabletop.chess", &["Ana", "Ben", "Cy"])
        .await;
    let [ana, ben, cy] = &mut room[..] else {
        unreachable!()
    };
    assert_eq!(ana.sit(Some("white")).await, Ok(()));
    assert_eq!(ben.sit(Some("black")).await, Ok(()));
    assert_eq!(ana.start().await, Ok(()));
    let black = |c: &Client| {
        let players = c.game.as_ref()?.players.as_ref()?;
        players.get("black").cloned()
    };
    cy.until(|c| black(c).as_deref() == Some("Ben")).await;
    ben.send(&ClientMessage::Leave).await;
    cy.until(|c| c.members.len() == 2).await;
    assert_eq!(cy.sit(Some("black")).await, Ok(()));
    ana.until(|c| black(c).as_deref() == Some("Cy")).await;
}

/// A pack with a button that breaks its rules, and one that works.
const BROKEN: &str = r##"var pack = { default: {
  manifest: {
    "id": "org.tabletop.broken", "name": "Broken", "version": "0.0.0", "sdk": 0,
    "seats": [{"id": "a", "name": "A", "color": "#f00", "side": 0}],
    "assets": {},
    "prototypes": {"token": {"appearance": {"shape": "token", "diameter": 2, "height": 0.5}}},
    "zones": {"table": {"kind": "area", "at": [0, 0], "size": [20, 10]}},
    "objects": [{"proto": "token", "at": {"zone": "table"}}]
  },
  rules: {
    setup: () => ({ n: 0 }),
    handle(intent, ctx) {
      if (intent.button === "boom") ctx.state.missing.n++;
      if (intent.button === "loop") for (;;) {}
      ctx.state.n++;
      ctx.log("pressed " + ctx.state.n);
    },
    status: (seat, ctx) => "pressed " + ctx.state.n,
    ui: () => [{ id: "p", place: "bottom", body: ["boom", "loop", "go"].map(
      (id) => ({ kind: "button", id, label: id })) }],
  },
} };"##;

#[tokio::test]
async fn a_broken_pack_changes_nothing_and_the_room_goes_on() {
    let mut settings = settings();
    settings.script.hook = Duration::from_millis(100);
    let server = TestServer::with(settings, &[("broken", BROKEN.to_owned())]).await;
    let mut room = server.playing("org.tabletop.broken", &[("Ana", "a")]).await;
    let ana = &mut room[0];
    let Err(Refusal::Broken { reason }) = ana.press("boom").await else {
        panic!("not refused as broken");
    };
    assert!(reason.contains("TypeError"), "{reason}");
    let Err(Refusal::Broken { reason }) = ana.press("loop").await else {
        panic!("not refused as broken");
    };
    assert!(reason.contains("took longer"), "{reason}");
    assert_eq!(ana.press("go").await, Ok(()));
    ana.until(|c| c.status() == "pressed 1").await;
    assert_eq!(ana.log, ["pressed 1"]);
}

#[tokio::test]
async fn a_finished_match_can_be_played_again_with_other_players() {
    let server = TestServer::start().await;
    let mut room = server
        .playing("org.tabletop.chess", &[("Ana", "white"), ("Ben", "black")])
        .await;
    let cy = server.join(&room[0].joined.code, "Cy").await.unwrap();
    room.push(Client::connect(&server, cy).await);
    let [ana, ben, cy] = &mut room[..] else {
        unreachable!()
    };

    // Ben leaves mid-game. His seat waits, and Cy takes it.
    assert_eq!(cy.sit(Some("white")).await, Err(Refusal::SeatTaken));
    ben.send(&ClientMessage::Leave).await;
    assert_eq!(ben.closed().await, Some(close::LEFT));
    assert_eq!(ana.sit(None).await, Err(Refusal::NotNow));
    assert_eq!(cy.sit(Some("black")).await, Ok(()));
    cy.until(|c| c.game.as_ref().unwrap().seat.as_deref() == Some("black"))
        .await;

    // Fool's mate.
    for (player, from, to) in [
        (0, (5, 1), (5, 2)),
        (1, (4, 6), (4, 4)),
        (0, (6, 1), (6, 3)),
        (1, (3, 7), (7, 3)),
    ] {
        let mover = if player == 0 { &mut *ana } else { &mut *cy };
        let turn = if player == 0 { "white" } else { "black" };
        mover
            .until(|c| c.game.as_ref().unwrap().active == [turn])
            .await;
        let piece = mover.at(&cell(from.0, from.1)).id.clone();
        assert_eq!(mover.drag(&piece, cell(to.0, to.1)).await, Ok(()));
    }
    ana.until(|c| c.stage == Some(Stage::Finished) && c.game.as_ref().unwrap().result.is_some())
        .await;
    let result = ana.game.as_ref().unwrap().result.clone().unwrap();
    assert_eq!(result.winners, ["black"]);
    let queen = ana.at(&cell(7, 3)).id.clone();
    assert_eq!(ana.drag(&queen, cell(7, 4)).await, Err(Refusal::NotNow));

    // Between matches, anyone may sit anywhere free; then a fresh board.
    assert_eq!(ana.sit(Some("black")).await, Err(Refusal::SeatTaken));
    assert_eq!(cy.sit(Some("white")).await, Err(Refusal::SeatTaken));
    assert_eq!(ana.sit(None).await, Ok(()));
    assert_eq!(cy.sit(Some("white")).await, Ok(()));
    assert_eq!(ana.sit(Some("black")).await, Ok(()));
    assert_eq!(ana.start().await, Ok(()));
    ana.until(|c| c.game_number() == 2 && c.stage == Some(Stage::Playing))
        .await;
    let game = ana.game.clone().unwrap();
    assert_eq!((game.seat.as_deref(), game.result), (Some("black"), None));
    assert_eq!(ana.players()["white"], "Cy");
    assert_eq!(ana.at(&cell(3, 7)).proto.as_deref(), Some("black-queen"));
    assert!(ana.log.len() < 4, "{:?}", ana.log);
}

#[tokio::test]
async fn dice_lie_where_they_land_until_they_move() {
    let rules = r#"{
      setup(ctx) { ctx.setActive(["c"]); return {}; },
      handle(intent, { table }) {
        if (intent.kind === "button") table.roll(table.objects({ zone: "tray" }).map((d) => d.id));
      },
      hints: () => [{ zone: "right" }],
      ui: () => [{ id: "p", place: "bottom", body: [{ kind: "button", id: "roll", label: "Roll" }] }],
      bot: () => null,
    }"#;
    let (_server, mut ana) = with_computers(rules, 5, &["a"]).await;
    assert_eq!(ana.start().await, Ok(()));
    ana.until(|c| c.game.is_some()).await;
    let poses = |c: &Client| c.game.as_ref().unwrap().poses.clone().unwrap_or_default();
    let rolling = |c: &Client| c.game.as_ref().unwrap().rolling.clone().unwrap_or_default();
    assert!(poses(&ana).is_empty(), "nothing has been thrown yet");

    assert_eq!(ana.press("roll").await, Ok(()));
    ana.until(|c| rolling(c).is_empty() && poses(c).len() == 2)
        .await;
    for die in ana.in_zone("tray") {
        assert_eq!(d6_face(&poses(&ana)[&die.id]), die.value.unwrap());
    }

    // Kept: no longer where it landed.
    let kept = ana.in_zone("tray")[0].id.clone();
    let to = Location::Zone {
        zone: "right".into(),
    };
    assert_eq!(ana.drag(&kept, to).await, Ok(()));
    ana.until(|c| poses(c).len() == 1).await;
    assert!(!poses(&ana).contains_key(&kept));

    // The next throw bounces off nothing kept, and lands the other.
    assert_eq!(ana.press("roll").await, Ok(()));
    ana.until(|c| !rolling(c).is_empty()).await;
    assert_eq!(rolling(&ana)[0].dice.len(), 1);
    assert!(poses(&ana).is_empty(), "thrown dice aren't lying anywhere");
    ana.until(|c| rolling(c).is_empty() && poses(c).len() == 1)
        .await;
    assert!(!poses(&ana).contains_key(&kept));
}

/// Where the middle of Risky Dice's tray is in the box on `side`, `out` from the table's middle.
fn risky_tray(side: f32, out: f32) -> [f32; 2] {
    let a = -side.to_radians();
    let (x, z) = (3.7, out);
    [x * a.cos() + z * a.sin(), -x * a.sin() + z * a.cos()]
}

/// Throws all six of whoever's turn it is, `seat`, and checks they land in its box's
/// tray: at `side`, `out` from the middle, and turned to face that side.
async fn risky_throw(client: &mut Client, seat: &str, side: f32, out: f32) {
    let tray = format!("tray-{seat}");
    client.until(|c| c.status().contains("Your turn")).await;
    assert_eq!(client.press("roll").await, Ok(()));
    let mine =
        |c: &Client| -> Vec<String> { c.in_zone(&tray).iter().map(|o| o.id.clone()).collect() };
    let landed = |c: &Client| {
        let poses = c.game.as_ref().unwrap().poses.clone().unwrap_or_default();
        let dice: Vec<[f32; 7]> = mine(c)
            .iter()
            .filter_map(|d| poses.get(d).copied())
            .collect();
        (dice.len() == 6).then_some(dice)
    };
    client
        .until(|c| c.status() != "Rolling…" && landed(c).is_some())
        .await;
    let at = risky_tray(side, out);
    let a = side.to_radians();
    for pose in landed(client).unwrap() {
        let (dx, dz) = (pose[0] - at[0], pose[2] - at[1]);
        // In the box's own frame: across it, and toward its player.
        let (across, along) = (dx * a.cos() + dz * a.sin(), -dx * a.sin() + dz * a.cos());
        assert!(
            across.abs() < 11.6 / 2.0 && along.abs() < 18.8 / 2.0,
            "{seat} at {side}: {pose:?}"
        );
        // On its floor, 0.1 thick, or on another die.
        assert!(pose[1] > 1.25, "{seat} at {side}: {pose:?}");
    }
}

/// Ends the turn of whoever is choosing: a 1 or a 5, or three of a kind, and secure.
/// Or they went bust, and it's over already.
async fn risky_secure(client: &mut Client, seat: &str) {
    if !client.status().starts_with("Pick dice") {
        return;
    }
    let dice: Vec<(String, u32)> = client
        .in_zone(&format!("tray-{seat}"))
        .iter()
        .map(|o| (o.id.clone(), o.value.unwrap()))
        .collect();
    let single = dice
        .iter()
        .find(|(_, v)| *v == 1 || *v == 5)
        .map(|d| vec![d.0.clone()]);
    let three = || {
        (1..=6)
            .map(|n| {
                dice.iter()
                    .filter(|(_, v)| *v == n)
                    .map(|d| d.0.clone())
                    .take(3)
                    .collect::<Vec<_>>()
            })
            .find(|same| same.len() == 3)
    };
    let to = Location::Zone {
        zone: format!("selected-{seat}"),
    };
    for die in single
        .or_else(three)
        .expect("a roll that isn't a bust scores")
    {
        assert_eq!(client.drag(&die, to.clone()).await, Ok(()));
    }
    client
        .until(|c| c.status().starts_with("Roll on") || c.status().starts_with("Secure"))
        .await;
    assert_eq!(client.press("secure").await, Ok(()));
}

#[tokio::test]
async fn dice_land_in_the_throwers_own_box_on_whichever_side_it_is() {
    let server = TestServer::start().await;
    // Who sits where, in the order of their turns, and how far from the middle their
    // boxes are. Two face each other, a quarter of a box nearer than four; three sit
    // 120° apart. The first seat taken stays on its side.
    for (players, out) in [
        (vec![("Ana", "p3", 90.0), ("Ben", "p4", 270.0)], 16.65),
        (vec![("Ana", "p1", 0.0), ("Ben", "p3", 180.0)], 16.65),
        (
            vec![
                ("Ana", "p1", 0.0),
                ("Ben", "p2", 240.0),
                ("Cy", "p3", 120.0),
            ],
            22.0,
        ),
        (
            vec![
                ("Ana", "p1", 0.0),
                ("Ben", "p2", 180.0),
                ("Cy", "p3", 90.0),
                ("Di", "p4", 270.0),
            ],
            22.0,
        ),
    ] {
        let seats: Vec<(&str, &str)> = players
            .iter()
            .map(|&(name, seat, _)| (name, seat))
            .collect();
        let mut room = server.playing("org.tabletop.risky-dice", &seats).await;
        let boxes = |c: &Client| {
            c.objects()
                .iter()
                .filter(|o| o.proto.as_deref() == Some("floor"))
                .count()
        };
        assert_eq!(boxes(&room[0]), players.len());
        for (i, &(_, seat, side)) in players.iter().enumerate() {
            risky_throw(&mut room[i], seat, side, out).await;
            risky_secure(&mut room[i], seat).await;
        }
    }
}

#[tokio::test]
async fn dice_a_game_lines_up_once_they_land_lie_there_instead() {
    let server = TestServer::start().await;
    let mut room = server
        .playing("org.tabletop.five-dice", &[("Ana", "p1")])
        .await;
    let ana = &mut room[0];
    assert_eq!(ana.press("roll").await, Ok(()));
    ana.until(|c| {
        let game = c.game.as_ref().unwrap();
        game.rolling.as_ref().is_none_or(Vec::is_empty)
            && c.objects().iter().filter(|o| o.value.is_some()).count() == 5
    })
    .await;
    assert!(
        ana.game
            .as_ref()
            .unwrap()
            .poses
            .clone()
            .unwrap_or_default()
            .is_empty()
    );
}

#[tokio::test]
async fn things_put_down_loose_lie_on_what_is_under_them() {
    let server = TestServer::start().await;
    let poses = |c: &Client| c.game.as_ref().unwrap().poses.clone().unwrap_or_default();
    let hand =
        |c: &Client| -> Vec<String> { c.in_zone("hand-p1").iter().map(|o| o.id.clone()).collect() };
    let turn = |p: &[f32; 7]| (-2.0 * p[4].atan2(p[6]).to_degrees()).rem_euclid(360.0);
    let near = |a: f32, b: f32| (a - b).abs() < 0.03;

    // By the rules, cards only go to bids.
    let mut ruled = server
        .playing("org.tabletop.goofspiel", &[("Ana", "p1"), ("Ben", "p2")])
        .await;
    let card = hand(&ruled[0])[0].clone();
    assert!(matches!(
        ruled[0].put(&card, [10.0, 0.0], 0.0).await,
        Err(Refusal::Rules { .. })
    ));

    // Without them, anything goes anywhere.
    let mut room = server.room("org.tabletop.goofspiel", &["Ana", "Ben"]).await;
    assert_eq!(room[1].set_rules(false).await, Err(Refusal::NotHost));
    room[0].set_rules(false).await.unwrap();
    for (client, seat) in room.iter_mut().zip(["p1", "p2"]) {
        client.sit(Some(seat)).await.unwrap();
    }
    room[0].start().await.unwrap();
    for client in &mut room {
        client.until(|c| c.game.is_some()).await;
    }
    let [ana, ben] = &mut room[..] else {
        unreachable!()
    };
    let cards = hand(ana);
    assert_eq!(ana.put(&cards[0], [10.0, 0.0], 90.0).await, Ok(()));
    ana.until(|c| poses(c).len() == 1).await;
    let first = poses(ana)[&cards[0]];
    assert!(
        near(first[0], 10.0) && near(first[2], 0.0) && near(first[1], 0.03),
        "{first:?}"
    );
    assert!((turn(&first) - 90.0).abs() < 0.5, "{first:?}");

    // A card on a card lies on it.
    assert_eq!(ana.put(&cards[1], [11.0, 1.0], 0.0).await, Ok(()));
    ana.until(|c| poses(c).len() == 2).await;
    let second = poses(ana)[&cards[1]];
    assert!(near(second[1], 0.09), "{second:?}");
    // Everyone sees it so.
    ben.until(|c| poses(c).len() == 2).await;
    let mut heights: Vec<f32> = poses(ben).values().map(|p| p[1]).collect();
    heights.sort_by(f32::total_cmp);
    assert!(
        near(heights[0], 0.03) && near(heights[1], 0.09),
        "{heights:?}"
    );

    // Taken from under it, it comes down onto the cloth.
    assert_eq!(ana.put(&cards[0], [-20.0, 0.0], 0.0).await, Ok(()));
    ana.until(|c| poses(c).get(&cards[0]).is_some_and(|p| p[0] < -19.0))
        .await;
    let second = poses(ana)[&cards[1]];
    assert!(near(second[1], 0.03) && near(second[0], 11.0), "{second:?}");

    // Back in a hand, it lies nowhere.
    assert_eq!(ana.drag(&cards[1], zone("hand-p1")).await, Ok(()));
    ana.until(|c| poses(c).len() == 1).await;
}

#[tokio::test]
async fn a_packs_assets_are_served_under_their_content() {
    let server = TestServer::start().await;
    let chess = &server.room("org.tabletop.chess", &["Ana"]).await[0];
    // The cover, the board and twelve pieces, each where the room says.
    assert_eq!(chess.assets.len(), 14, "{:?}", chess.assets);
    let board = &chess.assets["board"];
    assert!(
        board.starts_with("/api/assets/") && board.ends_with(".svg"),
        "{board}"
    );
    let response = server
        .http
        .get(format!("http://{}{board}", server.address))
        .send()
        .await
        .unwrap();
    assert_eq!(response.status(), 200);
    let header = |name: &str| response.headers()[name].to_str().unwrap().to_owned();
    assert_eq!(header("content-type"), "image/svg+xml");
    assert!(header("cache-control").contains("immutable"));
    assert_eq!(header("x-content-type-options"), "nosniff");
    assert!(header("content-security-policy").contains("sandbox"));
    let file = std::fs::read(common::packs_folder().join("chess/board.svg")).unwrap();
    assert_eq!(response.bytes().await.unwrap(), file);
    let knight = &chess.assets["white-knight"];
    let response = server
        .http
        .get(format!("http://{}{knight}", server.address))
        .send()
        .await
        .unwrap();
    assert_eq!(response.headers()["content-type"], "model/gltf-binary");
    assert_eq!(&response.bytes().await.unwrap()[..4], b"glTF");

    // Nothing else is there.
    for path in ["/api/assets/nothing.svg", "/api/assets/..%2F..%2Fchess.js"] {
        let response = server
            .http
            .get(format!("http://{}{path}", server.address))
            .send()
            .await
            .unwrap();
        assert_eq!(response.status(), 404, "{path}");
    }
    // A pack has only its own.
    let dice = &server.room("org.tabletop.five-dice", &["Ana"]).await[0];
    assert_eq!(
        dice.assets.keys().collect::<Vec<_>>(),
        ["cover", "felt", "tray"]
    );
}

/// A pack whose one asset is at `path`.
fn with_asset(path: &str) -> String {
    BROKEN.replacen(
        r#""assets": {}"#,
        &format!(r#""assets": {{"art": {{"kind": "image", "path": "{path}"}}}}"#),
        1,
    )
}

#[test]
fn packs_keep_to_their_own_folders_and_files() {
    let folder = std::env::temp_dir().join(format!("opentabletop-assets-{}", std::process::id()));
    std::fs::create_dir_all(folder.join("art")).unwrap();
    std::fs::write(folder.join("art/token.svg"), "<svg/>").unwrap();
    let load = |path: &str| {
        let source = with_asset(path);
        Packs::load_from(
            [(
                "test",
                Program::Script(source.into()),
                Some(folder.as_path()),
            )],
            settings().script,
        )
    };
    for bad in [
        "../secret.png",
        "/etc/passwd.png",
        "art/../../x.png",
        "art\\\\token.svg",
        "art/token.exe",
        "",
    ] {
        let Err(error) = load(bad) else {
            panic!("{bad:?} was let through")
        };
        assert!(
            matches!(error, PacksError::Asset { .. }),
            "{bad:?}: {error}"
        );
    }
    // A file that isn't there: the client draws its own.
    let packs = load("art/missing.svg").unwrap();
    assert!(packs.get("org.tabletop.broken").unwrap().assets.is_empty());
    let packs = load("art/token.svg").unwrap();
    let url = &packs.get("org.tabletop.broken").unwrap().assets["art"];
    let file = packs.file(url.strip_prefix(ASSETS_PATH).unwrap()).unwrap();
    assert_eq!(
        (&file.bytes[..], file.content_type),
        (&b"<svg/>"[..], "image/svg+xml")
    );
    std::fs::remove_dir_all(&folder).unwrap();
}

#[tokio::test]
async fn the_host_chooses_the_game_inside_the_room_and_everyone_follows() {
    let server = TestServer::start().await;
    let joined = server.open_empty("Ana").await.unwrap();
    let code = joined.code.clone();
    let mut ana = Client::connect(&server, joined).await;
    let mut ben = Client::connect(&server, server.join(&code, "Ben").await.unwrap()).await;
    ana.until(|c| c.members.len() == 2 && c.members.iter().all(|m| m.here))
        .await;
    assert!(ana.manifest.is_null());
    assert_eq!(ana.stage, Some(Stage::Lobby));

    // Anyone with the code may look in, without joining.
    let (status, info) = server.peek(&code.to_lowercase()).await;
    assert_eq!(status, 200);
    assert_eq!(
        info,
        serde_json::json!({
            "code": code, "game": null, "stage": "lobby", "host": "Ana",
            "members": ["Ana", "Ben"], "full": false,
        })
    );
    let (status, info) = server.peek("ZZZZ-ZZZZ").await;
    assert_eq!(
        (status, &info["error"]),
        (404, &serde_json::json!("no_such_room"))
    );

    // Without a game there's nowhere to sit and nothing to start.
    assert_eq!(ben.sit(Some("white")).await, Err(Refusal::NoSuchSeat));
    assert_eq!(ana.start().await, Err(Refusal::NotNow));
    assert_eq!(
        ben.choose_game(Some("org.tabletop.chess")).await,
        Err(Refusal::NotHost)
    );
    assert_eq!(
        ana.choose_game(Some("org.tabletop.nope")).await,
        Err(Refusal::NoSuchPack)
    );

    // The host chooses; everyone is told, and can sit.
    assert_eq!(ana.choose_game(Some("org.tabletop.chess")).await, Ok(()));
    ben.until(|c| c.manifest["name"] == "Chess").await;
    assert!(ben.assets.contains_key("board"));
    assert_eq!(server.peek(&code).await.1["game"], "Chess");
    assert_eq!(ana.sit(Some("white")).await, Ok(()));
    assert_eq!(ben.sit(Some("black")).await, Ok(()));
    assert_eq!(ana.start().await, Ok(()));
    ben.until(|c| c.game.is_some()).await;
    assert_eq!(ben.game_number(), 1);

    // The host takes everyone back to the room, in their seats.
    assert_eq!(ben.end_game().await, Err(Refusal::NotHost));
    assert_eq!(ana.end_game().await, Ok(()));
    ben.until(|c| c.stage == Some(Stage::Lobby)).await;
    assert!(ben.members.iter().all(|m| m.seat.is_some()));
    assert_eq!(ana.end_game().await, Err(Refusal::NotNow));
    assert_eq!(ana.start().await, Ok(()));
    ben.until(|c| c.game.as_ref().is_some_and(|g| g.game == 2))
        .await;

    // Another game, mid-match: the table and the seats go with the old one.
    assert_eq!(
        ana.choose_game(Some("org.tabletop.goofspiel")).await,
        Ok(())
    );
    ben.until(|c| c.manifest["name"] == "Goofspiel" && c.stage == Some(Stage::Lobby))
        .await;
    assert!(ben.game.is_none());
    assert!(ben.members.iter().all(|m| m.seat.is_none()));
    assert_eq!(ben.sit(Some("white")).await, Err(Refusal::NoSuchSeat));
    assert_eq!(ana.sit(Some("p1")).await, Ok(()));
    assert_eq!(ben.sit(Some("p2")).await, Ok(()));
    assert_eq!(ana.start().await, Ok(()));
    // Games are counted in the room, whatever they were.
    ben.until(|c| c.game.as_ref().is_some_and(|g| g.game == 3))
        .await;

    // And back to choosing.
    assert_eq!(ana.choose_game(None).await, Ok(()));
    ben.until(|c| c.manifest.is_null() && c.stage == Some(Stage::Lobby))
        .await;
    assert!(server.peek(&code).await.1["game"].is_null());
}

#[tokio::test]
async fn a_computer_takes_a_seat_and_plays_to_the_end() {
    let server = TestServer::start().await;
    let mut room = server
        .room("org.tabletop.four-in-a-row", &["Ana", "Ben"])
        .await;
    let code = room[0].joined.code.clone();
    let [ana, ben] = &mut room[..] else { panic!() };
    let has_computers = |c: &Client| {
        c.other
            .iter()
            .any(|m| matches!(m, ServerMessage::Game { computers, .. } if *computers))
    };
    assert!(has_computers(ana));

    // The host seats it; it's no guest: it doesn't count, and can't be sat on.
    assert_eq!(ben.set_computer("red", true).await, Err(Refusal::NotHost));
    assert_eq!(
        ana.set_computer("blue", true).await,
        Err(Refusal::NoSuchSeat)
    );
    assert_eq!(ana.set_computer("yellow", true).await, Ok(()));
    assert_eq!(
        ana.set_computer("yellow", true).await,
        Err(Refusal::SeatTaken)
    );
    assert_eq!(ben.sit(Some("yellow")).await, Err(Refusal::SeatTaken));
    assert_eq!(
        server.peek(&code).await.1["members"],
        serde_json::json!(["Ana", "Ben"])
    );
    let computer = ana.members.iter().find(|m| m.computer).unwrap();
    assert_eq!(computer.nickname, "Computer");
    assert_eq!(computer.seat.as_deref(), Some("yellow"));
    assert!(computer.here);

    // Without rules it has nothing to go by; and it goes when asked to.
    assert_eq!(ana.set_rules(false).await, Ok(()));
    assert!(ana.members.iter().all(|m| !m.computer));
    assert_eq!(ana.set_computer("yellow", true).await, Err(Refusal::NotNow));
    assert_eq!(ana.set_rules(true).await, Ok(()));
    assert_eq!(ana.set_computer("red", true).await, Ok(()));
    assert_eq!(ana.set_computer("red", false).await, Ok(()));
    assert!(ana.members.iter().all(|m| !m.computer));

    // It answers each of Ana's moves, until someone wins or the frame is full.
    assert_eq!(ana.sit(Some("red")).await, Ok(()));
    assert_eq!(
        ana.set_computer("red", false).await,
        Err(Refusal::SeatTaken)
    );
    assert_eq!(ana.set_computer("yellow", true).await, Ok(()));
    assert_eq!(ana.start().await, Ok(()));
    ana.until(|c| c.game.is_some()).await;
    let players = ana.game.as_ref().unwrap().players.clone().unwrap();
    assert_eq!(players["yellow"], "Computer");
    loop {
        let mine = |c: &Client| c.game.as_ref().is_some_and(|g| g.active == ["red"]);
        let over = |c: &Client| c.game.as_ref().is_some_and(|g| g.result.is_some());
        ana.until(|c| mine(c) || over(c)).await;
        if over(ana) {
            break;
        }
        let disc = ana.at(&zone("red-discs")).id.clone();
        let to = ana.hints(&disc).await.unwrap()[0].clone();
        assert_eq!(ana.drag(&disc, to).await, Ok(()));
    }
    ana.until(|c| c.stage == Some(Stage::Finished)).await;
    assert!(ana.log.iter().any(|l| l.starts_with("Yellow drops")));

    // It stays for another, and leaves when the game changes.
    assert_eq!(ana.start().await, Ok(()));
    assert_eq!(ana.choose_game(Some("org.tabletop.chess")).await, Ok(()));
    assert!(ana.members.iter().all(|m| !m.computer));
    assert!(!has_computers_now(ana));
    assert_eq!(ana.set_computer("white", true).await, Err(Refusal::NotNow));
}

/// Whether the game the room is set up for has computer players.
fn has_computers_now(client: &Client) -> bool {
    let last = client.other.iter().rev().find_map(|m| match m {
        ServerMessage::Game { computers, .. } => Some(*computers),
        _ => None,
    });
    last.expect("the server told of a game")
}

#[tokio::test]
async fn a_room_with_only_computers_left_closes_and_never_makes_one_the_host() {
    let server = TestServer::start().await;
    let mut room = server
        .room("org.tabletop.four-in-a-row", &["Ana", "Ben"])
        .await;
    let code = room[0].joined.code.clone();
    assert_eq!(room[0].set_computer("red", true).await, Ok(()));
    assert_eq!(room[0].set_computer("yellow", true).await, Ok(()));
    let names = |c: &Client| -> Vec<String> {
        let computers = c.members.iter().filter(|m| m.computer);
        computers.map(|m| m.nickname.clone()).collect()
    };
    assert_eq!(names(&room[0]), ["Computer", "Computer 2"]);
    // Someone has to play: two computers don't on their own, not even for another game.
    assert_eq!(room[0].start().await, Err(Refusal::NotEnoughPlayers));
    assert_eq!(room[0].set_computer("red", false).await, Ok(()));
    assert_eq!(room[0].sit(Some("red")).await, Ok(()));
    assert_eq!(room[0].start().await, Ok(()));
    assert_eq!(room[0].end_game().await, Ok(()));
    assert_eq!(room[0].sit(None).await, Ok(()));
    assert_eq!(room[0].set_computer("red", true).await, Ok(()));
    assert_eq!(room[0].start().await, Err(Refusal::NotEnoughPlayers));

    room[0].send(&ClientMessage::Leave).await;
    let ben = room[1].joined.you;
    room[1].until(|c| c.host == ben).await;
    room[1].send(&ClientMessage::Leave).await;
    assert_eq!(room[1].closed().await, Some(close::LEFT));
    tokio::time::sleep(Duration::from_millis(100)).await;
    assert_eq!(server.peek(&code).await.0, 404);
}

/// A pack for two or three with two tokens on the left, two in A's hand, two dice, and these rules.
fn small_pack(rules: &str) -> String {
    let manifest = r##"{
      id: "org.tabletop.small", name: "Small", version: "0.0.0", sdk: 0, minPlayers: 2,
      seats: [
        { id: "a", name: "A", color: "#f00", side: 0 },
        { id: "b", name: "B", color: "#00f", side: 180 },
        { id: "c", name: "C", color: "#0f0", side: 90 },
      ],
      assets: {},
      prototypes: {
        token: { appearance: { shape: "token", diameter: 2, height: 0.5 } },
        die: { appearance: { shape: "die", sides: 6, size: 1.6 } },
      },
      zones: {
        left: { kind: "area", at: [-10, 0], size: [8, 8] },
        right: { kind: "area", at: [10, 0], size: [8, 8] },
        tray: { kind: "area", at: [0, 10], size: [8, 8] },
        hand: { kind: "hand", owner: "a", visibility: "others" },
      },
      objects: [
        { proto: "token", at: { zone: "left" } },
        { proto: "token", at: { zone: "left" } },
        { proto: "token", at: { zone: "hand" } },
        { proto: "token", at: { zone: "hand" } },
        { proto: "die", at: { zone: "tray" } },
        { proto: "die", at: { zone: "tray" } },
      ],
    }"##;
    format!("var pack = {{ default: {{ manifest: {manifest}, rules: {rules} }} }};")
}

#[tokio::test]
async fn a_seat_that_is_needed_has_to_be_taken() {
    let pack = small_pack("undefined").replace("side: 90", "side: 90, needed: true");
    let server = TestServer::with(settings(), &[("small", pack)]).await;
    let mut room = server.room("org.tabletop.small", &["Ana", "Ben"]).await;
    assert_eq!(room[0].sit(Some("a")).await, Ok(()));
    assert_eq!(room[1].sit(Some("b")).await, Ok(()));
    assert_eq!(room[0].start().await, Err(Refusal::NotEnoughPlayers));
    assert_eq!(room[1].sit(Some("c")).await, Ok(()));
    assert_eq!(room[0].start().await, Ok(()));
}

/// A room for a small pack with these rules, with Ana the host, in seat C, and
/// computers in these seats. They wait this long before they move.
async fn with_computers(rules: &str, wait_ms: u64, seats: &[&str]) -> (TestServer, Client) {
    let settings = Settings {
        computers_wait: Duration::from_millis(wait_ms),
        ..settings()
    };
    let server = TestServer::with(settings, &[("small", small_pack(rules))]).await;
    let mut ana = server.room("org.tabletop.small", &["Ana"]).await.remove(0);
    for seat in seats {
        assert_eq!(ana.set_computer(seat, true).await, Ok(()));
    }
    assert_eq!(ana.sit(Some("c")).await, Ok(()));
    (server, ana)
}

/// Rules for taking turns with a "go" button, with this `bot`, and more in `handle`.
fn turns(each_turn: &str, bot: &str) -> String {
    format!(
        r#"{{
          setup(ctx) {{ ctx.setActive(["a"]); return {{ n: 0 }}; }},
          handle(intent, ctx) {{
            if (intent.kind === "timeout") return ctx.timer("tick", 20);
            if (!ctx.active.includes(intent.seat)) ctx.reject("No.");
            ctx.state.n++;
            ctx.log(intent.seat + " goes");
            ctx.setActive(intent.seat === "a" ? ["b"] : ["a"]);
            {each_turn}
          }},
          ui: () => [{{ id: "p", place: "bottom", body: [{{ kind: "button", id: "go", label: "Go" }}] }}],
          bot(seat, ctx) {{ {bot} }},
        }}"#
    )
}

const GO: &str = r#"return { kind: "button", button: "go" };"#;

#[tokio::test]
async fn a_computer_that_fails_moves_anywhere_so_the_game_goes_on() {
    let rules = r#"{
      setup(ctx) { ctx.setActive(["a"]); return { n: 0 }; },
      handle(intent, ctx) {
        if (intent.kind !== "move" || !ctx.active.includes(intent.seat)) ctx.reject("No.");
        ctx.state.n++;
        ctx.log(intent.seat + " moves");
        ctx.setActive(intent.seat === "a" ? ["b"] : ["a"]);
      },
      hints: (seat, object, ctx) => (ctx.active.includes(seat) ? [{ zone: "right" }, { zone: "left" }] : []),
      bot(seat, ctx) { if (ctx.state.n > 2) ctx.state.missing.n; return { kind: "button", button: "nope" }; },
    }"#;
    let (_server, mut ana) = with_computers(rules, 5, &["a", "b"]).await;
    assert_eq!(ana.start().await, Ok(()));
    // Refused at first, then an error: it goes on past both.
    ana.until(|c| c.log.len() >= 6).await;
    assert_eq!(ana.log[..4], ["a moves", "b moves", "a moves", "b moves"]);
}

#[tokio::test]
async fn a_computer_that_fails_never_fiddles_with_its_pieces_forever() {
    // The only place its hints give is the hand its tokens are already in.
    let rules = r#"{
      setup(ctx) { ctx.setActive(["a"]); return {}; },
      handle(intent, ctx) { ctx.reject("No."); },
      hints: (seat, object, ctx) => (ctx.table.objects({ zone: "hand" }).some((o) => o.id === object) ? [{ zone: "hand" }] : []),
      bot() { throw new Error("broken"); },
    }"#;
    let (_server, mut ana) = with_computers(rules, 5, &["a", "b"]).await;
    assert_eq!(ana.start().await, Ok(()));
    ana.until(|c| c.game.is_some()).await;
    tokio::time::sleep(Duration::from_millis(200)).await;
    ana.ask(|id| ClientMessage::Ping { id }).await;
    assert_eq!(ana.updates.len(), 1, "nothing moved");
}

#[tokio::test]
async fn a_computer_that_fails_presses_a_button_when_nothing_can_be_moved() {
    // Choosing takes a button: there are no hints, and no move is allowed.
    let rules = r#"{
      setup(ctx) { ctx.setActive(["a"]); return {}; },
      handle(intent, ctx) {
        if (intent.kind !== "button") ctx.reject("Choose first.");
        if (intent.button === "stuck") ctx.reject("Not that one.");
        ctx.log(intent.seat + " presses " + intent.button);
        if (intent.button === "resign") return ctx.end({ winners: [], reason: "Resigned." });
        ctx.setActive(intent.seat === "a" ? ["b"] : ["a"]);
      },
      ui: () => [{ id: "p", place: "bottom", body: [
        { kind: "button", id: "resign", label: "Resign", confirm: "Yes, resign" },
        { kind: "button", id: "off", label: "Off", disabled: true },
        { kind: "button", id: "stuck", label: "Stuck" },
        { kind: "row", children: [{ kind: "button", id: "go", label: "Go" }] },
      ] }],
      bot() { throw new Error("broken"); },
    }"#;
    let (_server, mut ana) = with_computers(rules, 5, &["a", "b"]).await;
    assert_eq!(ana.start().await, Ok(()));
    ana.until(|c| c.log.len() >= 20).await;
    for (i, line) in ana.log.iter().enumerate() {
        assert_eq!(line, ["a presses go", "b presses go"][i % 2]);
    }
}

#[tokio::test]
async fn a_computer_that_can_do_nothing_at_all_tries_again_less_and_less_often() {
    // Nothing on the table changes while it fails, and it has no hints or buttons
    // to fall back on. It says how often it was asked once it does move.
    let rules = r#"((asked) => ({
      setup(ctx) { ctx.setActive(["a"]); return {}; },
      handle(intent, ctx) { ctx.log("asked " + asked); ctx.setActive(["c"]); },
      bot(seat, ctx) {
        if (++asked < 5) throw new Error("not yet");
        return { kind: "move", object: ctx.table.objects({ zone: "left" })[0].id, to: { zone: "right" } };
      },
    }))(0)"#;
    let (_server, mut ana) = with_computers(rules, 20, &["a"]).await;
    let started = std::time::Instant::now();
    assert_eq!(ana.start().await, Ok(()));
    ana.until(|c| !c.log.is_empty()).await;
    assert_eq!(ana.log, ["asked 5"]);
    // 20 ms before the first go, then 20, 40, 80 and 160 between them.
    assert!(started.elapsed() >= Duration::from_millis(320));
}

#[tokio::test]
async fn nothing_that_happens_meanwhile_puts_off_a_computers_move() {
    // A clock that ticks far more often than the computer waits.
    let rules = turns(r#"ctx.timer("tick", 20);"#, GO);
    let (_server, mut ana) = with_computers(&rules, 200, &["a", "b"]).await;
    assert_eq!(ana.start().await, Ok(()));
    ana.until(|c| c.log.len() >= 3).await;
    assert_eq!(ana.log[..3], ["a goes", "b goes", "a goes"]);

    // Ana fiddles with the tokens for as long as it takes.
    let (_server, mut ana) = with_computers(&turns("", GO), 200, &["b"]).await;
    assert_eq!(ana.sit(Some("a")).await, Ok(()));
    assert_eq!(ana.start().await, Ok(()));
    ana.until(|c| c.game.is_some()).await;
    assert_eq!(ana.press("go").await, Ok(()));
    let pressed = std::time::Instant::now();
    while ana.log.len() < 2 {
        assert!(pressed.elapsed() < PATIENCE, "it never moves");
        let token = ana.in_zone("left")[0].id.clone();
        assert_eq!(ana.drag(&token, zone("left")).await, Ok(()));
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    assert!(
        pressed.elapsed() >= Duration::from_millis(150),
        "it still waits"
    );
}

#[tokio::test]
async fn a_computer_with_nothing_to_do_waits_until_something_changes() {
    // Everyone's active. The first computer waits for Ana's token to move; the
    // second does one thing, though the first is asked before it.
    let rules = r#"{
      setup(ctx) { ctx.setActive(["a", "b"]); return { said: [], moved: 0 }; },
      handle(intent, ctx) {
        if (intent.kind === "timeout") { ctx.state.moved++; return; }
        ctx.state.said.push(intent.seat);
        ctx.log(intent.seat + " goes");
        ctx.timer("later", 100);
      },
      hints: () => [{ zone: "right" }],
      ui: () => [{ id: "p", place: "bottom", body: [{ kind: "button", id: "go", label: "Go" }] }],
      status: (seat, ctx) => "moved " + ctx.state.moved,
      bot(seat, ctx) {
        const ready = seat === "b" ? ctx.state.said.length === 0 : ctx.state.moved === 1 && ctx.state.said.length === 1;
        return ready ? { kind: "button", button: "go" } : null;
      },
    }"#;
    let (_server, mut ana) = with_computers(rules, 5, &["a", "b"]).await;
    assert_eq!(ana.start().await, Ok(()));
    ana.until(|c| c.status() == "moved 2").await;
    tokio::time::sleep(Duration::from_millis(100)).await;
    ana.ask(|id| ClientMessage::Ping { id }).await;
    assert_eq!(ana.log, ["b goes", "a goes"], "and no move at random");
    assert_eq!(ana.in_zone("left").len(), 2);
}

#[tokio::test]
async fn a_computer_waits_for_its_dice_to_land() {
    let rules = r#"{
      setup(ctx) { ctx.setActive(["a"]); return { n: 0 }; },
      handle(intent, ctx) {
        ctx.log(intent.kind);
        ctx.state.n++;
        if (ctx.state.n === 4) ctx.end({ winners: ["a"], reason: "Enough." });
      },
      ui: () => [{ id: "p", place: "bottom", body: [{ kind: "button", id: "go", label: "Go" }] }],
      bot(seat, ctx) {
        const die = ctx.table.objects({ zone: "tray" })[0] ?? ctx.table.objects().find((o) => o.proto === "die");
        return ctx.state.n % 2 ? { kind: "button", button: "go" } : { kind: "roll", dice: [die.id] };
      },
    }"#;
    // Only once they've landed does it see an even count and roll again.
    let (_server, mut ana) = with_computers(rules, 1, &["a", "b"]).await;
    assert_eq!(ana.start().await, Ok(()));
    ana.until(|c| c.stage == Some(Stage::Finished) && c.log.len() == 4)
        .await;
    assert_eq!(ana.log, ["roll", "settled", "roll", "settled"]);
}

#[tokio::test]
async fn a_computer_plays_on_while_its_opponent_is_away() {
    let (server, mut ana) = with_computers(&turns("", GO), 100, &["b"]).await;
    assert_eq!(ana.sit(Some("a")).await, Ok(()));
    assert_eq!(ana.start().await, Ok(()));
    ana.until(|c| c.game.is_some()).await;
    assert_eq!(ana.press("go").await, Ok(()));
    let joined = ana.joined.clone();
    drop(ana);
    tokio::time::sleep(Duration::from_millis(400)).await;
    let mut ana = Client::connect(&server, joined).await;
    // It moved meanwhile, and the game goes on from there.
    ana.until(|c| c.game.is_some()).await;
    assert_eq!(ana.log, ["a goes", "b goes"]);
    assert_eq!(ana.press("go").await, Ok(()));
    ana.until(|c| c.log.len() == 4).await;
}

#[tokio::test]
async fn in_a_series_the_players_swap_seats_as_well_as_their_names() {
    let server = TestServer::start().await;
    let mut room = server
        .room("org.tabletop.chess", &["Ana", "Ben", "Cy"])
        .await;
    let [ana, ben, cy] = &mut room[..] else {
        unreachable!()
    };
    let options = serde_json::json!({ "series": 2 });
    let options = options.as_object().unwrap().clone();
    assert_eq!(
        ana.request(|id| ClientMessage::SetOptions { id, options })
            .await,
        Ok(())
    );
    assert_eq!(ana.sit(Some("white")).await, Ok(()));
    assert_eq!(ben.sit(Some("black")).await, Ok(()));
    assert_eq!(ana.start().await, Ok(()));
    let seat = |c: &Client| c.game.as_ref().and_then(|g| g.seat.clone());
    ben.until(|c| seat(c).as_deref() == Some("black")).await;

    // Ana wins the first; in the second, she has the black pieces.
    assert_eq!(ben.press("resign").await, Ok(()));
    for (client, now) in [
        (&mut *ana, Some("black")),
        (&mut *ben, Some("white")),
        (&mut *cy, None),
    ] {
        client.until(|c| c.game_number() == 2).await;
        assert_eq!(seat(client).as_deref(), now);
        assert_eq!(client.players()["white"], "Ben");
        let seats: Vec<_> = client.members.iter().map(|m| m.seat.as_deref()).collect();
        assert_eq!(seats, [Some("black"), Some("white"), None]);
    }
    let pawn = ana.at(&cell(4, 1)).id.clone();
    assert!(ana.drag(&pawn, cell(4, 3)).await.is_err(), "not hers now");
    let pawn = ben.at(&cell(4, 1)).id.clone();
    assert_eq!(ben.drag(&pawn, cell(4, 3)).await, Ok(()));

    // She wins that too, so the series.
    assert_eq!(ben.press("resign").await, Ok(()));
    ana.until(|c| c.stage == Some(Stage::Finished) && c.game.as_ref().unwrap().result.is_some())
        .await;
    let result = ana.game.as_ref().unwrap().result.clone().unwrap();
    assert_eq!(result.winners, ["black"]);
    assert_eq!(
        result.reason,
        "White resigned. Ana wins the series: Ben 0, Ana 2."
    );
    assert_eq!(seat(ana).as_deref(), Some("black"), "the match is over");
}

#[tokio::test]
async fn computers_and_seats_nobody_holds_swap_too_when_time_ends_a_game() {
    // Each game ends on its own; the computer says which seat it has.
    let rules = r#"{
      setup(ctx) { ctx.setActive(["a", "b"]); return { said: false }; },
      handle(intent, ctx) {
        if (intent.kind === "timeout") {
          const next = ctx.match.game < 3 ? { carry: null, rotateSeats: true } : undefined;
          return ctx.end({ winners: [], reason: "Time.", next });
        }
        ctx.log(ctx.players[intent.seat] + " is " + intent.seat);
        ctx.state.said = true;
        ctx.timer("end", 400);
      },
      ui: () => [{ id: "p", place: "bottom", body: [{ kind: "button", id: "go", label: "Go" }] }],
      bot: (seat, ctx) => (ctx.state.said ? null : { kind: "button", button: "go" }),
    }"#;
    let (server, mut ana) = with_computers(rules, 20, &["b"]).await;
    let ben = server.join(&ana.joined.code, "Ben").await.unwrap();
    let mut ben = Client::connect(&server, ben).await;
    assert_eq!(ana.sit(None).await, Ok(()));
    assert_eq!(ben.sit(Some("a")).await, Ok(()));
    assert_eq!(ana.start().await, Ok(()));
    // Ben goes; his seat goes on without him, and Ana takes it where it is.
    ben.send(&ClientMessage::Leave).await;
    ana.until(|c| c.game_number() == 2).await;
    assert_eq!(ana.sit(Some("a")).await, Err(Refusal::SeatTaken));
    assert_eq!(ana.sit(Some("b")).await, Ok(()));
    ana.until(|c| c.stage == Some(Stage::Finished) && c.log.len() == 3)
        .await;
    assert_eq!(ana.log, ["Computer is b", "Computer is a", "Computer is b"]);
    let seat = ana.game.as_ref().unwrap().seat.clone();
    assert_eq!(seat.as_deref(), Some("a"));
}

#[tokio::test]
async fn computers_that_can_all_move_take_it_in_turns() {
    // Both always have something to do, and nobody's move ends their turn.
    let rules = r#"{
      setup(ctx) { ctx.setActive(["a", "b"]); return {}; },
      handle: (intent, ctx) => ctx.log(intent.seat + " goes"),
      ui: () => [{ id: "p", place: "bottom", body: [{ kind: "button", id: "go", label: "Go" }] }],
      bot: () => ({ kind: "button", button: "go" }),
    }"#;
    let (_server, mut ana) = with_computers(rules, 20, &["a", "b"]).await;
    assert_eq!(ana.start().await, Ok(()));
    while ana.log.len() < 6 {
        let before = ana.log.len();
        ana.next().await.unwrap();
        // Everyone sees each move before the next.
        assert!(ana.log.len() <= before + 1, "{:?}", ana.log);
    }
    let [a, b] = ["a goes", "b goes"];
    assert_eq!(ana.log, [a, b, a, b, a, b]);
}

#[tokio::test]
async fn a_move_that_comes_as_time_ends_the_game_isnt_played_in_the_next() {
    // The first press of a game sets a clock and keeps the server busy until it has
    // run out. By then a second press is waiting too, and the server takes either
    // first. Everyone changes seats for the next game, so there it would be
    // somebody else's.
    let rules = r#"{
      setup(ctx) { ctx.setActive(["a", "b"]); return { pressed: false }; },
      handle(intent, ctx) {
        if (intent.kind === "timeout") {
          const next = ctx.match.game < 25 ? { carry: null, rotateSeats: true } : undefined;
          return ctx.end({ winners: [], reason: "Time.", next });
        }
        if (ctx.players[intent.seat] !== "Ana") ctx.log("Ana plays for " + ctx.players[intent.seat]);
        if (ctx.state.pressed) return;
        ctx.state.pressed = true;
        ctx.timer("end", 1);
        for (let i = 0; i < 100000; i++);
      },
      ui: () => [{ id: "p", place: "bottom", body: [{ kind: "button", id: "go", label: "Go" }] }],
      bot: () => null,
    }"#;
    let settings = Settings {
        messages_per_second: 10_000,
        message_burst: 10_000,
        ..settings()
    };
    let server = TestServer::with(settings, &[("small", small_pack(rules))]).await;
    let mut ana = server.room("org.tabletop.small", &["Ana"]).await.remove(0);
    assert_eq!(ana.set_computer("b", true).await, Ok(()));
    assert_eq!(ana.sit(Some("a")).await, Ok(()));
    assert_eq!(ana.start().await, Ok(()));
    ana.until(|c| c.game.is_some()).await;
    let mut late = 0;
    while ana.stage != Some(Stage::Finished) {
        let game = ana.game_number();
        ana.send(&ClientMessage::Act {
            id: 1_000_000 + game,
            game,
            action: ClientAction::Button {
                button: "go".into(),
            },
        })
        .await;
        late += u32::from(ana.press("go").await == Err(Refusal::StaleGame));
        ana.until(|c| c.game_number() > game || c.stage == Some(Stage::Finished))
            .await;
    }
    assert_eq!(ana.log, [""; 0]);
    assert!(late > 0, "a press comes too late");
}
