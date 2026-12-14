import { describe, expect, it } from "vitest";

import type { DownloadOptions, VideoFormat, VideoInfo } from "@/types";
import { DEFAULT_DOWNLOAD_OPTIONS } from "@/types";

import {
  bestAudioFormat,
  estimateSize,
  estimateTotalSize,
  maxHeightFor,
  pickVideoFormat,
} from "./estimate";

function format(partial: Partial<VideoFormat> & { format_id: string }): VideoFormat {
  return {
    ext: "mp4",
    resolution: null,
    width: null,
    height: null,
    fps: null,
    vcodec: "avc1",
    acodec: null,
    filesize: null,
    filesize_approx: null,
    tbr: null,
    abr: null,
    format_note: null,
    quality_label: partial.format_id,
    is_audio_only: false,
    is_video_only: true,
    ...partial,
  };
}

const info: VideoInfo = {
  id: "abc",
  title: "Example",
  thumbnail: null,
  uploader: null,
  uploader_url: null,
  duration: 120,
  duration_string: "2:00",
  upload_date: null,
  description: null,
  view_count: null,
  like_count: null,
  is_live: false,
  formats: [
    format({ format_id: "2160", height: 2160, filesize: 4_000_000 }),
    format({ format_id: "1080", height: 1080, filesize: 2_000_000 }),
    format({ format_id: "720", height: 720, filesize_approx: 1_000_000 }),
    format({
      format_id: "audio",
      vcodec: null,
      acodec: "mp4a",
      abr: 128,
      filesize: 200_000,
      is_audio_only: true,
      is_video_only: false,
    }),
  ],
  subtitles: [],
  chapters: [],
  webpage_url: "https://example.com/watch?v=abc",
  extractor: "Example",
  available_qualities: ["2160p", "1080p", "720p"],
  playlist_title: null,
  playlist_count: null,
  playlist_entries: [],
};

const options = (patch: Partial<DownloadOptions> = {}): DownloadOptions => ({
  ...DEFAULT_DOWNLOAD_OPTIONS,
  ...patch,
});

describe("maxHeightFor", () => {
  it("reads the cap out of the quality label", () => {
    expect(maxHeightFor("1080p")).toBe(1080);
    expect(maxHeightFor("144p")).toBe(144);
  });

  it("has no cap for the symbolic qualities", () => {
    expect(maxHeightFor("best")).toBeNull();
    expect(maxHeightFor("worst")).toBeNull();
    expect(maxHeightFor("audio")).toBeNull();
  });
});

describe("pickVideoFormat", () => {
  it("takes the tallest stream for best", () => {
    expect(pickVideoFormat(info, "best")?.format_id).toBe("2160");
  });

  it("takes the shortest stream for worst", () => {
    expect(pickVideoFormat(info, "worst")?.format_id).toBe("720");
  });

  it("respects the height cap", () => {
    expect(pickVideoFormat(info, "1080p")?.format_id).toBe("1080");
  });

  it("falls back to the smallest stream when the cap is below everything", () => {
    expect(pickVideoFormat(info, "144p")?.format_id).toBe("720");
  });
});

describe("estimateSize", () => {
  it("adds the best audio stream to a video-only stream", () => {
    expect(estimateSize(info, options({ quality: "1080p" }))).toBe(2_200_000);
  });

  it("uses the approximate size when no exact one exists", () => {
    expect(estimateSize(info, options({ quality: "720p" }))).toBe(1_200_000);
  });

  it("reports only the audio stream for audio-only jobs", () => {
    expect(estimateSize(info, options({ audio_only: true }))).toBe(200_000);
    expect(estimateSize(info, options({ quality: "audio" }))).toBe(200_000);
  });

  it("honours an explicit format id", () => {
    expect(estimateSize(info, options({ format_id: "2160" }))).toBe(4_200_000);
  });

  it("returns null when nothing reports a size", () => {
    const sizeless: VideoInfo = {
      ...info,
      formats: [format({ format_id: "x", height: 720 })],
    };
    expect(estimateSize(sizeless, options())).toBeNull();
  });

  it("returns null when there are no formats at all", () => {
    expect(estimateSize({ ...info, formats: [] }, options())).toBeNull();
  });
});

describe("estimateTotalSize", () => {
  it("multiplies across a playlist only when the playlist option is on", () => {
    const playlist: VideoInfo = { ...info, playlist_count: 4 };
    expect(estimateTotalSize(playlist, options({ quality: "1080p" }))).toBe(2_200_000);
    expect(estimateTotalSize(playlist, options({ quality: "1080p", playlist: true }))).toBe(
      8_800_000,
    );
  });
});

describe("bestAudioFormat", () => {
  it("picks the highest bitrate audio stream", () => {
    expect(bestAudioFormat(info)?.format_id).toBe("audio");
    expect(bestAudioFormat({ ...info, formats: [] })).toBeNull();
  });
});
