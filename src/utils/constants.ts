export const APP_NAME = "VideoVault";
export const APP_TAGLINE = "Your private, offline-first media vault";

/** Read by the inline boot script in `index.html` to avoid a theme flash. */
export const THEME_STORAGE_KEY = "videovault.theme";

export const STORAGE_KEYS = {
  analyze: "videovault.analyze",
  ui: "videovault.ui",
} as const;

export const MAX_RECENT_URLS = 24;

/** How often the clipboard is inspected while the window has focus. */
export const CLIPBOARD_POLL_INTERVAL_MS = 2_000;

/** Warn before queueing when the volume has less than this much room left. */
export const LOW_DISK_SPACE_BYTES = 2 * 1024 * 1024 * 1024;

/** Assumed size when a format reports none, mirroring the backend's own guess. */
export const UNKNOWN_SIZE_ESTIMATE_BYTES = 500 * 1024 * 1024;

export const FILENAME_TEMPLATE_PRESETS: Array<{ label: string; value: string }> = [
  { label: "Title", value: "%(title)s.%(ext)s" },
  { label: "Uploader – Title", value: "%(uploader)s - %(title)s.%(ext)s" },
  { label: "Date – Title", value: "%(upload_date)s - %(title)s.%(ext)s" },
  { label: "Uploader folder / Title", value: "%(uploader)s/%(title)s.%(ext)s" },
  { label: "Playlist index – Title", value: "%(playlist_index)02d - %(title)s.%(ext)s" },
  { label: "Title [id]", value: "%(title)s [%(id)s].%(ext)s" },
];

export const REPOSITORY_URL = "https://github.com/kareraolivier/downloader-app";
export const RELEASES_URL = `${REPOSITORY_URL}/releases`;
/** Where donations go; also listed in `.github/FUNDING.yml`. */
export const SUPPORT_URL = "https://github.com/sponsors/kareraolivier";
export const AUTHOR_NAME = "Olivier Karera";
export const AUTHOR_GITHUB = "https://github.com/kareraolivier";
export const AUTHOR_EMAIL = "kareraolivier@gmail.com";
export const YTDLP_SUPPORTED_SITES_URL =
  "https://github.com/yt-dlp/yt-dlp/blob/master/supportedsites.md";
