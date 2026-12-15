import { create } from "zustand";

import {
  cancelDownload,
  listDownloads,
  pauseDownload,
  removeDownload,
  resumeDownload,
  retryDownload,
  startDownload,
  startDownloads,
} from "@/commands/downloads";
import { TauriUnavailableError, toErrorMessage } from "@/services/tauri";
import type {
  DownloadOptionsInput,
  DownloadProgress,
  DownloadStatus,
  StartDownloadItem,
  StartDownloadResult,
  VideoMetadataInput,
} from "@/types";
import { isActiveStatus, isTerminalStatus } from "@/types";

interface DownloadState {
  /** Keyed by job id; the source of truth for both the list and the badge. */
  items: Record<string, DownloadProgress>;
  loading: boolean;
  error: string | null;
  /** Re-reads the whole queue from the backend. */
  refresh: () => Promise<void>;
  /** Applies a `download-progress` payload. */
  upsert: (progress: DownloadProgress) => void;
  start: (
    url: string,
    options?: DownloadOptionsInput,
    metadata?: VideoMetadataInput,
  ) => Promise<string>;
  /** Queues many downloads in one backend call (a batch of links). */
  startMany: (items: StartDownloadItem[]) => Promise<StartDownloadResult[]>;
  pause: (id: string) => Promise<void>;
  resume: (id: string) => Promise<void>;
  cancel: (id: string) => Promise<void>;
  retry: (id: string) => Promise<void>;
  remove: (id: string) => Promise<void>;
  /** Removes every finished, failed and cancelled job from the active list. */
  clearFinished: () => Promise<void>;
  /** Pauses every queued and running job; resolves with how many failed. */
  pauseAll: () => Promise<number>;
  /** Cancels every unfinished job, deleting partial files; resolves with how many failed. */
  cancelAll: () => Promise<number>;
}

/**
 * Applies `action` to waiting jobs before running ones: stopping a running job
 * frees a slot, and the backend would otherwise start a queued job in it only
 * for that job to be stopped a moment later.
 */
async function stopInOrder(
  items: DownloadProgress[],
  action: (id: string) => Promise<void>,
): Promise<number> {
  const waiting = items.filter((item) => item.status !== "downloading");
  const running = items.filter((item) => item.status === "downloading");
  let failed = 0;
  for (const group of [waiting, running]) {
    const results = await Promise.allSettled(group.map((item) => action(item.id)));
    failed += results.filter((result) => result.status === "rejected").length;
  }
  return failed;
}

export const useDownloadStore = create<DownloadState>()((set, get) => ({
  items: {},
  loading: false,
  error: null,

  refresh: async () => {
    set({ loading: true });
    try {
      const list = await listDownloads();
      const items: Record<string, DownloadProgress> = {};
      for (const item of list) {
        items[item.id] = item;
      }
      set({ items, loading: false, error: null });
    } catch (error) {
      if (error instanceof TauriUnavailableError) {
        set({ loading: false });
        return;
      }
      set({ loading: false, error: toErrorMessage(error) });
    }
  },

  upsert: (progress) => {
    set((state) => ({ items: { ...state.items, [progress.id]: progress } }));
  },

  start: async (url, options, metadata) => {
    const id = await startDownload(url, options, metadata);
    // The backend emits a progress event immediately, but refreshing keeps the
    // list correct even if that event is missed during a reload.
    void get().refresh();
    return id;
  },

  startMany: async (items) => {
    const results = await startDownloads(items);
    void get().refresh();
    return results;
  },

  pause: async (id) => {
    await pauseDownload(id);
  },
  resume: async (id) => {
    await resumeDownload(id);
  },
  cancel: async (id) => {
    await cancelDownload(id);
  },
  retry: async (id) => {
    await retryDownload(id);
  },

  remove: async (id) => {
    await removeDownload(id);
    set((state) => {
      const { [id]: _removed, ...rest } = state.items;
      return { items: rest };
    });
  },

  clearFinished: async () => {
    const finished = Object.values(get().items).filter((item) => isTerminalStatus(item.status));
    await Promise.allSettled(finished.map((item) => removeDownload(item.id)));
    set((state) => {
      const items = { ...state.items };
      for (const item of finished) {
        delete items[item.id];
      }
      return { items };
    });
  },

  pauseAll: () =>
    stopInOrder(
      Object.values(get().items).filter((item) => isActiveStatus(item.status)),
      pauseDownload,
    ),

  cancelAll: () =>
    stopInOrder(
      Object.values(get().items).filter((item) => !isTerminalStatus(item.status)),
      cancelDownload,
    ),
}));

/** Oldest first, matching the backend's own ordering for `list_downloads`. */
export function sortDownloads(items: Record<string, DownloadProgress>): DownloadProgress[] {
  return Object.values(items).sort(
    (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime(),
  );
}

export function countByStatus(
  items: Record<string, DownloadProgress>,
): Record<DownloadStatus, number> {
  const counts: Record<DownloadStatus, number> = {
    queued: 0,
    downloading: 0,
    paused: 0,
    completed: 0,
    failed: 0,
    cancelled: 0,
  };
  for (const item of Object.values(items)) {
    counts[item.status] += 1;
  }
  return counts;
}

export const selectDownloadItems = (state: DownloadState): Record<string, DownloadProgress> =>
  state.items;

/** Number shown on the sidebar badge: everything still in flight. */
export const selectActiveCount = (state: DownloadState): number =>
  Object.values(state.items).filter(
    (item) => isActiveStatus(item.status) || item.status === "paused",
  ).length;
