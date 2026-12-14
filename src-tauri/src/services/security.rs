//! Input hardening: URL validation, filename sanitization and path containment.
//!
//! Everything that comes from the renderer or from remote metadata passes
//! through here before it reaches the filesystem or a process argument list.

use std::path::{Component, Path, PathBuf};

use url::Url;

use super::error::{AppError, AppResult};

/// Characters that are illegal in a Windows filename plus the POSIX separator.
const ILLEGAL_FILENAME_CHARS: [char; 9] = ['<', '>', ':', '"', '/', '\\', '|', '?', '*'];

/// Names Windows refuses regardless of extension.
const RESERVED_STEMS: [&str; 22] = [
    "con", "prn", "aux", "nul", "com1", "com2", "com3", "com4", "com5", "com6", "com7", "com8",
    "com9", "lpt1", "lpt2", "lpt3", "lpt4", "lpt5", "lpt6", "lpt7", "lpt8", "lpt9",
];

/// Keeps filenames well below the 255-byte limit of common filesystems while
/// leaving room for extensions and ` (1)` dedupe suffixes.
const MAX_FILENAME_CHARS: usize = 180;

/// Parses and validates a user supplied media URL.
///
/// Only `http` and `https` are accepted: anything else (`file:`, `javascript:`,
/// `data:`, custom schemes) could make yt-dlp touch the local filesystem or be
/// used to smuggle arguments.
pub fn validate_url(raw: &str) -> AppResult<Url> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err(AppError::InvalidUrl("URL is empty".to_string()));
    }
    // A leading dash would be read by yt-dlp as an option rather than a URL.
    if trimmed.starts_with('-') {
        return Err(AppError::InvalidUrl(trimmed.to_string()));
    }
    if trimmed.chars().any(|c| c.is_control()) {
        return Err(AppError::InvalidUrl(
            "URL contains control characters".to_string(),
        ));
    }

    let parsed =
        Url::parse(trimmed).map_err(|e| AppError::InvalidUrl(format!("{trimmed} ({e})")))?;

    match parsed.scheme() {
        "http" | "https" => {}
        _ => return Err(AppError::UnsupportedScheme),
    }

    match parsed.host_str() {
        Some(host) if !host.is_empty() => {}
        _ => return Err(AppError::InvalidUrl("URL has no host".to_string())),
    }

    Ok(parsed)
}

/// True when `raw` is a URL this app is willing to hand to yt-dlp.
pub fn is_valid_url(raw: &str) -> bool {
    validate_url(raw).is_ok()
}

/// Reduces an arbitrary string (usually a video title) to a single safe path
/// component. Never returns an empty string and never contains a separator.
pub fn sanitize_filename(raw: &str) -> String {
    let mut cleaned = String::with_capacity(raw.len());
    for ch in raw.chars() {
        if ch.is_control() {
            cleaned.push(' ');
        } else if ILLEGAL_FILENAME_CHARS.contains(&ch) {
            cleaned.push('_');
        } else {
            cleaned.push(ch);
        }
    }

    // Collapse runs of whitespace so titles with newlines stay readable.
    let collapsed = cleaned.split_whitespace().collect::<Vec<_>>().join(" ");

    // Trailing dots and spaces are silently stripped by Windows; strip leading
    // dots too so we never produce a hidden file or `..`, and drop the
    // underscores left behind where separators were replaced.
    let mut trimmed = collapsed
        .trim_matches(|c: char| c == '.' || c == '_' || c.is_whitespace())
        .to_string();

    if trimmed.chars().count() > MAX_FILENAME_CHARS {
        trimmed = trimmed.chars().take(MAX_FILENAME_CHARS).collect::<String>();
        trimmed = trimmed.trim_end().to_string();
    }

    if trimmed.is_empty() {
        return "download".to_string();
    }

    let stem = trimmed
        .split('.')
        .next()
        .unwrap_or_default()
        .to_ascii_lowercase();
    if RESERVED_STEMS.contains(&stem.as_str()) {
        return format!("_{trimmed}");
    }

    trimmed
}

/// Escapes a literal string so yt-dlp's `-o` parser treats it as text rather
/// than as an output template field.
pub fn escape_output_template(literal: &str) -> String {
    literal.replace('%', "%%")
}

/// Resolves and creates the download directory, rejecting traversal attempts.
///
/// The directory is created when missing, then canonicalized so `..` segments
/// and symlinks are resolved before any file is written.
pub fn prepare_output_dir(raw: &str) -> AppResult<PathBuf> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err(AppError::PathNotAllowed("empty path".to_string()));
    }
    if trimmed.contains('\0') {
        return Err(AppError::PathNotAllowed(
            "path contains a null byte".to_string(),
        ));
    }

    let expanded = expand_home(trimmed);
    if expanded.is_relative() {
        return Err(AppError::PathNotAllowed(format!(
            "{} is not an absolute path",
            expanded.display()
        )));
    }

    if !expanded.exists() {
        std::fs::create_dir_all(&expanded)?;
    }

    let canonical = std::fs::canonicalize(&expanded)?;
    if !canonical.is_dir() {
        return Err(AppError::PathNotAllowed(format!(
            "{} is not a directory",
            canonical.display()
        )));
    }
    Ok(canonical)
}

/// Joins `relative` onto `base` and guarantees the result stays inside `base`.
pub fn resolve_within(base: &Path, relative: &str) -> AppResult<PathBuf> {
    let candidate = Path::new(relative);
    if candidate.is_absolute() {
        return Err(AppError::PathNotAllowed(relative.to_string()));
    }
    for component in candidate.components() {
        match component {
            Component::Normal(_) | Component::CurDir => {}
            _ => return Err(AppError::PathNotAllowed(relative.to_string())),
        }
    }

    let joined = base.join(candidate);
    let normalized = normalize(&joined);
    if !normalized.starts_with(base) {
        return Err(AppError::PathNotAllowed(relative.to_string()));
    }
    Ok(normalized)
}

/// Validates a path that is about to be opened or revealed in the file manager.
pub fn validate_existing_path(raw: &str) -> AppResult<PathBuf> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.contains('\0') {
        return Err(AppError::PathNotAllowed(raw.to_string()));
    }
    let path = expand_home(trimmed);
    let canonical = std::fs::canonicalize(&path)
        .map_err(|_| AppError::FileNotFound(path.display().to_string()))?;
    Ok(canonical)
}

/// Finds a non-colliding filename stem inside `dir`, appending ` (1)`, ` (2)`, …
///
/// The extension yt-dlp will choose is not known ahead of time, so a stem is
/// considered taken when any file in `dir` shares it.
pub fn unique_stem(dir: &Path, stem: &str) -> String {
    unique_stem_with(dir, stem, |_| false)
}

/// Like [`unique_stem`], also skipping stems for which `reserved` is true:
/// names already promised to queued downloads that have not written a file yet.
/// `reserved` receives the lowercased candidate.
pub fn unique_stem_with(dir: &Path, stem: &str, reserved: impl Fn(&str) -> bool) -> String {
    let taken = |candidate: &str| {
        reserved(&candidate.to_ascii_lowercase()) || stem_is_taken(dir, candidate)
    };
    if !taken(stem) {
        return stem.to_string();
    }
    for n in 1..=9999 {
        let candidate = format!("{stem} ({n})");
        if !taken(&candidate) {
            return candidate;
        }
    }
    format!("{stem} ({})", uuid::Uuid::new_v4())
}

fn stem_is_taken(dir: &Path, stem: &str) -> bool {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return false;
    };
    let target = stem.to_ascii_lowercase();
    for entry in entries.flatten() {
        let name = entry.file_name();
        let name = name.to_string_lossy();
        // Ignore yt-dlp's in-progress artifacts so a retry can reuse the stem.
        let base = name
            .trim_end_matches(".part")
            .trim_end_matches(".ytdl")
            .to_string();
        let file_stem = Path::new(&base)
            .file_stem()
            .map(|s| s.to_string_lossy().to_ascii_lowercase())
            .unwrap_or_default();
        if file_stem == target {
            return true;
        }
    }
    false
}

/// Expands a leading `~` to the user's home directory.
fn expand_home(raw: &str) -> PathBuf {
    if let Some(rest) = raw.strip_prefix("~/") {
        if let Some(home) = dirs::home_dir() {
            return home.join(rest);
        }
    }
    if raw == "~" {
        if let Some(home) = dirs::home_dir() {
            return home;
        }
    }
    PathBuf::from(raw)
}

/// Lexical `..`/`.` resolution, used where the path may not exist yet and
/// therefore cannot be canonicalized.
fn normalize(path: &Path) -> PathBuf {
    let mut out = PathBuf::new();
    for component in path.components() {
        match component {
            Component::ParentDir => {
                out.pop();
            }
            Component::CurDir => {}
            other => out.push(other.as_os_str()),
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_http_and_https() {
        assert!(is_valid_url("https://www.youtube.com/watch?v=dQw4w9WgXcQ"));
        assert!(is_valid_url("http://example.com/video.mp4"));
        assert!(is_valid_url("  https://vimeo.com/123456  "));
    }

    #[test]
    fn rejects_non_http_schemes() {
        assert!(!is_valid_url("file:///etc/passwd"));
        assert!(!is_valid_url("javascript:alert(1)"));
        assert!(!is_valid_url("data:text/html,<script>"));
        assert!(!is_valid_url("ftp://example.com/a.mp4"));
        assert!(matches!(
            validate_url("file:///etc/passwd"),
            Err(AppError::UnsupportedScheme)
        ));
    }

    #[test]
    fn rejects_malformed_and_hostless_urls() {
        assert!(!is_valid_url(""));
        assert!(!is_valid_url("   "));
        assert!(!is_valid_url("not a url"));
        assert!(!is_valid_url("https://"));
        // Would otherwise be parsed by yt-dlp as a flag.
        assert!(!is_valid_url("--config-location=/tmp/evil"));
        assert!(!is_valid_url("https://exa\nmple.com"));
    }

    #[test]
    fn sanitizes_path_separators_and_illegal_chars() {
        assert_eq!(sanitize_filename("a/b\\c"), "a_b_c");
        assert_eq!(sanitize_filename("../../etc/passwd"), "etc_passwd");
        assert_eq!(sanitize_filename("bad:name?*|\"<>"), "bad_name");
        let traversal = sanitize_filename("..\\..\\Windows\\System32");
        assert!(!traversal.contains('/') && !traversal.contains('\\'));
        assert_eq!(traversal, "Windows_System32");
    }

    #[test]
    fn sanitizes_whitespace_dots_and_empties() {
        assert_eq!(
            sanitize_filename("  spaced   out \n title "),
            "spaced out title"
        );
        assert_eq!(sanitize_filename("...."), "download");
        assert_eq!(sanitize_filename(""), "download");
        assert_eq!(sanitize_filename("trailing dots..."), "trailing dots");
        assert_eq!(sanitize_filename("tab\there"), "tab here");
    }

    #[test]
    fn escapes_windows_reserved_names() {
        assert_eq!(sanitize_filename("CON"), "_CON");
        assert_eq!(sanitize_filename("nul.txt"), "_nul.txt");
        // Not reserved, must stay untouched.
        assert_eq!(sanitize_filename("console"), "console");
    }

    #[test]
    fn truncates_very_long_names_on_char_boundaries() {
        let long = "é".repeat(400);
        let sanitized = sanitize_filename(&long);
        assert_eq!(sanitized.chars().count(), MAX_FILENAME_CHARS);
        // Still valid UTF-8 with no partial code points.
        assert!(sanitized.chars().all(|c| c == 'é'));
    }

    #[test]
    fn keeps_unicode_titles_readable() {
        assert_eq!(sanitize_filename("日本語のタイトル"), "日本語のタイトル");
        assert_eq!(sanitize_filename("Café — Live"), "Café — Live");
    }

    #[test]
    fn escapes_percent_for_output_template() {
        assert_eq!(escape_output_template("100% real"), "100%% real");
        assert_eq!(escape_output_template("%(title)s"), "%%(title)s");
    }

    #[test]
    fn resolve_within_blocks_traversal() {
        let base = Path::new("/tmp/videovault");
        assert!(resolve_within(base, "sub/file.mp4").is_ok());
        assert!(resolve_within(base, "../outside.mp4").is_err());
        assert!(resolve_within(base, "/etc/passwd").is_err());
        assert!(resolve_within(base, "sub/../../escape").is_err());
    }

    #[test]
    fn prepare_output_dir_rejects_relative_paths() {
        assert!(prepare_output_dir("relative/dir").is_err());
        assert!(prepare_output_dir("").is_err());
    }

    #[test]
    fn prepare_output_dir_creates_missing_directory() {
        let temp = tempfile::tempdir().unwrap();
        let nested = temp.path().join("a").join("b");
        let resolved = prepare_output_dir(nested.to_str().unwrap()).unwrap();
        assert!(resolved.is_dir());
    }

    #[test]
    fn unique_stem_appends_counter_for_collisions() {
        let temp = tempfile::tempdir().unwrap();
        assert_eq!(unique_stem(temp.path(), "clip"), "clip");

        std::fs::write(temp.path().join("clip.mp4"), b"x").unwrap();
        assert_eq!(unique_stem(temp.path(), "clip"), "clip (1)");

        std::fs::write(temp.path().join("clip (1).mkv"), b"x").unwrap();
        assert_eq!(unique_stem(temp.path(), "clip"), "clip (2)");
    }
}
