import { useCallback, useState } from "react";
import { toast } from "sonner";

import { expandPlaylist } from "@/commands/video";
import { getDiskSpace } from "@/commands/system";
import { notify } from "@/services/notifications";
import { TauriUnavailableError, toErrorMessage } from "@/services/tauri";
import { useDownloadStore } from "@/stores/useDownloadStore";
import { useSettingsStore } from "@/stores/useSettingsStore";
import type {
  DiskSpace,
  DownloadOptionsInput,
  PlaylistEntry,
  StartDownloadItem,
  VideoMetadataInput,
} from "@/types";
import { LOW_DISK_SPACE_BYTES, UNKNOWN_SIZE_ESTIMATE_BYTES } from "@/utils/constants";
import { formatBytes } from "@/utils/format";
import { looksLikePlaylist } from "@/utils/url";

export interface LaunchRequest {
  urls: string[];
  options?: DownloadOptionsInput;
  /** Only meaningful for a single URL; batch items get their metadata from yt-dlp. */
  metadata?: VideoMetadataInput;
  /**
   * Already-listed playlist for a single analyzed URL. Each entry becomes its own
   * download, so the concurrency limit applies across the whole list.
   */
  playlist?: { title: string | null; entries: PlaylistEntry[] };
  /** Best-effort total size, used for the disk space check. */
  estimatedBytes?: number | null;
}

export interface DiskWarning {
  request: LaunchRequest;
  disk: DiskSpace;
  requiredBytes: number;
  /** True when the volume cannot hold the download at all. */
  insufficient: boolean;
}

/** Turns a listed playlist into one download per video, in its own folder. */
export function playlistItems(
  playlist: { title: string | null; entries: PlaylistEntry[] },
  options: DownloadOptionsInput | undefined,
): StartDownloadItem[] {
  const subdir = playlist.title?.trim() || null;
  return playlist.entries.map((entry) => ({
    url: entry.url,
    // Each item is a single video; `playlist` would make yt-dlp re-expand it.
    options: { ...options, playlist: false, output_subdir: subdir ?? options?.output_subdir },
    metadata: {
      title: entry.title,
      thumbnail: entry.thumbnail,
      uploader: entry.uploader,
      duration: entry.duration,
    },
  }));
}

/**
 * Queues one or many URLs, with a disk space pre-flight check.
 *
 * Playlist links are listed first and queued video by video. The backend
 * performs the authoritative disk check and refuses impossible downloads; doing
 * it here too lets the user see the numbers and decide before jobs are created.
 */
export function useDownloadLauncher() {
  const startMany = useDownloadStore((state) => state.startMany);
  const [warning, setWarning] = useState<DiskWarning | null>(null);
  const [busy, setBusy] = useState(false);

  const queue = useCallback(
    async (request: LaunchRequest) => {
      const { urls, options, metadata, playlist } = request;
      if (urls.length === 0) return;

      setBusy(true);
      const failures: string[] = [];
      const items: StartDownloadItem[] = [];

      if (playlist && playlist.entries.length > 0) {
        items.push(...playlistItems(playlist, options));
      } else {
        for (const [index, url] of urls.entries()) {
          // A list link in a batch means "the whole list", same as when analyzed.
          if (looksLikePlaylist(url)) {
            try {
              const expansion = await expandPlaylist(url);
              if (expansion.entries.length > 0) {
                items.push(...playlistItems(expansion, options));
              } else {
                // Nested lists (a channel's tabs): let one yt-dlp run walk them.
                items.push({ url, options: { ...options, playlist: true } });
              }
              continue;
            } catch (error) {
              failures.push(`${url}: ${toErrorMessage(error)}`);
              continue;
            }
          }
          // Only the first URL of a batch can claim the analyzed metadata.
          items.push({ url, options, metadata: index === 0 ? metadata : undefined });
        }
      }

      let queued = 0;
      if (items.length > 0) {
        try {
          const results = await startMany(items);
          for (const result of results) {
            if (result.id) queued += 1;
            else failures.push(`${result.url}: ${result.error ?? "unknown error"}`);
          }
        } catch (error) {
          failures.push(toErrorMessage(error));
        }
      }

      setBusy(false);

      if (queued > 0) {
        const label = queued === 1 ? "Download queued" : `${queued} downloads queued`;
        toast.success(label, {
          description: failures.length > 0 ? `${failures.length} could not be queued.` : undefined,
        });
        void notify({
          title: label,
          body: playlist?.title ?? urls[0],
          enabled: useSettingsStore.getState().settings.notifications_enabled,
        });
      }

      for (const failure of failures.slice(0, 3)) {
        toast.error("Could not queue download", { description: failure });
      }
    },
    [startMany],
  );

  const launch = useCallback(
    async (request: LaunchRequest) => {
      if (request.urls.length === 0) {
        toast.error("Nothing to download", { description: "Add at least one link first." });
        return;
      }

      // An estimate already covers the whole request (including playlist items);
      // without one, guess per URL the way the backend does.
      const requiredBytes = Math.max(
        request.estimatedBytes ?? UNKNOWN_SIZE_ESTIMATE_BYTES * request.urls.length,
        0,
      );
      const outputDir =
        request.options?.output_dir ?? useSettingsStore.getState().settings.download_dir;

      try {
        const disk = await getDiskSpace(outputDir || undefined);
        const insufficient = disk.available < requiredBytes;
        if (insufficient || disk.available < LOW_DISK_SPACE_BYTES) {
          setWarning({ request, disk, requiredBytes, insufficient });
          return;
        }
      } catch (error) {
        // A probe failure must not block the download; the backend checks again.
        if (!(error instanceof TauriUnavailableError)) {
          console.warn("Disk space check failed:", toErrorMessage(error));
        }
      }

      await queue(request);
    },
    [queue],
  );

  const confirmWarning = useCallback(async () => {
    const pending = warning;
    setWarning(null);
    if (pending) await queue(pending.request);
  }, [warning, queue]);

  const dismissWarning = useCallback(() => setWarning(null), []);

  return { launch, busy, warning, confirmWarning, dismissWarning };
}

/** Human sentence for the disk warning dialog. */
export function describeDiskWarning(warning: DiskWarning): string {
  const available = formatBytes(warning.disk.available);
  const required = formatBytes(warning.requiredBytes);
  if (warning.insufficient) {
    return `This download needs about ${required} but only ${available} is free on that volume.`;
  }
  return `Only ${available} is free on that volume and this download needs about ${required}.`;
}
