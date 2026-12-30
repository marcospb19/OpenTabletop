use opentabletop_engine::Manifest;
use opentabletop_protocol::PackInfo;
use opentabletop_script::{Limits, LoadError, Program};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, HashMap};
use std::path::{Component, Path};
use std::sync::Arc;
use tracing::warn;

/// A pack that loaded once, so it will again. Each room runs its own copy.
#[derive(Debug)]
pub struct PackSource {
    pub program: Program,
    pub manifest: Arc<Manifest>,
    pub manifest_json: Arc<Value>,
    pub info: PackInfo,
    /// Whether the computer can play it.
    pub computers: bool,
    /// Where each of its assets is served, by name: only those whose file is
    /// there. The client draws the others itself.
    pub assets: BTreeMap<String, String>,
}

/// One of a pack's files, served at a name made from its content.
#[derive(Debug)]
pub struct AssetFile {
    pub bytes: axum::body::Bytes,
    pub content_type: &'static str,
}

/// The games this server has, by id, and their files.
#[derive(Debug, Default)]
pub struct Packs {
    pub(crate) by_id: BTreeMap<String, Arc<PackSource>>,
    /// Every pack's assets, by the name they're served at.
    pub(crate) files: HashMap<String, Arc<AssetFile>>,
}

/// The largest asset a pack may have, and the most they may add up to.
const MAX_ASSET: u64 = 16 << 20;
const MAX_ASSETS: u64 = 64 << 20;

/// Where assets are served, under their content's hash.
pub const ASSETS_PATH: &str = "/api/assets/";

#[derive(Debug)]
pub enum PacksError {
    Read(std::io::Error),
    Load {
        pack: String,
        error: LoadError,
    },
    Twice(String),
    Asset {
        pack: String,
        path: String,
        reason: String,
    },
}

impl std::fmt::Display for PacksError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            PacksError::Read(e) => write!(f, "can't read the packs: {e}"),
            PacksError::Load { pack, error } => write!(f, "{pack}: {error}"),
            PacksError::Twice(id) => write!(f, "two packs are called {id}"),
            PacksError::Asset { pack, path, reason } => write!(f, "{pack}: asset {path}: {reason}"),
        }
    }
}

impl std::error::Error for PacksError {}

/// What a file is served as, by its extension; `None`: not something a pack may serve.
fn content_type(path: &str) -> Option<&'static str> {
    let extension = path.rsplit_once('.')?.1.to_ascii_lowercase();
    Some(match extension.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "svg" => "image/svg+xml",
        "glb" => "model/gltf-binary",
        _ => return None,
    })
}

/// Whether a manifest's path stays inside the pack's folder: relative, plain
/// names only.
fn inside(path: &str) -> bool {
    !path.is_empty()
        && !path.contains('\\')
        && Path::new(path)
            .components()
            .all(|c| matches!(c, Component::Normal(_)))
}

impl Packs {
    /// Loads bundled packs (see `scripts/packs.ts`), each named for errors,
    /// without their assets: clients draw everything themselves.
    pub fn load<'a>(
        sources: impl IntoIterator<Item = (&'a str, String)>,
        limits: Limits,
    ) -> Result<Packs, PacksError> {
        Packs::load_from(sources.into_iter().map(|(n, s)| (n, s, None)), limits)
    }

    /// Loads packs with their assets, from each one's folder when it has one.
    pub fn load_from<'a>(
        sources: impl IntoIterator<Item = (&'a str, String, Option<&'a Path>)>,
        limits: Limits,
    ) -> Result<Packs, PacksError> {
        let programs = sources
            .into_iter()
            .map(|(name, source, root)| (name, Program::Script(source.into()), root));
        Packs::load_programs(programs, limits)
    }

    fn load_programs<'a>(
        programs: impl IntoIterator<Item = (&'a str, Program, Option<&'a Path>)>,
        limits: Limits,
    ) -> Result<Packs, PacksError> {
        let mut packs = Packs::default();
        for (name, program, root) in programs {
            let pack = program.start(limits).map_err(|error| PacksError::Load {
                pack: name.to_owned(),
                error,
            })?;
            let m = &pack.manifest;
            let info = PackInfo {
                id: m.id.clone(),
                name: m.name.clone(),
                about: m.about.clone(),
                version: m.version.clone(),
                seats: pack.manifest_json["seats"].clone(),
                min_players: m.min_players.unwrap_or(m.seats.len() as u32),
                options: pack
                    .manifest_json
                    .get("options")
                    .cloned()
                    .unwrap_or_else(|| Value::Object(Default::default())),
                assets: pack
                    .manifest_json
                    .get("assets")
                    .cloned()
                    .unwrap_or_else(|| Value::Object(Default::default())),
                asset_urls: BTreeMap::new(),
            };
            let assets = match root {
                Some(root) => packs.read_assets(name, &pack.manifest_json, root)?,
                None => BTreeMap::new(),
            };
            let id = info.id.clone();
            let info = PackInfo {
                asset_urls: assets.clone(),
                ..info
            };
            let entry = PackSource {
                program,
                manifest: pack.manifest,
                manifest_json: pack.manifest_json,
                info,
                computers: pack.bots,
                assets,
            };
            if packs.by_id.insert(id.clone(), Arc::new(entry)).is_some() {
                return Err(PacksError::Twice(id));
            }
        }
        Ok(packs)
    }

    /// Reads the files a manifest names, and keeps them to serve. A file
    /// that isn't there is left out (with a warning); one that can't be
    /// served, or leaves the pack's folder, is an error.
    fn read_assets(
        &mut self,
        pack: &str,
        manifest: &Value,
        root: &Path,
    ) -> Result<BTreeMap<String, String>, PacksError> {
        let mut urls = BTreeMap::new();
        let mut total = 0;
        let declared = manifest["assets"].as_object().into_iter().flatten();
        for (name, asset) in declared {
            let path = asset["path"].as_str().unwrap_or_default();
            let error = |reason: &str| PacksError::Asset {
                pack: pack.to_owned(),
                path: path.to_owned(),
                reason: reason.to_owned(),
            };
            if !inside(path) {
                return Err(error("must be a plain path inside the pack's folder"));
            }
            let Some(content_type) = content_type(path) else {
                return Err(error("isn't PNG, JPEG, WebP, SVG or GLB"));
            };
            let file = root.join(path);
            let size = match std::fs::metadata(&file) {
                Ok(m) if m.is_file() => m.len(),
                _ => {
                    warn!(
                        pack,
                        path, "an asset is missing; clients will draw their own"
                    );
                    continue;
                }
            };
            total += size;
            if size > MAX_ASSET || total > MAX_ASSETS {
                return Err(error("too large"));
            }
            let bytes = std::fs::read(&file).map_err(PacksError::Read)?;
            let hash: String = Sha256::digest(&bytes)[..16]
                .iter()
                .map(|b| format!("{b:02x}"))
                .collect();
            let extension = path
                .rsplit_once('.')
                .map_or("", |(_, e)| e)
                .to_ascii_lowercase();
            let served = format!("{hash}.{extension}");
            urls.insert(name.clone(), format!("{ASSETS_PATH}{served}"));
            self.files.entry(served).or_insert_with(|| {
                Arc::new(AssetFile {
                    bytes: bytes.into(),
                    content_type,
                })
            });
        }
        Ok(urls)
    }

    /// Every `.js` and `.wasm` file in a folder; a pack's assets are in the
    /// folder named like its file (`chess.js`, `chess/`).
    pub fn from_folder(folder: &Path, limits: Limits) -> Result<Packs, PacksError> {
        let mut files = Vec::new();
        for entry in std::fs::read_dir(folder).map_err(PacksError::Read)? {
            let path = entry.map_err(PacksError::Read)?.path();
            let name = path.display().to_string();
            let program = match path.extension().and_then(|e| e.to_str()) {
                Some("js") => {
                    let source = std::fs::read_to_string(&path).map_err(PacksError::Read)?;
                    Program::Script(source.into())
                }
                Some("wasm") => {
                    let module = std::fs::read(&path).map_err(PacksError::Read)?;
                    Program::compile(&module).map_err(|error| PacksError::Load {
                        pack: name.clone(),
                        error,
                    })?
                }
                _ => continue,
            };
            files.push((name, program, path.with_extension("")));
        }
        files.sort_by(|(a, ..), (b, ..)| a.cmp(b));
        let programs = files
            .iter()
            .map(|(name, program, root)| (name.as_str(), program.clone(), Some(root.as_path())));
        Packs::load_programs(programs, limits)
    }

    /// A pack, by id.
    pub fn get(&self, id: &str) -> Option<Arc<PackSource>> {
        self.by_id.get(id).cloned()
    }

    /// An asset, by the name it's served at.
    pub fn file(&self, name: &str) -> Option<Arc<AssetFile>> {
        self.files.get(name).cloned()
    }

    pub fn infos(&self) -> Vec<PackInfo> {
        self.by_id.values().map(|p| p.info.clone()).collect()
    }
}
