import type { DownloadOptions, Quality, VideoFormat, VideoInfo } from "@/types";

/** Height cap implied by a quality, mirroring `Quality::max_height()` in Rust. */
export function maxHeightFor(quality: Quality): number | null {
  const match = /^(\d+)p$/.exec(quality);
  if (!match?.[1]) return null;
  return Number.parseInt(match[1], 10);
}

function sizeOf(format: VideoFormat): number | null {
  return format.filesize ?? format.filesize_approx ?? null;
}

function byHeightDescending(a: VideoFormat, b: VideoFormat): number {
  return (b.height ?? 0) - (a.height ?? 0) || (b.tbr ?? 0) - (a.tbr ?? 0);
}

/** Best audio-only stream, used for audio jobs and for muxed size estimates. */
export function bestAudioFormat(info: VideoInfo): VideoFormat | null {
  const audio = info.formats
    .filter((format) => format.is_audio_only)
    .sort((a, b) => (b.abr ?? 0) - (a.abr ?? 0) || (b.tbr ?? 0) - (a.tbr ?? 0));
  return audio[0] ?? null;
}

/**
 * The video stream yt-dlp would most likely pick for a quality choice.
 *
 * This is an approximation of the backend's format selector, used only to show a
 * size estimate and to feed the pre-flight disk space check.
 */
export function pickVideoFormat(info: VideoInfo, quality: Quality): VideoFormat | null {
  const videos = info.formats.filter((format) => !format.is_audio_only).sort(byHeightDescending);
  if (videos.length === 0) return null;

  if (quality === "worst") return videos[videos.length - 1] ?? null;
  if (quality === "best" || quality === "audio") return videos[0] ?? null;

  const cap = maxHeightFor(quality);
  if (cap === null) return videos[0] ?? null;

  const withinCap = videos.find((format) => (format.height ?? 0) <= cap);
  return withinCap ?? videos[videos.length - 1] ?? null;
}

/** The format row the UI should highlight for the current options. */
export function selectedFormat(info: VideoInfo, options: DownloadOptions): VideoFormat | null {
  if (options.format_id) {
    return info.formats.find((format) => format.format_id === options.format_id) ?? null;
  }
  if (options.audio_only || options.quality === "audio") {
    return bestAudioFormat(info);
  }
  return pickVideoFormat(info, options.quality);
}

/**
 * Estimated output size in bytes, or `null` when no stream reports one.
 *
 * Video-only streams are combined with the best audio stream because that is what
 * the merge step will produce.
 */
export function estimateSize(info: VideoInfo, options: DownloadOptions): number | null {
  const primary = selectedFormat(info, options);
  if (!primary) return null;

  const primarySize = sizeOf(primary);
  if (options.audio_only || options.quality === "audio" || primary.is_audio_only) {
    return primarySize;
  }

  if (!primary.is_video_only) return primarySize;

  const audioSize = sizeOf(bestAudioFormat(info) ?? primary);
  if (primarySize === null) return audioSize;
  return primarySize + (audioSize ?? 0);
}

/** Multiplies a single-item estimate across a playlist. */
export function estimateTotalSize(info: VideoInfo, options: DownloadOptions): number | null {
  const single = estimateSize(info, options);
  if (single === null) return null;
  const count = options.playlist ? (info.playlist_count ?? 1) : 1;
  return single * Math.max(1, count);
}
