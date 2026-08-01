import {
  isPermissionGranted,
  requestPermission,
  sendNotification,
} from "@tauri-apps/plugin-notification";

import { isDesktopRuntime } from "./tauri";

let permissionGranted: boolean | null = null;

/**
 * Asks for notification permission at most once per session and caches the
 * answer. Called lazily so a user who never enables notifications is never
 * prompted by the OS.
 */
async function ensurePermission(): Promise<boolean> {
  if (!isDesktopRuntime()) return false;
  if (permissionGranted !== null) return permissionGranted;

  try {
    let granted = await isPermissionGranted();
    if (!granted) {
      granted = (await requestPermission()) === "granted";
    }
    permissionGranted = granted;
  } catch {
    permissionGranted = false;
  }
  return permissionGranted;
}

/**
 * Sends a desktop notification when the user has them enabled.
 *
 * The Rust side already notifies on completion and failure, so this is used for
 * frontend-only events (queueing, batch summaries) to avoid duplicates.
 */
export async function notify(options: {
  title: string;
  body?: string;
  enabled: boolean;
}): Promise<void> {
  if (!options.enabled) return;
  if (!(await ensurePermission())) return;

  try {
    sendNotification({ title: options.title, body: options.body });
  } catch {
    // A failed notification must never interrupt the action that triggered it.
  }
}

/** Test seam: forget the cached permission answer. */
export function resetNotificationPermissionCache(): void {
  permissionGranted = null;
}
