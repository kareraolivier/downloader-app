//! Metadata and URL inspection commands.

use tauri::{AppHandle, Manager};

use crate::models::{PlaylistExpansion, VideoInfo};
use crate::services::{security, ytdlp};
use crate::state::AppState;

use super::{to_message, CommandResult};

/// Extracts title, formats, subtitles and chapters for a media URL.
///
/// Runs `yt-dlp -J` on a blocking thread so the UI stays responsive; extraction
/// regularly takes several seconds.
#[tauri::command]
pub async fn analyze_url(app: AppHandle, url: String) -> CommandResult<VideoInfo> {
    let settings = app.state::<AppState>().settings();
    tauri::async_runtime::spawn_blocking(move || ytdlp::analyze_url(&url, &settings))
        .await
        .map_err(|e| format!("Analysis task failed: {e}"))?
        .map_err(to_message)
}

/// Lists every video of a playlist so each can be queued as its own download.
/// A URL that is not a playlist yields no entries.
#[tauri::command]
pub async fn expand_playlist(app: AppHandle, url: String) -> CommandResult<PlaylistExpansion> {
    let settings = app.state::<AppState>().settings();
    tauri::async_runtime::spawn_blocking(move || ytdlp::expand_playlist(&url, &settings))
        .await
        .map_err(|e| format!("Playlist task failed: {e}"))?
        .map_err(to_message)
}

/// True when the URL is an `http`/`https` address this app will accept.
#[tauri::command]
pub fn validate_url(url: String) -> bool {
    security::is_valid_url(&url)
}
