import { useEffect } from "react";
import { toast } from "sonner";

import { openFile } from "@/commands/system";
import { subscribeToDownloadEvents } from "@/services/events";
import { useDownloadStore } from "@/stores/useDownloadStore";
import { basename } from "@/utils/format";

/**
 * Wires backend download events into the store and the toast surface.
 *
 * Mounted exactly once, at the app root: the store is global, so a second
 * subscription would duplicate every toast.
 */
export function useDownloadEvents(): void {
  useEffect(() => {
    const upsert = useDownloadStore.getState().upsert;
    const refresh = useDownloadStore.getState().refresh;

    void refresh();

    let disposed = false;
    let unlisten: (() => void) | null = null;

    void subscribeToDownloadEvents({
      onProgress: (progress) => upsert(progress),
      onCompleted: (payload) => {
        upsert(payload.progress);
        const path = payload.output_path;
        toast.success("Download complete", {
          description: path ? basename(path) : payload.title,
          action: path
            ? {
                label: "Open",
                onClick: () => {
                  void openFile(path).catch((error: unknown) => {
                    toast.error("Could not open the file", {
                      description: error instanceof Error ? error.message : String(error),
                    });
                  });
                },
              }
            : undefined,
        });
      },
      onError: (payload) => {
        upsert(payload.progress);
        if (payload.will_retry) {
          toast.warning(`Retrying “${payload.title}”`, { description: payload.error });
        } else {
          toast.error(`Download failed: ${payload.title}`, { description: payload.error });
        }
      },
      onQueueChanged: () => {
        void refresh();
      },
    }).then((dispose) => {
      if (disposed) {
        dispose();
        return;
      }
      unlisten = dispose;
    });

    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);
}
