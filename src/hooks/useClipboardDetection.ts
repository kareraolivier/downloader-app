import { useEffect, useRef } from "react";

import { readClipboardUrl } from "@/services/clipboard";
import { isDesktopRuntime } from "@/services/tauri";
import { useAnalyzeStore } from "@/stores/useAnalyzeStore";
import { useDownloadStore } from "@/stores/useDownloadStore";
import { useUiStore } from "@/stores/useUiStore";
import { CLIPBOARD_POLL_INTERVAL_MS } from "@/utils/constants";
import { normalizeUrl } from "@/utils/url";

/**
 * Watches the clipboard for media links while the window has focus.
 *
 * Polling is the only option here: neither the webview nor the OS exposes a
 * clipboard-changed event that is portable across macOS, Windows and Linux. The
 * poll is cheap, pauses on blur, and never prompts twice for the same link.
 */
export function useClipboardDetection(enabled = true): void {
  const lastSeen = useRef<string | null>(null);

  useEffect(() => {
    if (!enabled || !isDesktopRuntime()) return;

    let cancelled = false;

    const poll = async () => {
      if (cancelled || typeof document === "undefined" || document.hidden) return;

      const url = await readClipboardUrl();
      if (cancelled || !url) return;

      const key = normalizeUrl(url);
      if (key === lastSeen.current) return;
      lastSeen.current = key;

      // Nothing to offer if the user is already working on this link.
      const currentInput = useAnalyzeStore.getState().url.trim();
      if (currentInput && normalizeUrl(currentInput) === key) return;

      const alreadyQueued = Object.values(useDownloadStore.getState().items).some(
        (item) => normalizeUrl(item.url) === key,
      );
      if (alreadyQueued) return;

      useUiStore.getState().offerClipboardUrl(url);
    };

    // Seed the last-seen value so the link the user copied before launching the
    // app is still offered, but only once.
    void poll();
    const interval = window.setInterval(() => void poll(), CLIPBOARD_POLL_INTERVAL_MS);
    const onFocus = () => void poll();
    window.addEventListener("focus", onFocus);

    return () => {
      cancelled = true;
      window.clearInterval(interval);
      window.removeEventListener("focus", onFocus);
    };
  }, [enabled]);
}
