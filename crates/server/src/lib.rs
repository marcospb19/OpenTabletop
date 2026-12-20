//! The OpenTabletop server: rooms, seats and WebSockets around the engine. The
//! messages are in `opentabletop-protocol`, the games are packs run by
//! `opentabletop-script`.

/// A single WebSocket: checks what a client sends, and writes what it should get.
mod connection;
/// The routes: plain HTTP, and the way into a WebSocket.
mod http;
/// What each address may do, and how much everyone may download.
mod limits;
/// Room codes, nicknames and secrets.
mod names;
/// The games this server has.
mod packs;
mod physics;
/// A room is a task that owns its members and their game. Everything reaches
/// it through one channel, so there is nothing to lock, and it never waits for
/// a client. Rooms are spread over a few threads, and stay on theirs: a
/// pack's QuickJS runtime can't move between threads.
mod room;
mod settings;
/// The client's pages, built.
mod website;

pub use packs::{ASSETS_PATH, AssetFile, PackSource, Packs, PacksError};
pub use settings::{PerAddress, Settings};

use limits::Limits;
use names::new_code;
use opentabletop_protocol::{JoinError, Joined, RoomInfo};
use room::{RoomTask, ToRoom};
use std::collections::HashMap;
use std::net::SocketAddr;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::Duration;
use tokio::net::TcpListener;
use tokio::sync::{mpsc, oneshot};
use tokio::time::timeout;
use tokio_util::sync::CancellationToken;
use tokio_util::task::{LocalPoolHandle, TaskTracker};
use tracing::{info, warn};
use website::Website;

/// What the whole server shares.
struct App {
    settings: Settings,
    packs: Packs,
    website: Website,
    limits: Arc<Limits>,
    rooms: Rooms,
    pool: LocalPoolHandle,
    /// Numbers for connections.
    numbers: AtomicU64,
    /// Every room and WebSocket.
    tasks: TaskTracker,
    shutdown: CancellationToken,
}

/// The open rooms by code.
#[derive(Default)]
struct Rooms(Mutex<HashMap<String, mpsc::Sender<ToRoom>>>);

impl Rooms {
    fn lock(&self) -> MutexGuard<'_, HashMap<String, mpsc::Sender<ToRoom>>> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn find(&self, code: &str) -> Option<mpsc::Sender<ToRoom>> {
        self.lock().get(code).cloned()
    }
}

/// Takes a room off the list when its task ends, also if that is a panic.
struct Listed {
    app: Arc<App>,
    code: String,
}

impl Drop for Listed {
    fn drop(&mut self) {
        self.app.rooms.lock().remove(&self.code);
    }
}

impl App {
    fn next_number(&self) -> u64 {
        self.numbers.fetch_add(1, Ordering::Relaxed)
    }

    /// Opens a room, for a pack or for none yet, with this member as its host.
    async fn open_room(
        self: &Arc<Self>,
        pack: Option<&str>,
        nickname: String,
    ) -> Result<Joined, JoinError> {
        let pack = match pack {
            Some(id) => Some(self.packs.get(id).ok_or(JoinError::NoSuchPack)?),
            None => None,
        };
        let (sender, inbox) = mpsc::channel(256);
        let code = {
            let mut rooms = self.rooms.lock();
            if rooms.len() >= self.settings.max_rooms {
                return Err(JoinError::ServerFull);
            }
            let code = std::iter::repeat_with(new_code)
                .find(|c| !rooms.contains_key(c))
                .unwrap_or_default();
            rooms.insert(code.clone(), sender.clone());
            code
        };
        let listed = Listed {
            app: Arc::clone(self),
            code: code.clone(),
        };
        let app = Arc::clone(self);
        let task = self.pool.spawn_pinned(move || async move {
            let _listed = listed;
            RoomTask::new(app, code, pack).run(inbox).await;
        });
        self.tasks.spawn(async move {
            if let Err(error) = task.await {
                warn!(%error, "a room broke down");
            }
        });
        // The room is new, so a refusal can only be the nickname.
        self.ask(&sender, nickname).await
    }

    async fn join_room(&self, code: &str, nickname: String) -> Result<Joined, JoinError> {
        let room = names::tidy_code(code)
            .and_then(|code| self.rooms.find(&code))
            .ok_or(JoinError::NoSuchRoom)?;
        self.ask(&room, nickname).await
    }

    /// What's going on in a room, without joining it.
    async fn peek_room(&self, code: &str) -> Option<RoomInfo> {
        let room = names::tidy_code(code).and_then(|code| self.rooms.find(&code))?;
        let (reply, answer) = oneshot::channel();
        room.send(ToRoom::Peek { reply }).await.ok()?;
        answer.await.ok()
    }

    async fn ask(
        &self,
        room: &mpsc::Sender<ToRoom>,
        nickname: String,
    ) -> Result<Joined, JoinError> {
        let (reply, answer) = oneshot::channel();
        let join = ToRoom::Join { nickname, reply };
        if room.send(join).await.is_err() {
            return Err(JoinError::NoSuchRoom);
        }
        // No answer means that it closed just now.
        answer.await.unwrap_or(Err(JoinError::NoSuchRoom))
    }
}

/// Runs the server on this listener until `shutdown` is cancelled, then says
/// goodbye to everyone.
pub async fn serve(
    listener: TcpListener,
    settings: Settings,
    packs: Packs,
    shutdown: CancellationToken,
) -> std::io::Result<()> {
    let website = match &settings.website {
        Some(folder) => Website::read(folder)?,
        None => Website::default(),
    };
    if settings.website.is_some() && website.is_empty() {
        warn!("the website folder has no index.html: build the client first");
    }
    let app = Arc::new(App {
        pool: LocalPoolHandle::new(settings.room_threads.max(1)),
        limits: Limits::new(&settings),
        settings,
        packs,
        website,
        rooms: Rooms::default(),
        numbers: AtomicU64::new(1),
        tasks: TaskTracker::new(),
        shutdown: shutdown.clone(),
    });
    info!(address = ?listener.local_addr()?, packs = app.packs.by_id.len(), "listening");
    let stop = shutdown.clone().cancelled_owned();
    let router = http::router(Arc::clone(&app));
    let service = router.into_make_service_with_connect_info::<SocketAddr>();
    let result = axum::serve(listener, service)
        .with_graceful_shutdown(stop)
        .await;
    // Rooms and connections watch `shutdown` themselves.
    shutdown.cancel();
    app.tasks.close();
    if timeout(Duration::from_secs(5), app.tasks.wait())
        .await
        .is_err()
    {
        warn!(left = app.tasks.len(), "some tasks did not finish in time");
    }
    info!("stopped");
    result
}

/// Waits until the OS asks the program to stop.
pub async fn stop_signal() -> std::io::Result<()> {
    #[cfg(unix)]
    {
        use tokio::signal::unix::{SignalKind, signal};
        let mut terminate = signal(SignalKind::terminate())?;
        tokio::select! {
            result = tokio::signal::ctrl_c() => result,
            _ = terminate.recv() => Ok(()),
        }
    }
    #[cfg(not(unix))]
    tokio::signal::ctrl_c().await
}
