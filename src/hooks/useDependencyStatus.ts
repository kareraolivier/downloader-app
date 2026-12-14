import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { listen } from "@tauri-apps/api/event";

import { checkDependencies } from "@/commands/system";
import { isDesktopRuntime, TauriUnavailableError } from "@/services/tauri";
import type { DependencyStatus } from "@/types";

export const DEPENDENCY_QUERY_KEY = ["dependencies"] as const;

/** Emitted by the backend after it installs or updates its own yt-dlp. */
const DEPENDENCIES_CHANGED_EVENT = "dependencies-changed";

const UNKNOWN_STATUS: DependencyStatus = {
  ytdlp: null,
  ytdlp_version: null,
  ffmpeg: null,
  ffmpeg_version: null,
  ready: false,
  can_merge: false,
  ytdlp_managed: false,
  js_runtime: null,
  js_runtime_path: null,
};

/**
 * yt-dlp and ffmpeg discovery. Cached for the session because probing spawns two
 * processes; the settings page can refetch on demand.
 */
export function useDependencyStatus() {
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!isDesktopRuntime()) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void listen(DEPENDENCIES_CHANGED_EVENT, () => {
      void queryClient.invalidateQueries({ queryKey: DEPENDENCY_QUERY_KEY });
    }).then((fn) => {
      if (disposed) fn();
      else unlisten = fn;
    });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [queryClient]);

  return useQuery<DependencyStatus>({
    queryKey: DEPENDENCY_QUERY_KEY,
    queryFn: async () => {
      try {
        return await checkDependencies();
      } catch (error) {
        if (error instanceof TauriUnavailableError) return UNKNOWN_STATUS;
        throw error;
      }
    },
    staleTime: 60_000,
    retry: false,
  });
}
