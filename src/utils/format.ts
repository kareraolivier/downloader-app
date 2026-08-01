const BYTE_UNITS = ["B", "KB", "MB", "GB", "TB", "PB"] as const;
const SPEED_UNITS = ["B/s", "KiB/s", "MiB/s", "GiB/s", "TiB/s"] as const;

export const EM_DASH = "—";

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function scale(value: number, units: readonly string[]): { value: number; unit: string } {
  let scaled = value;
  let index = 0;
  while (scaled >= 1024 && index < units.length - 1) {
    scaled /= 1024;
    index += 1;
  }
  return { value: scaled, unit: units[index] ?? units[units.length - 1] ?? "" };
}

/**
 * Human readable file size using binary steps with decimal labels, matching what
 * yt-dlp and most download managers show (e.g. `1.5 MB`).
 */
export function formatBytes(bytes: number | null | undefined, fractionDigits = 1): string {
  if (!isFiniteNumber(bytes) || bytes < 0) return EM_DASH;
  if (bytes === 0) return "0 B";
  const { value, unit } = scale(bytes, BYTE_UNITS);
  const digits = unit === "B" ? 0 : fractionDigits;
  return `${value.toFixed(digits)} ${unit}`;
}

/** Bytes per second as `12.3 MiB/s`, mirroring the backend's `speed_text`. */
export function formatSpeed(bytesPerSecond: number | null | undefined): string {
  if (!isFiniteNumber(bytesPerSecond) || bytesPerSecond <= 0) return EM_DASH;
  const { value, unit } = scale(bytesPerSecond, SPEED_UNITS);
  return `${value.toFixed(1)} ${unit}`;
}

/** Seconds as `m:ss` or `h:mm:ss`. */
export function formatDuration(totalSeconds: number | null | undefined): string {
  if (!isFiniteNumber(totalSeconds) || totalSeconds < 0) return EM_DASH;
  const total = Math.round(totalSeconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const paddedSeconds = String(seconds).padStart(2, "0");
  if (hours > 0) return `${hours}:${String(minutes).padStart(2, "0")}:${paddedSeconds}`;
  return `${minutes}:${paddedSeconds}`;
}

/** Remaining seconds, phrased as a countdown. */
export function formatEta(seconds: number | null | undefined): string {
  if (!isFiniteNumber(seconds) || seconds < 0) return EM_DASH;
  return formatDuration(seconds);
}

/** Clamps a raw percentage into `[0, 100]` for progress bars. */
export function clampPercent(value: number | null | undefined): number {
  if (!isFiniteNumber(value)) return 0;
  return Math.min(100, Math.max(0, value));
}

export function formatPercent(value: number | null | undefined, fractionDigits = 1): string {
  if (!isFiniteNumber(value)) return EM_DASH;
  return `${clampPercent(value).toFixed(fractionDigits)}%`;
}

function toDate(value: string | number | Date | null | undefined): Date | null {
  if (value === null || value === undefined || value === "") return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Absolute local date and time, e.g. `12 Mar 2025, 14:05`. */
export function formatDate(value: string | number | Date | null | undefined): string {
  const date = toDate(value);
  if (!date) return EM_DASH;
  return new Intl.DateTimeFormat(undefined, {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export function formatDateOnly(value: string | number | Date | null | undefined): string {
  const date = toDate(value);
  if (!date) return EM_DASH;
  return new Intl.DateTimeFormat(undefined, {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(date);
}

const RELATIVE_STEPS: Array<[Intl.RelativeTimeFormatUnit, number]> = [
  ["year", 365 * 24 * 60 * 60],
  ["month", 30 * 24 * 60 * 60],
  ["week", 7 * 24 * 60 * 60],
  ["day", 24 * 60 * 60],
  ["hour", 60 * 60],
  ["minute", 60],
  ["second", 1],
];

/** `3 minutes ago` / `in 2 days`, falling back to an em dash for bad input. */
export function formatRelativeDate(
  value: string | number | Date | null | undefined,
  now: Date = new Date(),
): string {
  const date = toDate(value);
  if (!date) return EM_DASH;

  const deltaSeconds = (date.getTime() - now.getTime()) / 1000;
  const absolute = Math.abs(deltaSeconds);
  if (absolute < 30) return "just now";

  const formatter = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
  for (const [unit, secondsInUnit] of RELATIVE_STEPS) {
    if (absolute >= secondsInUnit || unit === "second") {
      return formatter.format(Math.round(deltaSeconds / secondsInUnit), unit);
    }
  }
  return formatDate(date);
}

/** yt-dlp reports upload dates as a bare `YYYYMMDD` string. */
export function formatUploadDate(raw: string | null | undefined): string {
  if (!raw) return EM_DASH;
  const match = /^(\d{4})(\d{2})(\d{2})$/.exec(raw.trim());
  if (!match) return raw;
  const [, year, month, day] = match;
  return formatDateOnly(`${year}-${month}-${day}T00:00:00`);
}

/** Compact view/like counts, e.g. `1.2M`. */
export function formatCount(value: number | null | undefined): string {
  if (!isFiniteNumber(value) || value < 0) return EM_DASH;
  return new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 }).format(
    value,
  );
}

/** `128` -> `128 kbps`, used for audio-only format rows. */
export function formatBitrate(kbps: number | null | undefined): string {
  if (!isFiniteNumber(kbps) || kbps <= 0) return EM_DASH;
  return `${Math.round(kbps)} kbps`;
}

/** Global/per-download speed caps are stored in KiB/s. */
export function formatSpeedLimit(kbps: number | null | undefined): string {
  if (!isFiniteNumber(kbps) || kbps <= 0) return "Unlimited";
  return formatSpeed(kbps * 1024);
}

export function truncate(value: string, max: number): string {
  if (value.length <= max) return value;
  return `${value.slice(0, Math.max(0, max - 1)).trimEnd()}…`;
}

/** `~/Movies/clip.mp4` -> `clip.mp4`; tolerates both path separators. */
export function basename(path: string | null | undefined): string {
  if (!path) return EM_DASH;
  const parts = path.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] ?? path;
}
