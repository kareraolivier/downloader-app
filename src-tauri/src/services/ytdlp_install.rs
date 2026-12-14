//! The app-managed yt-dlp.
//!
//! YouTube changes often enough that a yt-dlp more than a few weeks old starts
//! failing with HTTP 403. Distribution packages (Homebrew, apt, winget) lag
//! behind and refuse `yt-dlp -U`, so VideoVault keeps its own copy of the
//! official release binary in `{app_data}/videovault/bin` and keeps it current.
//! [`binaries::resolve_executable`] prefers that copy over anything on `PATH`;
//! a path set explicitly in Settings still wins over both.
//!
//! Every download is checked against the release's `SHA2-256SUMS` before it
//! replaces anything, and is run once (`--version`) before it is trusted.

use std::io::Read;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

use sha2::{Digest, Sha256};

use super::binaries;
use super::error::{AppError, AppResult};
use super::ytdlp;

const RELEASE_BASE: &str = "https://github.com/yt-dlp/yt-dlp/releases/latest/download";
const CHECKSUMS_ASSET: &str = "SHA2-256SUMS";
const USER_AGENT: &str = concat!("VideoVault/", env!("CARGO_PKG_VERSION"));

/// How often the background check runs at most.
const CHECK_INTERVAL: Duration = Duration::from_secs(12 * 60 * 60);
const DOWNLOAD_TIMEOUT: Duration = Duration::from_secs(300);
const SELF_UPDATE_TIMEOUT: Duration = Duration::from_secs(300);
/// The official binaries are 20–40 MB; anything far larger is not yt-dlp.
const MAX_BINARY_BYTES: u64 = 200 * 1024 * 1024;

/// File touched after every successful check, so restarts don't re-check.
const STAMP_FILE: &str = ".last-update-check";

/// Name of the official release asset for this platform, if there is one.
pub fn asset_name() -> Option<&'static str> {
    if cfg!(target_os = "macos") {
        // Universal binary for Apple Silicon and Intel.
        Some("yt-dlp_macos")
    } else if cfg!(target_os = "windows") {
        if cfg!(target_arch = "aarch64") {
            Some("yt-dlp_arm64.exe")
        } else if cfg!(target_arch = "x86") {
            Some("yt-dlp_x86.exe")
        } else {
            Some("yt-dlp.exe")
        }
    } else if cfg!(target_os = "linux") {
        if cfg!(target_arch = "aarch64") {
            Some("yt-dlp_linux_aarch64")
        } else if cfg!(target_arch = "x86_64") {
            Some("yt-dlp_linux")
        } else {
            None
        }
    } else {
        None
    }
}

/// Where the managed binary lives, once [`binaries::set_managed_dir`] ran.
pub fn managed_binary() -> Option<PathBuf> {
    binaries::managed_dir().map(|dir| dir.join(binaries::exe_name(ytdlp::BINARY_NAME)))
}

/// True when `path` is the app-managed copy.
pub fn is_managed(path: &Path) -> bool {
    managed_binary().is_some_and(|managed| managed == path)
}

/// Installs the managed copy if it is missing, otherwise updates it.
/// Returns a one-line summary for the UI.
pub fn install_or_update() -> AppResult<String> {
    let managed =
        managed_binary().ok_or_else(|| AppError::other("The app data folder is not available"))?;

    let result = if binaries::is_executable_file(&managed) {
        let before = ytdlp::version(&managed).ok();
        match self_update(&managed) {
            Ok(()) => Ok(()),
            // A broken or tampered copy is replaced by a fresh download.
            Err(_) => install(&managed).map(|_| ()),
        }
        .and_then(|()| {
            let after = ytdlp::version(&managed)?;
            Ok(match before {
                Some(before) if before == after => format!("yt-dlp {after} is up to date"),
                Some(before) => format!("yt-dlp updated from {before} to {after}"),
                None => format!("yt-dlp {after} installed"),
            })
        })
    } else {
        install(&managed).map(|version| format!("yt-dlp {version} installed"))
    };

    if result.is_ok() {
        touch_stamp(&managed);
    }
    result
}

/// Background check run at startup: installs or updates the managed copy at
/// most every [`CHECK_INTERVAL`]. Returns `Some(summary)` when it did anything.
pub fn auto_update() -> Option<AppResult<String>> {
    let managed = managed_binary()?;
    asset_name()?;
    let installed = binaries::is_executable_file(&managed);
    if installed && !check_due(&managed) {
        return None;
    }
    Some(install_or_update())
}

fn check_due(managed: &Path) -> bool {
    let stamp = managed.with_file_name(STAMP_FILE);
    let Ok(modified) = std::fs::metadata(stamp).and_then(|m| m.modified()) else {
        return true;
    };
    SystemTime::now()
        .duration_since(modified)
        .map(|age| age >= CHECK_INTERVAL)
        .unwrap_or(true)
}

fn touch_stamp(managed: &Path) {
    let _ = std::fs::write(managed.with_file_name(STAMP_FILE), b"");
}

/// `yt-dlp -U` on the managed copy. Official binaries verify the update's
/// signature themselves.
fn self_update(managed: &Path) -> AppResult<()> {
    let output = binaries::run_capture(managed, &["-U".to_string()], SELF_UPDATE_TIMEOUT)?;
    if output.success() {
        Ok(())
    } else {
        Err(AppError::YtDlp(output.failure_message()))
    }
}

/// Downloads the release binary, verifies it and moves it into place.
fn install(managed: &Path) -> AppResult<String> {
    let asset = asset_name().ok_or_else(|| {
        AppError::other("There is no official yt-dlp build for this platform; install it yourself")
    })?;
    let dir = managed
        .parent()
        .ok_or_else(|| AppError::other("Invalid managed binary path"))?;
    std::fs::create_dir_all(dir)?;

    let client = http_client()?;
    let sums = fetch_text(&client, &format!("{RELEASE_BASE}/{CHECKSUMS_ASSET}"))?;
    let expected = expected_checksum(&sums, asset).ok_or_else(|| {
        AppError::other(format!(
            "{asset} is missing from the yt-dlp release checksums"
        ))
    })?;

    let bytes = fetch_bytes(&client, &format!("{RELEASE_BASE}/{asset}"))?;
    let actual = hex_digest(&bytes);
    if !actual.eq_ignore_ascii_case(&expected) {
        return Err(AppError::other(format!(
            "Downloaded yt-dlp failed its checksum (expected {expected}, got {actual})"
        )));
    }

    // Write next to the target and rename, so a running download never sees
    // a half-written binary.
    let staging = dir.join(format!(
        "{}.download",
        binaries::exe_name(ytdlp::BINARY_NAME)
    ));
    std::fs::write(&staging, &bytes)?;
    make_executable(&staging)?;

    let version = match ytdlp::version(&staging) {
        Ok(version) => version,
        Err(error) => {
            let _ = std::fs::remove_file(&staging);
            return Err(AppError::other(format!(
                "The downloaded yt-dlp does not run on this system: {error}"
            )));
        }
    };

    replace_file(&staging, managed)?;
    Ok(version)
}

fn http_client() -> AppResult<reqwest::blocking::Client> {
    // reqwest is built without a bundled crypto provider (the updater plugin
    // makes the same choice); install ring's once per process.
    if rustls::crypto::CryptoProvider::get_default().is_none() {
        let _ = rustls::crypto::ring::default_provider().install_default();
    }
    reqwest::blocking::Client::builder()
        .user_agent(USER_AGENT)
        .timeout(DOWNLOAD_TIMEOUT)
        .build()
        .map_err(|e| AppError::other(format!("Could not start the download client: {e}")))
}

fn fetch_text(client: &reqwest::blocking::Client, url: &str) -> AppResult<String> {
    let bytes = fetch_bytes(client, url)?;
    String::from_utf8(bytes).map_err(|_| AppError::other(format!("{url} is not text")))
}

fn fetch_bytes(client: &reqwest::blocking::Client, url: &str) -> AppResult<Vec<u8>> {
    let response = client
        .get(url)
        .send()
        .map_err(|e| AppError::other(format!("Could not reach GitHub to fetch yt-dlp: {e}")))?;
    if !response.status().is_success() {
        return Err(AppError::other(format!(
            "GitHub answered {} for {url}",
            response.status()
        )));
    }
    let mut bytes = Vec::new();
    response
        .take(MAX_BINARY_BYTES)
        .read_to_end(&mut bytes)
        .map_err(|e| AppError::other(format!("Download of {url} was interrupted: {e}")))?;
    Ok(bytes)
}

/// Finds `asset` in a `sha256sum`-style listing (`<hex>  <name>`).
fn expected_checksum(listing: &str, asset: &str) -> Option<String> {
    listing.lines().find_map(|line| {
        let mut parts = line.split_whitespace();
        let hash = parts.next()?;
        let name = parts.next()?.trim_start_matches('*');
        (name == asset && hash.len() == 64 && hash.chars().all(|c| c.is_ascii_hexdigit()))
            .then(|| hash.to_ascii_lowercase())
    })
}

fn hex_digest(bytes: &[u8]) -> String {
    Sha256::digest(bytes)
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

#[cfg(unix)]
fn make_executable(path: &Path) -> AppResult<()> {
    use std::os::unix::fs::PermissionsExt;
    std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o755))?;
    Ok(())
}

#[cfg(not(unix))]
fn make_executable(_path: &Path) -> AppResult<()> {
    Ok(())
}

/// Moves `from` over `to`. Windows cannot overwrite an executable that is
/// running, but it can rename it out of the way first.
fn replace_file(from: &Path, to: &Path) -> AppResult<()> {
    if cfg!(windows) && to.exists() {
        let old = to.with_extension("old");
        let _ = std::fs::remove_file(&old);
        std::fs::rename(to, &old)?;
    }
    std::fs::rename(from, to)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_checksum_for_asset() {
        let listing = "\
1111111111111111111111111111111111111111111111111111111111111111  yt-dlp
ABCDEF0123456789abcdef0123456789abcdef0123456789abcdef0123456789  yt-dlp_macos
2222222222222222222222222222222222222222222222222222222222222222 *yt-dlp.exe
";
        assert_eq!(
            expected_checksum(listing, "yt-dlp_macos").as_deref(),
            Some("abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789")
        );
        assert_eq!(
            expected_checksum(listing, "yt-dlp.exe").as_deref(),
            Some("2222222222222222222222222222222222222222222222222222222222222222")
        );
        // Prefix matches are not matches.
        assert_eq!(expected_checksum(listing, "yt-dlp_mac"), None);
        assert_eq!(expected_checksum("nothex  yt-dlp", "yt-dlp"), None);
    }

    #[test]
    fn hashes_as_lowercase_hex() {
        assert_eq!(
            hex_digest(b"abc"),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
    }

    #[test]
    fn has_an_asset_for_desktop_platforms() {
        #[cfg(any(target_os = "macos", target_os = "windows"))]
        assert!(asset_name().is_some());
        #[cfg(all(
            target_os = "linux",
            any(target_arch = "x86_64", target_arch = "aarch64")
        ))]
        assert!(asset_name().is_some());
    }

    #[test]
    fn replaces_files_in_place() {
        let temp = tempfile::tempdir().unwrap();
        let from = temp.path().join("new");
        let to = temp.path().join("bin");
        std::fs::write(&to, b"old").unwrap();
        std::fs::write(&from, b"new").unwrap();
        replace_file(&from, &to).unwrap();
        assert_eq!(std::fs::read(&to).unwrap(), b"new");
        assert!(!from.exists());
    }

    /// Hits GitHub and YouTube: `cargo test -- --ignored --nocapture network`.
    #[test]
    #[ignore = "network: downloads yt-dlp and queries YouTube"]
    fn network_install_then_analyze_playlist() {
        let temp = tempfile::tempdir().unwrap();
        binaries::set_managed_dir(temp.path().join("bin"));

        let first = install_or_update().unwrap();
        println!("{first}");
        assert!(first.contains("installed"), "{first}");
        let managed = managed_binary().unwrap();
        assert!(binaries::is_executable_file(&managed));

        let second = install_or_update().unwrap();
        println!("{second}");
        assert!(second.contains("up to date"), "{second}");

        let settings = crate::models::AppSettings::default();
        let resolved = ytdlp::resolve_binary(&settings).unwrap();
        assert_eq!(resolved, managed, "the managed copy must win over PATH");
        println!("env args: {:?}", ytdlp::environment_args(&resolved));

        let info = ytdlp::analyze_url(
            "https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PLFgquLnL59alCl_2TQvOiD5Vgm1hCaGSI",
            &settings,
        )
        .unwrap();
        println!(
            "{} | formats: {} | playlist: {:?} ({:?} entries)",
            info.title,
            info.formats.len(),
            info.playlist_title,
            info.playlist_count
        );
        assert!(info.playlist_entries.len() > 50);
        assert!(info.formats.iter().any(|f| f.height.unwrap_or(0) >= 1080));
    }

    /// Reproduces a Finder/Start-menu launch (bare `PATH`) and downloads a real
    /// YouTube video with the exact arguments the download manager builds.
    #[test]
    #[ignore = "network: downloads yt-dlp and a YouTube video"]
    fn network_download_with_gui_path() {
        // What macOS hands an app started from Finder or the Dock.
        std::env::set_var("PATH", "/usr/bin:/bin:/usr/sbin:/sbin");

        let temp = tempfile::tempdir().unwrap();
        binaries::set_managed_dir(temp.path().join("bin"));
        install_or_update().unwrap();

        let settings = crate::models::AppSettings::default();
        let binary = ytdlp::resolve_binary(&settings).unwrap();
        let ffmpeg = super::super::ffmpeg::find_binary(&settings);
        let env_args = ytdlp::environment_args(&binary);
        println!("ffmpeg: {ffmpeg:?}\nenv args: {env_args:?}");

        let out = temp.path().join("out");
        std::fs::create_dir_all(&out).unwrap();
        let options = crate::models::DownloadOptions {
            quality: crate::models::Quality::P720,
            container: crate::models::Container::Mp4,
            ..Default::default()
        };
        let args = ytdlp::build_download_args(&ytdlp::DownloadArgsInput {
            url: "https://www.youtube.com/watch?v=jNQXAC9IVRw",
            options: &options,
            settings: &settings,
            output_dir: &out,
            literal_stem: None,
            ffmpeg_path: ffmpeg.as_deref(),
            resume: false,
            env_args: &env_args,
        });
        let output = binaries::run_capture(&binary, &args, Duration::from_secs(300)).unwrap();
        println!(
            "{}",
            output
                .stderr
                .lines()
                .filter(|l| l.contains("WARNING") || l.contains("ERROR"))
                .collect::<Vec<_>>()
                .join("\n")
        );
        assert!(output.success(), "{}", output.failure_message());
        assert!(
            !output.stderr.contains("No supported JavaScript runtime"),
            "yt-dlp could not find a JS runtime"
        );
        let files: Vec<_> = std::fs::read_dir(&out)
            .unwrap()
            .flatten()
            .map(|e| e.file_name())
            .collect();
        println!("files: {files:?}");
        assert!(files.iter().any(|f| f.to_string_lossy().ends_with(".mp4")));
    }
}
