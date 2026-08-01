//! Download queue commands.

use tauri::AppHandle;

use crate::models::{DownloadOptions, DownloadProgress, VideoMetadataInput};
use crate::state::DownloadManager;

use super::{to_message, CommandResult};

/// Queues a download and returns its job id.
///
/// `metadata` is the result of a previous `analyze_url` call, used for the title,
/// thumbnail and the pre-flight disk space check before yt-dlp reports anything.
#[tauri::command]
pub fn start_download(
    app: AppHandle,
    url: String,
    options: Option<DownloadOptions>,
    metadata: Option<VideoMetadataInput>,
) -> CommandResult<String> {
    DownloadManager::enqueue(
        &app,
        &url,
        options.unwrap_or_default(),
        metadata.unwrap_or_default(),
    )
    .map_err(to_message)
}

/// Stops the yt-dlp process but keeps the partial file for a later resume.
#[tauri::command]
pub fn pause_download(app: AppHandle, id: String) -> CommandResult<()> {
    DownloadManager::pause(&app, &id).map_err(to_message)
}

/// Re-queues a paused or failed download, continuing from the partial file.
#[tauri::command]
pub fn resume_download(app: AppHandle, id: String) -> CommandResult<()> {
    DownloadManager::resume(&app, &id).map_err(to_message)
}

/// Stops a download and removes its partial files.
#[tauri::command]
pub fn cancel_download(app: AppHandle, id: String) -> CommandResult<()> {
    DownloadManager::cancel(&app, &id).map_err(to_message)
}

/// Restarts a failed or cancelled download from the beginning.
#[tauri::command]
pub fn retry_download(app: AppHandle, id: String) -> CommandResult<()> {
    DownloadManager::retry(&app, &id).map_err(to_message)
}

/// Drops a finished download from the active list.
#[tauri::command]
pub fn remove_download(app: AppHandle, id: String) -> CommandResult<()> {
    DownloadManager::forget(&app, &id).map_err(to_message)
}

/// All active and recently finished downloads, oldest first.
#[tauri::command]
pub fn list_downloads(app: AppHandle) -> Vec<DownloadProgress> {
    DownloadManager::list(&app)
}
