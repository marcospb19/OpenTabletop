use axum::http::HeaderName;
use clap::Parser;
use opentabletop_server::{Packs, Settings, serve, stop_signal};
use std::path::PathBuf;
use tokio::net::TcpListener;
use tokio_util::sync::CancellationToken;

/// Serves OpenTabletop rooms, and the website if it's built. Limits left out
/// keep their defaults, which suit a small public server.
#[derive(Parser)]
struct Args {
    /// Where to listen.
    #[arg(long, default_value = "127.0.0.1:8080")]
    listen: String,
    /// A folder of bundled packs (`npm run fixtures` writes some to
    /// crates/script/tests/packs), each one's assets in a folder named like it.
    #[arg(long)]
    packs: PathBuf,
    /// The built client (`npm run build` in `client` makes `client/dist`), to
    /// serve at every path that isn't the API's.
    #[arg(long, value_name = "FOLDER")]
    website: Option<PathBuf>,
    /// Behind a proxy, the header with the visitor's address (on Fly,
    /// `fly-client-ip`). Only trust it behind one, since anyone can send it.
    #[arg(long, value_name = "HEADER")]
    client_address_header: Option<HeaderName>,
    /// Rooms open at once [default: 1000].
    #[arg(long)]
    max_rooms: Option<usize>,
    /// WebSockets open at once, everyone's together [default: 5000].
    #[arg(long)]
    max_connections: Option<usize>,
    /// Rooms one address may open a minute [default: 10].
    #[arg(long)]
    rooms_per_minute_per_address: Option<u32>,
    /// Rooms one address may join or look into a minute [default: 60].
    #[arg(long)]
    joins_per_minute_per_address: Option<u32>,
    /// WebSockets one address may have open [default: 50].
    #[arg(long)]
    connections_per_address: Option<usize>,
    /// Megabytes everyone may download together at once: pages, games' files
    /// and messages [default: 20000].
    #[arg(long, value_name = "MB")]
    traffic: Option<u32>,
    /// Megabytes that come back an hour [default: 14400].
    #[arg(long, value_name = "MB")]
    traffic_per_hour: Option<u32>,
    /// Megabytes one address may download at once [default: 1000].
    #[arg(long, value_name = "MB")]
    traffic_per_address: Option<u32>,
    /// Megabytes that come back an hour for one address [default: 500].
    #[arg(long, value_name = "MB")]
    traffic_per_address_per_hour: Option<u32>,
}

impl Args {
    fn settings(&self) -> Settings {
        let mut settings = Settings {
            website: self.website.clone(),
            client_address_header: self.client_address_header.clone(),
            ..Settings::default()
        };
        let set = |to: &mut usize, from: Option<usize>| *to = from.unwrap_or(*to);
        set(&mut settings.max_rooms, self.max_rooms);
        set(&mut settings.max_connections, self.max_connections);
        let per = &mut settings.per_address;
        set(&mut per.connections, self.connections_per_address);
        let set = |to: &mut u32, from: Option<u32>| *to = from.unwrap_or(*to);
        set(&mut per.rooms_per_minute, self.rooms_per_minute_per_address);
        set(&mut per.joins_per_minute, self.joins_per_minute_per_address);
        set(&mut per.traffic, self.traffic_per_address);
        set(&mut per.traffic_per_hour, self.traffic_per_address_per_hour);
        set(&mut settings.traffic, self.traffic);
        set(&mut settings.traffic_per_hour, self.traffic_per_hour);
        settings
    }
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    tracing_subscriber::fmt::init();
    let args = Args::parse();
    let settings = args.settings();
    let packs = Packs::from_folder(&args.packs, settings.script)?;
    let listener = TcpListener::bind(&args.listen).await?;
    let shutdown = CancellationToken::new();
    let stop = shutdown.clone();
    tokio::spawn(async move {
        let _ = stop_signal().await;
        stop.cancel();
    });
    serve(listener, settings, packs, shutdown).await?;
    Ok(())
}
