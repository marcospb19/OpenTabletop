//! What running on the internet needs: the website from the same server, and
//! limits on what one address may do.

mod common;

use common::{TestServer, settings};
use opentabletop_protocol::JoinError;
use opentabletop_server::Settings;
use std::path::PathBuf;

/// A small built website, as `npm run build` leaves it, in a folder of its own.
fn website(name: &str) -> PathBuf {
    let folder = std::env::temp_dir().join(format!("opentabletop-{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&folder);
    std::fs::create_dir_all(folder.join("assets")).unwrap();
    std::fs::write(
        folder.join("index.html"),
        "<!doctype html><title>OT</title>",
    )
    .unwrap();
    std::fs::write(folder.join("assets/index-1a2b.js"), "console.log(1)").unwrap();
    std::fs::write(folder.join("assets/index-1a2b.js.gz"), "small").unwrap();
    folder
}

async fn get(server: &TestServer, path: &str, gzip: bool) -> reqwest::Response {
    let url = format!("http://{}{path}", server.address);
    let request = server.http.get(url);
    let request = if gzip {
        request.header("accept-encoding", "gzip, br")
    } else {
        request
    };
    request.send().await.unwrap()
}

#[tokio::test]
async fn the_server_serves_the_website_next_to_the_api() {
    let folder = website("site");
    let server = TestServer::with(
        Settings {
            website: Some(folder.clone()),
            ..settings()
        },
        &[],
    )
    .await;

    for page in ["/", "/anything"] {
        let response = get(&server, page, false).await;
        assert_eq!(response.status(), 200, "{page}");
        assert_eq!(response.headers()["cache-control"], "no-cache");
        assert!(response.text().await.unwrap().contains("<title>OT</title>"));
    }
    let script = get(&server, "/assets/index-1a2b.js", true).await;
    assert_eq!(script.headers()["content-encoding"], "gzip");
    let cache = script.headers()["cache-control"].to_str().unwrap();
    assert!(cache.contains("immutable"), "{cache}");
    assert_eq!(script.text().await.unwrap(), "small");

    // The API is still the API, and a file that isn't there isn't a page.
    assert_eq!(get(&server, "/api/packs", false).await.status(), 200);
    assert_eq!(get(&server, "/api/nothing", false).await.status(), 404);
    assert_eq!(get(&server, "/assets/old.js", false).await.status(), 404);
    let health = get(&server, "/api/health", false).await;
    assert_eq!(health.text().await.unwrap(), "ok");
    let _ = std::fs::remove_dir_all(folder);
}

#[tokio::test]
async fn without_a_website_the_server_says_how_to_build_one() {
    let server = TestServer::start().await;
    let response = get(&server, "/", false).await;
    assert_eq!(response.status(), 404);
    assert!(response.text().await.unwrap().contains("npm run build"));
}

#[tokio::test]
async fn one_address_opening_rooms_too_fast_waits() {
    let mut limited = settings();
    limited.per_address.rooms_per_minute = 2;
    limited.per_address.joins_per_minute = 3;
    let server = TestServer::with(limited, &[]).await;

    let room = server.open("org.tabletop.chess", "Ana").await.unwrap();
    server.open("org.tabletop.chess", "Ana").await.unwrap();
    let refused = server.open("org.tabletop.chess", "Ana").await.unwrap_err();
    assert_eq!(refused.error, JoinError::TooFast);

    // Looking in and joining share an allowance, so codes can't be guessed at
    // any speed either.
    assert_eq!(server.peek(&room.code).await.0, 200);
    server.join(&room.code, "Ben").await.unwrap();
    assert_eq!(server.peek("ZZZZ-ZZZZ").await.0, 404);
    let (status, body) = server.peek(&room.code).await;
    assert_eq!((status, &body["error"]), (429, &"too_fast".into()));
}

#[tokio::test]
async fn behind_a_proxy_each_visitor_counts_on_their_own() {
    let mut limited = settings();
    limited.per_address.rooms_per_minute = 1;
    limited.client_address_header = Some("fly-client-ip".parse().unwrap());
    let server = TestServer::with(limited, &[]).await;

    let open = |ip: &'static str| {
        let url = format!("http://{}/api/rooms", server.address);
        let body = serde_json::json!({ "pack": "org.tabletop.chess", "nickname": "Ana" });
        let request = server
            .http
            .post(url)
            .header("fly-client-ip", ip)
            .json(&body);
        async move { request.send().await.unwrap().status() }
    };
    assert_eq!(open("192.0.2.1").await, 201);
    assert_eq!(open("192.0.2.1").await, 429);
    assert_eq!(open("192.0.2.2").await, 201);
}
