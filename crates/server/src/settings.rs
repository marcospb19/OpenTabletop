use opentabletop_script::Limits;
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
    /// Dice land this long after they are thrown, with random faces, until there
    /// is physics.
    pub dice_land_after: Duration,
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
}

impl Default for Settings {
    fn default() -> Self {
        Settings {
            max_rooms: 1000,
            max_members: 16,
            room_threads: std::thread::available_parallelism().map_or(2, usize::from),
            close_empty_rooms_after: Duration::from_secs(15 * 60),
            dice_land_after: Duration::from_millis(1200),
            script: Limits::default(),
            hello_within: Duration::from_secs(10),
            heartbeat: Duration::from_secs(20),
            outbox: 64,
            max_message_bytes: 16 << 10,
            messages_per_second: 20,
            message_burst: 40,
            max_strikes: 20,
            send_within: Duration::from_secs(10),
        }
    }
}
