use crate::App;
use crate::limits::Connected;
use crate::names::tidy_code;
use crate::room::ToRoom;
use axum::extract::ws::{CloseFrame, Message, Utf8Bytes, WebSocket};
use futures_util::stream::{SplitSink, SplitStream};
use futures_util::{SinkExt, StreamExt};
use opentabletop_protocol::{ClientMessage, Refusal, ServerMessage, close};
use std::pin::pin;
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::sync::{mpsc, oneshot};
use tokio::time::{MissedTickBehavior, interval, timeout};
use tokio_util::sync::CancellationToken;

/// A room's end of a connection.
#[derive(Debug, Clone)]
pub(crate) struct Connection {
    pub(crate) id: u64,
    outbox: mpsc::Sender<Outgoing>,
    /// Drops the connection without waiting for its outbox.
    kick: CancellationToken,
}

#[derive(Debug)]
enum Outgoing {
    Text(String),
    Close(u16),
}

impl Connection {
    /// Queues a message without waiting. A client whose outbox is full reads too
    /// slowly, and is dropped.
    pub(crate) fn send(&self, message: &ServerMessage) {
        match serde_json::to_string(message) {
            Ok(json) => self.queue(Outgoing::Text(json)),
            Err(error) => tracing::error!(%error, "a message can't be written"),
        }
    }

    /// Closes the connection once everything queued has been sent.
    pub(crate) fn close(&self, code: u16) {
        self.queue(Outgoing::Close(code));
    }

    fn queue(&self, outgoing: Outgoing) {
        if let Err(mpsc::error::TrySendError::Full(_)) = self.outbox.try_send(outgoing) {
            self.kick.cancel();
        }
    }
}

/// So many messages a second, with a burst allowed.
struct Allowance {
    tokens: f64,
    burst: f64,
    per_second: f64,
    at: Instant,
}

impl Allowance {
    fn take(&mut self, now: Instant) -> bool {
        let refill = now.duration_since(self.at).as_secs_f64() * self.per_second;
        self.tokens = (self.tokens + refill).min(self.burst);
        self.at = now;
        if self.tokens < 1.0 {
            return false;
        }
        self.tokens -= 1.0;
        true
    }
}

type Sink = SplitSink<WebSocket, Message>;
type Stream = SplitStream<WebSocket>;

/// Serves a WebSocket until either side closes it. It counts against its
/// address until then.
pub(crate) async fn serve(app: Arc<App>, socket: WebSocket, connected: Connected) {
    let (mut sink, mut stream) = socket.split();
    let entered = tokio::select! {
        entered = enter(&app, &mut stream) => entered,
        () = app.shutdown.cancelled() => Err(close::SHUTDOWN),
    };
    let (connection, room, outbox) = match entered {
        Ok(entered) => entered,
        Err(code) => {
            write_close(&mut sink, code).await;
            drain(&mut stream).await;
            return;
        }
    };

    let kick = connection.kick.clone();
    let mut writing = pin!(write(Arc::clone(&app), sink, outbox, kick, &connected));
    let writer_is_done = tokio::select! {
        () = read(&app, &mut stream, &connection, &room) => false,
        () = &mut writing => true,
        // A room says why before it closes. If it broke down, nothing is queued,
        // and this is what the client hears.
        () = room.closed() => {
            connection.close(close::FAILED);
            false
        }
    };
    // Dropping the last sender lets the writer finish, and close.
    let id = connection.id;
    drop(connection);
    let _ = room.send(ToRoom::Detach { connection: id }).await;
    if !writer_is_done {
        let _ = timeout(app.settings.send_within, writing).await;
    }
    drain(&mut stream).await;
}

/// Waits for the hello and finds the member. Fails with a close code.
async fn enter(
    app: &Arc<App>,
    stream: &mut Stream,
) -> Result<(Connection, mpsc::Sender<ToRoom>, mpsc::Receiver<Outgoing>), u16> {
    let first = timeout(app.settings.hello_within, stream.next()).await;
    let Ok(Some(Ok(Message::Text(text)))) = first else {
        return Err(close::NO_ENTRY);
    };
    let Ok(ClientMessage::Hello { code, token }) = serde_json::from_str(&text) else {
        return Err(close::NO_ENTRY);
    };
    let room = tidy_code(&code).and_then(|code| app.rooms.find(&code));
    let room = room.ok_or(close::NO_ENTRY)?;

    let (outbox, queued) = mpsc::channel(app.settings.outbox.max(1));
    let connection = Connection {
        id: app.next_number(),
        outbox,
        kick: CancellationToken::new(),
    };
    let (reply, answer) = oneshot::channel();
    let attach = ToRoom::Attach {
        token,
        connection: connection.clone(),
        reply,
    };
    let _ = room.send(attach).await;
    match answer.await {
        Ok(true) => Ok((connection, room, queued)),
        Ok(false) | Err(_) => Err(close::NO_ENTRY),
    }
}

/// Passes on what the client sends, until it goes quiet or misbehaves.
async fn read(
    app: &App,
    stream: &mut Stream,
    connection: &Connection,
    room: &mpsc::Sender<ToRoom>,
) {
    let settings = &app.settings;
    let mut allowance = Allowance {
        tokens: settings.message_burst.max(1).into(),
        burst: settings.message_burst.max(1).into(),
        per_second: settings.messages_per_second.into(),
        at: Instant::now(),
    };
    let mut strikes = 0;
    // A healthy client answers every heartbeat.
    let patience = settings.heartbeat.saturating_mul(3);
    while let Ok(Some(message)) = timeout(patience, stream.next()).await {
        let Ok(message) = message else {
            // Too large, not a WebSocket message, or the connection broke.
            connection.close(close::ABUSE);
            return;
        };
        let (id, reason) = match message {
            Message::Close(_) => return,
            _ if !allowance.take(Instant::now()) => (None, Refusal::TooFast),
            // Nothing to do for these, but they do use up the allowance.
            Message::Ping(_) | Message::Pong(_) => continue,
            Message::Binary(_) => (None, Refusal::Malformed),
            Message::Text(text) => match serde_json::from_str(&text) {
                Ok(message) => {
                    let said = ToRoom::Said {
                        connection: connection.id,
                        message,
                    };
                    if room.send(said).await.is_err() {
                        return;
                    }
                    continue;
                }
                // Say which request was refused, if it has a number.
                Err(_) => (request_id(&text), Refusal::Malformed),
            },
        };
        strikes += 1;
        if strikes > settings.max_strikes {
            connection.close(close::ABUSE);
            return;
        }
        connection.send(&ServerMessage::Refused { id, reason });
    }
}

fn request_id(text: &str) -> Option<u32> {
    let value: serde_json::Value = serde_json::from_str(text).ok()?;
    value.get("id")?.as_u64()?.try_into().ok()
}

/// Writes what is queued, and a heartbeat now and then.
async fn write(
    app: Arc<App>,
    mut sink: Sink,
    mut outbox: mpsc::Receiver<Outgoing>,
    kick: CancellationToken,
    connected: &Connected,
) {
    let mut heartbeat = interval(app.settings.heartbeat.max(Duration::from_millis(1)));
    heartbeat.set_missed_tick_behavior(MissedTickBehavior::Delay);
    let code = loop {
        let message = tokio::select! {
            biased;
            () = kick.cancelled() => break close::TOO_SLOW,
            outgoing = outbox.recv() => match outgoing {
                Some(Outgoing::Text(json)) => {
                    app.limits.spend(connected.address, json.len());
                    Message::Text(json.into())
                }
                Some(Outgoing::Close(code)) => break code,
                // Nobody is left to send anything, without having said goodbye.
                None => break close::FAILED,
            },
            _ = heartbeat.tick() => Message::Ping(axum::body::Bytes::new()),
        };
        let sent = tokio::select! {
            sent = timeout(app.settings.send_within, sink.send(message)) => sent,
            () = kick.cancelled() => break close::TOO_SLOW,
        };
        match sent {
            Ok(Ok(())) => {}
            Ok(Err(_)) => return,
            Err(_) => break close::TOO_SLOW,
        }
    };
    write_close(&mut sink, code).await;
}

/// Says goodbye, but doesn't insist.
async fn write_close(sink: &mut Sink, code: u16) {
    let frame = CloseFrame {
        code,
        reason: Utf8Bytes::default(),
    };
    let _ = timeout(
        Duration::from_secs(1),
        sink.send(Message::Close(Some(frame))),
    )
    .await;
}

/// Waits a moment for the client to close its side. Hanging up with messages
/// unread would make the system throw away the close code on its way out.
async fn drain(stream: &mut Stream) {
    let rest = async { while let Some(Ok(_)) = stream.next().await {} };
    let _ = timeout(Duration::from_secs(1), rest).await;
}
