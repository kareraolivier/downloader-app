/** Mirrors `src-tauri/src/models/download.rs`. */

/**
 * Serialized form of the Rust `Quality` enum. Unknown values are tolerated by the
 * backend and fall back to `best`, but the frontend only ever sends these.
 */
export const QUALITY_VALUES = [
  "best",
  "4320p",
  "2160p",
  "1440p",
  "1080p",
  "720p",
  "480p",
  "360p",
  "240p",
  "144p",
  "worst",
  "audio",
] as const;

export type Quality = (typeof QUALITY_VALUES)[number];

/**
 * Output container. The backend has no AVI muxer, so MKV is the general purpose
 * fallback offered in its place.
 */
export const CONTAINER_VALUES = ["auto", "mp4", "mkv", "webm", "mov"] as const;
export type Container = (typeof CONTAINER_VALUES)[number];

export const AUDIO_FORMAT_VALUES = ["mp3", "m4a", "aac", "opus", "vorbis", "flac", "wav"] as const;
export type AudioFormat = (typeof AUDIO_FORMAT_VALUES)[number];

export const DOWNLOAD_STATUS_VALUES = [
  "queued",
  "downloading",
  "paused",
  "completed",
  "failed",
  "cancelled",
] as const;
export type DownloadStatus = (typeof DOWNLOAD_STATUS_VALUES)[number];

/** `#[serde(rename_all = "lowercase")]` turns `ExtractingAudio` into one word. */
export const DOWNLOAD_STAGE_VALUES = [
  "waiting",
  "metadata",
  "downloading",
  "merging",
  "extractingaudio",
  "embedding",
  "finished",
] as const;
export type DownloadStage = (typeof DOWNLOAD_STAGE_VALUES)[number];

export interface DownloadOptions {
  quality: Quality;
  container: Container;
  audio_format: AudioFormat;
  audio_only: boolean;
  download_subtitles: boolean;
  embed_subtitles: boolean;
  embed_thumbnail: boolean;
  embed_metadata: boolean;
  /** Comma separated yt-dlp language list, e.g. `en,en-US` or `all`. */
  subtitle_langs: string | null;
  /** yt-dlp output template, e.g. `%(title)s.%(ext)s`. */
  filename_template: string | null;
  /** Explicit yt-dlp format id; overrides `quality` when set. */
  format_id: string | null;
  /** Download every item when the URL points at a playlist. */
  playlist: boolean;
  /** Per-download speed cap in KiB/s; falls back to the global setting. */
  max_speed_kbps: number | null;
  /** Overrides the global download directory when set. */
  output_dir: string | null;
  /** Folder created inside the download directory, e.g. a playlist's title. */
  output_subdir: string | null;
  download_thumbnail_file: boolean;
  /** yt-dlp `--restrict-filenames`. */
  restrict_filenames: boolean;
}

/** `DownloadOptions` is `#[serde(default)]`, so partial payloads are valid. */
export type DownloadOptionsInput = Partial<DownloadOptions>;

/** Payload of `download-progress` and each element of `list_downloads`. */
export interface DownloadProgress {
  id: string;
  url: string;
  title: string;
  thumbnail: string | null;
  status: DownloadStatus;
  stage: DownloadStage;
  progress_pct: number;
  /** Bytes per second. */
  speed: number | null;
  speed_text: string | null;
  /** Seconds remaining. */
  eta: number | null;
  eta_text: string | null;
  downloaded_bytes: number | null;
  total_bytes: number | null;
  output_path: string | null;
  error: string | null;
  retries: number;
  playlist_index: number | null;
  playlist_count: number | null;
  /** RFC 3339 timestamp. */
  created_at: string;
  /** RFC 3339 timestamp. */
  updated_at: string;
}

/** Metadata carried over from a previous `analyze_url` call. */
export interface VideoMetadataInput {
  title?: string | null;
  thumbnail?: string | null;
  uploader?: string | null;
  duration?: number | null;
  extractor?: string | null;
  /** Best-effort size used for the pre-flight disk space check. */
  filesize?: number | null;
}

/** One item for `start_downloads`. */
export interface StartDownloadItem {
  url: string;
  options?: DownloadOptionsInput;
  metadata?: VideoMetadataInput;
}

/** Mirrors `StartResult`: either `id` or `error` is set. */
export interface StartDownloadResult {
  url: string;
  id: string | null;
  error: string | null;
}

/** Payload of the `download-completed` event. */
export interface CompletedPayload {
  id: string;
  title: string;
  output_path: string | null;
  progress: DownloadProgress;
}

/** Payload of the `download-error` event. */
export interface ErrorPayload {
  id: string;
  title: string;
  error: string;
  will_retry: boolean;
  progress: DownloadProgress;
}

export const DEFAULT_DOWNLOAD_OPTIONS: DownloadOptions = {
  quality: "best",
  container: "auto",
  audio_format: "mp3",
  audio_only: false,
  download_subtitles: false,
  embed_subtitles: false,
  embed_thumbnail: false,
  embed_metadata: true,
  subtitle_langs: null,
  filename_template: null,
  format_id: null,
  playlist: false,
  max_speed_kbps: null,
  output_dir: null,
  output_subdir: null,
  download_thumbnail_file: false,
  restrict_filenames: false,
};

const TERMINAL_STATUSES: readonly DownloadStatus[] = ["completed", "failed", "cancelled"];

export function isTerminalStatus(status: DownloadStatus): boolean {
  return TERMINAL_STATUSES.includes(status);
}

export function isActiveStatus(status: DownloadStatus): boolean {
  return status === "queued" || status === "downloading";
}
