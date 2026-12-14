import { useEffect } from "react";
import { relaunch } from "@tauri-apps/plugin-process";
import { check } from "@tauri-apps/plugin-updater";
import type { Update } from "@tauri-apps/plugin-updater";
import { toast } from "sonner";

import { isDesktopRuntime, toErrorMessage } from "@/services/tauri";
import { useSettingsStore } from "@/stores/useSettingsStore";

export type UpdateCheckResult =
  | { kind: "available"; update: Update }
  | { kind: "up-to-date" }
  /** Dev builds and builds without an updater key have no updater plugin. */
  | { kind: "unavailable" }
  | { kind: "error"; message: string };

/** Asks the release feed whether a newer VideoVault exists. Never throws. */
export async function checkForAppUpdate(): Promise<UpdateCheckResult> {
  if (!isDesktopRuntime()) return { kind: "unavailable" };
  try {
    const update = await check();
    return update ? { kind: "available", update } : { kind: "up-to-date" };
  } catch (error) {
    const message = toErrorMessage(error);
    // The backend registers the plugin only when a signing key is configured.
    if (/not (found|allowed|configured)|unknown plugin/i.test(message)) {
      return { kind: "unavailable" };
    }
    return { kind: "error", message };
  }
}

/** Downloads the update, installs it and restarts into the new version. */
export async function installAppUpdate(update: Update): Promise<void> {
  const progress = toast.loading(`Downloading VideoVault ${update.version}…`);
  try {
    await update.downloadAndInstall();
    toast.success("Update installed", { id: progress, description: "Restarting VideoVault…" });
    await relaunch();
  } catch (error) {
    toast.error("The update could not be installed", {
      id: progress,
      description: toErrorMessage(error),
    });
  }
}

/** Shows the "update available" toast with an install action. */
export function announceUpdate(update: Update): void {
  toast(`VideoVault ${update.version} is available`, {
    description: update.body?.split("\n").find((line) => line.trim()) ?? undefined,
    duration: Infinity,
    action: { label: "Install and restart", onClick: () => void installAppUpdate(update) },
  });
}

/**
 * Checks for a new release once per launch, after settings load, when
 * "Check for VideoVault updates" is on. Mounted once in the app layout.
 */
export function useAppUpdater(): void {
  const loaded = useSettingsStore((state) => state.loaded);
  const enabled = useSettingsStore((state) => state.settings.auto_update_app);

  useEffect(() => {
    if (!loaded || !enabled) return;
    let cancelled = false;
    void checkForAppUpdate().then((result) => {
      if (!cancelled && result.kind === "available") announceUpdate(result.update);
    });
    return () => {
      cancelled = true;
    };
  }, [loaded, enabled]);
}
