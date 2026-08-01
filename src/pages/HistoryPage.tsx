import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useVirtualizer } from "@tanstack/react-virtual";
import { HistoryIcon, Search, Trash2, X } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";

import { clearHistory, deleteHistory, getHistory } from "@/commands/history";
import { EmptyState } from "@/components/EmptyState";
import { PageHeader } from "@/components/PageHeader";
import { HistoryRow } from "@/components/history/HistoryRow";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { TauriUnavailableError, toErrorMessage } from "@/services/tauri";
import { useAnalyzeStore } from "@/stores/useAnalyzeStore";
import type { HistoryEntry } from "@/types";
import { formatBytes } from "@/utils/format";

const HISTORY_QUERY_KEY = "history";

export function HistoryPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  const [confirmClear, setConfirmClear] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  const setUrl = useAnalyzeStore((state) => state.setUrl);
  const analyze = useAnalyzeStore((state) => state.analyze);

  // Typing is far faster than a SQLite LIKE scan over a long history.
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(search.trim()), 220);
    return () => window.clearTimeout(timer);
  }, [search]);

  const { data, isPending, isError, error } = useQuery<HistoryEntry[]>({
    queryKey: [HISTORY_QUERY_KEY, debounced],
    queryFn: async () => {
      try {
        return await getHistory(debounced);
      } catch (queryError) {
        if (queryError instanceof TauriUnavailableError) return [];
        throw queryError;
      }
    },
    retry: false,
  });

  const entries = useMemo(() => data ?? [], [data]);

  const invalidate = () => void queryClient.invalidateQueries({ queryKey: [HISTORY_QUERY_KEY] });

  const removeOne = useMutation({
    mutationFn: (id: string) => deleteHistory(id),
    onSuccess: () => {
      toast.success("Removed from history");
      invalidate();
    },
    onError: (mutationError) =>
      toast.error("Could not remove the entry", { description: toErrorMessage(mutationError) }),
  });

  const clearAll = useMutation({
    mutationFn: () => clearHistory(),
    onSuccess: (removed) => {
      setConfirmClear(false);
      toast.success(removed === 1 ? "Removed 1 entry" : `Removed ${removed} entries`);
      invalidate();
    },
    onError: (mutationError) =>
      toast.error("Could not clear history", { description: toErrorMessage(mutationError) }),
  });

  const virtualizer = useVirtualizer({
    count: entries.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 104,
    overscan: 8,
    getItemKey: (index) => entries[index]?.id ?? index,
  });

  const totalBytes = entries.reduce((sum, entry) => sum + (entry.file_size ?? 0), 0);

  const reuse = (url: string) => {
    setUrl(url);
    navigate("/");
    void analyze(url);
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="History"
        description={
          entries.length === 0
            ? "Every finished and failed download is recorded here."
            : `${entries.length} ${entries.length === 1 ? "entry" : "entries"} · ${formatBytes(totalBytes)} saved`
        }
        actions={
          entries.length > 0 ? (
            <Button variant="secondary" size="sm" onClick={() => setConfirmClear(true)}>
              <Trash2 />
              Clear all
            </Button>
          ) : null
        }
      />

      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search by title, uploader or link"
          className="pl-9 pr-9"
          aria-label="Search history"
        />
        {search && (
          <button
            type="button"
            onClick={() => setSearch("")}
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground transition-colors hover:text-foreground"
            aria-label="Clear search"
          >
            <X className="size-4" />
          </button>
        )}
      </div>

      {isError && (
        <p className="glass rounded-lg border-danger/40 bg-danger/10 p-3 text-sm text-danger">
          {toErrorMessage(error)}
        </p>
      )}

      {isPending ? (
        <div className="space-y-3">
          {Array.from({ length: 5 }).map((_, index) => (
            <Skeleton key={index} className="h-[92px] w-full rounded-lg" />
          ))}
        </div>
      ) : entries.length === 0 ? (
        <div className="glass-panel">
          <EmptyState
            icon={HistoryIcon}
            title={debounced ? "No matches" : "No downloads yet"}
            description={
              debounced
                ? `Nothing in your history matches “${debounced}”.`
                : "Once a download finishes it is logged here so you can find the file again later."
            }
            action={
              debounced ? (
                <Button variant="secondary" onClick={() => setSearch("")}>
                  Clear search
                </Button>
              ) : null
            }
          />
        </div>
      ) : (
        <div
          ref={scrollRef}
          className="max-h-[calc(100vh-21rem)] min-h-[18rem] overflow-y-auto pr-1 scrollbar-thin"
        >
          <div className="relative w-full" style={{ height: `${virtualizer.getTotalSize()}px` }}>
            {virtualizer.getVirtualItems().map((virtualRow) => {
              const entry = entries[virtualRow.index];
              if (!entry) return null;
              return (
                <div
                  key={virtualRow.key}
                  data-index={virtualRow.index}
                  ref={virtualizer.measureElement}
                  className="absolute inset-x-0 top-0 pb-2"
                  style={{ transform: `translateY(${virtualRow.start}px)` }}
                >
                  <HistoryRow
                    entry={entry}
                    onDelete={(id) => removeOne.mutate(id)}
                    onReuse={reuse}
                  />
                </div>
              );
            })}
          </div>
        </div>
      )}

      <Dialog open={confirmClear} onOpenChange={setConfirmClear}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Clear the whole history?</DialogTitle>
            <DialogDescription>
              This removes every entry from the list. The downloaded files themselves are kept on
              disk.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setConfirmClear(false)}>
              Cancel
            </Button>
            <Button variant="danger" loading={clearAll.isPending} onClick={() => clearAll.mutate()}>
              <Trash2 />
              Clear history
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
