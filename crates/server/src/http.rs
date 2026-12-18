use crate::App;
use axum::Json;
use axum::Router;
use axum::extract::{Path, State, WebSocketUpgrade};
use axum::http::{StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use opentabletop_protocol::{JoinError, JoinRefused, JoinRoom, Joined, NewRoom, PackInfo};
use std::sync::Arc;

pub(crate) fn router(app: Arc<App>) -> Router {
    Router::new()
        .route("/api/packs", get(packs))
        .route("/api/assets/{file}", get(asset))
        .route("/api/rooms", post(new_room))
        .route("/api/rooms/{code}", get(peek_room))
        .route("/api/rooms/{code}/members", post(join_room))
        .route("/ws", get(websocket))
        .with_state(app)
}

async fn packs(State(app): State<Arc<App>>) -> Json<Vec<PackInfo>> {
    Json(app.packs.infos())
}

/// A pack's file. Named by its content, so it never changes: kept for a year.
/// Packs are anyone's, so an SVG opened on its own can run nothing.
async fn asset(State(app): State<Arc<App>>, Path(file): Path<String>) -> Response {
    let Some(asset) = app.packs.file(&file) else {
        return StatusCode::NOT_FOUND.into_response();
    };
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

async fn new_room(State(app): State<Arc<App>>, Json(body): Json<NewRoom>) -> Response {
    answer(app.open_room(body.pack.as_deref(), body.nickname).await)
}

/// What's going on in a room, for someone with its code deciding to join.
async fn peek_room(State(app): State<Arc<App>>, Path(code): Path<String>) -> Response {
    match app.peek_room(&code).await {
        Some(info) => Json(info).into_response(),
        None => (
            StatusCode::NOT_FOUND,
            Json(JoinRefused {
                error: JoinError::NoSuchRoom,
            }),
        )
            .into_response(),
    }
}

async fn join_room(
    State(app): State<Arc<App>>,
    Path(code): Path<String>,
    Json(body): Json<JoinRoom>,
) -> Response {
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
            };
            (status, Json(JoinRefused { error })).into_response()
        }
    }
}

async fn websocket(State(app): State<Arc<App>>, upgrade: WebSocketUpgrade) -> Response {
    let tasks = app.tasks.clone();
    upgrade
        .max_message_size(app.settings.max_message_bytes)
        .on_upgrade(move |socket| tasks.track_future(crate::connection::serve(app, socket)))
}
