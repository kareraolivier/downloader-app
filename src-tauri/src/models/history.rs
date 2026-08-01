use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};

use super::download::{DownloadJob, DownloadStatus};

/// A completed (or failed) download as stored in SQLite and rendered by the
/// history page.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HistoryEntry {
    pub id: String,
    pub title: String,
    pub url: String,
    pub thumbnail: Option<String>,
    pub uploader: Option<String>,
    pub extractor: Option<String>,
    /// Absolute path of the produced file, when the download succeeded.
    pub file_path: Option<String>,
    pub file_size: Option<u64>,
    /// Duration in seconds.
    pub duration: Option<f64>,
    /// Container/extension of the produced file, e.g. `mp4`.
    pub format: Option<String>,
    /// Requested quality label, e.g. `1080p` or `audio`.
    pub quality: Option<String>,
    pub status: DownloadStatus,
    pub error: Option<String>,
    pub downloaded_at: DateTime<Utc>,
    /// False when the file has since been moved or deleted.
    pub file_exists: bool,
}

impl HistoryEntry {
    /// Builds a history row from a finished job.
    pub fn from_job(job: &DownloadJob) -> Self {
        let file_path = job.output_path.clone();
        let file_size = file_path
            .as_ref()
            .and_then(|p| std::fs::metadata(p).ok())
            .map(|m| m.len());
        let format = file_path.as_ref().and_then(|p| {
            std::path::Path::new(p)
                .extension()
                .map(|e| e.to_string_lossy().to_string())
        });

        Self {
            id: job.id.clone(),
            title: job.title.clone(),
            url: job.url.clone(),
            thumbnail: job.thumbnail.clone(),
            uploader: job.uploader.clone(),
            extractor: job.extractor.clone(),
            file_exists: file_path
                .as_ref()
                .map(|p| std::path::Path::new(p).exists())
                .unwrap_or(false),
            file_path,
            file_size,
            duration: job.duration,
            format,
            quality: Some(if job.options.wants_audio_only() {
                job.options.audio_format.as_arg().to_string()
            } else {
                job.options.quality.as_str().to_string()
            }),
            status: job.status,
            error: job.error.clone(),
            downloaded_at: Utc::now(),
        }
    }
}
