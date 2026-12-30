//! A server on a free port, and clients that are easy to steer.

#![allow(dead_code)] // each test file uses its own part of this

#[path = "../../../script/tests/common/mod.rs"]
pub mod modules;

use futures_util::{SinkExt, StreamExt};
use opentabletop_protocol::{
    ClientAction, ClientMessage, ClientObject, JoinRefused, JoinRoom, Joined, Location, Member,
    NewRoom, Panel, Refusal, ServerMessage, Stage, Update,
};
use opentabletop_script::Program;
use opentabletop_server::{Packs, PerAddress, Settings, serve};
use serde_json::Value;
use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::LazyLock;
use std::time::Duration;
use tokio::net::{TcpListener, TcpStream};
use tokio::task::JoinHandle;
use tokio::time::timeout;
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::{MaybeTlsStream, WebSocketStream};
use tokio_util::sync::CancellationToken;

/// Where `npm run fixtures` writes the bundled packs and their assets.
pub fn packs_folder() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../script/tests/packs")
}

/// Far longer than anything here takes, so a slow computer doesn't fail.
pub const PATIENCE: Duration = Duration::from_secs(20);

pub const PACKS: [(&str, &str); 14] = [
    (
        "arcana",
        include_str!("../../../script/tests/packs/arcana.js"),
    ),
    (
        "backgammon",
        include_str!("../../../script/tests/packs/backgammon.js"),
    ),
    (
        "checkers",
        include_str!("../../../script/tests/packs/checkers.js"),
    ),
    (
        "chess",
        include_str!("../../../script/tests/packs/chess.js"),
    ),
    (
        "crazy-eights",
        include_str!("../../../script/tests/packs/crazy-eights.js"),
    ),
    (
        "dominoes",
        include_str!("../../../script/tests/packs/dominoes.js"),
    ),
    (
        "fireworks",
        include_str!("../../../script/tests/packs/fireworks.js"),
    ),
    (
        "five-dice",
        include_str!("../../../script/tests/packs/five-dice.js"),
    ),
    (
        "four-walls",
        include_str!("../../../script/tests/packs/four-walls.js"),
    ),
    (
        "goofspiel",
        include_str!("../../../script/tests/packs/goofspiel.js"),
    ),
    ("hex", include_str!("../../../script/tests/packs/hex.js")),
    (
        "hexbugs",
        include_str!("../../../script/tests/packs/hexbugs.js"),
    ),
    (
        "loose-letters",
        include_str!("../../../script/tests/packs/loose-letters.js"),
    ),
    ("ludo", include_str!("../../../script/tests/packs/ludo.js")),
];

/// The game that's written in Rust.
static FOUR_IN_A_ROW: LazyLock<Program> =
    LazyLock::new(|| Program::compile(&modules::game("four-in-a-row")).unwrap());

pub fn settings() -> Settings {
    Settings {
        dice_time: 0.05,
        computers_wait: Duration::from_millis(5),
        room_threads: 2,
        // Every test comes from one address, and some open many rooms.
        per_address: PerAddress {
            rooms_per_minute: 10_000,
            joins_per_minute: 10_000,
            connections: 10_000,
            ..PerAddress::default()
        },
        ..Settings::default()
    }
}

pub struct TestServer {
    pub address: String,
    pub http: reqwest::Client,
    pub shutdown: CancellationToken,
    pub running: JoinHandle<std::io::Result<()>>,
}

impl TestServer {
    pub async fn start() -> Self {
        Self::with(settings(), &[]).await
    }

    /// With the real packs, and these too (as `(name, bundled source)`).
    pub async fn with(settings: Settings, extra: &[(&str, String)]) -> Self {
        // The real packs with their assets, as the server finds them.
        let mut real: Vec<_> = PACKS
            .iter()
            .map(|&(name, source)| {
                (
                    name,
                    Program::Script(source.into()),
                    packs_folder().join(name),
                )
            })
            .collect();
        let name = "four-in-a-row";
        real.push((name, FOUR_IN_A_ROW.clone(), packs_folder().join(name)));
        let programs = real
            .iter()
            .map(|(name, program, root)| (*name, program.clone(), Some(root.as_path())))
            .chain(
                extra
                    .iter()
                    .map(|(name, source)| (*name, Program::Script(source.as_str().into()), None)),
            );
        let packs = Packs::load_from(programs, settings.script).unwrap();
        Self::serving(settings, packs).await
    }

    /// With these packs and no others.
    pub async fn serving(settings: Settings, packs: Packs) -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap().to_string();
        let shutdown = CancellationToken::new();
        let running = tokio::spawn(serve(listener, settings, packs, shutdown.clone()));
        TestServer {
            address,
            http: reqwest::Client::new(),
            shutdown,
            running,
        }
    }

    pub async fn get(&self, path: &str) -> Value {
        let url = format!("http://{}{path}", self.address);
        self.http
            .get(url)
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap()
    }

    async fn post<T: serde::Serialize>(&self, path: &str, body: &T) -> Result<Joined, JoinRefused> {
        let url = format!("http://{}{path}", self.address);
        let response = self.http.post(url).json(body).send().await.unwrap();
        if response.status().is_success() {
            Ok(response.json().await.unwrap())
        } else {
            Err(response.json().await.unwrap())
        }
    }

    pub async fn open(&self, pack: &str, nickname: &str) -> Result<Joined, JoinRefused> {
        let body = NewRoom {
            pack: Some(pack.into()),
            nickname: nickname.into(),
        };
        self.post("/api/rooms", &body).await
    }

    /// Opens a room with no game yet.
    pub async fn open_empty(&self, nickname: &str) -> Result<Joined, JoinRefused> {
        let body = NewRoom {
            pack: None,
            nickname: nickname.into(),
        };
        self.post("/api/rooms", &body).await
    }

    /// A look into a room from outside: its status and what it says.
    pub async fn peek(&self, code: &str) -> (u16, Value) {
        let url = format!("http://{}/api/rooms/{code}", self.address);
        let response = self.http.get(url).send().await.unwrap();
        (response.status().as_u16(), response.json().await.unwrap())
    }

    pub async fn join(&self, code: &str, nickname: &str) -> Result<Joined, JoinRefused> {
        let body = JoinRoom {
            nickname: nickname.into(),
        };
        self.post(&format!("/api/rooms/{code}/members"), &body)
            .await
    }

    /// A room for this pack, with these members connected. The first is the host.
    pub async fn room(&self, pack: &str, names: &[&str]) -> Vec<Client> {
        let mut clients: Vec<Client> = Vec::new();
        for name in names {
            let joined = match clients.first() {
                None => self.open(pack, name).await.unwrap(),
                Some(host) => self.join(&host.joined.code, name).await.unwrap(),
            };
            clients.push(Client::connect(self, joined).await);
        }
        clients
    }

    /// Everyone takes the seat given, and the host starts.
    pub async fn playing(&self, pack: &str, seats: &[(&str, &str)]) -> Vec<Client> {
        let names: Vec<&str> = seats.iter().map(|(n, _)| *n).collect();
        let mut clients = self.room(pack, &names).await;
        for (client, (_, seat)) in clients.iter_mut().zip(seats) {
            client.sit(Some(seat)).await.unwrap();
        }
        clients[0].start().await.unwrap();
        for client in &mut clients {
            client.until(|c| c.game.is_some()).await;
        }
        clients
    }
}

type Socket = WebSocketStream<MaybeTlsStream<TcpStream>>;

/// A client that keeps what the server told it, as a real one would.
pub struct Client {
    pub joined: Joined,
    socket: Socket,
    next_id: u32,
    pub manifest: Value,
    /// Where the pack's assets are, by name.
    pub assets: BTreeMap<String, String>,
    pub members: Vec<Member>,
    pub stage: Option<Stage>,
    pub host: u32,
    /// The last update, with every part filled in from earlier ones.
    pub game: Option<Update>,
    pub log: Vec<String>,
    /// How many updates came, and how large they were.
    pub updates: Vec<usize>,
    /// Whatever came that isn't kept above, oldest first.
    pub other: Vec<ServerMessage>,
}

impl Client {
    pub async fn connect(server: &TestServer, joined: Joined) -> Client {
        let mut socket = Self::socket(server).await;
        let hello = ClientMessage::Hello {
            code: joined.code.clone(),
            token: joined.token.clone(),
        };
        send(&mut socket, &hello).await;
        let mut client = Client {
            joined,
            socket,
            next_id: 1,
            manifest: Value::Null,
            assets: BTreeMap::new(),
            members: Vec::new(),
            stage: None,
            host: 0,
            game: None,
            log: Vec::new(),
            updates: Vec::new(),
            other: Vec::new(),
        };
        client.until(|c| c.stage.is_some()).await;
        client
    }

    pub async fn socket(server: &TestServer) -> Socket {
        let url = format!("ws://{}/ws", server.address);
        tokio_tungstenite::connect_async(url).await.unwrap().0
    }

    pub async fn send(&mut self, message: &ClientMessage) {
        send(&mut self.socket, message).await;
    }

    pub async fn send_raw(&mut self, text: &str) {
        self.socket.send(Message::Text(text.into())).await.unwrap();
    }

    /// The next message, which is also kept. `None` once the server closes the
    /// connection, with its close code.
    pub async fn next(&mut self) -> Result<ServerMessage, Option<u16>> {
        loop {
            let message = timeout(PATIENCE, self.socket.next())
                .await
                .expect("the server answers in time");
            let text = match message {
                Some(Ok(Message::Text(text))) => text,
                Some(Ok(Message::Close(frame))) => return Err(frame.map(|f| f.code.into())),
                Some(Ok(_)) => continue,
                Some(Err(_)) | None => return Err(None),
            };
            let message: ServerMessage =
                serde_json::from_str(text.as_str()).unwrap_or_else(|e| panic!("{e}: {text}"));
            self.keep(&message, text.len());
            return Ok(message);
        }
    }

    fn keep(&mut self, message: &ServerMessage, size: usize) {
        match message {
            ServerMessage::Game {
                manifest, assets, ..
            } => {
                // Another game: nothing of the last one is left.
                self.manifest = manifest.clone().unwrap_or(Value::Null);
                self.assets = assets.clone();
                self.game = None;
                self.log.clear();
                self.other.push(message.clone());
            }
            ServerMessage::Room {
                host,
                members,
                stage,
                ..
            } => {
                self.host = *host;
                self.members = members.clone();
                self.stage = Some(*stage);
            }
            ServerMessage::Update(update) => {
                self.updates.push(size);
                let mut kept = (**update).clone();
                if let Some(old) = self.game.take() {
                    kept.rolling = kept.rolling.or(old.rolling);
                    kept.poses = kept.poses.or(old.poses);
                    kept.objects = match (&kept.changed, old.objects) {
                        (Some(change), Some(objects)) => Some(change.apply(&objects)),
                        (_, objects) => kept.objects.or(objects),
                    };
                    kept.panels = kept.panels.or(old.panels);
                    kept.players = kept.players.or(old.players);
                    kept.history = kept.history.or(old.history);
                }
                if let Some(change) = &kept.log {
                    self.log.truncate(change.keep as usize);
                    self.log.extend(change.add.iter().cloned());
                }
                kept.log = None;
                kept.changed = None;
                self.game = Some(kept);
            }
            other => self.other.push(other.clone()),
        }
    }

    /// Reads until this holds.
    pub async fn until(&mut self, done: impl Fn(&Client) -> bool) {
        let reading = async {
            while !done(self) {
                self.next().await.expect("the connection stays open");
            }
        };
        timeout(PATIENCE, reading)
            .await
            .expect("it happens in time");
    }

    /// Reads until the server closes the connection, and gives its close code.
    pub async fn closed(&mut self) -> Option<u16> {
        loop {
            if let Err(code) = self.next().await {
                return code;
            }
        }
    }

    /// Sends a request and waits for its answer.
    pub async fn ask(&mut self, request: impl FnOnce(u32) -> ClientMessage) -> ServerMessage {
        let id = self.next_id;
        self.next_id += 1;
        self.send(&request(id)).await;
        loop {
            let message = self.next().await.expect("the connection stays open");
            let answer = match &message {
                ServerMessage::Accepted { id: i }
                | ServerMessage::Hints { id: i, .. }
                | ServerMessage::Pong { id: i, .. } => *i == id,
                ServerMessage::Refused { id: i, .. } => *i == Some(id),
                _ => false,
            };
            if answer {
                self.other.retain(|m| *m != message);
                return message;
            }
        }
    }

    /// Asks, and gives `Err` with the reason if it was refused.
    pub async fn request(
        &mut self,
        request: impl FnOnce(u32) -> ClientMessage,
    ) -> Result<(), Refusal> {
        match self.ask(request).await {
            ServerMessage::Accepted { .. } => Ok(()),
            ServerMessage::Refused { reason, .. } => Err(reason),
            other => panic!("not an answer: {other:?}"),
        }
    }

    pub async fn sit(&mut self, seat: Option<&str>) -> Result<(), Refusal> {
        let seat = seat.map(str::to_owned);
        self.request(|id| ClientMessage::Sit { id, seat }).await
    }

    pub async fn set_computer(&mut self, seat: &str, plays: bool) -> Result<(), Refusal> {
        let seat = seat.to_owned();
        self.request(|id| ClientMessage::SetComputer { id, seat, plays })
            .await
    }

    pub async fn choose_game(&mut self, pack: Option<&str>) -> Result<(), Refusal> {
        let pack = pack.map(str::to_owned);
        self.request(|id| ClientMessage::ChooseGame { id, pack })
            .await
    }

    pub async fn end_game(&mut self) -> Result<(), Refusal> {
        self.request(|id| ClientMessage::EndGame { id }).await
    }

    pub async fn start(&mut self) -> Result<(), Refusal> {
        self.request(|id| ClientMessage::Start { id }).await
    }

    pub fn game_number(&self) -> u32 {
        self.game.as_ref().map_or(0, |g| g.game)
    }

    pub async fn act(&mut self, action: ClientAction) -> Result<(), Refusal> {
        let game = self.game_number();
        self.request(|id| ClientMessage::Act { id, game, action })
            .await
    }

    pub async fn press(&mut self, button: &str) -> Result<(), Refusal> {
        let button = button.into();
        self.act(ClientAction::Button { button }).await
    }

    pub async fn drag(&mut self, object: &str, to: Location) -> Result<(), Refusal> {
        let object = object.into();
        self.act(ClientAction::Move {
            object,
            to,
            turn: None,
        })
        .await
    }

    /// Puts something down loose on the table, turned this way.
    pub async fn put(&mut self, object: &str, [x, z]: [f64; 2], turn: f32) -> Result<(), Refusal> {
        let object = object.into();
        let to = Location::free([x, 0.0, z]);
        self.act(ClientAction::Move {
            object,
            to,
            turn: Some(turn),
        })
        .await
    }

    pub async fn set_rules(&mut self, rules: bool) -> Result<(), Refusal> {
        self.request(|id| ClientMessage::SetRules { id, rules })
            .await
    }

    pub async fn undo(&mut self) -> Result<(), Refusal> {
        let game = self.game_number();
        self.request(|id| ClientMessage::Undo { id, game }).await
    }

    pub async fn hints(&mut self, object: &str) -> Result<Vec<Location>, Refusal> {
        let (game, object) = (self.game_number(), object.to_owned());
        match self
            .ask(|id| ClientMessage::Hints { id, game, object })
            .await
        {
            ServerMessage::Hints { to, .. } => Ok(to),
            ServerMessage::Refused { reason, .. } => Err(reason),
            other => panic!("not an answer: {other:?}"),
        }
    }

    pub fn objects(&self) -> &[ClientObject] {
        self.game
            .as_ref()
            .and_then(|g| g.objects.as_deref())
            .unwrap_or_default()
    }

    /// The object at this location, as this client knows it.
    pub fn at(&self, location: &Location) -> &ClientObject {
        self.objects()
            .iter()
            .find(|o| o.location == *location)
            .unwrap_or_else(|| panic!("nothing at {location:?}"))
    }

    pub fn in_zone(&self, zone: &str) -> Vec<&ClientObject> {
        self.objects()
            .iter()
            .filter(|o| o.location.zone() == Some(zone))
            .collect()
    }

    pub fn panels(&self) -> &[Panel] {
        self.game
            .as_ref()
            .and_then(|g| g.panels.as_deref())
            .unwrap_or_default()
    }

    pub fn status(&self) -> &str {
        self.game.as_ref().map_or("", |g| &g.status)
    }

    pub fn players(&self) -> BTreeMap<String, String> {
        self.game
            .as_ref()
            .and_then(|g| g.players.clone())
            .unwrap_or_default()
    }
}

async fn send(socket: &mut Socket, message: &ClientMessage) {
    let text = serde_json::to_string(message).unwrap();
    socket.send(Message::Text(text.into())).await.unwrap();
}
