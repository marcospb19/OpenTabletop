//! Rooms end to end: HTTP to open and join, then WebSockets, with real packs
//! running in QuickJS.

mod common;

use common::{Client, TestServer, settings};
use opentabletop_physics::d6_face;
use opentabletop_protocol::{
    ClientAction, ClientMessage, JoinError, Location, Refusal, ServerMessage, Stage, close,
};
use opentabletop_server::{ASSETS_PATH, Packs, PacksError};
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
    assert_eq!(ids.len(), 10);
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
    // A tied opening roll is thrown again as it lands: follow it to the last.
    let mut throw = throw;
    loop {
        let start = throw.start;
        player
            .until(|c| rolling(c).first().is_none_or(|t| t.start != start))
            .await;
        match rolling(player).first() {
            Some(again) => throw = again.clone(),
            None => break,
        }
    }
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
    // The board and twelve pieces, each where the room says.
    assert_eq!(chess.assets.len(), 13, "{:?}", chess.assets);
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
    // A pack with no art has no assets.
    let dice = &server.room("org.tabletop.five-dice", &["Ana"]).await[0];
    assert!(dice.assets.is_empty());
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
            [("test", source, Some(folder.as_path()))],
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
