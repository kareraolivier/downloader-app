import { describe, expect, it } from "vitest";

import {
  basename,
  clampPercent,
  EM_DASH,
  formatBitrate,
  formatBytes,
  formatCount,
  formatDuration,
  formatEta,
  formatPercent,
  formatRelativeDate,
  formatSpeed,
  formatSpeedLimit,
  formatUploadDate,
  truncate,
} from "./format";

describe("formatBytes", () => {
  it("scales through binary steps", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(1024)).toBe("1.0 KB");
    expect(formatBytes(1536)).toBe("1.5 KB");
    expect(formatBytes(1024 * 1024 * 3)).toBe("3.0 MB");
    expect(formatBytes(1024 ** 4)).toBe("1.0 TB");
  });

  it("respects the requested precision", () => {
    expect(formatBytes(1024 * 1024 * 1.25, 2)).toBe("1.25 MB");
  });

  it("returns an em dash for missing or nonsensical input", () => {
    expect(formatBytes(null)).toBe(EM_DASH);
    expect(formatBytes(undefined)).toBe(EM_DASH);
    expect(formatBytes(-1)).toBe(EM_DASH);
    expect(formatBytes(Number.NaN)).toBe(EM_DASH);
  });
});

describe("formatSpeed", () => {
  it("matches the backend's speed_text formatting", () => {
    expect(formatSpeed(1536)).toBe("1.5 KiB/s");
    expect(formatSpeed(1024 * 1024 * 12.34)).toBe("12.3 MiB/s");
  });

  it("treats zero and negative rates as unknown", () => {
    expect(formatSpeed(0)).toBe(EM_DASH);
    expect(formatSpeed(-5)).toBe(EM_DASH);
    expect(formatSpeed(null)).toBe(EM_DASH);
  });
});

describe("formatDuration", () => {
  it("uses m:ss below an hour and h:mm:ss above", () => {
    expect(formatDuration(0)).toBe("0:00");
    expect(formatDuration(65)).toBe("1:05");
    expect(formatDuration(125)).toBe("2:05");
    expect(formatDuration(3725)).toBe("1:02:05");
  });

  it("rounds fractional seconds", () => {
    expect(formatDuration(59.6)).toBe("1:00");
  });

  it("guards against bad input", () => {
    expect(formatDuration(null)).toBe(EM_DASH);
    expect(formatDuration(-3)).toBe(EM_DASH);
  });
});

describe("formatEta", () => {
  it("delegates to duration formatting", () => {
    expect(formatEta(90)).toBe("1:30");
    expect(formatEta(null)).toBe(EM_DASH);
  });
});

describe("percentages", () => {
  it("clamps into 0..100", () => {
    expect(clampPercent(-10)).toBe(0);
    expect(clampPercent(42.5)).toBe(42.5);
    expect(clampPercent(180)).toBe(100);
    expect(clampPercent(null)).toBe(0);
  });

  it("formats with one decimal by default", () => {
    expect(formatPercent(42)).toBe("42.0%");
    expect(formatPercent(42.68)).toBe("42.7%");
    expect(formatPercent(42.68, 0)).toBe("43%");
    expect(formatPercent(120)).toBe("100.0%");
    expect(formatPercent(null)).toBe(EM_DASH);
  });
});

describe("formatUploadDate", () => {
  it("parses the YYYYMMDD form yt-dlp reports", () => {
    expect(formatUploadDate("20240115")).toContain("2024");
    expect(formatUploadDate("20240115")).not.toBe("20240115");
  });

  it("passes through anything that is not eight digits", () => {
    expect(formatUploadDate("2024-01-15")).toBe("2024-01-15");
    expect(formatUploadDate(null)).toBe(EM_DASH);
  });
});

describe("formatRelativeDate", () => {
  const now = new Date("2025-03-10T12:00:00Z");

  it("describes recent timestamps", () => {
    expect(formatRelativeDate("2025-03-10T11:59:50Z", now)).toBe("just now");
    expect(formatRelativeDate("2025-03-10T11:55:00Z", now)).toMatch(/5 minutes ago/);
    expect(formatRelativeDate("2025-03-08T12:00:00Z", now)).toMatch(/2 days ago/);
  });

  it("handles the future and invalid values", () => {
    expect(formatRelativeDate("2025-03-11T12:00:00Z", now)).toMatch(/tomorrow|in 1 day/);
    expect(formatRelativeDate("not a date", now)).toBe(EM_DASH);
    expect(formatRelativeDate(null, now)).toBe(EM_DASH);
  });
});

describe("misc formatters", () => {
  it("compacts large counts", () => {
    expect(formatCount(1_200_000)).toBe("1.2M");
    expect(formatCount(0)).toBe("0");
    expect(formatCount(null)).toBe(EM_DASH);
  });

  it("labels bitrates and speed caps", () => {
    expect(formatBitrate(128.4)).toBe("128 kbps");
    expect(formatBitrate(0)).toBe(EM_DASH);
    expect(formatSpeedLimit(null)).toBe("Unlimited");
    expect(formatSpeedLimit(1024)).toBe("1.0 MiB/s");
  });

  it("truncates with an ellipsis", () => {
    expect(truncate("short", 10)).toBe("short");
    expect(truncate("a very long title indeed", 10)).toBe("a very lo…");
  });

  it("extracts a basename from either separator style", () => {
    expect(basename("/Users/me/Movies/clip.mp4")).toBe("clip.mp4");
    expect(basename("C:\\Users\\me\\clip.mkv")).toBe("clip.mkv");
    expect(basename(null)).toBe(EM_DASH);
  });
});
