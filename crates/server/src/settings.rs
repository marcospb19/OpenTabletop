use axum::http::HeaderName;
use opentabletop_script::Limits;
use std::path::PathBuf;
use std::time::Duration;

/// How much the server puts up with. The defaults suit a small public server.
#[derive(Clone, Debug)]
pub struct Settings {
    pub max_rooms: usize,
    /// Players and spectators together.
    pub max_members: usize,
    /// Threads that run rooms. A room stays on one, since its pack's QuickJS
    /// runtime can't move.
    pub room_threads: usize,
    /// A room nobody is connected to closes after this long.
    pub close_empty_rooms_after: Duration,
    /// How long dice take to land, against real time: 1 is as the physics has
    /// it, 0.1 ten times as fast (for tests).
    pub dice_time: f64,
    /// What each pack may use.
    pub script: Limits,
    /// A WebSocket that sends no hello in this time is closed.
    pub hello_within: Duration,
    /// How often to ping a WebSocket. One that is quiet for three of these is closed.
    pub heartbeat: Duration,
    /// Messages queued for one client. One that falls this far behind is dropped.
    pub outbox: usize,
    pub max_message_bytes: usize,
    pub messages_per_second: u32,
    pub message_burst: u32,
    /// Messages that make no sense, or come too fast, before the connection is closed.
    pub max_strikes: u32,
    /// How long a WebSocket may take to take a message.
    pub send_within: Duration,
    /// The folder `npm run build` makes in `client`, served at every path that
    /// isn't the API's. Without it, the server has no pages.
    pub website: Option<PathBuf>,
    /// WebSockets, everyone's together.
    pub max_connections: usize,
    /// Behind a proxy, the header it puts the visitor's address in (on Fly,
    /// `fly-client-ip`). Without one, the address is the connection's.
    pub client_address_header: Option<HeaderName>,
    /// What one address may do. A whole school or office can share one, so
    /// these leave room for a few tables of friends.
    pub per_address: PerAddress,
    /// Megabytes everyone may download together at once, after which it comes
    /// back at so many an hour: the website, the games' pictures and models,
    /// and every message. Traffic costs money.
    pub traffic: u32,
    pub traffic_per_hour: u32,
}

/// What one address may do.
#[derive(Clone, Debug)]
pub struct PerAddress {
    pub rooms_per_minute: u32,
    /// Joining rooms and looking into them, which is also how someone would
    /// guess at codes.
    pub joins_per_minute: u32,
    pub connections: usize,
    /// Megabytes, at once and then an hour, as for everyone.
    pub traffic: u32,
    pub traffic_per_hour: u32,
}

impl Default for PerAddress {
    fn default() -> Self {
        PerAddress {
            rooms_per_minute: 10,
            joins_per_minute: 60,
            connections: 50,
            traffic: 1000,
            traffic_per_hour: 500,
        }
    }
}

impl Default for Settings {
    fn default() -> Self {
        Settings {
            max_rooms: 1000,
            max_members: 16,
            room_threads: std::thread::available_parallelism().map_or(2, usize::from),
            close_empty_rooms_after: Duration::from_secs(15 * 60),
            dice_time: 1.0,
            script: Limits::default(),
            hello_within: Duration::from_secs(10),
            heartbeat: Duration::from_secs(20),
            outbox: 64,
            max_message_bytes: 16 << 10,
            messages_per_second: 20,
            message_burst: 40,
            max_strikes: 20,
            send_within: Duration::from_secs(10),
            website: None,
            max_connections: 5000,
            client_address_header: None,
            per_address: PerAddress::default(),
            traffic: 20_000,
            traffic_per_hour: 14_400,
        }
    }
}
