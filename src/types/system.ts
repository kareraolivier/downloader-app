/**
 * Mirrors `DependencyStatus` in `src-tauri/src/commands/system.rs` and `DiskSpace`
 * in `src-tauri/src/state/download_manager.rs`.
 */

export interface DependencyStatus {
  /** Resolved absolute path to yt-dlp, or `null` when it could not be found. */
  ytdlp: string | null;
  ytdlp_version: string | null;
  ffmpeg: string | null;
  ffmpeg_version: string | null;
  /** True when yt-dlp is available; downloads cannot run without it. */
  ready: boolean;
  /** True when ffmpeg is available; merging and audio extraction need it. */
  can_merge: boolean;
  /** True when the yt-dlp in use is the copy VideoVault installs and updates. */
  ytdlp_managed: boolean;
  /** JavaScript runtime handed to yt-dlp for YouTube (`deno`, `node`, `bun`). */
  js_runtime: string | null;
  js_runtime_path: string | null;
}

export interface DiskSpace {
  available: number;
  total: number;
}
