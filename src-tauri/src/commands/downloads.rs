//! Download queue commands.
//!
//! Starting a job spawns yt-dlp and may probe its version first, so the
//! commands that can start one run on a blocking worker thread. As plain
//! (non-async) commands they would run on the main thread and freeze the
//! window until yt-dlp had launched.

use tauri::AppHandle;

use crate::models::{DownloadOptions, DownloadProgress, VideoMetadataInput};
use crate::state::download_manager::EnqueueRequest;
use crate::state::DownloadManager;

use super::{to_message, CommandResult};

/// Runs `work` on a blocking worker thread.
async fn off_main_thread<T, F>(work: F) -> CommandResult<T>
where
    T: Send + 'static,
    F: FnOnce() -> CommandResult<T> + Send + 'static,
{
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|e| format!("Download task failed: {e}"))?
}

/// Queues a download and returns its job id.
///
/// `metadata` is the result of a previous `analyze_url` call, used for the title,
/// thumbnail and the pre-flight disk space check before yt-dlp reports anything.
#[tauri::command]
pub async fn start_download(
    app: AppHandle,
    url: String,
    options: Option<DownloadOptions>,
    metadata: Option<VideoMetadataInput>,
) -> CommandResult<String> {
    off_main_thread(move || {
        DownloadManager::enqueue(
            &app,
            &url,
            options.unwrap_or_default(),
            metadata.unwrap_or_default(),
        )
        .map_err(to_message)
    })
    .await
}

/// Outcome of one item of [`start_downloads`].
#[derive(Debug, Clone, serde::Serialize)]
pub struct StartResult {
    pub url: String,
    pub id: Option<String>,
    pub error: Option<String>,
}

/// Queues many downloads in one call (a batch of links). Items fail
/// individually; the rest are still queued.
#[tauri::command]
pub async fn start_downloads(
    app: AppHandle,
    items: Vec<EnqueueRequest>,
) -> CommandResult<Vec<StartResult>> {
    off_main_thread(move || {
        let urls: Vec<String> = items.iter().map(|item| item.url.clone()).collect();
        Ok(DownloadManager::enqueue_many(&app, items)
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
            .collect())
    })
    .await
}

/// Stops the yt-dlp process but keeps the partial file for a later resume.
#[tauri::command]
pub async fn pause_download(app: AppHandle, id: String) -> CommandResult<()> {
    off_main_thread(move || DownloadManager::pause(&app, &id).map_err(to_message)).await
}

/// Re-queues a paused or failed download, continuing from the partial file.
#[tauri::command]
pub async fn resume_download(app: AppHandle, id: String) -> CommandResult<()> {
    off_main_thread(move || DownloadManager::resume(&app, &id).map_err(to_message)).await
}

/// Stops a download and removes its partial files.
#[tauri::command]
pub async fn cancel_download(app: AppHandle, id: String) -> CommandResult<()> {
    off_main_thread(move || DownloadManager::cancel(&app, &id).map_err(to_message)).await
}

/// Restarts a failed or cancelled download from the beginning.
#[tauri::command]
pub async fn retry_download(app: AppHandle, id: String) -> CommandResult<()> {
    off_main_thread(move || DownloadManager::retry(&app, &id).map_err(to_message)).await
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
