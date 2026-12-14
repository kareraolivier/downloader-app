//! System integration: opening files, disk space and external dependencies.

use std::path::{Path, PathBuf};
use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Manager};

use crate::services::{binaries, error::AppError, ffmpeg, security, ytdlp, ytdlp_install};
use crate::state::{download_manager, AppState, DiskSpace};

use super::{to_message, CommandResult};

/// File managers and openers return quickly; this only guards against a hang.
const OPEN_TIMEOUT: Duration = Duration::from_secs(15);

/// Presence and versions of the external tools the app depends on.
#[derive(Debug, Clone, Serialize)]
pub struct DependencyStatus {
    pub ytdlp: Option<String>,
    pub ytdlp_version: Option<String>,
    pub ffmpeg: Option<String>,
    pub ffmpeg_version: Option<String>,
    /// True when yt-dlp is available; downloads cannot run without it.
    pub ready: bool,
    /// True when ffmpeg is available; merging and audio extraction need it.
    pub can_merge: bool,
    /// True when the yt-dlp in use is the copy VideoVault installs and updates.
    pub ytdlp_managed: bool,
    /// JavaScript runtime handed to yt-dlp for YouTube, e.g. `deno`.
    pub js_runtime: Option<String>,
    pub js_runtime_path: Option<String>,
}

/// Opens a downloaded file with the OS default application.
#[tauri::command]
pub fn open_file(path: String) -> CommandResult<()> {
    let resolved = security::validate_existing_path(&path).map_err(to_message)?;
    launch_os_opener(&resolved, false).map_err(to_message)
}

/// Reveals a file in Finder / Explorer / the desktop file manager.
#[tauri::command]
pub fn reveal_in_folder(path: String) -> CommandResult<()> {
    let resolved = security::validate_existing_path(&path).map_err(to_message)?;
    launch_os_opener(&resolved, true).map_err(to_message)
}

/// Spawns the platform file opener with an explicit argument vector.
///
/// No shell is involved, so a path containing spaces, quotes or `;` is passed
/// through verbatim and cannot be interpreted as a command.
fn launch_os_opener(path: &Path, reveal: bool) -> Result<(), AppError> {
    let display = path.display().to_string();

    #[cfg(target_os = "macos")]
    let (program, args) = {
        let mut args = Vec::new();
        if reveal {
            args.push("-R".to_string());
        }
        args.push(display);
        (PathBuf::from("/usr/bin/open"), args)
    };

    #[cfg(target_os = "windows")]
    let (program, args) = {
        let args = if reveal {
            vec![format!("/select,{display}")]
        } else {
            vec![display]
        };
        (PathBuf::from("explorer.exe"), args)
    };

    #[cfg(target_os = "linux")]
    let (program, args) = {
        let target = if reveal {
            path.parent()
                .map(|p| p.display().to_string())
                .unwrap_or(display)
        } else {
            display
        };
        let program = binaries::find_executable(None, "xdg-open")
            .ok_or_else(|| AppError::binary_not_found("xdg-open"))?;
        (program, vec![target])
    };

    #[cfg(not(any(target_os = "macos", target_os = "windows", target_os = "linux")))]
    let (program, args) = {
        let _ = reveal;
        return Err(AppError::other(format!(
            "Opening files is not supported on this platform ({display})"
        )));
    };

    let output = binaries::run_capture(&program, &args, OPEN_TIMEOUT)?;
    if !output.success() {
        return Err(AppError::other(output.failure_message()));
    }
    Ok(())
}

/// Free and total bytes on the volume holding `path`, or the download directory.
#[tauri::command]
pub fn get_disk_space(app: AppHandle, path: Option<String>) -> CommandResult<DiskSpace> {
    let target = match path.map(|p| p.trim().to_string()).filter(|p| !p.is_empty()) {
        Some(path) => PathBuf::from(path),
        None => app.state::<AppState>().settings().download_path(),
    };
    download_manager::disk_space(&target).map_err(to_message)
}

/// Locates yt-dlp and ffmpeg and reads their versions.
#[tauri::command]
pub async fn check_dependencies(app: AppHandle) -> DependencyStatus {
    let settings = app.state::<AppState>().settings();
    tauri::async_runtime::spawn_blocking(move || {
        let ytdlp_path = ytdlp::resolve_binary(&settings).ok();
        let ffmpeg_path = ffmpeg::resolve_binary(&settings).ok();

        let ytdlp_version = ytdlp_path.as_deref().and_then(ytdlp::cached_version);
        let ffmpeg_version = ffmpeg_path.as_deref().and_then(|p| ffmpeg::version(p).ok());
        let js_runtime = binaries::find_js_runtime();

        DependencyStatus {
            ready: ytdlp_path.is_some(),
            can_merge: ffmpeg_path.is_some(),
            ytdlp_managed: ytdlp_path.as_deref().is_some_and(ytdlp_install::is_managed),
            js_runtime: js_runtime.as_ref().map(|(name, _)| name.to_string()),
            js_runtime_path: js_runtime.map(|(_, path)| path.display().to_string()),
            ytdlp: ytdlp_path.map(|p| p.display().to_string()),
            ffmpeg: ffmpeg_path.map(|p| p.display().to_string()),
            ytdlp_version,
            ffmpeg_version,
        }
    })
    .await
    .unwrap_or(DependencyStatus {
        ytdlp: None,
        ytdlp_version: None,
        ffmpeg: None,
        ffmpeg_version: None,
        ready: false,
        can_merge: false,
        ytdlp_managed: false,
        js_runtime: None,
        js_runtime_path: None,
    })
}

/// Installs or updates yt-dlp and returns a one-line summary.
///
/// Normally that is VideoVault's own copy, which then takes precedence over
/// Homebrew/apt/winget installs (those refuse `yt-dlp -U` and lag behind
/// YouTube). A binary set explicitly in Settings is updated in place instead.
#[tauri::command]
pub async fn update_ytdlp(app: AppHandle) -> CommandResult<String> {
    let settings = app.state::<AppState>().settings();
    tauri::async_runtime::spawn_blocking(move || {
        if settings.ytdlp_path.is_some() {
            let binary = ytdlp::resolve_binary(&settings)?;
            if !ytdlp_install::is_managed(&binary) {
                return ytdlp::update_self(&binary);
            }
        }
        ytdlp_install::install_or_update()
    })
    .await
    .map_err(|e| format!("Update task failed: {e}"))?
    .map_err(to_message)
}
