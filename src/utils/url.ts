/**
 * URL helpers used for clipboard detection, batch parsing and input validation.
 *
 * The backend is the source of truth (`services::security::validate_url` accepts
 * any `http`/`https` URL); these helpers exist so the UI can reject nonsense
 * without a round trip and so clipboard polling stays quiet.
 */

const URL_PATTERN = /\bhttps?:\/\/[^\s<>"'`)\]]+/gi;

/** Hosts that get a friendly label and are trusted for clipboard auto-prompts. */
export const KNOWN_HOSTS: Record<string, string> = {
  "youtube.com": "YouTube",
  "youtu.be": "YouTube",
  "vimeo.com": "Vimeo",
  "dailymotion.com": "Dailymotion",
  "twitch.tv": "Twitch",
  "tiktok.com": "TikTok",
  "instagram.com": "Instagram",
  "facebook.com": "Facebook",
  "x.com": "X",
  "twitter.com": "X",
  "reddit.com": "Reddit",
  "soundcloud.com": "SoundCloud",
  "bilibili.com": "Bilibili",
  "bandcamp.com": "Bandcamp",
  "archive.org": "Internet Archive",
};

export function parseUrl(raw: string): URL | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    return new URL(trimmed);
  } catch {
    return null;
  }
}

/** True for an `http`/`https` URL with a host, matching the backend's rule. */
export function isValidUrl(raw: string): boolean {
  const url = parseUrl(raw);
  if (!url) return false;
  return (url.protocol === "http:" || url.protocol === "https:") && url.hostname.length > 0;
}

/** Trims whitespace and drops a trailing slash so duplicates compare equal. */
export function normalizeUrl(raw: string): string {
  const url = parseUrl(raw);
  if (!url) return raw.trim();
  url.hash = "";
  const normalized = url.toString();
  return normalized.endsWith("/") && url.pathname === "/" ? normalized.slice(0, -1) : normalized;
}

/** Hostname without a `www.`/`m.` prefix, or `null` when unparseable. */
export function hostnameOf(raw: string): string | null {
  const url = parseUrl(raw);
  if (!url) return null;
  return url.hostname.replace(/^(www|m|mobile)\./i, "").toLowerCase();
}

/** `YouTube` for known sites, otherwise the bare hostname. */
export function siteLabel(raw: string): string {
  const host = hostnameOf(raw);
  if (!host) return "Unknown site";
  const known = Object.entries(KNOWN_HOSTS).find(
    ([domain]) => host === domain || host.endsWith(`.${domain}`),
  );
  return known?.[1] ?? host;
}

export function isKnownHost(raw: string): boolean {
  const host = hostnameOf(raw);
  if (!host) return false;
  return Object.keys(KNOWN_HOSTS).some((domain) => host === domain || host.endsWith(`.${domain}`));
}

/**
 * Pulls every distinct URL out of free text, used by the batch textarea and by
 * clipboard detection when the user copied a link inside a sentence.
 */
export function extractUrls(text: string): string[] {
  const matches = text.match(URL_PATTERN) ?? [];
  const seen = new Set<string>();
  const urls: string[] = [];
  for (const match of matches) {
    // Trailing punctuation is far more often prose than part of the URL.
    const cleaned = match.replace(/[.,;:!?]+$/, "");
    if (!isValidUrl(cleaned)) continue;
    const key = normalizeUrl(cleaned);
    if (seen.has(key)) continue;
    seen.add(key);
    urls.push(cleaned);
  }
  return urls;
}

/** Splits the batch textarea into one URL per line, ignoring blanks and comments. */
export function parseBatchInput(text: string): { urls: string[]; invalid: string[] } {
  const urls: string[] = [];
  const invalid: string[] = [];
  const seen = new Set<string>();

  for (const line of text.split(/\r?\n/)) {
    const candidate = line.trim();
    if (!candidate || candidate.startsWith("#")) continue;
    if (!isValidUrl(candidate)) {
      invalid.push(candidate);
      continue;
    }
    const key = normalizeUrl(candidate);
    if (seen.has(key)) continue;
    seen.add(key);
    urls.push(candidate);
  }

  return { urls, invalid };
}

/** YouTube channel pages and their tabs, e.g. `/@name`, `/channel/UC…/videos`. */
const YOUTUBE_CHANNEL_PATH =
  /^\/(@[^/]+|channel\/[^/]+|c\/[^/]+|user\/[^/]+)(\/(videos|shorts|streams|playlists|featured))?\/?$/i;

/**
 * True for a YouTube link to a whole playlist or channel rather than to one
 * video. Playlists are not downloaded as a whole, so such a link has no single
 * video to fetch. A video opened inside a playlist (`watch?v=…&list=…`) is a
 * single video and does not count.
 */
export function isYouTubeListLink(raw: string): boolean {
  const url = parseUrl(raw);
  if (!url) return false;
  const host = url.hostname.toLowerCase().replace(/^(www|m|music)\./, "");
  if (host !== "youtube.com") return false;
  if (url.pathname.toLowerCase() === "/playlist") return true;
  return YOUTUBE_CHANNEL_PATH.test(url.pathname);
}
