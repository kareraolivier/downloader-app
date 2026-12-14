/** Mirrors `src-tauri/src/models/settings.rs`. */

export const THEME_VALUES = ["system", "light", "dark"] as const;
export type Theme = (typeof THEME_VALUES)[number];

export const DEFAULT_FILENAME_TEMPLATE = "%(title)s.%(ext)s";
/** `0` means unlimited: every queued download starts at once. */
export const UNLIMITED_CONCURRENT_DOWNLOADS = 0;
export const DEFAULT_CONCURRENT_DOWNLOADS = UNLIMITED_CONCURRENT_DOWNLOADS;
/** Sanity bound for a typed-in limit, matching the backend. */
export const MAX_CONCURRENT_DOWNLOADS = 100_000;
export const MAX_AUTO_RETRY_LIMIT = 10;

export interface AppSettings {
  download_dir: string;
  theme: Theme;
  language: string;
  /** Downloads that run at once; `0` means unlimited. */
  concurrent_downloads: number;
  /** Global speed cap in KiB/s; `null` means unlimited. */
  max_speed_kbps: number | null;
  auto_update_ytdlp: boolean;
  auto_update_app: boolean;
  auto_rename_duplicates: boolean;
  filename_template: string;
  proxy: string | null;
  cookies_path: string | null;
  ffmpeg_path: string | null;
  ytdlp_path: string | null;
  notifications_enabled: boolean;
  minimize_to_tray: boolean;
  default_subtitle_langs: string;
  /** Delete the partial file when a download is cancelled. */
  cleanup_partial_on_cancel: boolean;
  /** Number of automatic retries for transient network failures. */
  auto_retry_limit: number;
}

/**
 * Mirrors `AppSettings::default()` minus `download_dir`, which only the backend
 * can resolve. Used to render the settings page before the first load resolves.
 */
export const FALLBACK_SETTINGS: AppSettings = {
  download_dir: "",
  theme: "system",
  language: "en",
  concurrent_downloads: DEFAULT_CONCURRENT_DOWNLOADS,
  max_speed_kbps: null,
  auto_update_ytdlp: true,
  auto_update_app: true,
  auto_rename_duplicates: true,
  filename_template: DEFAULT_FILENAME_TEMPLATE,
  proxy: null,
  cookies_path: null,
  ffmpeg_path: null,
  ytdlp_path: null,
  notifications_enabled: true,
  minimize_to_tray: false,
  default_subtitle_langs: "en",
  cleanup_partial_on_cancel: true,
  auto_retry_limit: 3,
};
