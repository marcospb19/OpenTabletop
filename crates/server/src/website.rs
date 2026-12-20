use axum::body::Bytes;
use axum::http::{HeaderMap, HeaderName, HeaderValue, StatusCode, header};
use axum::response::{IntoResponse, Response};
use std::collections::HashMap;
use std::path::Path;

/// What the pages may load: only what this server has. The models unpack
/// their textures into `blob:` addresses, the felt is a `data:` picture, and
/// Svelte sets styles on elements.
const POLICY: &str = "default-src 'self'; img-src 'self' blob: data:; connect-src 'self' blob:; \
    style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'self'; \
    frame-ancestors 'none'";

/// The website, all in memory. A request can only ever find a file that was
/// there at the start, so no path can lead out of the folder.
#[derive(Default)]
pub(crate) struct Website {
    /// By path, e.g. `assets/index.js`
    files: HashMap<String, File>,
}

struct File {
    kind: &'static str,
    bytes: Bytes,
    /// The same, compressed ahead of time. The website's build puts it next to
    /// the file.
    gzip: Option<Bytes>,
}

impl Website {
    /// Reads a folder made by `npm run build`. A folder without an
    /// `index.html` gives an empty website.
    pub(crate) fn read(folder: &Path) -> std::io::Result<Self> {
        let mut found = HashMap::new();
        if folder.join("index.html").is_file() {
            read_folder(folder, "", &mut found)?;
        }
        let compressed: HashMap<_, _> = found.extract_if(|path, _| path.ends_with(".gz")).collect();
        let file = |(path, bytes): (String, Bytes)| {
            let file = File {
                kind: kind_of(&path),
                gzip: compressed.get(&format!("{path}.gz")).cloned(),
                bytes,
            };
            (path, file)
        };
        Ok(Self {
            files: found.into_iter().map(file).collect(),
        })
    }

    pub(crate) fn is_empty(&self) -> bool {
        self.files.is_empty()
    }

    /// How big the file at this path is, as it would be sent.
    pub(crate) fn size(&self, path: &str, headers: &HeaderMap) -> usize {
        let file = self.files.get(self.file_for(path));
        file.map_or(0, |file| {
            let compressed = file.gzip.as_ref().filter(|_| accepts_gzip(headers));
            compressed.unwrap_or(&file.bytes).len()
        })
    }

    /// Every path that isn't a file's is a page, and the website finds out by
    /// itself which one: rooms are in the part after `#`.
    fn file_for<'a>(&self, path: &'a str) -> &'a str {
        let path = path.trim_start_matches('/');
        let is_file = path.contains('.') || path.starts_with("api/") || path.starts_with("assets/");
        if is_file { path } else { "index.html" }
    }

    /// The file at this path.
    pub(crate) fn get(&self, path: &str, headers: &HeaderMap) -> Response {
        let path = self.file_for(path);
        let Some(file) = self.files.get(path) else {
            if self.is_empty() && path == "index.html" {
                let text = "The OpenTabletop server is running, but it has no website. Build it \
                     with `npm install` and `npm run build` in the `client` folder, then start \
                     the server again with `--website client/dist`.\n";
                return (StatusCode::NOT_FOUND, text).into_response();
            }
            return StatusCode::NOT_FOUND.into_response();
        };

        // The names of these have a hash of what is in them.
        let cache = if path.starts_with("assets/") {
            "public, max-age=31536000, immutable"
        } else {
            "no-cache"
        };
        let compressed = file.gzip.as_ref().filter(|_| accepts_gzip(headers));
        let body = compressed.unwrap_or(&file.bytes).clone();

        let fixed = [
            (header::CONTENT_TYPE, file.kind),
            (header::CACHE_CONTROL, cache),
            (header::VARY, "accept-encoding"),
            (header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
            // A room's code is in its address.
            (header::REFERRER_POLICY, "no-referrer"),
            (header::CONTENT_SECURITY_POLICY, POLICY),
        ];
        let encoding: Option<[(HeaderName, HeaderValue); 1]> =
            compressed.map(|_| [(header::CONTENT_ENCODING, HeaderValue::from_static("gzip"))]);
        let mut response = (fixed, body).into_response();
        response
            .headers_mut()
            .extend(encoding.into_iter().flatten());
        response
    }
}

/// Whether the browser takes gzip. `gzip;q=0` is too rare to bother with.
fn accepts_gzip(headers: &HeaderMap) -> bool {
    let accepted = headers.get(header::ACCEPT_ENCODING);
    accepted
        .and_then(|accepted| accepted.to_str().ok())
        .is_some_and(|accepted| {
            accepted
                .split(',')
                .any(|way| way.split(';').next().unwrap_or("").trim() == "gzip")
        })
}

fn read_folder(
    folder: &Path,
    above: &str,
    found: &mut HashMap<String, Bytes>,
) -> std::io::Result<()> {
    for entry in std::fs::read_dir(folder)? {
        let entry = entry?;
        let Ok(name) = entry.file_name().into_string() else {
            continue;
        };
        let path = format!("{above}{name}");
        if entry.file_type()?.is_dir() {
            read_folder(&entry.path(), &format!("{path}/"), found)?;
        } else {
            found.insert(path, std::fs::read(entry.path())?.into());
        }
    }
    Ok(())
}

fn kind_of(path: &str) -> &'static str {
    match path.rsplit_once('.').map(|(_, kind)| kind) {
        Some("html") => "text/html; charset=utf-8",
        Some("js") => "text/javascript; charset=utf-8",
        Some("css") => "text/css; charset=utf-8",
        Some("json" | "webmanifest") => "application/json",
        Some("svg") => "image/svg+xml",
        Some("png") => "image/png",
        Some("jpg" | "jpeg") => "image/jpeg",
        Some("webp") => "image/webp",
        Some("ico") => "image/x-icon",
        Some("woff2") => "font/woff2",
        Some("glb") => "model/gltf-binary",
        Some("txt") => "text/plain; charset=utf-8",
        _ => "application/octet-stream",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn website() -> Website {
        let file = |path: &str, gzip: Option<&'static str>| {
            let file = File {
                kind: kind_of(path),
                bytes: Bytes::from(path.to_owned()),
                gzip: gzip.map(Bytes::from),
            };
            (path.to_owned(), file)
        };
        let files = [
            file("index.html", None),
            file("assets/app-1a2b.js", Some("small")),
        ];
        Website {
            files: files.into(),
        }
    }

    fn get(path: &str, encodings: &'static str) -> Response {
        let mut headers = HeaderMap::new();
        headers.insert(header::ACCEPT_ENCODING, encodings.parse().unwrap());
        website().get(path, &headers)
    }

    #[test]
    fn pages_get_the_index_and_missing_files_do_not() {
        for page in ["/", "/join", "/anything"] {
            let response = get(page, "");
            assert_eq!(response.status(), StatusCode::OK, "{page}");
            let kind = &response.headers()[header::CONTENT_TYPE];
            assert_eq!(kind, "text/html; charset=utf-8");
            assert_eq!(response.headers()[header::CACHE_CONTROL], "no-cache");
        }
        let missing = [
            "/assets/app-old.js",
            "/api/nothing",
            "/../Cargo.toml",
            "/secrets.toml",
        ];
        for file in missing {
            assert_eq!(get(file, "").status(), StatusCode::NOT_FOUND, "{file}");
        }
    }

    #[test]
    fn files_are_sent_compressed_to_browsers_that_can_read_them() {
        let plain = get("/assets/app-1a2b.js", "br");
        assert!(!plain.headers().contains_key(header::CONTENT_ENCODING));
        let small = get("/assets/app-1a2b.js", "gzip, deflate, br");
        assert_eq!(small.headers()[header::CONTENT_ENCODING], "gzip");
        let mut headers = HeaderMap::new();
        headers.insert(header::ACCEPT_ENCODING, "br, gzip;q=0.9".parse().unwrap());
        assert_eq!(
            website().size("/assets/app-1a2b.js", &headers),
            "small".len()
        );
        assert!(
            small.headers()[header::CACHE_CONTROL]
                .to_str()
                .unwrap()
                .contains("immutable")
        );
    }
}
