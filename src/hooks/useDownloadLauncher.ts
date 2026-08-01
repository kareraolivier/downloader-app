import { useCallback, useState } from "react";
import { toast } from "sonner";

import { getDiskSpace } from "@/commands/system";
import { notify } from "@/services/notifications";
import { TauriUnavailableError, toErrorMessage } from "@/services/tauri";
import { useDownloadStore } from "@/stores/useDownloadStore";
import { useSettingsStore } from "@/stores/useSettingsStore";
import type { DiskSpace, DownloadOptionsInput, VideoMetadataInput } from "@/types";
import { LOW_DISK_SPACE_BYTES, UNKNOWN_SIZE_ESTIMATE_BYTES } from "@/utils/constants";
import { formatBytes } from "@/utils/format";

export interface LaunchRequest {
  urls: string[];
  options?: DownloadOptionsInput;
  /** Only meaningful for a single URL; batch items get their metadata from yt-dlp. */
  metadata?: VideoMetadataInput;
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

/**
 * Queues one or many URLs, with a disk space pre-flight check.
 *
 * The backend performs the authoritative check and refuses impossible downloads;
 * doing it here too lets the user see the numbers and decide before a job is
 * created and immediately fails.
 */
export function useDownloadLauncher() {
  const start = useDownloadStore((state) => state.start);
  const [warning, setWarning] = useState<DiskWarning | null>(null);
  const [busy, setBusy] = useState(false);

  const queue = useCallback(
    async (request: LaunchRequest) => {
      const { urls, options, metadata } = request;
      if (urls.length === 0) return;

      setBusy(true);
      const failures: string[] = [];
      let queued = 0;

      for (const [index, url] of urls.entries()) {
        try {
          // Only the first URL of a batch can claim the analyzed metadata.
          await start(url, options, index === 0 ? metadata : undefined);
          queued += 1;
        } catch (error) {
          failures.push(`${url}: ${toErrorMessage(error)}`);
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
          body: urls[0],
          enabled: useSettingsStore.getState().settings.notifications_enabled,
        });
      }

      for (const failure of failures.slice(0, 3)) {
        toast.error("Could not queue download", { description: failure });
      }
    },
    [start],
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
