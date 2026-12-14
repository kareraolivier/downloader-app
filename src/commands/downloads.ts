import { safeInvoke } from "@/services/tauri";
import type {
  DownloadOptionsInput,
  DownloadProgress,
  StartDownloadItem,
  StartDownloadResult,
  VideoMetadataInput,
} from "@/types";

/**
 * Queues a download and resolves with the new job id.
 *
 * `options` is `#[serde(default)]` on the Rust side, so a partial object is valid.
 * `metadata` carries the title/thumbnail from a previous analysis plus the size
 * estimate used for the pre-flight disk space check.
 */
export function startDownload(
  url: string,
  options?: DownloadOptionsInput,
  metadata?: VideoMetadataInput,
): Promise<string> {
  return safeInvoke<string>("start_download", {
    url,
    options: options ?? null,
    metadata: metadata ?? null,
  });
}

/**
 * Queues many downloads in one call, e.g. every video of a playlist. Items fail
 * individually; results come back in request order.
 */
export function startDownloads(items: StartDownloadItem[]): Promise<StartDownloadResult[]> {
  return safeInvoke<StartDownloadResult[]>("start_downloads", {
    items: items.map((item) => ({
      url: item.url,
      options: item.options ?? {},
      metadata: item.metadata ?? {},
    })),
  });
}

/** Stops yt-dlp but keeps the partial file for a later resume. */
export function pauseDownload(id: string): Promise<void> {
  return safeInvoke<void>("pause_download", { id });
}

/** Re-queues a paused or failed job, continuing from its partial file. */
export function resumeDownload(id: string): Promise<void> {
  return safeInvoke<void>("resume_download", { id });
}

/** Stops a job and removes its partial files. */
export function cancelDownload(id: string): Promise<void> {
  return safeInvoke<void>("cancel_download", { id });
}

/** Restarts a failed or cancelled job from the beginning. */
export function retryDownload(id: string): Promise<void> {
  return safeInvoke<void>("retry_download", { id });
}

/** Drops a finished job from the active list; history is untouched. */
export function removeDownload(id: string): Promise<void> {
  return safeInvoke<void>("remove_download", { id });
}

/** All active and recently finished jobs, oldest first. */
export function listDownloads(): Promise<DownloadProgress[]> {
  return safeInvoke<DownloadProgress[]>("list_downloads");
}
