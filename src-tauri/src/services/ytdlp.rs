//! yt-dlp integration: binary discovery, metadata extraction and argument
//! construction.
//!
//! Arguments are always built as a `Vec<String>` and passed to
//! `std::process::Command`, which execs the binary directly. No shell is ever
//! involved, so URLs and titles cannot be interpreted as commands.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

use once_cell::sync::Lazy;
use parking_lot::Mutex;

use crate::models::{AppSettings, DownloadOptions, PlaylistExpansion, Quality, VideoInfo};

use super::binaries::{self, CapturedOutput};
use super::error::{AppError, AppResult};
use super::progress::{FINAL_PATH_MARKER, PROGRESS_MARKER};
use super::security;

pub const BINARY_NAME: &str = "yt-dlp";

/// Hard cap for metadata extraction; some extractors are slow but none should
/// take minutes.
const ANALYZE_TIMEOUT: Duration = Duration::from_secs(120);
const VERSION_TIMEOUT: Duration = Duration::from_secs(20);
const UPDATE_TIMEOUT: Duration = Duration::from_secs(300);
/// Flat playlist listing pages through the whole list; big channels take a while.
const EXPAND_TIMEOUT: Duration = Duration::from_secs(600);

/// First release with `--js-runtimes` and `--remote-components`. Passing them to
/// anything older aborts yt-dlp with "no such option".
const EJS_MIN_VERSION: (u32, u32, u32) = (2025, 11, 12);

/// `yt-dlp --version` per binary, keyed by path and invalidated on modification
/// time so an update is noticed without spawning a process for every download.
/// Modification time of a binary and the version it reported.
type VersionStamp = (Option<SystemTime>, String);

static VERSION_CACHE: Lazy<Mutex<HashMap<PathBuf, VersionStamp>>> =
    Lazy::new(|| Mutex::new(HashMap::new()));

/// Network timeouts and retry counts shared by analysis and downloads.
const SOCKET_TIMEOUT_SECS: &str = "30";
const RETRIES: &str = "3";
const FRAGMENT_RETRIES: &str = "10";

/// Locates the yt-dlp executable, preferring the path configured in settings.
pub fn resolve_binary(settings: &AppSettings) -> AppResult<PathBuf> {
    binaries::resolve_executable(settings.ytdlp_path.as_deref(), BINARY_NAME)
}

/// Returns the yt-dlp version string, e.g. `2026.07.04`.
pub fn version(binary: &Path) -> AppResult<String> {
    let output = binaries::run_capture(binary, &["--version".to_string()], VERSION_TIMEOUT)?;
    if !output.success() {
        return Err(AppError::YtDlp(output.failure_message()));
    }
    Ok(output.stdout.trim().to_string())
}

/// [`version`], cached until the binary changes on disk.
pub fn cached_version(binary: &Path) -> Option<String> {
    let modified = std::fs::metadata(binary).and_then(|m| m.modified()).ok();
    if let Some((stamp, version)) = VERSION_CACHE.lock().get(binary) {
        if *stamp == modified {
            return Some(version.clone());
        }
    }
    let version = version(binary).ok()?;
    VERSION_CACHE
        .lock()
        .insert(binary.to_path_buf(), (modified, version.clone()));
    Some(version)
}

/// Parses `2026.12.12` (or a nightly `2026.12.12.232415`) into a comparable tuple.
pub fn parse_version(version: &str) -> Option<(u32, u32, u32)> {
    let mut parts = version.trim().split('.').map(|p| p.parse::<u32>().ok());
    Some((parts.next()??, parts.next()??, parts.next()??))
}

/// True when this yt-dlp understands `--js-runtimes` / `--remote-components`.
pub fn supports_ejs(version: &str) -> bool {
    parse_version(version).is_some_and(|v| v >= EJS_MIN_VERSION)
}

/// Arguments that depend on the machine rather than on the download: which
/// JavaScript runtime yt-dlp should use for YouTube's challenges.
///
/// yt-dlp only auto-detects deno, and only on `PATH`; naming the runtime and its
/// absolute path also covers node/bun and apps launched without a shell `PATH`.
pub fn environment_args(binary: &Path) -> Vec<String> {
    let supported = cached_version(binary).is_some_and(|v| supports_ejs(&v));
    if !supported {
        return Vec::new();
    }
    environment_args_for(binaries::find_js_runtime())
}

fn environment_args_for(runtime: Option<(&str, PathBuf)>) -> Vec<String> {
    let mut args = Vec::new();
    if let Some((name, path)) = runtime {
        args.push("--js-runtimes".to_string());
        args.push(format!("{name}:{}", path.display()));
    }
    // Lets a pip/distro install without the bundled challenge solver fetch it
    // from yt-dlp's own GitHub releases. Official binaries already ship it.
    args.push("--remote-components".to_string());
    args.push("ejs:github".to_string());
    args
}

/// Runs `yt-dlp -U` to self-update and returns the reported outcome.
pub fn update_self(binary: &Path) -> AppResult<String> {
    let output = binaries::run_capture(binary, &["-U".to_string()], UPDATE_TIMEOUT)?;
    let combined = format!("{}\n{}", output.stdout.trim(), output.stderr.trim());
    let message = combined
        .lines()
        .map(str::trim)
        .rfind(|line| !line.is_empty())
        .unwrap_or("yt-dlp reported no changes")
        .to_string();

    if output.success() {
        Ok(message)
    } else {
        // Package-manager installs refuse to self-update; surface that verbatim.
        Err(AppError::YtDlp(message))
    }
}

/// Arguments shared by every yt-dlp invocation.
fn common_args(settings: &AppSettings) -> Vec<String> {
    let mut args = vec![
        "--no-color".to_string(),
        "--socket-timeout".to_string(),
        SOCKET_TIMEOUT_SECS.to_string(),
        "--retries".to_string(),
        RETRIES.to_string(),
    ];
    if let Some(proxy) = settings.proxy.as_deref() {
        args.push("--proxy".to_string());
        args.push(proxy.to_string());
    }
    if let Some(cookies) = settings.cookies_path.as_deref() {
        // Only pass a cookie jar that actually exists; yt-dlp errors out otherwise.
        if Path::new(cookies).is_file() {
            args.push("--cookies".to_string());
            args.push(cookies.to_string());
        }
    }
    args
}

/// Builds the argument vector for metadata extraction.
pub fn build_analyze_args(url: &str, settings: &AppSettings, env_args: &[String]) -> Vec<String> {
    let mut args = common_args(settings);
    args.extend_from_slice(env_args);
    args.extend([
        "-J".to_string(),
        "--no-playlist".to_string(),
        "--no-warnings".to_string(),
        "--no-progress".to_string(),
        // A bare playlist URL would otherwise extract every entry.
        "--playlist-items".to_string(),
        "1".to_string(),
        "--".to_string(),
        url.to_string(),
    ]);
    args
}

/// Extracts metadata for `url` by running `yt-dlp -J`.
pub fn analyze_url(url: &str, settings: &AppSettings) -> AppResult<VideoInfo> {
    let validated = security::validate_url(url)?;
    let binary = resolve_binary(settings)?;
    let env_args = environment_args(&binary);
    let args = build_analyze_args(validated.as_str(), settings, &env_args);

    // A link to a video inside a list (`watch?v=…&list=…`) analyzes as the single
    // video; list it in parallel so the whole playlist can be offered.
    let wants_listing = has_list_param(&validated);
    let listing = wants_listing.then(|| {
        let url = validated.to_string();
        let settings = settings.clone();
        std::thread::spawn(move || expand_playlist(&url, &settings))
    });

    let output = binaries::run_capture(&binary, &args, ANALYZE_TIMEOUT)?;
    if !output.success() {
        return Err(AppError::YtDlp(clean_ytdlp_error(&output)));
    }

    let trimmed = output.stdout.trim();
    if trimmed.is_empty() {
        return Err(AppError::Parse(
            "yt-dlp returned no metadata for this URL".to_string(),
        ));
    }

    // `-J` prints one JSON document, but a few extractors emit extra lines; take
    // the first line that parses as an object.
    let value: serde_json::Value = match serde_json::from_str(trimmed) {
        Ok(value) => value,
        Err(_) => trimmed
            .lines()
            .filter_map(|line| serde_json::from_str::<serde_json::Value>(line.trim()).ok())
            .find(|value| value.is_object())
            .ok_or_else(|| AppError::Parse("yt-dlp output was not valid JSON".to_string()))?,
    };

    let mut info = VideoInfo::from_ytdlp_json(&value);
    if info.webpage_url.is_empty() {
        info.webpage_url = validated.to_string();
    }

    let expansion = match listing {
        Some(handle) => handle.join().ok().and_then(Result::ok),
        // A playlist URL analyzed as a playlist: list every entry now.
        None if info.playlist_count.is_some() => expand_playlist(validated.as_str(), settings).ok(),
        None => None,
    };
    if let Some(expansion) = expansion.filter(|e| !e.entries.is_empty()) {
        info.playlist_count = Some(expansion.entries.len() as u64);
        if expansion.title.is_some() {
            info.playlist_title = expansion.title;
        }
        info.playlist_entries = expansion.entries;
    }
    Ok(info)
}

/// True for URLs carrying a `list=` query parameter (YouTube and friends).
fn has_list_param(url: &url::Url) -> bool {
    url.query_pairs()
        .any(|(key, value)| key == "list" && !value.trim().is_empty())
}

/// Builds the argument vector for a flat playlist listing.
pub fn build_expand_args(url: &str, settings: &AppSettings, env_args: &[String]) -> Vec<String> {
    let mut args = common_args(settings);
    args.extend_from_slice(env_args);
    args.extend([
        "-J".to_string(),
        "--flat-playlist".to_string(),
        "--yes-playlist".to_string(),
        "--no-warnings".to_string(),
        "--no-progress".to_string(),
        "--".to_string(),
        url.to_string(),
    ]);
    args
}

/// Lists every video of a playlist without resolving each one, so the list can
/// be queued as individual downloads. Not-a-playlist URLs yield no entries.
pub fn expand_playlist(url: &str, settings: &AppSettings) -> AppResult<PlaylistExpansion> {
    let validated = security::validate_url(url)?;
    let binary = resolve_binary(settings)?;
    let env_args = environment_args(&binary);
    let args = build_expand_args(validated.as_str(), settings, &env_args);

    let output = binaries::run_capture(&binary, &args, EXPAND_TIMEOUT)?;
    if !output.success() {
        return Err(AppError::YtDlp(clean_ytdlp_error(&output)));
    }
    let value: serde_json::Value = serde_json::from_str(output.stdout.trim())
        .map_err(|_| AppError::Parse("yt-dlp playlist output was not valid JSON".to_string()))?;
    Ok(PlaylistExpansion::from_flat_json(&value))
}

/// Turns raw yt-dlp stderr into a single user-facing sentence.
fn clean_ytdlp_error(output: &CapturedOutput) -> String {
    let message = output.failure_message();
    message
        .trim_start_matches("ERROR:")
        .trim()
        .trim_start_matches("ERROR")
        .trim_start_matches(':')
        .trim()
        .to_string()
}

/// Selector for when ffmpeg is missing: separate streams cannot be merged, so
/// only formats that already contain both audio and video qualify.
pub fn single_file_selector(options: &DownloadOptions) -> String {
    if options.wants_audio_only() {
        return "ba/b".to_string();
    }
    match options.quality {
        Quality::Worst => "w".to_string(),
        quality => match quality.max_height() {
            Some(height) => format!("b[height<={height}]/b"),
            None => "b".to_string(),
        },
    }
}

/// Maps a [`Quality`] (or explicit format id) to a yt-dlp `-f` selector.
///
/// The trailing fallbacks matter: if no stream matches the height constraint,
/// yt-dlp would otherwise abort instead of downloading the closest match.
pub fn format_selector(options: &DownloadOptions) -> String {
    if let Some(id) = sanitized_format_id(options) {
        return if options.wants_audio_only() {
            id
        } else {
            format!("{id}+ba/{id}/b")
        };
    }

    if options.wants_audio_only() {
        return "ba/b".to_string();
    }

    match options.quality {
        Quality::Best => "bv*+ba/b".to_string(),
        Quality::Worst => "wv*+wa/w".to_string(),
        quality => match quality.max_height() {
            Some(height) => {
                format!("bv*[height<={height}]+ba/b[height<={height}]/bv*+ba/b")
            }
            None => "bv*+ba/b".to_string(),
        },
    }
}

/// A format id reaches yt-dlp's format-selection mini-language, so anything
/// outside a conservative character set is discarded rather than trusted.
fn sanitized_format_id(options: &DownloadOptions) -> Option<String> {
    let id = options.format_id.as_deref()?.trim();
    if id.is_empty() || id.len() > 64 {
        return None;
    }
    let allowed = id
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.' | '+'));
    if allowed {
        Some(id.to_string())
    } else {
        None
    }
}

/// Normalizes a user supplied output template.
///
/// Templates come from settings and are joined onto the download directory, so
/// absolute paths and `..` segments are rejected. A missing `%(ext)s` is added so
/// files always get an extension.
pub fn sanitize_output_template(raw: Option<&str>) -> String {
    let default = crate::models::settings::DEFAULT_FILENAME_TEMPLATE;
    let candidate = raw
        .map(str::trim)
        .filter(|t| !t.is_empty())
        .unwrap_or(default);

    let rejected = candidate.contains("..")
        || candidate.starts_with('/')
        || candidate.starts_with('\\')
        || candidate.starts_with('-')
        || candidate.contains('\0')
        || candidate.chars().nth(1) == Some(':');

    let mut template = if rejected {
        default.to_string()
    } else {
        candidate.to_string()
    };

    if !template.contains("%(ext)s") {
        template.push_str(".%(ext)s");
    }
    template
}

/// Everything needed to build a download argument vector.
pub struct DownloadArgsInput<'a> {
    pub url: &'a str,
    pub options: &'a DownloadOptions,
    pub settings: &'a AppSettings,
    /// Already canonicalized destination directory.
    pub output_dir: &'a Path,
    /// Literal filename stem to use instead of the template, for duplicate
    /// renaming. `%` characters must already be escaped.
    pub literal_stem: Option<&'a str>,
    pub ffmpeg_path: Option<&'a Path>,
    /// Add `--continue` so an existing `.part` file is resumed.
    pub resume: bool,
    /// Machine-specific arguments from [`environment_args`].
    pub env_args: &'a [String],
}

/// Builds the full yt-dlp argument vector for a download.
pub fn build_download_args(input: &DownloadArgsInput<'_>) -> Vec<String> {
    let DownloadArgsInput {
        url,
        options,
        settings,
        output_dir,
        literal_stem,
        ffmpeg_path,
        resume,
        env_args,
    } = input;

    let mut args = common_args(settings);
    args.extend_from_slice(env_args);

    // Machine readable progress on stdout, one update per line.
    args.push("--newline".to_string());
    args.push("--progress".to_string());
    args.push("--progress-template".to_string());
    args.push(progress_template());

    // `--print` implies both simulate and quiet, so downloading and the status
    // lines that carry the post-processing stages must be re-enabled explicitly.
    args.push("--no-simulate".to_string());
    args.push("--no-quiet".to_string());
    args.push("--print".to_string());
    args.push(format!("after_move:{FINAL_PATH_MARKER}%(filepath)s"));

    args.push("--fragment-retries".to_string());
    args.push(FRAGMENT_RETRIES.to_string());

    args.push("-f".to_string());
    // Without ffmpeg a "video+audio" selector aborts the download outright.
    args.push(if ffmpeg_path.is_some() || options.format_id.is_some() {
        format_selector(options)
    } else {
        single_file_selector(options)
    });

    args.push("-P".to_string());
    args.push(format!("home:{}", output_dir.display()));

    args.push("-o".to_string());
    args.push(match literal_stem {
        Some(stem) => format!("{stem}.%(ext)s"),
        None => sanitize_output_template(
            options
                .filename_template
                .as_deref()
                .or(Some(settings.filename_template.as_str())),
        ),
    });

    if options.playlist {
        args.push("--yes-playlist".to_string());
    } else {
        args.push("--no-playlist".to_string());
    }

    if *resume {
        args.push("--continue".to_string());
    }
    // Never silently clobber an existing file; duplicates are handled by
    // choosing a unique stem up front.
    args.push("--no-overwrites".to_string());

    if let Some(limit) = options.max_speed_kbps.or(settings.max_speed_kbps) {
        if limit > 0 {
            args.push("--limit-rate".to_string());
            args.push(format!("{limit}K"));
        }
    }

    if let Some(ffmpeg) = ffmpeg_path {
        args.push("--ffmpeg-location".to_string());
        args.push(ffmpeg.display().to_string());
    }

    if options.wants_audio_only() {
        args.push("-x".to_string());
        args.push("--audio-format".to_string());
        args.push(options.audio_format.as_arg().to_string());
        args.push("--audio-quality".to_string());
        args.push("0".to_string());
    } else if let Some(container) = options.container.as_arg() {
        args.push("--merge-output-format".to_string());
        args.push(container.to_string());
        // Merging only applies when separate streams are combined; remuxing also
        // covers the single-file case.
        args.push("--remux-video".to_string());
        args.push(container.to_string());
    }

    if options.download_subtitles || options.embed_subtitles {
        let langs = options
            .subtitle_langs
            .as_deref()
            .map(str::trim)
            .filter(|l| !l.is_empty())
            .unwrap_or(settings.default_subtitle_langs.as_str());
        args.push("--sub-langs".to_string());
        args.push(if langs.is_empty() { "en" } else { langs }.to_string());
    }
    if options.download_subtitles {
        args.push("--write-subs".to_string());
    }
    if options.embed_subtitles {
        args.push("--embed-subs".to_string());
    }
    if options.embed_thumbnail {
        args.push("--embed-thumbnail".to_string());
    }
    if options.download_thumbnail_file {
        args.push("--write-thumbnail".to_string());
    }
    if options.embed_metadata {
        args.push("--embed-metadata".to_string());
    }
    if options.restrict_filenames {
        args.push("--restrict-filenames".to_string());
    }

    // Keep names inside filesystem limits even for very long titles.
    args.push("--trim-filenames".to_string());
    args.push("200".to_string());
    #[cfg(windows)]
    args.push("--windows-filenames".to_string());

    // `--` guarantees a URL starting with `-` is never read as an option.
    args.push("--".to_string());
    args.push(url.to_string());

    args
}

/// yt-dlp progress template producing a single pipe-delimited line per update.
///
/// Unavailable fields render as `NA`, which the parser treats as `None`; JSON
/// templates cannot be used for this reason.
fn progress_template() -> String {
    format!(
        "download:{PROGRESS_MARKER}%(progress.downloaded_bytes)s|%(progress.total_bytes)s|\
%(progress.total_bytes_estimate)s|%(progress.speed)s|%(progress.eta)s|\
%(progress.fragment_index)s|%(progress.fragment_count)s"
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::{AudioFormat, Container};

    fn options() -> DownloadOptions {
        DownloadOptions {
            embed_metadata: false,
            ..Default::default()
        }
    }

    fn find_value<'a>(args: &'a [String], flag: &str) -> Option<&'a str> {
        let index = args.iter().position(|a| a == flag)?;
        args.get(index + 1).map(String::as_str)
    }

    #[test]
    fn maps_height_limited_quality_to_selector_with_fallback() {
        let opts = DownloadOptions {
            quality: Quality::P720,
            ..options()
        };
        assert_eq!(
            format_selector(&opts),
            "bv*[height<=720]+ba/b[height<=720]/bv*+ba/b"
        );

        let opts = DownloadOptions {
            quality: Quality::P2160,
            ..options()
        };
        assert_eq!(
            format_selector(&opts),
            "bv*[height<=2160]+ba/b[height<=2160]/bv*+ba/b"
        );
    }

    #[test]
    fn maps_best_worst_and_audio_selectors() {
        assert_eq!(
            format_selector(&DownloadOptions {
                quality: Quality::Best,
                ..options()
            }),
            "bv*+ba/b"
        );
        assert_eq!(
            format_selector(&DownloadOptions {
                quality: Quality::Worst,
                ..options()
            }),
            "wv*+wa/w"
        );
        assert_eq!(
            format_selector(&DownloadOptions {
                audio_only: true,
                quality: Quality::P1080,
                ..options()
            }),
            "ba/b"
        );
        assert_eq!(
            format_selector(&DownloadOptions {
                quality: Quality::AudioOnly,
                ..options()
            }),
            "ba/b"
        );
    }

    #[test]
    fn explicit_format_id_wins_and_is_validated() {
        assert_eq!(
            format_selector(&DownloadOptions {
                format_id: Some("137".to_string()),
                ..options()
            }),
            "137+ba/137/b"
        );
        // Selector metacharacters are not trusted; fall back to the quality map.
        assert_eq!(
            format_selector(&DownloadOptions {
                format_id: Some("137[height>0]/worst".to_string()),
                quality: Quality::P480,
                ..options()
            }),
            "bv*[height<=480]+ba/b[height<=480]/bv*+ba/b"
        );
        assert_eq!(
            format_selector(&DownloadOptions {
                format_id: Some("   ".to_string()),
                quality: Quality::Best,
                ..options()
            }),
            "bv*+ba/b"
        );
    }

    #[test]
    fn output_template_is_sanitized() {
        assert_eq!(sanitize_output_template(None), "%(title)s.%(ext)s");
        assert_eq!(sanitize_output_template(Some("   ")), "%(title)s.%(ext)s");
        // Traversal and absolute paths are replaced by the default.
        assert_eq!(
            sanitize_output_template(Some("../../%(title)s.%(ext)s")),
            "%(title)s.%(ext)s"
        );
        assert_eq!(
            sanitize_output_template(Some("/etc/%(title)s.%(ext)s")),
            "%(title)s.%(ext)s"
        );
        assert_eq!(
            sanitize_output_template(Some("C:\\evil\\%(title)s.%(ext)s")),
            "%(title)s.%(ext)s"
        );
        // A missing extension field is appended.
        assert_eq!(
            sanitize_output_template(Some("%(uploader)s - %(title)s")),
            "%(uploader)s - %(title)s.%(ext)s"
        );
        // Subdirectories are allowed.
        assert_eq!(
            sanitize_output_template(Some("%(uploader)s/%(title)s.%(ext)s")),
            "%(uploader)s/%(title)s.%(ext)s"
        );
    }

    #[test]
    fn video_download_args_are_complete_and_safe() {
        let settings = AppSettings::default();
        let opts = DownloadOptions {
            quality: Quality::P1080,
            container: Container::Mp4,
            embed_thumbnail: true,
            embed_metadata: true,
            download_subtitles: true,
            embed_subtitles: true,
            subtitle_langs: Some("en,fr".to_string()),
            ..Default::default()
        };
        let dir = PathBuf::from("/tmp/videovault");
        let ffmpeg = PathBuf::from("/opt/homebrew/bin/ffmpeg");
        let args = build_download_args(&DownloadArgsInput {
            url: "https://example.com/watch?v=1",
            options: &opts,
            settings: &settings,
            output_dir: &dir,
            literal_stem: None,
            ffmpeg_path: Some(&ffmpeg),
            resume: false,
            env_args: &[],
        });

        assert_eq!(
            find_value(&args, "-f"),
            Some("bv*[height<=1080]+ba/b[height<=1080]/bv*+ba/b")
        );
        assert_eq!(find_value(&args, "-P"), Some("home:/tmp/videovault"));
        assert_eq!(find_value(&args, "-o"), Some("%(title)s.%(ext)s"));
        assert_eq!(find_value(&args, "--merge-output-format"), Some("mp4"));
        assert_eq!(find_value(&args, "--remux-video"), Some("mp4"));
        assert_eq!(find_value(&args, "--sub-langs"), Some("en,fr"));
        assert_eq!(
            find_value(&args, "--ffmpeg-location"),
            Some("/opt/homebrew/bin/ffmpeg")
        );
        for flag in [
            "--newline",
            "--progress",
            "--no-simulate",
            "--no-quiet",
            "--no-playlist",
            "--no-overwrites",
            "--embed-subs",
            "--write-subs",
            "--embed-thumbnail",
            "--embed-metadata",
            "--no-color",
        ] {
            assert!(args.iter().any(|a| a == flag), "missing {flag}");
        }
        assert!(!args.contains(&"--continue".to_string()));

        // The URL is last and preceded by the end-of-options marker.
        assert_eq!(args.last().unwrap(), "https://example.com/watch?v=1");
        assert_eq!(args[args.len() - 2], "--");

        // Nothing is shell-quoted or concatenated: every element is standalone.
        assert!(args.iter().all(|a| !a.contains('\n')));
    }

    #[test]
    fn audio_download_args_use_extraction_flags() {
        let settings = AppSettings::default();
        let opts = DownloadOptions {
            audio_only: true,
            audio_format: AudioFormat::Flac,
            container: Container::Mp4,
            ..Default::default()
        };
        let dir = PathBuf::from("/tmp/videovault");
        let args = build_download_args(&DownloadArgsInput {
            url: "https://example.com/a",
            options: &opts,
            settings: &settings,
            output_dir: &dir,
            literal_stem: None,
            ffmpeg_path: None,
            resume: true,
            env_args: &[],
        });

        assert_eq!(find_value(&args, "-f"), Some("ba/b"));
        assert_eq!(find_value(&args, "--audio-format"), Some("flac"));
        assert_eq!(find_value(&args, "--audio-quality"), Some("0"));
        assert!(args.contains(&"-x".to_string()));
        assert!(args.contains(&"--continue".to_string()));
        // Container flags are meaningless for audio extraction.
        assert!(!args.contains(&"--merge-output-format".to_string()));
        assert!(!args.contains(&"--remux-video".to_string()));
    }

    #[test]
    fn literal_stem_overrides_the_template() {
        let settings = AppSettings::default();
        let opts = DownloadOptions::default();
        let dir = PathBuf::from("/tmp/videovault");
        let args = build_download_args(&DownloadArgsInput {
            url: "https://example.com/a",
            options: &opts,
            settings: &settings,
            output_dir: &dir,
            literal_stem: Some("My Video (1)"),
            ffmpeg_path: None,
            resume: false,
            env_args: &[],
        });
        assert_eq!(find_value(&args, "-o"), Some("My Video (1).%(ext)s"));
    }

    #[test]
    fn speed_limit_and_proxy_come_from_settings() {
        let settings = AppSettings {
            max_speed_kbps: Some(2048),
            proxy: Some("socks5://127.0.0.1:1080".to_string()),
            ..Default::default()
        };
        let opts = DownloadOptions::default();
        let dir = PathBuf::from("/tmp/videovault");
        let args = build_download_args(&DownloadArgsInput {
            url: "https://example.com/a",
            options: &opts,
            settings: &settings,
            output_dir: &dir,
            literal_stem: None,
            ffmpeg_path: None,
            resume: false,
            env_args: &[],
        });
        assert_eq!(find_value(&args, "--limit-rate"), Some("2048K"));
        assert_eq!(
            find_value(&args, "--proxy"),
            Some("socks5://127.0.0.1:1080")
        );
    }

    #[test]
    fn analyze_args_request_json_without_playlist_expansion() {
        let settings = AppSettings::default();
        let args = build_analyze_args("https://example.com/watch?v=1", &settings, &[]);
        assert!(args.contains(&"-J".to_string()));
        assert!(args.contains(&"--no-playlist".to_string()));
        assert_eq!(find_value(&args, "--playlist-items"), Some("1"));
        assert_eq!(args.last().unwrap(), "https://example.com/watch?v=1");
        assert_eq!(args[args.len() - 2], "--");
    }

    #[test]
    fn progress_template_uses_marker_and_all_fields() {
        let template = progress_template();
        assert!(template.starts_with("download:VVPROGRESS|"));
        assert_eq!(template.matches('|').count(), 7);
        assert!(template.contains("%(progress.downloaded_bytes)s"));
        assert!(template.contains("%(progress.total_bytes_estimate)s"));
    }

    #[test]
    fn version_gate_for_js_runtime_flags() {
        assert!(supports_ejs("2026.12.12"));
        assert!(supports_ejs("2025.11.12"));
        assert!(supports_ejs("2026.01.02.232415"));
        assert!(!supports_ejs("2025.10.22"));
        assert!(!supports_ejs("2024.12.23"));
        assert!(!supports_ejs("garbage"));
    }

    #[test]
    fn environment_args_name_the_runtime_path() {
        let args = environment_args_for(Some(("deno", PathBuf::from("/opt/homebrew/bin/deno"))));
        assert_eq!(
            find_value(&args, "--js-runtimes"),
            Some("deno:/opt/homebrew/bin/deno")
        );
        assert_eq!(find_value(&args, "--remote-components"), Some("ejs:github"));

        let args = environment_args_for(None);
        assert!(!args.contains(&"--js-runtimes".to_string()));
        assert!(args.contains(&"--remote-components".to_string()));
    }

    #[test]
    fn env_args_are_placed_before_the_url() {
        let settings = AppSettings::default();
        let env = vec![
            "--js-runtimes".to_string(),
            "node:/usr/bin/node".to_string(),
        ];
        let args = build_analyze_args("https://example.com/a", &settings, &env);
        assert_eq!(
            find_value(&args, "--js-runtimes"),
            Some("node:/usr/bin/node")
        );
        assert_eq!(args.last().unwrap(), "https://example.com/a");

        let args = build_expand_args("https://example.com/p", &settings, &env);
        assert!(args.contains(&"--flat-playlist".to_string()));
        assert!(args.contains(&"--yes-playlist".to_string()));
        assert_eq!(args.last().unwrap(), "https://example.com/p");
    }

    #[test]
    fn missing_ffmpeg_falls_back_to_single_file_formats() {
        let settings = AppSettings::default();
        let opts = DownloadOptions {
            quality: Quality::P720,
            ..options()
        };
        let dir = PathBuf::from("/tmp/videovault");
        let args = build_download_args(&DownloadArgsInput {
            url: "https://example.com/a",
            options: &opts,
            settings: &settings,
            output_dir: &dir,
            literal_stem: None,
            ffmpeg_path: None,
            resume: false,
            env_args: &[],
        });
        assert_eq!(find_value(&args, "-f"), Some("b[height<=720]/b"));
    }

    #[test]
    fn detects_list_query_parameter() {
        let with = url::Url::parse("https://www.youtube.com/watch?v=abc&list=PL123").unwrap();
        let empty = url::Url::parse("https://www.youtube.com/watch?v=abc&list=").unwrap();
        let without = url::Url::parse("https://www.youtube.com/watch?v=abc").unwrap();
        assert!(has_list_param(&with));
        assert!(!has_list_param(&empty));
        assert!(!has_list_param(&without));
    }
}
