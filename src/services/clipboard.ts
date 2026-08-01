import { readText, writeText } from "@tauri-apps/plugin-clipboard-manager";

import { extractUrls, isValidUrl } from "@/utils/url";

import { isDesktopRuntime } from "./tauri";

/**
 * Reads the clipboard, preferring the Tauri plugin and falling back to the web
 * API so the same code path works in a browser during development.
 *
 * Returns `null` instead of throwing: a denied permission or an image on the
 * clipboard is an expected, uninteresting outcome for a background poll.
 */
export async function readClipboardText(): Promise<string | null> {
  try {
    if (isDesktopRuntime()) {
      return (await readText()) ?? null;
    }
    if (typeof navigator !== "undefined" && navigator.clipboard?.readText) {
      return await navigator.clipboard.readText();
    }
  } catch {
    return null;
  }
  return null;
}

export async function writeClipboardText(value: string): Promise<boolean> {
  try {
    if (isDesktopRuntime()) {
      await writeText(value);
      return true;
    }
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

/**
 * The first downloadable URL on the clipboard, whether the user copied a bare
 * link or a sentence containing one.
 */
export async function readClipboardUrl(): Promise<string | null> {
  const text = await readClipboardText();
  if (!text) return null;

  const trimmed = text.trim();
  if (isValidUrl(trimmed)) return trimmed;

  const [first] = extractUrls(trimmed);
  return first ?? null;
}
