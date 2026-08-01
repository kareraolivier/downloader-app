import { safeInvoke } from "@/services/tauri";
import type { AppSettings } from "@/types";

export function getSettings(): Promise<AppSettings> {
  return safeInvoke<AppSettings>("get_settings");
}

/**
 * Persists a full settings object and resolves with the normalized result, which
 * may differ from the input: values are clamped and `download_dir` comes back
 * canonicalized after the backend creates the folder.
 */
export function updateSettings(settings: AppSettings): Promise<AppSettings> {
  return safeInvoke<AppSettings>("update_settings", { settings });
}

export function resetSettings(): Promise<AppSettings> {
  return safeInvoke<AppSettings>("reset_settings");
}
