use clap::Parser;
use opentabletop_server::{Packs, Settings, serve, stop_signal};
use std::path::PathBuf;
use tokio::net::TcpListener;
use tokio_util::sync::CancellationToken;

/// Serves OpenTabletop rooms.
#[derive(Parser)]
struct Args {
    /// Where to listen.
    #[arg(long, default_value = "127.0.0.1:8080")]
    listen: String,
    /// A folder of bundled packs (`npm run fixtures` writes some to
    /// crates/script/tests/packs), each one's assets in a folder named like it.
    #[arg(long)]
    packs: PathBuf,
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    tracing_subscriber::fmt::init();
    let args = Args::parse();
    let settings = Settings::default();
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
