import { safeInvoke } from "@/services/tauri";
import type { DependencyStatus, DiskSpace } from "@/types";

/** Opens a downloaded file with the OS default application. */
export function openFile(path: string): Promise<void> {
  return safeInvoke<void>("open_file", { path });
}

/** Reveals a file in Finder / Explorer / the desktop file manager. */
export function revealInFolder(path: string): Promise<void> {
  return safeInvoke<void>("reveal_in_folder", { path });
}

/** Free and total bytes for the volume holding `path`, or the download directory. */
export function getDiskSpace(path?: string): Promise<DiskSpace> {
  const trimmed = path?.trim();
  return safeInvoke<DiskSpace>("get_disk_space", { path: trimmed ? trimmed : null });
}

/** Locates yt-dlp and ffmpeg and reads their versions. */
export function checkDependencies(): Promise<DependencyStatus> {
  return safeInvoke<DependencyStatus>("check_dependencies");
}

/** Runs `yt-dlp -U`; resolves with whatever yt-dlp reported. */
export function updateYtdlp(): Promise<string> {
  return safeInvoke<string>("update_ytdlp");
}
