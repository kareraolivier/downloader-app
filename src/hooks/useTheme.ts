import { useEffect } from "react";

import { selectTheme, useSettingsStore } from "@/stores/useSettingsStore";
import type { Theme } from "@/types";

const DARK_QUERY = "(prefers-color-scheme: dark)";

function prefersDark(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return true;
  return window.matchMedia(DARK_QUERY).matches;
}

export function resolveTheme(theme: Theme): "light" | "dark" {
  if (theme === "system") return prefersDark() ? "dark" : "light";
  return theme;
}

/** Toggles the `dark`/`light` class the Tailwind palette and glass utilities key off. */
export function applyTheme(theme: Theme): "light" | "dark" {
  const resolved = resolveTheme(theme);
  const root = document.documentElement;
  root.classList.toggle("dark", resolved === "dark");
  root.classList.toggle("light", resolved === "light");
  root.style.colorScheme = resolved;
  return resolved;
}

/**
 * Keeps the document in sync with the chosen theme, following the OS while the
 * setting is `system`.
 */
export function useTheme(): { theme: Theme; resolved: "light" | "dark" } {
  const theme = useSettingsStore(selectTheme);

  useEffect(() => {
    applyTheme(theme);
    if (theme !== "system" || typeof window === "undefined" || !window.matchMedia) {
      return;
    }
    const media = window.matchMedia(DARK_QUERY);
    const onChange = () => applyTheme("system");
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, [theme]);

  return { theme, resolved: resolveTheme(theme) };
}
