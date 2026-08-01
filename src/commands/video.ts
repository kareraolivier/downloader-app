import { safeInvoke } from "@/services/tauri";
import type { VideoInfo } from "@/types";

/** Runs `yt-dlp -J` on the backend and returns normalized metadata. */
export function analyzeUrl(url: string): Promise<VideoInfo> {
  return safeInvoke<VideoInfo>("analyze_url", { url });
}

/** Backend-side URL check; the frontend also validates locally to avoid a round trip. */
export function validateUrl(url: string): Promise<boolean> {
  return safeInvoke<boolean>("validate_url", { url });
}
