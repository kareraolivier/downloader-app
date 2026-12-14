//! Download queue commands.

use tauri::AppHandle;

use crate::models::{DownloadOptions, DownloadProgress, VideoMetadataInput};
use crate::state::download_manager::EnqueueRequest;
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

/// Outcome of one item of [`start_downloads`].
#[derive(Debug, Clone, serde::Serialize)]
pub struct StartResult {
    pub url: String,
    pub id: Option<String>,
    pub error: Option<String>,
}

/// Queues many downloads in one call (playlists, batches). Items fail
/// individually; the rest are still queued.
#[tauri::command]
pub fn start_downloads(app: AppHandle, items: Vec<EnqueueRequest>) -> Vec<StartResult> {
    let urls: Vec<String> = items.iter().map(|item| item.url.clone()).collect();
    DownloadManager::enqueue_many(&app, items)
        .into_iter()
        .zip(urls)
        .map(|(result, url)| match result {
            Ok(id) => StartResult {
                url,
                id: Some(id),
                error: None,
            },
            Err(error) => StartResult {
                url,
                id: None,
                error: Some(to_message(error)),
            },
        })
        .collect()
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
