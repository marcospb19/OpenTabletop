//! Rooms end to end: HTTP to open and join, then WebSockets, with real packs
//! running in QuickJS.

mod common;

use common::{Client, TestServer, settings};
use opentabletop_physics::d6_face;
use opentabletop_protocol::{
    ClientAction, ClientMessage, JoinError, Location, Refusal, ServerMessage, Stage, close,
};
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
    assert_eq!(ids.len(), 6);
    assert!(ids.contains(&"org.tabletop.goofspiel"), "{ids:?}");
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
    // The dice are in the air for everyone, on the same paths, then land.
    let rolling = |c: &Client| c.game.as_ref().unwrap().rolling.clone().unwrap_or_default();
    player.until(|c| !rolling(c).is_empty()).await;
    let throw = rolling(player)[0].clone();
    assert_eq!(throw.dice.len(), 2);
    assert_eq!(throw.paths.len(), 2);
    assert!(
        throw
            .paths
            .iter()
            .all(|p| p.len() > 5 && p.len() == throw.paths[0].len())
    );
    player.until(|c| rolling(c).is_empty()).await;
    let dice: Vec<(String, u32)> = player
        .objects()
        .iter()
        .filter_map(|o| Some((o.id.clone(), o.value?)))
        .collect();
    assert_eq!(dice.len(), 2, "{dice:?}");
    // Each lies where its path ended, showing its value.
    let poses = player
        .game
        .as_ref()
        .unwrap()
        .poses
        .clone()
        .unwrap_or_default();
    for (id, value) in &dice {
        let i = throw.dice.iter().position(|d| d == id).unwrap();
        assert_eq!(poses.get(id), throw.paths[i].last(), "{id}");
        assert_eq!(d6_face(&poses[id]), *value, "{id}");
    }
    other
        .until(|c| {
            rolling(c).is_empty()
                && c.game
                    .as_ref()
                    .unwrap()
                    .poses
                    .as_ref()
                    .is_some_and(|p| p.len() == 2)
        })
        .await;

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
    let server = TestServer::start().await;
    let mut room = server
        .playing("org.tabletop.five-dice", &[("Ana", "p1")])
        .await;
    let ana = &mut room[0];
    let poses = |c: &Client| c.game.as_ref().unwrap().poses.clone().unwrap_or_default();
    let rolling = |c: &Client| c.game.as_ref().unwrap().rolling.clone().unwrap_or_default();
    assert!(poses(ana).is_empty(), "nothing has been thrown yet");

    assert_eq!(ana.press("roll").await, Ok(()));
    ana.until(|c| rolling(c).is_empty() && poses(c).len() == 5)
        .await;
    for object in ana.objects() {
        assert_eq!(d6_face(&poses(ana)[&object.id]), object.value.unwrap());
    }

    // Kept: no longer where it landed.
    let kept = ana.objects()[0].id.clone();
    let to = Location::Zone {
        zone: "kept".into(),
    };
    assert_eq!(ana.drag(&kept, to).await, Ok(()));
    ana.until(|c| poses(c).len() == 4).await;
    assert!(!poses(ana).contains_key(&kept));

    // The next throw bounces off nothing kept, and lands the other four.
    assert_eq!(ana.press("roll").await, Ok(()));
    ana.until(|c| !rolling(c).is_empty()).await;
    assert_eq!(rolling(ana)[0].dice.len(), 4);
    assert!(poses(ana).is_empty(), "thrown dice aren't lying anywhere");
    ana.until(|c| rolling(c).is_empty() && poses(c).len() == 4)
        .await;
    assert!(!poses(ana).contains_key(&kept));
}
