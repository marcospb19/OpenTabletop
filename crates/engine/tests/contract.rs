//! The engine's side of the contract, against a probe pack whose rules do
//! whatever a test asks. The same cases as `sdk/testing/harness.test.ts`: the
//! TypeScript harness and this engine must agree on all of them.

use std::sync::Arc;

use opentabletop_engine::ui::{FieldChoice, PanelPlace, UiNode, button};
use opentabletop_engine::{
    Action, Cell, Error, Filter, GameResult, HandleCtx, HookError, Intent, Location, Manifest,
    Next, ObjectId, Panel, Room, RoomConfig, Rules, SetupCtx, SpawnOptions, Verdict, ViewCtx,
    Viewer,
};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};

// ---------------------------------------------------------------- the probe pack

fn manifest() -> Arc<Manifest> {
    let m = json!({
        "id": "org.tabletop.probe", "name": "Probe", "version": "0.0.0", "sdk": 0,
        "seats": [
            {"id": "a", "name": "A", "color": "#f00", "side": 0},
            {"id": "b", "name": "B", "color": "#00f", "side": 180}
        ],
        "assets": {"cards": {"kind": "cardSheet", "path": "cards.png", "cols": 2, "rows": 1, "back": "back.png"}},
        "prototypes": {
            "board": {"appearance": {"shape": "board", "size": [10, 10], "thickness": 1, "image": "cards"}, "fixed": true},
            "x": {"appearance": {"shape": "card", "size": [6, 9], "sheet": "cards", "index": 0}},
            "y": {"appearance": {"shape": "card", "size": [6, 9], "sheet": "cards", "index": 1}},
            "token": {"appearance": {"shape": "token", "diameter": 2, "height": 0.5}},
            "die": {"appearance": {"shape": "die", "sides": 6, "size": 1.5}}
        },
        "zones": {
            "grid": {"kind": "grid", "at": [0, 0], "cols": 3, "rows": 1, "cell": 4, "mask": ["xx."]},
            "deck": {"kind": "pile", "at": [10, 0], "faces": "down"},
            "discard": {"kind": "pile", "at": [20, 0], "faces": "up", "capacity": 2},
            "hand-a": {"kind": "hand", "owner": "a"},
            "hand-b": {"kind": "hand", "owner": "b", "takeBy": "rules"},
            "table": {"kind": "area", "at": [0, 20], "size": [20, 10]}
        },
        "objects": [{"proto": "board", "at": {"free": [0, 0, 0]}}],
        "options": {
            "speed": {"label": "Speed", "choices": ["slow", "fast"], "default": "slow"},
            "rounds": {"label": "Rounds", "choices": [1, 3], "default": 1}
        }
    });
    Arc::new(Manifest::from_json(&m.to_string()).unwrap())
}

#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct State {
    /// What the rules do with the next intent.
    mode: String,
    /// Every intent the rules saw, in short.
    seen: Vec<String>,
    /// What the last move intent said `from` was.
    last_from: Value,
    settled: String,
    fired: Vec<String>,
    drawn: Vec<i64>,
}

struct Probe;

fn token_of(table: &opentabletop_engine::TableView<'_>) -> ObjectId {
    table.objects(&Filter::proto("token"))[0].id
}

impl Rules for Probe {
    fn setup(&self, ctx: &mut SetupCtx<'_>) -> Result<Value, HookError> {
        let t = ctx.table_mut();
        let none = SpawnOptions::default();
        t.spawn("token", &Location::cell("grid", 0, 0), &none)?;
        for (proto, zone) in [
            ("x", "deck"),
            ("y", "deck"),
            ("x", "hand-a"),
            ("y", "hand-a"),
            ("x", "hand-b"),
            ("die", "table"),
            ("die", "table"),
        ] {
            t.spawn(proto, &Location::zone_of(zone), &none)?;
        }
        ctx.set_active(&["a"])?;
        let mode = if ctx.info.option("speed") == Some(&json!("fast")) {
            "provisional"
        } else {
            "allow"
        };
        Ok(serde_json::to_value(State {
            mode: mode.into(),
            settled: "fine".into(),
            ..State::default()
        })
        .unwrap())
    }

    fn handle(&self, intent: &Intent, ctx: &mut HandleCtx<'_>) -> Result<(), HookError> {
        let mut st: State = ctx.state_as()?;
        st.seen.push(match intent {
            Intent::Timeout { timer } => format!("timeout:{timer}"),
            _ => format!("{}:{}", intent.kind(), intent.seat().unwrap()),
        });
        if let Intent::Move { from, .. } = intent {
            st.last_from = serde_json::to_value(from).unwrap();
        }
        match intent {
            Intent::Settled { dice, .. } => {
                let faces: Vec<String> = dice.iter().map(|d| d.value.to_string()).collect();
                ctx.log(format!("rolled {}", faces.join(" ")))?;
                match st.settled.as_str() {
                    "throw" => {
                        let t = token_of(&ctx.table());
                        ctx.table_mut().move_to(t, &Location::zone_of("table"))?;
                        ctx.set_state(&st)?;
                        return Err(HookError::Fault("bug in settled".into()));
                    }
                    "reject" => return ctx.reject("no"),
                    _ => {}
                }
            }
            Intent::Timeout { timer } => {
                st.fired.push(timer.clone());
                let now = ctx.info.now;
                ctx.log(format!("timer {timer} at {now}"))?;
            }
            Intent::Write {
                field,
                text,
                choice,
                ..
            } => {
                let words = [Some(text), choice.as_ref()].into_iter().flatten();
                let words: Vec<&str> = words.map(String::as_str).collect();
                ctx.log(format!("{field}: {}", words.join(" ")))?;
            }
            Intent::Button { seat, button } => match button.as_str() {
                "arm" => ctx.timer("t", Some(1000))?,
                "disarm" => ctx.timer("t", None)?,
                "secret" => ctx.log_to("only for you", &[seat])?,
                _ => {}
            },
            _ => match st.mode.as_str() {
                "no-perform" => {
                    // Not calling perform: the engine performs the action after the hook.
                    if let Intent::Move { object, .. } = intent {
                        st.last_from =
                            serde_json::to_value(ctx.table().object(*object).unwrap().location)
                                .unwrap();
                    }
                }
                "provisional" => {
                    ctx.perform()?;
                    ctx.provisional()?;
                }
                "reject-after-perform" => {
                    ctx.perform()?;
                    ctx.log("this line is rolled back")?;
                    let t = token_of(&ctx.table());
                    ctx.table_mut().move_to(t, &Location::zone_of("table"))?;
                    return ctx.reject("changed my mind");
                }
                "throw" => {
                    ctx.perform()?;
                    return Err(HookError::Fault("bug in handle".into()));
                }
                "random" => {
                    ctx.provisional()?;
                    let n = ctx.random().int(1, 6);
                    st.drawn.push(n);
                }
                "end" => {
                    ctx.provisional()?;
                    let seat = intent.seat().unwrap().to_owned();
                    ctx.end(GameResult {
                        winners: vec![seat],
                        reason: "done".into(),
                        points: None,
                        next: None,
                    })?;
                }
                "next" => {
                    let seat = intent.seat().unwrap().to_owned();
                    let game = ctx.info.game;
                    let next = Next {
                        carry: json!({"after": game}),
                        rotate_seats: true,
                    };
                    ctx.end(GameResult {
                        winners: vec![seat],
                        reason: "next".into(),
                        points: None,
                        next: Some(next),
                    })?;
                }
                _ => {}
            },
        }
        ctx.set_state(&st)
    }

    fn ui(&self, seat: Option<&str>, _ctx: &ViewCtx<'_>) -> Result<Vec<Panel>, HookError> {
        if seat != Some("a") {
            return Ok(Vec::new());
        }
        let field = |id: &str, disabled, choice| UiNode::Field {
            id: id.into(),
            label: "Name".into(),
            max: 8,
            send: "Save".into(),
            example: None,
            choice,
            disabled,
        };
        let off = UiNode::Button {
            id: "off".into(),
            label: "Off".into(),
            disabled: true,
            primary: false,
            confirm: None,
            icon: None,
            quiet: false,
            chosen: false,
        };
        let body = vec![
            button("arm", "Arm"),
            button("disarm", "Disarm"),
            button("secret", "Secret"),
            off,
            field("name", false, None),
            field("shut", true, None),
            field(
                "bid",
                false,
                Some(FieldChoice {
                    label: "How many".into(),
                    from: vec!["1".into(), "2".into()],
                }),
            ),
        ];
        Ok(vec![Panel {
            id: "p".into(),
            title: None,
            place: PanelPlace::Bottom,
            pinned: false,
            body,
        }])
    }

    fn status(&self, seat: Option<&str>, ctx: &ViewCtx<'_>) -> Result<String, HookError> {
        // What a view hook can find by proto: only faces the seat can see.
        let xs = ctx.table.objects(&Filter::proto("x")).len();
        let hidden = ctx
            .table
            .objects(&Filter::zone("deck"))
            .iter()
            .filter(|o| o.proto.is_none())
            .count();
        Ok(format!(
            "{} sees {xs} x, {hidden} hidden in the deck",
            seat.unwrap_or("nobody")
        ))
    }
}

// ---------------------------------------------------------------- helpers

fn room_with(config: RoomConfig) -> Room {
    Room::new(manifest(), Some(Box::new(Probe)), config).unwrap()
}

fn room() -> Room {
    room_with(RoomConfig::default())
}

fn sandbox() -> Room {
    room_with(RoomConfig {
        enforce: false,
        ..RoomConfig::default()
    })
}

fn state(r: &Room) -> State {
    serde_json::from_value(r.state().clone()).unwrap()
}

fn set_mode(r: &mut Room, mode: &str) {
    r.edit(|_, st| st["mode"] = json!(mode));
}

fn token(r: &Room) -> ObjectId {
    token_of(&r.table())
}

fn dice(r: &Room) -> Vec<ObjectId> {
    r.table()
        .objects(&Filter::proto("die"))
        .iter()
        .map(|o| o.id)
        .collect()
}

fn pile(r: &Room, zone: &str) -> Vec<ObjectId> {
    r.table().pile(zone).unwrap().iter().map(|o| o.id).collect()
}

fn top(r: &Room, zone: &str) -> ObjectId {
    *pile(r, zone).last().unwrap()
}

fn location(r: &Room, id: ObjectId) -> Location {
    r.table().object(id).unwrap().location
}

fn mv(r: &mut Room, seat: &str, object: ObjectId, to: Location) -> Verdict {
    r.act(seat, Action::Move { object, to }).unwrap()
}

fn press(r: &mut Room, seat: &str, button: &str) -> Verdict {
    r.act(
        seat,
        Action::Button {
            button: button.into(),
        },
    )
    .unwrap()
}

fn roll(r: &mut Room, seat: &str, dice: Vec<ObjectId>) -> Verdict {
    r.act(seat, Action::Roll { dice }).unwrap()
}

#[track_caller]
fn refused(v: Verdict, why: &str) {
    match v {
        Verdict::Rejected(reason) => {
            assert!(reason.contains(why), "refused for {reason:?}, not {why:?}")
        }
        Verdict::Accepted => panic!("accepted; expected a refusal for {why:?}"),
    }
}

#[track_caller]
fn accepted(v: Verdict) {
    assert_eq!(v, Verdict::Accepted);
}

// ---------------------------------------------------------------- engine checks

#[test]
fn the_engines_own_refusals_come_before_the_rules() {
    let mut r = room();
    let board = r.table().objects(&Filter::proto("board"))[0].id;
    let bottom = pile(&r, "deck")[0];
    let theirs = pile(&r, "hand-a")[0];
    let t = token(&r);
    refused(
        mv(&mut r, "a", board, Location::zone_of("table")),
        "can't be picked up",
    );
    refused(
        mv(&mut r, "a", bottom, Location::zone_of("table")),
        "top of a pile",
    );
    refused(
        mv(&mut r, "b", theirs, Location::zone_of("table")),
        "someone else's hand",
    );
    refused(
        mv(&mut r, "a", t, Location::cell("grid", 2, 0)),
        "isn't a square",
    );
    refused(
        mv(&mut r, "a", t, Location::zone_of("grid")),
        "isn't a square",
    );
    refused(
        mv(&mut r, "a", t, Location::cell("deck", 0, 0)),
        "isn't a square",
    );
    refused(
        mv(&mut r, "a", t, Location::zone_of("nowhere")),
        "no such place",
    );
    refused(
        mv(&mut r, "a", ObjectId(999), Location::zone_of("table")),
        "No such object",
    );
    refused(press(&mut r, "b", "arm"), "no \"arm\" button");
    refused(press(&mut r, "a", "off"), "no \"off\" button");
    refused(roll(&mut r, "a", vec![t]), "Only dice");
    refused(roll(&mut r, "a", vec![]), "Only dice");
    let d = dice(&r)[0];
    refused(roll(&mut r, "a", vec![d, d]), "only be thrown once");
    refused(
        mv(&mut r, "c", t, Location::zone_of("table")),
        "aren't seated",
    );
    assert!(
        state(&r).seen.is_empty(),
        "the rules never heard of any of it"
    );
}

#[test]
fn flipping_follows_the_same_rules_as_taking() {
    let mut r = room();
    let bottom = pile(&r, "deck")[0];
    let theirs = pile(&r, "hand-a")[0];
    refused(
        r.act("a", Action::Flip { object: bottom }).unwrap(),
        "top of a pile",
    );
    refused(
        r.act("b", Action::Flip { object: theirs }).unwrap(),
        "someone else's hand",
    );
    accepted(r.act("a", Action::Flip { object: theirs }).unwrap());
}

#[test]
fn the_engine_fills_in_from() {
    // Players' actions have no `from` at all: there is nothing to forge.
    let mut r = room();
    let t = token(&r);
    accepted(mv(&mut r, "a", t, Location::cell("grid", 1, 0)));
    assert_eq!(
        state(&r).last_from,
        json!({"zone": "grid", "cell": {"col": 0, "row": 0}})
    );
}

#[test]
fn without_perform_the_engine_performs_the_action_after_the_hook() {
    let mut r = room();
    set_mode(&mut r, "no-perform");
    let t = token(&r);
    accepted(mv(&mut r, "a", t, Location::zone_of("table")));
    assert_eq!(
        state(&r).last_from,
        json!({"zone": "grid", "cell": {"col": 0, "row": 0}}),
        "the hook saw the table before the move"
    );
    assert_eq!(location(&r, t), Location::zone_of("table"));
}

#[test]
fn a_hand_with_take_by_rules_lets_the_rules_decide() {
    let mut r = room();
    let card = pile(&r, "hand-b")[0];
    accepted(mv(&mut r, "a", card, Location::zone_of("discard")));
    assert_eq!(state(&r).seen, ["move:a"]);
}

#[test]
fn capacity_is_checked_on_the_result_after_the_rules() {
    let mut r = room();
    let hand = pile(&r, "hand-a");
    accepted(mv(&mut r, "a", hand[0], Location::zone_of("discard")));
    accepted(mv(&mut r, "a", hand[1], Location::zone_of("discard")));
    let card = pile(&r, "hand-b")[0];
    refused(
        mv(&mut r, "b", card, Location::zone_of("discard")),
        "pile is full",
    );
    assert_eq!(pile(&r, "hand-b").len(), 1, "rolled back");
    let deck = top(&r, "deck");
    refused(
        mv(&mut r, "a", deck, Location::cell("grid", 0, 0)),
        "square is full",
    );
}

#[test]
fn zones_turn_faces_as_objects_arrive() {
    let mut r = room();
    let card = top(&r, "deck");
    assert!(!r.table().object(card).unwrap().face_up);
    mv(&mut r, "a", card, Location::zone_of("hand-a"));
    assert!(
        r.table().object(card).unwrap().face_up,
        "hands turn them up"
    );
    mv(&mut r, "a", card, Location::zone_of("deck"));
    assert!(
        !r.table().object(card).unwrap().face_up,
        "a faces-down pile turns them down"
    );
}

// ---------------------------------------------------------------- transactions

#[test]
fn a_rejection_after_perform_rolls_everything_back() {
    let mut r = room();
    set_mode(&mut r, "reject-after-perform");
    let card = pile(&r, "hand-a")[0];
    refused(
        mv(&mut r, "a", card, Location::zone_of("discard")),
        "changed my mind",
    );
    assert_eq!(location(&r, card), Location::index("hand-a", 0));
    assert_eq!(location(&r, token(&r)), Location::cell("grid", 0, 0));
    assert!(state(&r).seen.is_empty(), "state too");
    assert!(r.log_for(None).is_empty(), "and the log");
}

#[test]
fn a_fault_in_handle_rolls_everything_back_and_surfaces() {
    let mut r = room();
    set_mode(&mut r, "throw");
    let t = token(&r);
    let err = r
        .act(
            "a",
            Action::Move {
                object: t,
                to: Location::zone_of("table"),
            },
        )
        .unwrap_err();
    assert_eq!(
        err,
        Error::Hook {
            hook: "handle",
            message: "bug in handle".into()
        }
    );
    assert_eq!(location(&r, t), Location::cell("grid", 0, 0));
    assert!(state(&r).seen.is_empty());
}

#[test]
fn a_fault_in_settled_rolls_the_whole_transaction_back_with_the_dice_still_in_the_air() {
    let mut r = room();
    r.edit(|_, st| st["settled"] = json!("throw"));
    let d = dice(&r);
    accepted(roll(&mut r, "a", d.clone()));
    assert!(r.settle(&[3, 4]).is_err());
    assert_eq!(location(&r, token(&r)), Location::cell("grid", 0, 0));
    assert!(r.log_for(None).is_empty());
    assert_eq!(state(&r).seen, ["roll:a"]);
    refused(
        mv(&mut r, "a", d[0], Location::cell("grid", 1, 0)),
        "still rolling",
    );
    assert_eq!(r.in_flight().len(), 1);
    assert!(
        r.table()
            .objects(&Filter::proto("die"))
            .iter()
            .all(|o| o.value.is_none())
    );
}

#[test]
fn settled_cant_be_rejected() {
    let mut r = room();
    r.edit(|_, st| st["settled"] = json!("reject"));
    let d = dice(&r);
    roll(&mut r, "a", d);
    let err = r.settle(&[1, 1]).unwrap_err();
    assert!(matches!(err, Error::Hook { message, .. } if message.contains("can't be rejected")));
}

#[test]
fn landings_must_match_the_throw() {
    let mut r = room();
    assert!(r.settle(&[1]).is_err(), "nothing in the air");
    let d = dice(&r);
    roll(&mut r, "a", d);
    assert!(r.settle(&[1]).is_err(), "two dice");
    assert!(r.settle(&[1, 7]).is_err(), "a d6 has no 7");
    assert!(r.settle(&[0, 1]).is_err());
    r.settle(&[6, 1]).unwrap();
}

// ---------------------------------------------------------------- dice

#[test]
fn dice_in_the_air_are_locked_until_they_settle_in_a_transaction_of_their_own() {
    let mut r = room();
    let d = dice(&r);
    accepted(roll(&mut r, "a", vec![d[0]]));
    refused(
        mv(&mut r, "a", d[0], Location::cell("grid", 1, 0)),
        "still rolling",
    );
    refused(roll(&mut r, "b", d.clone()), "still rolling");
    accepted(roll(&mut r, "b", vec![d[1]]));
    assert_eq!(
        r.in_flight()
            .iter()
            .map(|t| t.seat.as_str())
            .collect::<Vec<_>>(),
        ["a", "b"]
    );
    r.settle(&[5]).unwrap();
    r.settle(&[2]).unwrap();
    assert_eq!(
        state(&r).seen,
        ["roll:a", "roll:b", "settled:a", "settled:b"],
        "each throw settles for whoever threw it"
    );
    assert_eq!(r.log_for(None), ["rolled 5", "rolled 2"]);
    assert_eq!(r.table().object(d[0]).unwrap().value, Some(5));
    accepted(mv(&mut r, "a", d[0], Location::cell("grid", 1, 0)));
}

#[test]
fn a_die_can_be_turned_to_a_face_it_has_unless_it_is_in_the_air() {
    let mut r = room();
    let d = dice(&r);
    let t = token(&r);
    accepted(roll(&mut r, "a", vec![d[1]]));
    r.edit(|table, _| {
        assert_eq!(table.set_value(d[0], 4).unwrap().value, Some(4));
        let mut refusal = |id, value| table.set_value(id, value).unwrap_err().to_string();
        assert!(refusal(d[0], 0).contains("no face"));
        assert!(refusal(d[0], 7).contains("no face"));
        assert!(refusal(t, 1).contains("not a die"));
        assert!(refusal(d[1], 4).contains("still rolling"));
    });
    assert_eq!(r.table().object(d[0]).unwrap().value, Some(4));
}

// ---------------------------------------------------------------- take-backs

#[test]
fn only_provisional_actions_can_be_taken_back_by_the_seat_that_made_them() {
    let mut r = room();
    let t = token(&r);
    accepted(mv(&mut r, "a", t, Location::cell("grid", 1, 0)));
    assert!(!r.can_undo("a"), "not provisional");

    set_mode(&mut r, "provisional");
    accepted(mv(&mut r, "a", t, Location::zone_of("table")));
    accepted(mv(&mut r, "a", t, Location::cell("grid", 0, 0)));
    refused(r.undo("b"), "nothing for you");
    accepted(r.undo("a"));
    accepted(r.undo("a"));
    assert_eq!(location(&r, t), Location::cell("grid", 1, 0));
    refused(r.undo("a"), "nothing for you");
}

#[test]
fn another_seat_acting_makes_take_backs_final() {
    let mut r = room();
    set_mode(&mut r, "provisional");
    let t = token(&r);
    mv(&mut r, "a", t, Location::zone_of("table"));
    mv(&mut r, "b", t, Location::cell("grid", 1, 0));
    assert!(!r.can_undo("a"));
    accepted(r.undo("b"));
    assert!(!r.can_undo("a"), "still final once b's move is taken back");
}

#[test]
fn a_reveal_makes_take_backs_final() {
    let mut r = room();
    set_mode(&mut r, "provisional");
    let card = top(&r, "deck");
    mv(&mut r, "a", card, Location::zone_of("hand-a"));
    assert!(!r.can_undo("a"), "a drawn card was seen");

    let mut r = room();
    set_mode(&mut r, "random");
    let t = token(&r);
    mv(&mut r, "a", t, Location::zone_of("table"));
    assert!(!r.can_undo("a"), "random numbers were drawn");

    let mut r = room();
    set_mode(&mut r, "end");
    let t = token(&r);
    mv(&mut r, "a", t, Location::zone_of("table"));
    assert!(!r.can_undo("a"), "the game ended");
    refused(
        mv(&mut r, "a", t, Location::cell("grid", 1, 0)),
        "game is over",
    );

    let mut r = sandbox();
    let d = dice(&r);
    roll(&mut r, "a", d);
    assert!(!r.can_undo("a"), "dice were thrown");
}

#[test]
fn a_take_back_restores_the_random_generator_too() {
    let mut r = room();
    set_mode(&mut r, "provisional");
    let t = token(&r);
    mv(&mut r, "a", t, Location::zone_of("table"));
    r.undo("a");
    set_mode(&mut r, "random");
    mv(&mut r, "a", t, Location::zone_of("table"));

    let mut fresh = room();
    set_mode(&mut fresh, "random");
    let t = token(&fresh);
    mv(&mut fresh, "a", t, Location::zone_of("table"));
    assert_eq!(state(&r).drawn, state(&fresh).drawn);
}

#[test]
fn in_a_sandbox_without_rules_anything_can_be_taken_back() {
    let mut r = sandbox();
    let (t, d) = (token(&r), dice(&r)[0]);
    accepted(mv(&mut r, "b", t, Location::zone_of("table")));
    accepted(mv(&mut r, "b", d, Location::cell("grid", 1, 0)));
    accepted(r.undo("b"));
    accepted(r.undo("b"));
    assert_eq!(location(&r, t), Location::cell("grid", 0, 0));
    let theirs = pile(&r, "hand-b")[0];
    accepted(mv(&mut r, "b", theirs, Location::zone_of("table")));
    assert!(!r.can_undo("b"), "showing a hidden face is still final");
    assert_eq!(
        r.table().objects(&Filter::proto("token")).len(),
        1,
        "setup still laid out the table"
    );
    assert!(state(&r).seen.is_empty(), "but the rules never ran");
    assert_eq!(r.status(Some("a")).unwrap(), "", "nor the view hooks");
    let board = r.table().objects(&Filter::proto("board"))[0].id;
    refused(
        mv(&mut r, "a", board, Location::zone_of("table")),
        "can't be picked up",
    );
}

#[test]
fn a_pack_without_rules_is_a_sandbox_of_its_manifest() {
    let r = Room::new(manifest(), None, RoomConfig::default()).unwrap();
    assert_eq!(
        r.table().objects(&Filter::default()).len(),
        1,
        "just the board"
    );
    assert_eq!(r.state(), &json!({}));
}

// ---------------------------------------------------------------- cosmetic moves

#[test]
fn sorting_your_own_hand_or_moving_within_an_area_skips_the_rules() {
    let mut r = room();
    set_mode(&mut r, "reject-after-perform"); // the rules would refuse anything
    let hand = pile(&r, "hand-a");
    accepted(mv(&mut r, "a", hand[0], Location::index("hand-a", 1)));
    assert_eq!(pile(&r, "hand-a"), [hand[1], hand[0]]);
    let d = dice(&r)[0];
    accepted(mv(&mut r, "b", d, Location::zone_of("table")));
    assert!(state(&r).seen.is_empty());
    let theirs = pile(&r, "hand-b")[0];
    refused(
        mv(&mut r, "a", theirs, Location::index("hand-b", 0)),
        "changed my mind",
    );
}

// ---------------------------------------------------------------- views and logs

#[test]
fn to_anyone_but_its_owner_a_hand_is_a_bag() {
    let mut r = room();
    let [one, two] = pile(&r, "hand-a")[..] else {
        panic!("two cards")
    };
    // A card leaves the hand face down, unseen by b throughout, and comes back.
    accepted(mv(&mut r, "a", one, Location::zone_of("deck")));
    let outside = r.alias_of(Some("b"), one).unwrap().to_owned();
    accepted(mv(&mut r, "a", one, Location::zone_of("hand-a")));
    let theirs =
        [r.alias_of(Some("b"), one), r.alias_of(Some("b"), two)].map(|a| a.unwrap().to_owned());
    assert!(
        !theirs.contains(&outside),
        "b can't tell which one came back"
    );
    // Sorting it doesn't change anyone's aliases.
    accepted(mv(&mut r, "a", one, Location::index("hand-a", 0)));
    assert_eq!(
        [r.alias_of(Some("b"), one), r.alias_of(Some("b"), two)].map(|a| a.unwrap().to_owned()),
        theirs
    );
}

#[test]
fn only_its_owner_sees_how_a_hand_is_ordered() {
    let mut r = room();
    let hand = pile(&r, "hand-a");
    let at = |r: &Room, viewer: Option<&str>| -> Vec<Location> {
        let mut seen: Vec<_> = r
            .view(viewer)
            .into_iter()
            .filter(|o| o.location.zone() == Some("hand-a"))
            .collect();
        seen.sort_by(|x, y| x.id.cmp(&y.id));
        seen.into_iter().map(|o| o.location).collect()
    };
    assert_eq!(
        at(&r, Some("b")),
        [Location::zone_of("hand-a"), Location::zone_of("hand-a")]
    );
    assert_eq!(at(&r, None), at(&r, Some("b")), "spectators neither");
    let mut mine = at(&r, Some("a"));
    mine.sort_by_key(|l| match l {
        Location::Index { index, .. } => *index,
        _ => usize::MAX,
    });
    assert_eq!(
        mine,
        [Location::index("hand-a", 0), Location::index("hand-a", 1)]
    );

    // Sorting the hand changes nothing anyone else sees.
    let before = (r.view(Some("b")), r.view(None));
    accepted(mv(&mut r, "a", hand[0], Location::index("hand-a", 1)));
    assert_eq!((r.view(Some("b")), r.view(None)), before);
    // The view hooks see the same.
    let mut seen = None;
    r.edit(|t, _| {
        seen = Some(
            t.seen_by(Viewer::Seat("b".into()))
                .object(hand[0])
                .unwrap()
                .location,
        )
    });
    assert_eq!(seen, Some(Location::zone_of("hand-a")));
}

#[test]
fn view_hooks_see_a_seats_view() {
    let r = room();
    assert_eq!(
        r.status(Some("a")).unwrap(),
        "a sees 1 x, 2 hidden in the deck",
        "a's own x; not b's, not the deck's"
    );
    assert_eq!(
        r.status(Some("b")).unwrap(),
        "b sees 1 x, 2 hidden in the deck"
    );
    assert_eq!(
        r.status(None).unwrap(),
        "nobody sees 0 x, 2 hidden in the deck"
    );
    let theirs = r
        .view(Some("a"))
        .into_iter()
        .find(|o| o.location.zone() == Some("hand-b"))
        .unwrap();
    assert_eq!(
        (theirs.proto, theirs.state, theirs.value),
        (None, None, None)
    );
}

#[test]
fn private_log_lines_reach_only_their_seats() {
    let mut r = room();
    press(&mut r, "a", "secret");
    assert_eq!(r.log_for(Some("a")), ["only for you"]);
    assert!(r.log_for(Some("b")).is_empty());
    assert!(r.log_for(None).is_empty());
}

#[test]
fn an_object_gets_a_new_id_for_a_seat_once_hidden_from_them_or_shuffled() {
    let mut r = room();
    let card = top(&r, "deck");
    let before = r.alias_of(Some("b"), card).unwrap().to_owned();
    mv(&mut r, "a", card, Location::zone_of("discard"));
    assert_eq!(
        r.alias_of(Some("b"), card).unwrap(),
        before,
        "seen face up: same id"
    );
    mv(&mut r, "a", card, Location::zone_of("deck"));
    let hidden = r.alias_of(Some("b"), card).unwrap().to_owned();
    assert_ne!(hidden, before, "face down again: a new id");
    assert_eq!(r.resolve(Some("b"), &hidden), Some(card));
    assert_eq!(
        r.resolve(Some("b"), &before),
        None,
        "the old one means nothing now"
    );
    assert_eq!(r.resolve(Some("a"), &hidden), None, "aliases are per seat");
}

#[test]
fn aliases_and_the_order_of_a_view_say_nothing_about_engine_ids() {
    // Face-down cards spawned in a known order, then shuffled: neither their new
    // aliases nor the order of the view may follow the spawn order, which packs know.
    let mut shuffled =
        Room::new(manifest(), Some(Box::new(Shuffler)), RoomConfig::default()).unwrap();
    accepted(press(&mut shuffled, "a", "go"));
    let deck = pile(&shuffled, "deck");
    let aliases: Vec<String> = deck
        .iter()
        .map(|&id| shuffled.alias_of(Some("a"), id).unwrap().to_owned())
        .collect();
    let mut by_id = deck.clone();
    by_id.sort();
    let in_id_order: Vec<&String> = by_id
        .iter()
        .map(|id| &aliases[deck.iter().position(|d| d == id).unwrap()])
        .collect();
    let mut sorted = in_id_order.clone();
    sorted.sort();
    assert_ne!(
        in_id_order, sorted,
        "aliases don't increase with engine ids"
    );
    let view: Vec<String> = shuffled.view(Some("a")).into_iter().map(|o| o.id).collect();
    let mut view_sorted = view.clone();
    view_sorted.sort();
    assert_eq!(view, view_sorted, "a view is listed in alias order");
}

/// Spawns a deck of hidden cards and shuffles it on a button.
struct Shuffler;

impl Rules for Shuffler {
    fn setup(&self, ctx: &mut SetupCtx<'_>) -> Result<Value, HookError> {
        for _ in 0..12 {
            ctx.table_mut()
                .spawn("x", &Location::zone_of("deck"), &SpawnOptions::default())?;
        }
        Ok(json!({}))
    }
    fn handle(&self, _: &Intent, ctx: &mut HandleCtx<'_>) -> Result<(), HookError> {
        ctx.shuffle("deck")
    }
    fn ui(&self, _: Option<&str>, _: &ViewCtx<'_>) -> Result<Vec<Panel>, HookError> {
        Ok(vec![Panel {
            id: "p".into(),
            title: None,
            place: PanelPlace::Bottom,
            pinned: false,
            body: vec![button("go", "Go")],
        }])
    }
}

// ---------------------------------------------------------------- options, timers, players, matches

fn options(pairs: &[(&str, Value)]) -> Map<String, Value> {
    pairs
        .iter()
        .map(|(k, v)| ((*k).to_owned(), v.clone()))
        .collect()
}

#[test]
fn options_take_their_defaults_and_must_be_one_of_their_choices() {
    assert_eq!(state(&room()).mode, "allow");
    let fast = room_with(RoomConfig {
        options: options(&[("speed", json!("fast"))]),
        ..RoomConfig::default()
    });
    assert_eq!(state(&fast).mode, "provisional");
    assert_eq!(fast.options()["rounds"], json!(1));
    let bad = Room::new(
        manifest(),
        Some(Box::new(Probe)),
        RoomConfig {
            options: options(&[("rounds", json!(2))]),
            ..RoomConfig::default()
        },
    );
    assert!(matches!(bad, Err(Error::Config(m)) if m == "option rounds: 2 is not one of 1, 3"));
    let unknown = Room::new(
        manifest(),
        Some(Box::new(Probe)),
        RoomConfig {
            options: options(&[("colour", json!(2))]),
            ..RoomConfig::default()
        },
    );
    assert!(unknown.is_err());
}

#[test]
fn timers_fire_as_timeout_intents_when_the_clock_reaches_them_and_can_be_cancelled() {
    let mut r = room();
    press(&mut r, "a", "arm");
    assert_eq!(r.next_timer(), Some(1000));
    r.advance_to(999).unwrap();
    assert!(state(&r).fired.is_empty());
    r.advance_to(1000).unwrap();
    assert_eq!(state(&r).fired, ["t"]);
    assert_eq!(r.log_for(None), ["timer t at 1000"]);
    r.advance_to(6000).unwrap();
    assert_eq!(state(&r).fired, ["t"], "once");

    press(&mut r, "a", "arm");
    r.advance_to(6500).unwrap();
    press(&mut r, "a", "arm"); // re-arming restarts it
    r.advance_to(7400).unwrap();
    assert_eq!(state(&r).fired, ["t"]);
    press(&mut r, "a", "disarm");
    assert_eq!(r.next_timer(), None);
    r.advance_to(20_000).unwrap();
    assert_eq!(state(&r).fired, ["t"]);
    r.advance_to(5).unwrap();
    assert_eq!(r.now(), 20_000, "time never goes back");
}

#[test]
fn players_sit_in_seats_and_the_rules_see_both() {
    let r = room_with(RoomConfig {
        players: Some(vec!["ana".into(), "ben".into()]),
        ..RoomConfig::default()
    });
    assert_eq!(r.players()["a"], "ana");
    assert_eq!(r.players()["b"], "ben");
    assert_eq!(r.active(), ["a"]);
    let seated = room_with(RoomConfig {
        seats: Some(vec!["b".into(), "a".into()]),
        players: Some(vec!["ben".into(), "ana".into()]),
        ..RoomConfig::default()
    });
    assert_eq!(seated.seats(), ["a", "b"], "seats in manifest order");
    assert_eq!(seated.players()["b"], "ben");
}

#[test]
fn a_game_ended_with_next_starts_the_next_game_of_the_match() {
    let mut r = room_with(RoomConfig {
        players: Some(vec!["ana".into(), "ben".into()]),
        ..RoomConfig::default()
    });
    press(&mut r, "a", "secret");
    set_mode(&mut r, "next");
    let t = token(&r);
    accepted(mv(&mut r, "a", t, Location::zone_of("table")));
    assert_eq!(r.game_number(), 2);
    assert!(r.result().is_none());
    assert_eq!(r.carry(), &json!({"after": 1}));
    assert_eq!(r.history()[0].players["a"], "ana");
    assert_eq!(r.history()[0].result.winners, ["a"]);
    assert_eq!(r.players()["a"], "ben", "seats rotated");
    assert_eq!((r.next_seat("a"), r.next_seat("b")), ("b", "a"));
    assert!(r.log_for(Some("a")).is_empty(), "ben wasn't told");
    assert_eq!(r.log_for(Some("b")), ["only for you"], "ana still was");
    assert_eq!(
        location(&r, token(&r)),
        Location::cell("grid", 0, 0),
        "a fresh table"
    );
    assert_eq!(state(&r).mode, "allow", "and a fresh setup");
}

// ---------------------------------------------------------------- broken packs

struct Broken(&'static str);

impl Rules for Broken {
    fn setup(&self, ctx: &mut SetupCtx<'_>) -> Result<Value, HookError> {
        match self.0 {
            "stranger" => ctx.set_active(&["z"]).map(|_| json!({})),
            "array" => Ok(json!([])),
            _ => {
                ctx.table_mut().spawn(
                    "token",
                    &Location::cell("grid", 2, 0),
                    &SpawnOptions::default(),
                )?;
                Ok(json!({}))
            }
        }
    }
}

#[test]
fn a_broken_setup_is_reported() {
    for (case, why) in [
        ("stranger", "isn't seated"),
        ("array", "JSON object"),
        ("masked", "not a usable cell"),
    ] {
        let err = Room::new(
            manifest(),
            Some(Box::new(Broken(case))),
            RoomConfig::default(),
        )
        .err()
        .unwrap();
        assert!(
            matches!(&err, Error::Hook { hook: "setup", message } if message.contains(why)),
            "{case}: {err}"
        );
    }
}

#[test]
fn whats_written_is_checked_and_comes_as_one_line() {
    let mut r = room();
    let write = |r: &mut Room, seat: &str, field: &str, text: &str| {
        let (field, text, choice) = (field.into(), text.into(), None);
        r.act(
            seat,
            Action::Write {
                field,
                text,
                choice,
            },
        )
        .unwrap()
    };
    accepted(write(&mut r, "a", "name", "\u{feff}  Mr\t\n X\u{0} "));
    assert_eq!(r.log_for(Some("b")), ["name: Mr X"]);
    refused(
        write(&mut r, "a", "name", "Mr Xavier"),
        "8 characters at most",
    );
    accepted(write(&mut r, "a", "name", "ééé éééé"));
    refused(write(&mut r, "a", "name", " \n "), "Write something");
    refused(write(&mut r, "a", "shut", "X"), "no \"shut\" field");
    refused(write(&mut r, "a", "arm", "X"), "no \"arm\" field");
    refused(write(&mut r, "b", "name", "X"), "no \"name\" field");
    refused(press(&mut r, "a", "name"), "no \"name\" button");
}

#[test]
fn a_fields_choice_is_one_of_its_own_and_has_to_be_made() {
    let mut r = room();
    let write = |r: &mut Room, field: &str, choice: Option<&str>| {
        let (field, text) = (field.into(), "pears".into());
        let choice = choice.map(String::from);
        r.act(
            "a",
            Action::Write {
                field,
                text,
                choice,
            },
        )
        .unwrap()
    };
    accepted(write(&mut r, "bid", Some("2")));
    assert_eq!(r.log_for(Some("b")), ["bid: pears 2"]);
    refused(write(&mut r, "bid", None), "first: How many");
    refused(write(&mut r, "bid", Some("3")), "first: How many");
    refused(
        write(&mut r, "name", Some("1")),
        "nothing to choose in \"name\"",
    );
}

#[test]
fn a_zone_can_show_its_faces_to_some_seats_only() {
    let pack = |seats: Value| {
        json!({
            "id": "org.tabletop.key", "name": "Key", "version": "0.0.0", "sdk": 0,
            "seats": [
                {"id": "a", "name": "A", "color": "#f00", "side": 0},
                {"id": "b", "name": "B", "color": "#00f", "side": 180}
            ],
            "assets": {"cards": {"kind": "cardSheet", "path": "cards.png", "cols": 2, "rows": 1, "back": "back.png"}},
            "prototypes": {"x": {"appearance": {"shape": "card", "size": [6, 9], "sheet": "cards", "index": 0}}},
            "zones": {
                "key": {"kind": "grid", "at": [0, 0], "cols": 2, "rows": 1, "cell": 9, "visibility": seats},
                "open": {"kind": "grid", "at": [0, 20], "cols": 2, "rows": 1, "cell": 9}
            },
            "objects": [
                {"proto": "x", "at": {"zone": "key", "cell": {"col": 0, "row": 0}}, "text": "ox"},
                {"proto": "x", "at": {"zone": "open", "cell": {"col": 0, "row": 0}}, "text": "elk"}
            ]
        })
    };
    let r = Room::new(
        Arc::new(Manifest::from_value(pack(json!(["a"]))).unwrap()),
        None,
        RoomConfig::default(),
    )
    .unwrap();
    let seen = |viewer| {
        let mut words: Vec<_> = r
            .view(viewer)
            .into_iter()
            .map(|o| (o.location.zone().unwrap().to_owned(), o.proto, o.text))
            .collect();
        words.sort();
        words
    };
    let shows = |zone: &str, text: &str| (zone.into(), Some("x".into()), Some(text.into()));
    assert_eq!(seen(Some("a")), [shows("key", "ox"), shows("open", "elk")]);
    for viewer in [Some("b"), None] {
        assert_eq!(
            seen(viewer),
            [("key".into(), None, None), shows("open", "elk")]
        );
    }
    let err = Manifest::from_value(pack(json!(["z"]))).unwrap_err();
    assert!(err.0.contains("isn't a seat"), "{err}");
}

#[test]
fn an_outward_hand_hides_faces_from_its_owner_and_shows_them_to_others() {
    let m = json!({
        "id": "org.tabletop.outward", "name": "Outward", "version": "0.0.0", "sdk": 0,
        "seats": [
            {"id": "a", "name": "A", "color": "#f00", "side": 0},
            {"id": "b", "name": "B", "color": "#00f", "side": 180}
        ],
        "assets": {"cards": {"kind": "cardSheet", "path": "cards.png", "cols": 2, "rows": 1, "back": "back.png"}},
        "prototypes": {
            "x": {"appearance": {"shape": "card", "size": [6, 9], "sheet": "cards", "index": 0}},
            "y": {"appearance": {"shape": "card", "size": [6, 9], "sheet": "cards", "index": 1}}
        },
        "zones": {
            "deck": {"kind": "pile", "at": [10, 0], "faces": "down"},
            "hand-a": {"kind": "hand", "owner": "a", "visibility": "others"}
        }
    });
    struct OutwardRules;
    impl Rules for OutwardRules {
        fn setup(&self, ctx: &mut SetupCtx<'_>) -> Result<Value, HookError> {
            let t = ctx.table_mut();
            let none = SpawnOptions::default();
            t.spawn("x", &Location::zone_of("deck"), &none)?;
            t.spawn("x", &Location::zone_of("hand-a"), &none)?;
            t.spawn("y", &Location::zone_of("hand-a"), &none)?;
            ctx.set_active(&["a"])?;
            Ok(json!({}))
        }
        fn handle(&self, _intent: &Intent, ctx: &mut HandleCtx<'_>) -> Result<(), HookError> {
            ctx.perform()?;
            ctx.provisional()
        }
    }
    let mut r = Room::new(
        Arc::new(Manifest::from_json(&m.to_string()).unwrap()),
        Some(Box::new(OutwardRules)),
        RoomConfig::default(),
    )
    .unwrap();
    let hand = pile(&r, "hand-a");
    let (one, two) = (hand[0], hand[1]);

    let owner_view: Vec<_> = r
        .view(Some("a"))
        .into_iter()
        .filter(|o| o.location.zone() == Some("hand-a"))
        .collect();
    assert!(owner_view.iter().all(|o| o.proto.is_none()));
    assert!(
        owner_view
            .iter()
            .all(|o| matches!(o.location, Location::Index { .. }))
    );

    for viewer in [Some("b"), None] {
        let seen: Vec<_> = r
            .view(viewer)
            .into_iter()
            .filter(|o| o.location.zone() == Some("hand-a"))
            .collect();
        let mut protos: Vec<_> = seen.iter().filter_map(|o| o.proto.as_deref()).collect();
        protos.sort();
        assert_eq!(protos, ["x", "y"]);
        assert!(
            seen.iter()
                .all(|o| matches!(o.location, Location::Index { .. }))
        );
    }

    // Drawing into an outward hand reveals to teammates (seals undo) without
    // scrambling existing cards' aliases for them.
    let before = (
        r.alias_of(Some("b"), one).unwrap().to_owned(),
        r.alias_of(Some("b"), two).unwrap().to_owned(),
    );
    let deck_top = top(&r, "deck");
    accepted(mv(&mut r, "a", deck_top, Location::zone_of("hand-a")));
    assert!(!r.can_undo("a"));
    assert_eq!(
        (
            r.alias_of(Some("b"), one).unwrap(),
            r.alias_of(Some("b"), two).unwrap()
        ),
        (before.0.as_str(), before.1.as_str())
    );
}

// ---------------------------------------------------------------- a grid to arrange

#[test]
fn things_on_a_grid_of_ones_own_move_together_or_not_at_all() {
    let mat = |seat: &str, z: i32| {
        json!({"kind": "grid", "at": [0, z], "cols": 4, "rows": 3, "cell": 2,
               "arrangedBy": seat, "mask": ["xxxx", "xxxx", "xxx."]})
    };
    let at = |zone: &str, col: i32, row: i32| json!({"proto": "tile", "at": {"zone": zone, "cell": {"col": col, "row": row}}});
    let m = json!({
        "id": "org.tabletop.mats", "name": "Mats", "version": "0.0.0", "sdk": 0,
        "seats": [
            {"id": "a", "name": "A", "color": "#f00", "side": 0},
            {"id": "b", "name": "B", "color": "#00f", "side": 180}
        ],
        "assets": {},
        "prototypes": {"tile": {"appearance": {"shape": "token", "diameter": 2, "height": 0.5}}},
        "zones": {"mat-a": mat("a", 10), "mat-b": mat("b", -10), "bag": {"kind": "area", "at": [0, 0], "size": [5, 5]}},
        "objects": [at("mat-a", 0, 0), at("mat-a", 1, 0), at("mat-a", 3, 0), at("mat-b", 0, 0),
                    {"proto": "tile", "at": {"zone": "bag"}}]
    });
    let m = Arc::new(Manifest::from_json(&m.to_string()).unwrap());
    let mut room = Room::new(m, None, RoomConfig::default()).unwrap();
    let ids: Vec<ObjectId> = room
        .table()
        .objects(&Filter::default())
        .iter()
        .map(|o| o.id)
        .collect();
    let [left, right, apart, theirs, bagged] = ids[..] else {
        panic!("five tiles")
    };
    let mut shift = |seat: &str, objects: &[ObjectId], col: i32, row: i32| {
        let objects = objects.to_vec();
        let by = Cell::new(col, row);
        let verdict = room.act(seat, Action::Shift { objects, by }).unwrap();
        let cells: Vec<Location> = [left, right, apart]
            .iter()
            .map(|&id| room.table().object(id).unwrap().location)
            .collect();
        (verdict.reason().unwrap_or("ok").to_owned(), cells)
    };
    let cells = |cells: [(i32, i32); 3]| cells.map(|(c, r)| Location::cell("mat-a", c, r)).to_vec();
    let start = cells([(0, 0), (1, 0), (3, 0)]);

    // Each may take the place another of them leaves.
    let (said, now) = shift("a", &[left, right], 1, 0);
    assert_eq!(
        (said.as_str(), now),
        ("ok", cells([(1, 0), (2, 0), (3, 0)]))
    );
    // Onto one that stays, nothing moves.
    let (said, now) = shift("a", &[left, right], 1, 0);
    assert_eq!(said, "That square is full.");
    assert_eq!(now, cells([(1, 0), (2, 0), (3, 0)]));
    assert_eq!(shift("a", &[left, right], -1, 0).1, start);

    for (seat, objects, by, reason) in [
        ("a", vec![left, right], (-1, 0), "no room for them"),
        ("a", vec![apart], (0, 2), "no room for them"),
        ("a", vec![left], (i32::MAX, i32::MIN), "no room for them"),
        ("b", vec![left], (0, 1), "aren't yours"),
        ("a", vec![left, theirs], (0, 1), "one grid"),
        ("a", vec![left, left], (0, 1), "one grid"),
        ("a", vec![left, bagged], (0, 1), "on a grid"),
        ("a", vec![], (0, 1), "on a grid"),
    ] {
        let (said, now) = shift(seat, &objects, by.0, by.1);
        assert!(said.contains(reason), "{said}, not {reason}");
        assert_eq!(now, start);
    }
}
