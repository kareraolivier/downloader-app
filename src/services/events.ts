import { listen } from "@tauri-apps/api/event";
import type { UnlistenFn } from "@tauri-apps/api/event";

import type { CompletedPayload, DownloadProgress, ErrorPayload } from "@/types";

import { isDesktopRuntime } from "./tauri";

/** Event names come from `src-tauri/src/state/download_manager.rs`. */
export const DOWNLOAD_EVENTS = {
  progress: "download-progress",
  completed: "download-completed",
  error: "download-error",
  queueChanged: "downloads-changed",
} as const;

export interface DownloadEventHandlers {
  onProgress?: (progress: DownloadProgress) => void;
  onCompleted?: (payload: CompletedPayload) => void;
  onError?: (payload: ErrorPayload) => void;
  /** Fired with no payload whenever a job enters or leaves the queue. */
  onQueueChanged?: () => void;
}

/**
 * Subscribes to the whole download event surface and returns a single unsubscribe
 * function. Listener registration is async, so the returned function also covers
 * the case where the caller unmounts before registration finished.
 */
export async function subscribeToDownloadEvents(
  handlers: DownloadEventHandlers,
): Promise<UnlistenFn> {
  if (!isDesktopRuntime()) {
    return () => {};
  }

  const unlisteners = await Promise.all([
    listen<DownloadProgress>(DOWNLOAD_EVENTS.progress, (event) => {
      handlers.onProgress?.(event.payload);
    }),
    listen<CompletedPayload>(DOWNLOAD_EVENTS.completed, (event) => {
      handlers.onCompleted?.(event.payload);
    }),
    listen<ErrorPayload>(DOWNLOAD_EVENTS.error, (event) => {
      handlers.onError?.(event.payload);
    }),
    listen<null>(DOWNLOAD_EVENTS.queueChanged, () => {
      handlers.onQueueChanged?.();
    }),
  ]);

  return () => {
    for (const unlisten of unlisteners) {
      unlisten();
    }
  };
}
