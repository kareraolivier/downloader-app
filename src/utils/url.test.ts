import { describe, expect, it } from "vitest";

import {
  extractUrls,
  hostnameOf,
  isKnownHost,
  isValidUrl,
  isYouTubeListLink,
  normalizeUrl,
  parseBatchInput,
  siteLabel,
} from "./url";

describe("isValidUrl", () => {
  it("accepts http and https URLs, matching the backend rule", () => {
    expect(isValidUrl("https://youtube.com/watch?v=abc")).toBe(true);
    expect(isValidUrl("http://example.com/video")).toBe(true);
    expect(isValidUrl("  https://example.com/video  ")).toBe(true);
  });

  it("rejects everything else", () => {
    expect(isValidUrl("")).toBe(false);
    expect(isValidUrl("not-a-url")).toBe(false);
    expect(isValidUrl("example.com/video")).toBe(false);
    expect(isValidUrl("file:///etc/passwd")).toBe(false);
    expect(isValidUrl("javascript:alert(1)")).toBe(false);
    expect(isValidUrl("ftp://example.com/a.mp4")).toBe(false);
  });
});

describe("normalizeUrl", () => {
  it("strips the fragment so duplicates compare equal", () => {
    expect(normalizeUrl("https://example.com/watch?v=a#t=30")).toBe(
      "https://example.com/watch?v=a",
    );
  });

  it("drops a bare trailing slash on the root path only", () => {
    expect(normalizeUrl("https://example.com/")).toBe("https://example.com");
    expect(normalizeUrl("https://example.com/playlist/")).toBe("https://example.com/playlist/");
  });

  it("returns the trimmed input when parsing fails", () => {
    expect(normalizeUrl("  nonsense  ")).toBe("nonsense");
  });
});

describe("hostnameOf and siteLabel", () => {
  it("removes www and mobile prefixes", () => {
    expect(hostnameOf("https://www.youtube.com/watch?v=a")).toBe("youtube.com");
    expect(hostnameOf("https://m.youtube.com/watch?v=a")).toBe("youtube.com");
    expect(hostnameOf("nope")).toBeNull();
  });

  it("labels known hosts and subdomains", () => {
    expect(siteLabel("https://www.youtube.com/watch?v=a")).toBe("YouTube");
    expect(siteLabel("https://music.youtube.com/watch?v=a")).toBe("YouTube");
    expect(siteLabel("https://youtu.be/a")).toBe("YouTube");
    expect(siteLabel("https://videos.example.org/a")).toBe("videos.example.org");
    expect(siteLabel("garbage")).toBe("Unknown site");
  });

  it("knows which hosts are recognised", () => {
    expect(isKnownHost("https://vimeo.com/1234")).toBe(true);
    expect(isKnownHost("https://example.com/1234")).toBe(false);
  });
});

describe("extractUrls", () => {
  it("finds links inside prose and de-duplicates them", () => {
    const text =
      "watch https://example.com/a then https://example.com/b, and https://example.com/a again";
    expect(extractUrls(text)).toEqual(["https://example.com/a", "https://example.com/b"]);
  });

  it("trims trailing sentence punctuation", () => {
    expect(extractUrls("see https://example.com/clip.")).toEqual(["https://example.com/clip"]);
  });

  it("returns nothing when there is no link", () => {
    expect(extractUrls("just some words")).toEqual([]);
  });
});

describe("parseBatchInput", () => {
  it("splits lines, ignoring blanks and comments", () => {
    const { urls, invalid } = parseBatchInput(
      ["https://example.com/a", "", "# a comment", "  https://example.com/b  "].join("\n"),
    );
    expect(urls).toEqual(["https://example.com/a", "https://example.com/b"]);
    expect(invalid).toEqual([]);
  });

  it("reports lines that are not links and skips duplicates", () => {
    const { urls, invalid } = parseBatchInput(
      ["https://example.com/a", "https://example.com/a#x", "oops"].join("\n"),
    );
    expect(urls).toEqual(["https://example.com/a"]);
    expect(invalid).toEqual(["oops"]);
  });
});

describe("isYouTubeListLink", () => {
  it("detects whole playlists and channels", () => {
    expect(isYouTubeListLink("https://www.youtube.com/playlist?list=PL123")).toBe(true);
    expect(isYouTubeListLink("https://music.youtube.com/playlist?list=PL123")).toBe(true);
    expect(isYouTubeListLink("https://www.youtube.com/@creator")).toBe(true);
    expect(isYouTubeListLink("https://www.youtube.com/@creator/videos")).toBe(true);
    expect(isYouTubeListLink("https://m.youtube.com/channel/UC123/shorts")).toBe(true);
  });

  it("treats single videos as single videos, even inside a playlist", () => {
    expect(isYouTubeListLink("https://www.youtube.com/watch?v=a&list=PL123")).toBe(false);
    expect(isYouTubeListLink("https://www.youtube.com/watch?v=a")).toBe(false);
    expect(isYouTubeListLink("https://youtu.be/a?list=PL123")).toBe(false);
    expect(isYouTubeListLink("https://www.youtube.com/shorts/abc")).toBe(false);
    expect(isYouTubeListLink("https://www.tiktok.com/@creator/video/1")).toBe(false);
    expect(isYouTubeListLink("nonsense")).toBe(false);
  });
});
