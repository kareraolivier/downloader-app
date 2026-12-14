import { describe, expect, it } from "vitest";

import type { PlaylistEntry } from "@/types";

import { playlistItems } from "./useDownloadLauncher";

const entry = (id: string, title: string): PlaylistEntry => ({
  id,
  url: `https://www.youtube.com/watch?v=${id}`,
  title,
  duration: 60,
  thumbnail: null,
  uploader: "Someone",
});

describe("playlistItems", () => {
  it("queues one single-video download per entry, in the playlist's folder", () => {
    const items = playlistItems(
      { title: "Road trip", entries: [entry("a", "First"), entry("b", "Second")] },
      { quality: "720p", playlist: true },
    );

    expect(items).toHaveLength(2);
    expect(items.map((item) => item.url)).toEqual([
      "https://www.youtube.com/watch?v=a",
      "https://www.youtube.com/watch?v=b",
    ]);
    for (const item of items) {
      expect(item.options?.playlist).toBe(false);
      expect(item.options?.quality).toBe("720p");
      expect(item.options?.output_subdir).toBe("Road trip");
    }
    expect(items[1]?.metadata?.title).toBe("Second");
  });

  it("keeps the configured folder when the playlist has no title", () => {
    const items = playlistItems(
      { title: "  ", entries: [entry("a", "A")] },
      { output_subdir: null },
    );
    expect(items[0]?.options?.output_subdir).toBeNull();
  });
});
