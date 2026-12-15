import { describe, expect, it } from "vitest";

import { downloadItems, LIST_LINK_ERROR } from "./useDownloadLauncher";

describe("downloadItems", () => {
  it("queues one download per link and gives the metadata to the first only", () => {
    const { items, rejected } = downloadItems(
      ["https://www.youtube.com/watch?v=a&list=PL1", "https://vimeo.com/2"],
      { quality: "720p" },
      { title: "A" },
    );
    expect(rejected).toEqual([]);
    expect(items).toEqual([
      {
        url: "https://www.youtube.com/watch?v=a&list=PL1",
        options: { quality: "720p" },
        metadata: { title: "A" },
      },
      { url: "https://vimeo.com/2", options: { quality: "720p" }, metadata: undefined },
    ]);
  });

  it("refuses whole playlists and channels instead of downloading every video", () => {
    const { items, rejected } = downloadItems(
      ["https://www.youtube.com/playlist?list=PL1", "https://www.youtube.com/@creator/videos"],
      undefined,
      undefined,
    );
    expect(items).toEqual([]);
    expect(rejected).toEqual([
      `https://www.youtube.com/playlist?list=PL1: ${LIST_LINK_ERROR}`,
      `https://www.youtube.com/@creator/videos: ${LIST_LINK_ERROR}`,
    ]);
  });
});
