/** Mirrors `src-tauri/src/models/history.rs`. */

import type { DownloadStatus } from "./download";

export interface HistoryEntry {
  id: string;
  title: string;
  url: string;
  thumbnail: string | null;
  uploader: string | null;
  extractor: string | null;
  /** Absolute path of the produced file, when the download succeeded. */
  file_path: string | null;
  file_size: number | null;
  /** Duration in seconds. */
  duration: number | null;
  /** Container/extension of the produced file, e.g. `mp4`. */
  format: string | null;
  /** Requested quality label, e.g. `1080p`, or the audio format for audio jobs. */
  quality: string | null;
  status: DownloadStatus;
  error: string | null;
  /** RFC 3339 timestamp. */
  downloaded_at: string;
  /** False when the file has since been moved or deleted. */
  file_exists: boolean;
}
