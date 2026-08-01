import { useQuery } from "@tanstack/react-query";

import { checkDependencies } from "@/commands/system";
import { TauriUnavailableError } from "@/services/tauri";
import type { DependencyStatus } from "@/types";

export const DEPENDENCY_QUERY_KEY = ["dependencies"] as const;

const UNKNOWN_STATUS: DependencyStatus = {
  ytdlp: null,
  ytdlp_version: null,
  ffmpeg: null,
  ffmpeg_version: null,
  ready: false,
  can_merge: false,
};

/**
 * yt-dlp and ffmpeg discovery. Cached for the session because probing spawns two
 * processes; the settings page can refetch on demand.
 */
export function useDependencyStatus() {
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
