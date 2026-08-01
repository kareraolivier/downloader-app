import type {
  AudioFormat,
  Container,
  DownloadStage,
  DownloadStatus,
  Quality,
  Theme,
} from "@/types";

export const QUALITY_LABELS: Record<Quality, string> = {
  best: "Best available",
  "4320p": "4320p · 8K",
  "2160p": "2160p · 4K",
  "1440p": "1440p · 2K",
  "1080p": "1080p · Full HD",
  "720p": "720p · HD",
  "480p": "480p",
  "360p": "360p",
  "240p": "240p",
  "144p": "144p",
  worst: "Smallest file",
  audio: "Audio only",
};

export const CONTAINER_LABELS: Record<Container, string> = {
  auto: "Auto (recommended)",
  mp4: "MP4 · widest support",
  mkv: "MKV · keeps every stream",
  webm: "WebM · open codecs",
  mov: "MOV · Apple tools",
};

export const AUDIO_FORMAT_LABELS: Record<AudioFormat, string> = {
  mp3: "MP3 · universal",
  m4a: "M4A · Apple",
  aac: "AAC",
  opus: "Opus · best per byte",
  vorbis: "Vorbis",
  flac: "FLAC · lossless",
  wav: "WAV · uncompressed",
};

export const STATUS_LABELS: Record<DownloadStatus, string> = {
  queued: "Queued",
  downloading: "Downloading",
  paused: "Paused",
  completed: "Completed",
  failed: "Failed",
  cancelled: "Cancelled",
};

export const STAGE_LABELS: Record<DownloadStage, string> = {
  waiting: "Waiting for a free slot",
  metadata: "Reading metadata",
  downloading: "Downloading",
  merging: "Merging audio and video",
  extractingaudio: "Extracting audio",
  embedding: "Embedding metadata",
  finished: "Finished",
};

export const THEME_LABELS: Record<Theme, string> = {
  system: "Match system",
  light: "Light",
  dark: "Dark",
};

/** Stages where yt-dlp reports no byte progress, so the bar goes indeterminate. */
export function isIndeterminateStage(stage: DownloadStage): boolean {
  return (
    stage === "metadata" ||
    stage === "merging" ||
    stage === "extractingaudio" ||
    stage === "embedding"
  );
}
