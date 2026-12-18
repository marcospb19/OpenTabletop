use opentabletop_engine::Manifest;
use opentabletop_protocol::PackInfo;
use opentabletop_script::{Limits, LoadError, Pack};
use serde_json::Value;
use std::collections::BTreeMap;
use std::path::Path;
use std::sync::Arc;

/// A pack that loaded once, so it will again. Each room runs its own copy.
#[derive(Debug)]
pub struct PackSource {
    pub source: Arc<str>,
    pub manifest: Arc<Manifest>,
    pub manifest_json: Arc<Value>,
    pub info: PackInfo,
}

/// The games this server has, by id.
#[derive(Debug, Default)]
pub struct Packs(pub(crate) BTreeMap<String, Arc<PackSource>>);

#[derive(Debug)]
pub enum PacksError {
    Read(std::io::Error),
    Load { pack: String, error: LoadError },
    Twice(String),
}

impl std::fmt::Display for PacksError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            PacksError::Read(e) => write!(f, "can't read the packs: {e}"),
            PacksError::Load { pack, error } => write!(f, "{pack}: {error}"),
            PacksError::Twice(id) => write!(f, "two packs are called {id}"),
        }
    }
}

impl std::error::Error for PacksError {}

impl Packs {
    /// Loads bundled packs (see `scripts/packs.ts`), each named for errors.
    pub fn load<'a>(
        sources: impl IntoIterator<Item = (&'a str, String)>,
        limits: Limits,
    ) -> Result<Packs, PacksError> {
        let mut packs = BTreeMap::new();
        for (name, source) in sources {
            let pack = Pack::load(&source, limits).map_err(|error| PacksError::Load {
                pack: name.to_owned(),
                error,
            })?;
            let m = &pack.manifest;
            let info = PackInfo {
                id: m.id.clone(),
                name: m.name.clone(),
                version: m.version.clone(),
                seats: pack.manifest_json["seats"].clone(),
                min_players: m.min_players.unwrap_or(m.seats.len() as u32),
                options: pack
                    .manifest_json
                    .get("options")
                    .cloned()
                    .unwrap_or_else(|| Value::Object(Default::default())),
            };
            let id = info.id.clone();
            let entry = PackSource {
                source: source.into(),
                manifest: pack.manifest,
                manifest_json: pack.manifest_json,
                info,
            };
            if packs.insert(id.clone(), Arc::new(entry)).is_some() {
                return Err(PacksError::Twice(id));
            }
        }
        Ok(Packs(packs))
    }

    /// Every `.js` file in a folder.
    pub fn from_folder(folder: &Path, limits: Limits) -> Result<Packs, PacksError> {
        let mut files = Vec::new();
        for entry in std::fs::read_dir(folder).map_err(PacksError::Read)? {
            let path = entry.map_err(PacksError::Read)?.path();
            if path.extension().is_some_and(|e| e == "js") {
                let source = std::fs::read_to_string(&path).map_err(PacksError::Read)?;
                files.push((path.display().to_string(), source));
            }
        }
        files.sort();
        Packs::load(files.iter().map(|(n, s)| (n.as_str(), s.clone())), limits)
    }

    pub fn infos(&self) -> Vec<PackInfo> {
        self.0.values().map(|p| p.info.clone()).collect()
    }
}
