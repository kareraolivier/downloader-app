use std::fmt;
use std::process::Child;
use std::str::FromStr;

use chrono::{DateTime, Utc};
use serde::{Deserialize, Deserializer, Serialize, Serializer};

/// Requested output quality. Deserialization is tolerant: unknown values fall
/// back to [`Quality::Best`] so a newer frontend can never hard-fail a download.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum Quality {
    #[default]
    Best,
    P4320,
    P2160,
    P1440,
    P1080,
    P720,
    P480,
    P360,
    P240,
    P144,
    Worst,
    AudioOnly,
}

impl Quality {
    pub fn as_str(self) -> &'static str {
        match self {
            Quality::Best => "best",
            Quality::P4320 => "4320p",
            Quality::P2160 => "2160p",
            Quality::P1440 => "1440p",
            Quality::P1080 => "1080p",
            Quality::P720 => "720p",
            Quality::P480 => "480p",
            Quality::P360 => "360p",
            Quality::P240 => "240p",
            Quality::P144 => "144p",
            Quality::Worst => "worst",
            Quality::AudioOnly => "audio",
        }
    }

    /// Maximum height for this quality, or `None` when unconstrained.
    pub fn max_height(self) -> Option<u32> {
        match self {
            Quality::P4320 => Some(4320),
            Quality::P2160 => Some(2160),
            Quality::P1440 => Some(1440),
            Quality::P1080 => Some(1080),
            Quality::P720 => Some(720),
            Quality::P480 => Some(480),
            Quality::P360 => Some(360),
            Quality::P240 => Some(240),
            Quality::P144 => Some(144),
            Quality::Best | Quality::Worst | Quality::AudioOnly => None,
        }
    }

    pub fn is_audio_only(self) -> bool {
        matches!(self, Quality::AudioOnly)
    }
}

impl FromStr for Quality {
    type Err = ();

    fn from_str(raw: &str) -> Result<Self, Self::Err> {
        let normalized = raw.trim().to_ascii_lowercase();
        let value = match normalized.trim_start_matches('p') {
            "best" | "bestvideo" | "highest" | "" => Quality::Best,
            "4320" | "4320p" | "8k" => Quality::P4320,
            "2160" | "2160p" | "4k" | "uhd" => Quality::P2160,
            "1440" | "1440p" | "2k" | "qhd" => Quality::P1440,
            "1080" | "1080p" | "fullhd" | "fhd" => Quality::P1080,
            "720" | "720p" | "hd" => Quality::P720,
            "480" | "480p" | "sd" => Quality::P480,
            "360" | "360p" => Quality::P360,
            "240" | "240p" => Quality::P240,
            "144" | "144p" => Quality::P144,
            "worst" | "lowest" => Quality::Worst,
            "audio" | "audioonly" | "audio_only" | "audio-only" | "bestaudio" | "mp3" => {
                Quality::AudioOnly
            }
            _ => return Err(()),
        };
        Ok(value)
    }
}

impl fmt::Display for Quality {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.as_str())
    }
}

impl Serialize for Quality {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_str(self.as_str())
    }
}

impl<'de> Deserialize<'de> for Quality {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let raw = String::deserialize(deserializer)?;
        Ok(Quality::from_str(&raw).unwrap_or_default())
    }
}

/// Target container for merged video output.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Container {
    /// Keep whatever yt-dlp produces.
    #[default]
    Auto,
    Mp4,
    Mkv,
    Webm,
    Mov,
}

impl Container {
    /// yt-dlp container name, or `None` for [`Container::Auto`].
    pub fn as_arg(self) -> Option<&'static str> {
        match self {
            Container::Auto => None,
            Container::Mp4 => Some("mp4"),
            Container::Mkv => Some("mkv"),
            Container::Webm => Some("webm"),
            Container::Mov => Some("mov"),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AudioFormat {
    #[default]
    Mp3,
    M4a,
    Aac,
    Opus,
    Vorbis,
    Flac,
    Wav,
}

impl AudioFormat {
    pub fn as_arg(self) -> &'static str {
        match self {
            AudioFormat::Mp3 => "mp3",
            AudioFormat::M4a => "m4a",
            AudioFormat::Aac => "aac",
            AudioFormat::Opus => "opus",
            AudioFormat::Vorbis => "vorbis",
            AudioFormat::Flac => "flac",
            AudioFormat::Wav => "wav",
        }
    }
}

/// Per-download user choices. Every field has a sane default so the frontend can
/// send partial objects.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct DownloadOptions {
    pub quality: Quality,
    pub container: Container,
    pub audio_format: AudioFormat,
    pub audio_only: bool,
    pub download_subtitles: bool,
    pub embed_subtitles: bool,
    pub embed_thumbnail: bool,
    pub embed_metadata: bool,
    /// Comma separated yt-dlp language list, e.g. `en,en-US` or `all`.
    pub subtitle_langs: Option<String>,
    /// yt-dlp output template, e.g. `%(title)s.%(ext)s`.
    pub filename_template: Option<String>,
    /// Explicit yt-dlp format id; overrides `quality` when set.
    pub format_id: Option<String>,
    /// Download every item when the URL points at a playlist.
    pub playlist: bool,
    /// Per-download speed cap; falls back to the global setting when `None`.
    pub max_speed_kbps: Option<u64>,
    /// Overrides the global download directory when set.
    pub output_dir: Option<String>,
    /// Folder created inside the download directory, e.g. a playlist's title.
    /// Sanitized to a single path component before use.
    pub output_subdir: Option<String>,
    pub download_thumbnail_file: bool,
    /// Restrict filenames to ASCII (yt-dlp `--restrict-filenames`).
    pub restrict_filenames: bool,
}

impl Default for DownloadOptions {
    fn default() -> Self {
        Self {
            quality: Quality::Best,
            container: Container::Auto,
            audio_format: AudioFormat::Mp3,
            audio_only: false,
            download_subtitles: false,
            embed_subtitles: false,
            embed_thumbnail: false,
            embed_metadata: true,
            subtitle_langs: None,
            filename_template: None,
            format_id: None,
            playlist: false,
            max_speed_kbps: None,
            output_dir: None,
            output_subdir: None,
            download_thumbnail_file: false,
            restrict_filenames: false,
        }
    }
}

impl DownloadOptions {
    /// True when the result should be an audio-only file.
    pub fn wants_audio_only(&self) -> bool {
        self.audio_only || self.quality.is_audio_only()
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum DownloadStatus {
    Queued,
    Downloading,
    Paused,
    Completed,
    Failed,
    Cancelled,
}

impl DownloadStatus {
    pub fn as_str(self) -> &'static str {
        match self {
            DownloadStatus::Queued => "queued",
            DownloadStatus::Downloading => "downloading",
            DownloadStatus::Paused => "paused",
            DownloadStatus::Completed => "completed",
            DownloadStatus::Failed => "failed",
            DownloadStatus::Cancelled => "cancelled",
        }
    }

    pub fn is_terminal(self) -> bool {
        matches!(
            self,
            DownloadStatus::Completed | DownloadStatus::Failed | DownloadStatus::Cancelled
        )
    }
}

impl FromStr for DownloadStatus {
    type Err = ();

    fn from_str(raw: &str) -> Result<Self, Self::Err> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "queued" => Ok(DownloadStatus::Queued),
            "downloading" => Ok(DownloadStatus::Downloading),
            "paused" => Ok(DownloadStatus::Paused),
            "completed" => Ok(DownloadStatus::Completed),
            "failed" => Ok(DownloadStatus::Failed),
            "cancelled" | "canceled" => Ok(DownloadStatus::Cancelled),
            _ => Err(()),
        }
    }
}

/// Which phase of the yt-dlp pipeline a job is in. Useful for UI copy such as
/// "Merging…" where no byte progress is reported.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum DownloadStage {
    #[default]
    Waiting,
    Metadata,
    Downloading,
    Merging,
    ExtractingAudio,
    Embedding,
    Finished,
}

/// Serializable snapshot of a job, emitted on the `download-progress` event and
/// returned by `list_downloads`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DownloadProgress {
    pub id: String,
    pub url: String,
    pub title: String,
    pub thumbnail: Option<String>,
    pub status: DownloadStatus,
    pub stage: DownloadStage,
    pub progress_pct: f64,
    /// Bytes per second.
    pub speed: Option<f64>,
    pub speed_text: Option<String>,
    /// Seconds remaining.
    pub eta: Option<u64>,
    pub eta_text: Option<String>,
    pub downloaded_bytes: Option<u64>,
    pub total_bytes: Option<u64>,
    pub output_path: Option<String>,
    pub error: Option<String>,
    pub retries: u32,
    pub playlist_index: Option<u32>,
    pub playlist_count: Option<u32>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

/// Video metadata supplied by the frontend from a previous `analyze_url` call so
/// a download can show a title and thumbnail before yt-dlp reports anything.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct VideoMetadataInput {
    pub title: Option<String>,
    pub thumbnail: Option<String>,
    pub uploader: Option<String>,
    pub duration: Option<f64>,
    pub extractor: Option<String>,
    /// Best-effort size used for the pre-flight disk space check.
    pub filesize: Option<u64>,
}

/// Live in-process state for one download. Holds the OS child handle, so it is
/// deliberately not `Serialize`; use [`DownloadJob::progress`] for that.
#[derive(Debug)]
pub struct DownloadJob {
    pub id: String,
    pub url: String,
    pub title: String,
    pub thumbnail: Option<String>,
    pub uploader: Option<String>,
    pub duration: Option<f64>,
    pub extractor: Option<String>,
    pub options: DownloadOptions,
    pub status: DownloadStatus,
    pub stage: DownloadStage,
    pub progress_pct: f64,
    pub speed: Option<f64>,
    pub eta: Option<u64>,
    pub downloaded_bytes: Option<u64>,
    pub total_bytes: Option<u64>,
    pub estimated_bytes: Option<u64>,
    pub output_path: Option<String>,
    pub output_dir: String,
    /// Filename stem reserved at queue time for duplicate renaming. Kept across
    /// retries and resumes so `--continue` finds the same partial file.
    pub output_stem: Option<String>,
    pub error: Option<String>,
    pub retries: u32,
    pub playlist_index: Option<u32>,
    pub playlist_count: Option<u32>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    /// Running yt-dlp process, present only while downloading.
    pub child: Option<Child>,
    /// Set when the current process was killed by a pause request.
    pub pause_requested: bool,
    /// Set when the current process was killed by a cancel request.
    pub cancel_requested: bool,
    /// Adds `--continue` to the next spawn so a partial file is resumed.
    pub resume: bool,
    /// Monotonically increasing token; a stale monitor thread whose token no
    /// longer matches must not mutate the job.
    pub run_token: u64,
}

impl DownloadJob {
    pub fn new(
        id: String,
        url: String,
        options: DownloadOptions,
        output_dir: String,
        metadata: VideoMetadataInput,
    ) -> Self {
        let now = Utc::now();
        Self {
            id,
            url,
            title: metadata
                .title
                .filter(|t| !t.trim().is_empty())
                .unwrap_or_else(|| "Preparing…".to_string()),
            thumbnail: metadata.thumbnail,
            uploader: metadata.uploader,
            duration: metadata.duration,
            extractor: metadata.extractor,
            options,
            status: DownloadStatus::Queued,
            stage: DownloadStage::Waiting,
            progress_pct: 0.0,
            speed: None,
            eta: None,
            downloaded_bytes: None,
            total_bytes: None,
            estimated_bytes: metadata.filesize,
            output_path: None,
            output_dir,
            output_stem: None,
            error: None,
            retries: 0,
            playlist_index: None,
            playlist_count: None,
            created_at: now,
            updated_at: now,
            child: None,
            pause_requested: false,
            cancel_requested: false,
            resume: false,
            run_token: 0,
        }
    }

    pub fn progress(&self) -> DownloadProgress {
        DownloadProgress {
            id: self.id.clone(),
            url: self.url.clone(),
            title: self.title.clone(),
            thumbnail: self.thumbnail.clone(),
            status: self.status,
            stage: self.stage,
            progress_pct: (self.progress_pct * 100.0).round() / 100.0,
            speed: self.speed,
            speed_text: self.speed.map(format_speed),
            eta: self.eta,
            eta_text: self.eta.map(format_eta),
            downloaded_bytes: self.downloaded_bytes,
            total_bytes: self.total_bytes,
            output_path: self.output_path.clone(),
            error: self.error.clone(),
            retries: self.retries,
            playlist_index: self.playlist_index,
            playlist_count: self.playlist_count,
            created_at: self.created_at,
            updated_at: self.updated_at,
        }
    }

    pub fn touch(&mut self) {
        self.updated_at = Utc::now();
    }

    pub fn snapshot(&self) -> PersistedJob {
        PersistedJob {
            id: self.id.clone(),
            url: self.url.clone(),
            title: self.title.clone(),
            thumbnail: self.thumbnail.clone(),
            uploader: self.uploader.clone(),
            duration: self.duration,
            extractor: self.extractor.clone(),
            options: self.options.clone(),
            status: self.status,
            progress_pct: self.progress_pct,
            downloaded_bytes: self.downloaded_bytes,
            total_bytes: self.total_bytes,
            output_path: self.output_path.clone(),
            output_dir: self.output_dir.clone(),
            output_stem: self.output_stem.clone(),
            created_at: self.created_at,
        }
    }
}

/// Row shape of the `pending_downloads` table, used for crash recovery.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PersistedJob {
    pub id: String,
    pub url: String,
    pub title: String,
    pub thumbnail: Option<String>,
    pub uploader: Option<String>,
    pub duration: Option<f64>,
    pub extractor: Option<String>,
    pub options: DownloadOptions,
    pub status: DownloadStatus,
    pub progress_pct: f64,
    pub downloaded_bytes: Option<u64>,
    pub total_bytes: Option<u64>,
    pub output_path: Option<String>,
    pub output_dir: String,
    /// Absent in rows written by older builds.
    #[serde(default)]
    pub output_stem: Option<String>,
    pub created_at: DateTime<Utc>,
}

impl From<PersistedJob> for DownloadJob {
    fn from(p: PersistedJob) -> Self {
        Self {
            id: p.id,
            url: p.url,
            title: p.title,
            thumbnail: p.thumbnail,
            uploader: p.uploader,
            duration: p.duration,
            extractor: p.extractor,
            options: p.options,
            status: p.status,
            stage: DownloadStage::Waiting,
            progress_pct: p.progress_pct,
            speed: None,
            eta: None,
            downloaded_bytes: p.downloaded_bytes,
            total_bytes: p.total_bytes,
            estimated_bytes: p.total_bytes,
            output_path: p.output_path,
            output_dir: p.output_dir,
            output_stem: p.output_stem,
            error: None,
            retries: 0,
            playlist_index: None,
            playlist_count: None,
            created_at: p.created_at,
            updated_at: Utc::now(),
            child: None,
            pause_requested: false,
            cancel_requested: false,
            // A recovered job always has a partial file worth continuing.
            resume: true,
            run_token: 0,
        }
    }
}

pub fn format_speed(bytes_per_sec: f64) -> String {
    if !bytes_per_sec.is_finite() || bytes_per_sec <= 0.0 {
        return "—".to_string();
    }
    const UNITS: [&str; 5] = ["B/s", "KiB/s", "MiB/s", "GiB/s", "TiB/s"];
    let mut value = bytes_per_sec;
    let mut unit = 0;
    while value >= 1024.0 && unit < UNITS.len() - 1 {
        value /= 1024.0;
        unit += 1;
    }
    format!("{value:.1} {}", UNITS[unit])
}

pub fn format_eta(seconds: u64) -> String {
    let (h, m, s) = (seconds / 3600, (seconds % 3600) / 60, seconds % 60);
    if h > 0 {
        format!("{h}:{m:02}:{s:02}")
    } else {
        format!("{m}:{s:02}")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn quality_parsing_is_tolerant() {
        assert_eq!(Quality::from_str("1080p"), Ok(Quality::P1080));
        assert_eq!(Quality::from_str("  4K "), Ok(Quality::P2160));
        assert_eq!(Quality::from_str("AUDIO"), Ok(Quality::AudioOnly));
        assert!(Quality::from_str("banana").is_err());
    }

    #[test]
    fn unknown_quality_deserializes_to_best() {
        let q: Quality = serde_json::from_str("\"banana\"").unwrap();
        assert_eq!(q, Quality::Best);
        let q: Quality = serde_json::from_str("\"720p\"").unwrap();
        assert_eq!(q, Quality::P720);
    }

    #[test]
    fn quality_round_trips_through_json() {
        let json = serde_json::to_string(&Quality::P1440).unwrap();
        assert_eq!(json, "\"1440p\"");
        assert_eq!(Quality::P1440.max_height(), Some(1440));
    }

    #[test]
    fn options_deserialize_from_partial_json() {
        let opts: DownloadOptions =
            serde_json::from_str(r#"{"quality":"720p","audio_only":true}"#).unwrap();
        assert_eq!(opts.quality, Quality::P720);
        assert!(opts.wants_audio_only());
        // Untouched fields keep their defaults.
        assert_eq!(opts.container, Container::Auto);
        assert!(opts.embed_metadata);
    }

    #[test]
    fn formats_human_readable_speed_and_eta() {
        assert_eq!(format_speed(1536.0), "1.5 KiB/s");
        assert_eq!(format_speed(0.0), "—");
        assert_eq!(format_eta(65), "1:05");
        assert_eq!(format_eta(3725), "1:02:05");
    }
}
