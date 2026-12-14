/**
 * Mirrors `src-tauri/src/models/video.rs`.
 *
 * Field names are the serde defaults (snake_case) and `Option<T>` crosses the IPC
 * boundary as `T | null`, so every optional value is modelled as nullable rather
 * than absent.
 */

export interface VideoFormat {
  format_id: string;
  ext: string;
  resolution: string | null;
  width: number | null;
  height: number | null;
  fps: number | null;
  vcodec: string | null;
  acodec: string | null;
  filesize: number | null;
  filesize_approx: number | null;
  tbr: number | null;
  abr: number | null;
  format_note: string | null;
  quality_label: string;
  is_audio_only: boolean;
  is_video_only: boolean;
}

export interface SubtitleTrack {
  lang: string;
  name: string | null;
  ext: string | null;
  /** True for machine generated captions (yt-dlp `automatic_captions`). */
  auto_generated: boolean;
}

export interface Chapter {
  title: string;
  start_time: number;
  end_time: number | null;
}

export interface VideoInfo {
  id: string;
  title: string;
  thumbnail: string | null;
  uploader: string | null;
  uploader_url: string | null;
  /** Duration in seconds. */
  duration: number | null;
  duration_string: string | null;
  /** `YYYYMMDD` as reported by yt-dlp. */
  upload_date: string | null;
  description: string | null;
  view_count: number | null;
  like_count: number | null;
  is_live: boolean;
  formats: VideoFormat[];
  subtitles: SubtitleTrack[];
  chapters: Chapter[];
  webpage_url: string;
  extractor: string | null;
  /** Distinct height labels (e.g. `["2160p", "1080p"]`), highest first. */
  available_qualities: string[];
  /** Set when the URL resolved to a playlist. */
  playlist_title: string | null;
  playlist_count: number | null;
  /** Every video of the playlist; each is queued as its own download. */
  playlist_entries: PlaylistEntry[];
}

/** Mirrors `PlaylistEntry`: one video from a flat playlist listing. */
export interface PlaylistEntry {
  id: string;
  url: string;
  title: string;
  duration: number | null;
  thumbnail: string | null;
  uploader: string | null;
}

/** Mirrors `PlaylistExpansion`. Empty `entries` means "not a playlist". */
export interface PlaylistExpansion {
  title: string | null;
  entries: PlaylistEntry[];
}
