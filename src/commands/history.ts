import { safeInvoke } from "@/services/tauri";
import type { HistoryEntry } from "@/types";

/** History newest first, optionally filtered by title, uploader or URL. */
export function getHistory(query?: string): Promise<HistoryEntry[]> {
  const trimmed = query?.trim();
  return safeInvoke<HistoryEntry[]>("get_history", { query: trimmed ? trimmed : null });
}

/** Deletes one row. Returns false when the id was already gone. */
export function deleteHistory(id: string): Promise<boolean> {
  return safeInvoke<boolean>("delete_history", { id });
}

/** Empties history and resolves with the number of rows removed. */
export function clearHistory(): Promise<number> {
  return safeInvoke<number>("clear_history");
}
