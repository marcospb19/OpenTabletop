//! What a server uses while people play against the computer: it runs one in a
//! process of its own, as on a machine with one processor, and plays in many rooms
//! on it at once over WebSockets, at a person's pace.
//!
//!   cargo run --release -p opentabletop-server --example load -- \
//!     <folder of packs> <pack's id> <options> <person's seat> <computer's seat> <zones> <rooms> <seconds>
//!
//! `options` is JSON. `zones`, separated by commas, are where the people take what
//! they move from: anything in the first that can go somewhere, or else what's on
//! top of the next.

#[path = "../tests/common/mod.rs"]
mod common;

use std::io::{BufRead, BufReader};
use std::process::{Command, Stdio};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use common::{Client, TestServer};
use opentabletop_engine::ui::{UiNode, buttons_in};
use opentabletop_protocol::{ClientMessage, Location, Stage};
use opentabletop_server::{Packs, PerAddress, Settings, serve};
use serde_json::Value;
use tokio::net::TcpListener;
use tokio::time::sleep;
use tokio_util::sync::CancellationToken;

/// How long a person looks before moving, in milliseconds.
const THINKS: std::ops::Range<u64> = 2_000..4_000;

/// The server, with everything as it really is but for how much one address may do.
fn server(folder: &str) {
    let settings = Settings {
        room_threads: 1,
        traffic: u32::MAX,
        per_address: PerAddress {
            rooms_per_minute: u32::MAX,
            joins_per_minute: u32::MAX,
            connections: usize::MAX,
            traffic: u32::MAX,
            traffic_per_hour: u32::MAX,
        },
        ..Settings::default()
    };
    let runtime = tokio::runtime::Builder::new_multi_thread()
        .worker_threads(1)
        .enable_all()
        .build();
    runtime.unwrap().block_on(async {
        let packs = Packs::from_folder(folder.as_ref(), settings.script).unwrap();
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        println!("{}", listener.local_addr().unwrap());
        let shutdown = CancellationToken::new();
        serve(listener, settings, packs, shutdown).await.unwrap();
    });
}

fn output(program: &str, args: &[&str]) -> String {
    let out = Command::new(program).args(args).output().unwrap();
    String::from_utf8(out.stdout).unwrap()
}

/// A process's memory in megabytes, and the processor time it has had.
fn usage(pid: u32) -> (f64, Duration) {
    let pid = pid.to_string();
    let time = output("ps", &["-o", "time=", "-p", &pid]);
    let seconds = time.trim().split(':');
    let seconds = seconds.fold(0.0, |sum, part| sum * 60.0 + part.parse::<f64>().unwrap());
    (memory(&pid), Duration::from_secs_f64(seconds))
}

/// What's resident leaves out what macOS has compressed, which its footprint has.
#[cfg(target_os = "macos")]
fn memory(pid: &str) -> f64 {
    let out = output("footprint", &["-p", pid]);
    let (_, after) = out
        .split_once("Footprint: ")
        .expect("the server is running");
    let mut words = after.split_whitespace();
    let size: f64 = words.next().unwrap().parse().unwrap();
    match words.next() {
        Some("KB") => size / 1024.0,
        Some("MB") => size,
        Some("GB") => size * 1024.0,
        unit => panic!("{size} {unit:?}"),
    }
}

#[cfg(not(target_os = "macos"))]
fn memory(pid: &str) -> f64 {
    let resident = output("ps", &["-o", "rss=", "-p", pid]);
    resident.trim().parse::<f64>().unwrap() / 1024.0
}

#[derive(Default)]
struct Seen {
    measuring: bool,
    /// How long people waited to hear that their move was accepted.
    moves: Vec<Duration>,
    /// How much longer than it's meant to wait the computer took to move.
    computers: Vec<Duration>,
    games: u32,
}

struct Plan {
    pack: String,
    options: Value,
    person: String,
    computer: String,
    zones: Vec<String>,
}

async fn person(server: &TestServer, plan: &Plan, playing: &Mutex<Seen>, ready: impl FnOnce()) {
    let mut me = server.room(&plan.pack, &["Ana"]).await.pop().unwrap();
    me.sit(Some(&plan.person)).await.unwrap();
    me.set_computer(&plan.computer, true).await.unwrap();
    let options = plan.options.as_object().unwrap().clone();
    me.request(|id| ClientMessage::SetOptions { id, options })
        .await
        .unwrap();
    me.start().await.unwrap();
    ready();
    let active = |c: &Client, seat: &str| c.game.as_ref().is_some_and(|g| g.active == [seat]);
    loop {
        // The computer's moves, one by one.
        while me.stage == Some(Stage::Playing) && !active(&me, &plan.person) {
            let theirs = active(&me, &plan.computer);
            let (updates, since) = (me.updates.len(), Instant::now());
            while me.updates.len() == updates {
                me.next().await.unwrap();
            }
            let late = since.elapsed();
            let mut seen = playing.lock().unwrap();
            if theirs && seen.measuring {
                let meant = Settings::default().computers_wait;
                seen.computers.push(late.saturating_sub(meant));
            }
        }
        sleep(Duration::from_millis(fastrand::u64(THINKS))).await;
        // Whether it's over comes with the last move, or just after.
        if me.game.as_ref().is_none_or(|g| g.result.is_some()) {
            me.until(|c| c.stage == Some(Stage::Finished)).await;
            me.start().await.unwrap();
            let game = me.game_number();
            me.until(|c| c.game_number() > game || active(c, &plan.person))
                .await;
            playing.lock().unwrap().games += 1;
            continue;
        }
        let took = act(&mut me, plan).await;
        let mut seen = playing.lock().unwrap();
        if seen.measuring {
            seen.moves.push(took);
        }
    }
}

/// Presses the button that stands out, if there's one, or else moves something.
async fn act(me: &mut Client, plan: &Plan) -> Duration {
    let mut main = Vec::new();
    for node in me.panels().iter().flat_map(|p| &p.body) {
        let nodes = match node {
            UiNode::Row { children } => children.as_slice(),
            other => std::slice::from_ref(other),
        };
        main.extend(nodes.iter().filter_map(|n| match n {
            UiNode::Button {
                id, primary: true, ..
            } => Some(id.clone()),
            _ => None,
        }));
    }
    if !main.is_empty() {
        let button = fastrand::choice(&main).unwrap();
        let since = Instant::now();
        me.press(button).await.unwrap();
        return since.elapsed();
    }
    for (i, zone) in plan.zones.iter().enumerate() {
        let mut things: Vec<String> = me.in_zone(zone).iter().map(|o| o.id.clone()).collect();
        if i == 0 {
            fastrand::shuffle(&mut things);
        } else {
            let place = |o: &&&_| match location(o) {
                Location::Index { index, .. } => *index,
                _ => 0,
            };
            let top = me.in_zone(zone);
            let top = top.iter().max_by_key(place).map(|o| o.id.clone());
            things = top.into_iter().collect();
        }
        for thing in things {
            if let Some(to) = me.hints(&thing).await.unwrap().first() {
                let since = Instant::now();
                me.drag(&thing, to.clone()).await.unwrap();
                return since.elapsed();
            }
        }
    }
    let panels = me.panels().to_vec();
    let buttons = buttons_in(&panels);
    let button = buttons.first().expect("there's always something to do");
    let since = Instant::now();
    me.press(button.id).await.unwrap();
    since.elapsed()
}

fn location(object: &opentabletop_protocol::ClientObject) -> &Location {
    &object.location
}

fn report(what: &str, mut times: Vec<Duration>) {
    times.sort();
    let ms = |share: f64| {
        let at = ((times.len() - 1) as f64 * share) as usize;
        times[at].as_secs_f64() * 1000.0
    };
    println!(
        "{what}: {} times, {:.1} ms median, {:.1} ms for 1 in 20, {:.1} ms worst",
        times.len(),
        ms(0.5),
        ms(0.95),
        ms(1.0)
    );
}

async fn load(folder: &str, plan: Plan, rooms: u32, seconds: u64) {
    let mut child = Command::new(std::env::current_exe().unwrap())
        .args(["serve", folder])
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    let pid = child.id();
    let mut address = String::new();
    let mut out = BufReader::new(child.stdout.take().unwrap());
    out.read_line(&mut address).unwrap();
    let server = Arc::new(TestServer {
        address: address.trim().into(),
        http: reqwest::Client::new(),
        shutdown: CancellationToken::new(),
        running: tokio::spawn(async { Ok(()) }),
    });
    sleep(Duration::from_secs(1)).await;
    let (empty, starting) = usage(pid);
    println!(
        "started: {empty:.0} MB, after {:.2} s of processor time",
        starting.as_secs_f64()
    );

    let plan = Arc::new(plan);
    let seen = Arc::new(Mutex::new(Seen::default()));
    let (ready, mut all) = tokio::sync::mpsc::unbounded_channel();
    let mut people = tokio::task::JoinSet::new();
    for _ in 0..rooms {
        let (server, plan, seen) = (server.clone(), plan.clone(), seen.clone());
        let ready = ready.clone();
        people.spawn(async move {
            person(&server, &plan, &seen, || ready.send(()).unwrap()).await;
        });
        sleep(Duration::from_millis(40)).await;
    }
    for _ in 0..rooms {
        all.recv().await.unwrap();
    }
    sleep(Duration::from_secs(5)).await;

    let (mut most, before) = usage(pid);
    println!("{rooms} rooms playing: {most:.0} MB");
    seen.lock().unwrap().measuring = true;
    let since = Instant::now();
    let mut last = (most, before);
    while since.elapsed() < Duration::from_secs(seconds) {
        tokio::select! {
            () = sleep(Duration::from_secs(5)) => {}
            broken = people.join_next() => panic!("a player stopped: {broken:?}"),
        }
        last = usage(pid);
        most = most.max(last.0);
    }
    let took = since.elapsed();
    let seen = std::mem::take(&mut *seen.lock().unwrap());
    people.abort_all();
    child.kill().unwrap();
    child.wait().unwrap();

    let used = last.1 - before;
    println!(
        "after {:.0} s: {:.0} MB, {most:.0} MB at most",
        took.as_secs_f64(),
        last.0
    );
    println!(
        "processor: {:.2} s, {:.1}% of one core, {:.2} ms for each of the computer's moves",
        used.as_secs_f64(),
        100.0 * used.as_secs_f64() / took.as_secs_f64(),
        1000.0 * used.as_secs_f64() / seen.computers.len() as f64
    );
    report("people's moves accepted in", seen.moves);
    report("computer's moves late by", seen.computers);
    println!("{} games finished", seen.games);
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    match args.iter().map(String::as_str).collect::<Vec<_>>()[..] {
        ["serve", folder] => server(folder),
        [
            folder,
            pack,
            options,
            person,
            computer,
            zones,
            rooms,
            seconds,
        ] => {
            let plan = Plan {
                pack: pack.into(),
                options: serde_json::from_str(options).unwrap(),
                person: person.into(),
                computer: computer.into(),
                zones: zones.split(',').map(Into::into).collect(),
            };
            let runtime = tokio::runtime::Runtime::new().unwrap();
            let (rooms, seconds) = (rooms.parse().unwrap(), seconds.parse().unwrap());
            runtime.block_on(load(folder, plan, rooms, seconds));
        }
        _ => panic!("see the top of this file for what to give it"),
    }
}
