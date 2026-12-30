//! Builds the packs written in Rust, for the tests that run them. This needs the
//! `wasm32-unknown-unknown` target (`rustup target add wasm32-unknown-unknown`).

#![allow(dead_code)] // each test file uses its own part of this

use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::OnceLock;

fn build(workspace: &str, what: &[&str], module: &str) -> Vec<u8> {
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
    // Cargo only sets it for tests: the server's load example has this code too.
    let Some(folder) = option_env!("CARGO_TARGET_TMPDIR") else {
        panic!("only tests build packs")
    };
    // Each workspace has a folder of its own, apart from the one the tests were
    // built in, which another cargo may be holding on to.
    let target = PathBuf::from(folder).join("wasm").join(workspace);
    let out = Command::new(env!("CARGO"))
        .args(["build", "--release", "--locked"])
        .args(["--target", "wasm32-unknown-unknown", "--manifest-path"])
        .arg(root.join(workspace).join("Cargo.toml"))
        .arg("--target-dir")
        .arg(&target)
        .args(what)
        .output()
        .unwrap();
    assert!(
        out.status.success(),
        "{}",
        String::from_utf8_lossy(&out.stderr)
    );
    let release = target.join("wasm32-unknown-unknown/release");
    std::fs::read(release.join(module)).unwrap()
}

/// A game's Rust version, by its folder.
pub fn game(name: &str) -> Vec<u8> {
    let module = format!("{}.wasm", name.replace('-', "_"));
    build("games", &["-p", name], &module)
}

/// See `crates/sdk/tests/guests/misbehaving.rs`.
pub fn misbehaving() -> &'static [u8] {
    static MODULE: OnceLock<Vec<u8>> = OnceLock::new();
    MODULE.get_or_init(|| {
        let what = ["-p", "opentabletop-sdk", "--example", "misbehaving"];
        build(".", &what, "examples/misbehaving.wasm")
    })
}
