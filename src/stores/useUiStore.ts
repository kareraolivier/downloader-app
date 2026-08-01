import { create } from "zustand";
import { persist } from "zustand/middleware";

import { STORAGE_KEYS } from "@/utils/constants";
import { normalizeUrl } from "@/utils/url";

interface UiState {
  sidebarCollapsed: boolean;
  /** URL found on the clipboard and not yet accepted or dismissed. */
  clipboardUrl: string | null;
  /** Normalized URLs the user already declined, so we ask only once each. */
  dismissedClipboardUrls: string[];
  /**
   * Counters incremented by keyboard shortcuts. The Home page reacts to a change
   * rather than to a boolean, so repeated presses always fire.
   */
  focusUrlRequest: number;
  analyzeRequest: number;

  toggleSidebar: () => void;
  setSidebarCollapsed: (collapsed: boolean) => void;
  offerClipboardUrl: (url: string) => void;
  acceptClipboardUrl: () => void;
  dismissClipboardUrl: () => void;
  requestUrlFocus: () => void;
  requestAnalyze: () => void;
}

export const useUiStore = create<UiState>()(
  persist(
    (set, get) => ({
      sidebarCollapsed: false,
      clipboardUrl: null,
      dismissedClipboardUrls: [],
      focusUrlRequest: 0,
      analyzeRequest: 0,

      toggleSidebar: () => set((state) => ({ sidebarCollapsed: !state.sidebarCollapsed })),
      setSidebarCollapsed: (sidebarCollapsed) => set({ sidebarCollapsed }),

      offerClipboardUrl: (url) => {
        const key = normalizeUrl(url);
        if (get().dismissedClipboardUrls.includes(key)) return;
        if (get().clipboardUrl && normalizeUrl(get().clipboardUrl ?? "") === key) return;
        set({ clipboardUrl: url });
      },

      acceptClipboardUrl: () =>
        set((state) => ({
          clipboardUrl: null,
          dismissedClipboardUrls: state.clipboardUrl
            ? [normalizeUrl(state.clipboardUrl), ...state.dismissedClipboardUrls].slice(0, 50)
            : state.dismissedClipboardUrls,
        })),

      dismissClipboardUrl: () =>
        set((state) => ({
          clipboardUrl: null,
          dismissedClipboardUrls: state.clipboardUrl
            ? [normalizeUrl(state.clipboardUrl), ...state.dismissedClipboardUrls].slice(0, 50)
            : state.dismissedClipboardUrls,
        })),

      requestUrlFocus: () => set((state) => ({ focusUrlRequest: state.focusUrlRequest + 1 })),
      requestAnalyze: () => set((state) => ({ analyzeRequest: state.analyzeRequest + 1 })),
    }),
    {
      name: STORAGE_KEYS.ui,
      version: 1,
      partialize: (state) => ({ sidebarCollapsed: state.sidebarCollapsed }),
    },
  ),
);
