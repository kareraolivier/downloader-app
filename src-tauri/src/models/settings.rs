use std::path::PathBuf;

use serde::{Deserialize, Serialize};

pub const DEFAULT_FILENAME_TEMPLATE: &str = "%(title)s.%(ext)s";
/// `0` means no limit: every queued download starts at once.
pub const UNLIMITED_CONCURRENT_DOWNLOADS: u32 = 0;
pub const DEFAULT_CONCURRENT_DOWNLOADS: u32 = UNLIMITED_CONCURRENT_DOWNLOADS;
/// Sanity bound for a typed-in limit; not a product limit.
pub const MAX_CONCURRENT_DOWNLOADS: u32 = 100_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Theme {
    #[default]
    System,
    Light,
    Dark,
}

/// Persisted application settings (`{app_data}/videovault/settings.json`).
///
/// `#[serde(default)]` means an older or hand-edited file missing new keys still
/// loads cleanly instead of resetting every preference.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct AppSettings {
    pub download_dir: String,
    pub theme: Theme,
    pub language: String,
    /// How many downloads run at once; `0` means unlimited.
    pub concurrent_downloads: u32,
    /// Global speed cap in KiB/s; `None` or 0 means unlimited.
    pub max_speed_kbps: Option<u64>,
    pub auto_update_ytdlp: bool,
    pub auto_update_app: bool,
    pub auto_rename_duplicates: bool,
    pub filename_template: String,
    pub proxy: Option<String>,
    pub cookies_path: Option<String>,
    pub ffmpeg_path: Option<String>,
    pub ytdlp_path: Option<String>,
    pub notifications_enabled: bool,
    pub minimize_to_tray: bool,
    pub default_subtitle_langs: String,
    /// Delete the partial file when a download is cancelled.
    pub cleanup_partial_on_cancel: bool,
    /// Number of automatic retries for transient network failures.
    pub auto_retry_limit: u32,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            download_dir: default_download_dir().to_string_lossy().to_string(),
            theme: Theme::System,
            language: "en".to_string(),
            concurrent_downloads: DEFAULT_CONCURRENT_DOWNLOADS,
            max_speed_kbps: None,
            // YouTube breaks old yt-dlp releases within weeks.
            auto_update_ytdlp: true,
            auto_update_app: true,
            auto_rename_duplicates: true,
            filename_template: DEFAULT_FILENAME_TEMPLATE.to_string(),
            proxy: None,
            cookies_path: None,
            ffmpeg_path: None,
            ytdlp_path: None,
            notifications_enabled: true,
            minimize_to_tray: false,
            default_subtitle_langs: "en".to_string(),
            cleanup_partial_on_cancel: true,
            auto_retry_limit: 3,
        }
    }
}

impl AppSettings {
    /// Clamps user supplied values into ranges the download manager can rely on.
    pub fn normalize(&mut self) {
        if self.download_dir.trim().is_empty() {
            self.download_dir = default_download_dir().to_string_lossy().to_string();
        }
        self.concurrent_downloads = self.concurrent_downloads.min(MAX_CONCURRENT_DOWNLOADS);
        if self.filename_template.trim().is_empty() {
            self.filename_template = DEFAULT_FILENAME_TEMPLATE.to_string();
        }
        if self.language.trim().is_empty() {
            self.language = "en".to_string();
        }
        self.auto_retry_limit = self.auto_retry_limit.min(10);
        self.max_speed_kbps = self.max_speed_kbps.filter(|v| *v > 0);
        self.proxy = normalize_optional(self.proxy.take());
        self.cookies_path = normalize_optional(self.cookies_path.take());
        self.ffmpeg_path = normalize_optional(self.ffmpeg_path.take());
        self.ytdlp_path = normalize_optional(self.ytdlp_path.take());
    }

    /// The concurrency limit as a count; `None` when unlimited.
    pub fn concurrency_limit(&self) -> Option<usize> {
        match self.concurrent_downloads {
            UNLIMITED_CONCURRENT_DOWNLOADS => None,
            n => Some(n as usize),
        }
    }

    pub fn download_path(&self) -> PathBuf {
        PathBuf::from(&self.download_dir)
    }
}

fn normalize_optional(value: Option<String>) -> Option<String> {
    value
        .map(|v| v.trim().to_string())
        .filter(|v| !v.is_empty())
}

/// `~/Downloads/VideoVault`, falling back to the home directory or CWD when the
/// platform does not report a Downloads folder.
pub fn default_download_dir() -> PathBuf {
    dirs::download_dir()
        .or_else(dirs::home_dir)
        .unwrap_or_else(|| std::env::current_dir().unwrap_or_else(|_| PathBuf::from(".")))
        .join("VideoVault")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn defaults_point_at_videovault_download_dir() {
        let settings = AppSettings::default();
        assert!(settings.download_dir.ends_with("VideoVault"));
        assert_eq!(settings.concurrent_downloads, DEFAULT_CONCURRENT_DOWNLOADS);
        assert_eq!(settings.filename_template, DEFAULT_FILENAME_TEMPLATE);
    }

    #[test]
    fn normalize_clamps_and_trims() {
        let mut settings = AppSettings {
            concurrent_downloads: 999_999,
            filename_template: "   ".to_string(),
            download_dir: "".to_string(),
            max_speed_kbps: Some(0),
            proxy: Some("  ".to_string()),
            ytdlp_path: Some("  /usr/bin/yt-dlp ".to_string()),
            ..Default::default()
        };
        settings.normalize();

        assert_eq!(settings.concurrent_downloads, MAX_CONCURRENT_DOWNLOADS);
        assert_eq!(settings.filename_template, DEFAULT_FILENAME_TEMPLATE);
        assert!(!settings.download_dir.is_empty());
        assert_eq!(settings.max_speed_kbps, None);
        assert_eq!(settings.proxy, None);
        assert_eq!(settings.ytdlp_path.as_deref(), Some("/usr/bin/yt-dlp"));
    }

    #[test]
    fn zero_means_unlimited_and_any_number_is_kept() {
        let mut settings = AppSettings::default();
        assert_eq!(settings.concurrency_limit(), None);

        settings.concurrent_downloads = 250;
        settings.normalize();
        assert_eq!(settings.concurrent_downloads, 250);
        assert_eq!(settings.concurrency_limit(), Some(250));

        settings.concurrent_downloads = 0;
        settings.normalize();
        assert_eq!(settings.concurrency_limit(), None);
    }

    #[test]
    fn partial_json_keeps_defaults() {
        let settings: AppSettings = serde_json::from_str(r#"{"theme":"dark"}"#).unwrap();
        assert_eq!(settings.theme, Theme::Dark);
        assert_eq!(settings.concurrent_downloads, DEFAULT_CONCURRENT_DOWNLOADS);
    }
}
