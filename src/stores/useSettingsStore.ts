import { create } from "zustand";

import { getSettings, resetSettings, updateSettings } from "@/commands/settings";
import { TauriUnavailableError, toErrorMessage } from "@/services/tauri";
import type { AppSettings, Theme } from "@/types";
import { FALLBACK_SETTINGS } from "@/types";
import { THEME_STORAGE_KEY } from "@/utils/constants";

interface SettingsState {
  settings: AppSettings;
  /** True once the backend answered; the UI shows skeletons until then. */
  loaded: boolean;
  loading: boolean;
  saving: boolean;
  error: string | null;
  load: () => Promise<void>;
  /** Persists a patch on top of the current settings. */
  save: (patch: Partial<AppSettings>) => Promise<void>;
  reset: () => Promise<void>;
  setTheme: (theme: Theme) => Promise<void>;
}

function rememberTheme(theme: Theme): void {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Private browsing or a locked-down webview; the theme simply won't persist.
  }
}

export function readRememberedTheme(): Theme {
  try {
    const stored = localStorage.getItem(THEME_STORAGE_KEY);
    if (stored === "light" || stored === "dark" || stored === "system") return stored;
  } catch {
    // Ignored: fall through to the default.
  }
  return "system";
}

export const useSettingsStore = create<SettingsState>()((set, get) => ({
  settings: { ...FALLBACK_SETTINGS, theme: readRememberedTheme() },
  loaded: false,
  loading: false,
  saving: false,
  error: null,

  load: async () => {
    set({ loading: true, error: null });
    try {
      const settings = await getSettings();
      rememberTheme(settings.theme);
      set({ settings, loaded: true, loading: false });
    } catch (error) {
      if (error instanceof TauriUnavailableError) {
        // Browser preview: keep the fallback settings and stop pretending to load.
        set({ loading: false, loaded: true });
        return;
      }
      set({ loading: false, error: toErrorMessage(error) });
    }
  },

  save: async (patch) => {
    const next = { ...get().settings, ...patch };
    set({ settings: next, saving: true, error: null });
    if (patch.theme) rememberTheme(patch.theme);
    try {
      const normalized = await updateSettings(next);
      rememberTheme(normalized.theme);
      set({ settings: normalized, saving: false, loaded: true });
    } catch (error) {
      set({ saving: false, error: toErrorMessage(error) });
      throw error;
    }
  },

  reset: async () => {
    set({ saving: true, error: null });
    try {
      const settings = await resetSettings();
      rememberTheme(settings.theme);
      set({ settings, saving: false, loaded: true });
    } catch (error) {
      set({ saving: false, error: toErrorMessage(error) });
      throw error;
    }
  },

  setTheme: async (theme) => {
    // Applied optimistically so the palette switches on the same frame as the
    // click, even if persisting fails.
    rememberTheme(theme);
    set({ settings: { ...get().settings, theme } });
    try {
      await get().save({ theme });
    } catch {
      // `save` already recorded the error; the local theme stays applied.
    }
  },
}));

export const selectSettings = (state: SettingsState): AppSettings => state.settings;
export const selectTheme = (state: SettingsState): Theme => state.settings.theme;
export const selectNotificationsEnabled = (state: SettingsState): boolean =>
  state.settings.notifications_enabled;
