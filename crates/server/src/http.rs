use crate::App;
use crate::limits::Address;
use axum::Json;
use axum::Router;
use axum::extract::{ConnectInfo, FromRequestParts, Path, State, WebSocketUpgrade};
use axum::http::request::Parts;
use axum::http::{HeaderMap, StatusCode, Uri, header};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use opentabletop_protocol::{JoinError, JoinRefused, JoinRoom, Joined, NewRoom, PackInfo};
use std::convert::Infallible;
use std::net::SocketAddr;
use std::sync::Arc;

pub(crate) fn router(app: Arc<App>) -> Router {
    Router::new()
        .route("/api/packs", get(packs))
        .route("/api/assets/{file}", get(asset))
        .route("/api/rooms", post(new_room))
        .route("/api/rooms/{code}", get(peek_room))
        .route("/api/rooms/{code}/members", post(join_room))
        .route("/api/health", get(health))
        .route("/ws", get(websocket))
        .fallback(get(website))
        .with_state(app)
}

/// Where a request comes from, as far as the limits are concerned.
struct Visitor(Address);

impl FromRequestParts<Arc<App>> for Visitor {
    type Rejection = Infallible;

    async fn from_request_parts(parts: &mut Parts, app: &Arc<App>) -> Result<Self, Infallible> {
        let peer = parts.extensions.get::<ConnectInfo<SocketAddr>>();
        let address = app
            .limits
            .address_of(&parts.headers, peer.map(|info| info.0));
        Ok(Visitor(address))
    }
}

/// What's sent instead of a file once the traffic has run out for now.
fn busy() -> Response {
    let text = "Too much has been downloaded just now. Try again in a minute.\n";
    (
        StatusCode::SERVICE_UNAVAILABLE,
        [(header::RETRY_AFTER, "60")],
        text,
    )
        .into_response()
}

/// For the host to see that the server is up. Not counted, as it asks often.
async fn health() -> &'static str {
    "ok"
}

async fn website(
    State(app): State<Arc<App>>,
    Visitor(visitor): Visitor,
    uri: Uri,
    headers: HeaderMap,
) -> Response {
    if !app.limits.may_download(visitor) {
        return busy();
    }
    app.limits
        .spend(visitor, app.website.size(uri.path(), &headers));
    app.website.get(uri.path(), &headers)
}

async fn packs(State(app): State<Arc<App>>) -> Json<Vec<PackInfo>> {
    Json(app.packs.infos())
}

/// A pack's file. Named by its content, so it never changes: kept for a year.
/// Packs are anyone's, so an SVG opened on its own can run nothing.
async fn asset(
    State(app): State<Arc<App>>,
    Visitor(visitor): Visitor,
    Path(file): Path<String>,
) -> Response {
    let Some(asset) = app.packs.file(&file) else {
        return StatusCode::NOT_FOUND.into_response();
    };
    if !app.limits.may_download(visitor) {
        return busy();
    }
    app.limits.spend(visitor, asset.bytes.len());
    (
        [
            (header::CONTENT_TYPE, asset.content_type),
            (header::CACHE_CONTROL, "public, max-age=31536000, immutable"),
            (header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
            (
                header::CONTENT_SECURITY_POLICY,
                "default-src 'none'; style-src 'unsafe-inline'; sandbox",
            ),
        ],
        asset.bytes.clone(),
    )
        .into_response()
}

async fn new_room(
    State(app): State<Arc<App>>,
    Visitor(visitor): Visitor,
    Json(body): Json<NewRoom>,
) -> Response {
    if let Err(error) = app.limits.open_room(visitor) {
        return answer(Err(error));
    }
    answer(app.open_room(body.pack.as_deref(), body.nickname).await)
}

/// What's going on in a room, for someone with its code deciding to join.
async fn peek_room(
    State(app): State<Arc<App>>,
    Visitor(visitor): Visitor,
    Path(code): Path<String>,
) -> Response {
    if let Err(error) = app.limits.join(visitor) {
        return answer(Err(error));
    }
    match app.peek_room(&code).await {
        Some(info) => Json(info).into_response(),
        None => answer(Err(JoinError::NoSuchRoom)),
    }
}

async fn join_room(
    State(app): State<Arc<App>>,
    Visitor(visitor): Visitor,
    Path(code): Path<String>,
    Json(body): Json<JoinRoom>,
) -> Response {
    if let Err(error) = app.limits.join(visitor) {
        return answer(Err(error));
    }
    answer(app.join_room(&code, body.nickname).await)
}

fn answer(joined: Result<Joined, JoinError>) -> Response {
    match joined {
        Ok(joined) => (StatusCode::CREATED, Json(joined)).into_response(),
        Err(error) => {
            let status = match error {
                JoinError::BadNickname => StatusCode::BAD_REQUEST,
                JoinError::NicknameTaken | JoinError::RoomFull => StatusCode::CONFLICT,
                JoinError::NoSuchRoom | JoinError::NoSuchPack => StatusCode::NOT_FOUND,
                JoinError::ServerFull => StatusCode::SERVICE_UNAVAILABLE,
                JoinError::TooFast => StatusCode::TOO_MANY_REQUESTS,
            };
            (status, Json(JoinRefused { error })).into_response()
        }
    }
}

async fn websocket(
    State(app): State<Arc<App>>,
    Visitor(visitor): Visitor,
    upgrade: WebSocketUpgrade,
) -> Response {
    let Some(connected) = app.limits.connect(visitor) else {
        return (
            StatusCode::SERVICE_UNAVAILABLE,
            [(header::RETRY_AFTER, "10")],
        )
            .into_response();
    };
    let tasks = app.tasks.clone();
    upgrade
        .max_message_size(app.settings.max_message_bytes)
        .on_upgrade(move |socket| {
            tasks.track_future(crate::connection::serve(app, socket, connected))
        })
}
