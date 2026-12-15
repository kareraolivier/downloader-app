import { useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { Download, Inbox, ListChecks, Pause, Trash2, X } from "lucide-react";
import { Link } from "react-router-dom";
import { toast } from "sonner";

import { EmptyState } from "@/components/EmptyState";
import { PageHeader } from "@/components/PageHeader";
import { DownloadCard } from "@/components/download/DownloadCard";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toErrorMessage } from "@/services/tauri";
import {
  countByStatus,
  selectDownloadItems,
  sortDownloads,
  useDownloadStore,
} from "@/stores/useDownloadStore";
import type { DownloadProgress } from "@/types";
import { isActiveStatus, isTerminalStatus } from "@/types";
import { formatBytes } from "@/utils/format";

type Filter = "all" | "active" | "completed" | "failed";

const FILTERS: Array<{ value: Filter; label: string }> = [
  { value: "all", label: "All" },
  { value: "active", label: "Active" },
  { value: "completed", label: "Completed" },
  { value: "failed", label: "Failed" },
];

function matches(item: DownloadProgress, filter: Filter): boolean {
  switch (filter) {
    case "active":
      return isActiveStatus(item.status) || item.status === "paused";
    case "completed":
      return item.status === "completed";
    case "failed":
      return item.status === "failed" || item.status === "cancelled";
    case "all":
      return true;
  }
}

export function DownloadsPage() {
  const items = useDownloadStore(selectDownloadItems);
  const clearFinished = useDownloadStore((state) => state.clearFinished);
  const pauseAll = useDownloadStore((state) => state.pauseAll);
  const cancelAll = useDownloadStore((state) => state.cancelAll);
  const [filter, setFilter] = useState<Filter>("all");
  const [confirmCancelAll, setConfirmCancelAll] = useState(false);
  const [stopping, setStopping] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  const all = useMemo(() => sortDownloads(items), [items]);
  const visible = useMemo(() => all.filter((item) => matches(item, filter)), [all, filter]);
  const counts = useMemo(() => countByStatus(items), [items]);
  const finishedCount = all.filter((item) => isTerminalStatus(item.status)).length;
  const activeCount = all.filter((item) => isActiveStatus(item.status)).length;
  const unfinishedCount = all.length - finishedCount;
  const totalDownloaded = all.reduce((sum, item) => sum + (item.downloaded_bytes ?? 0), 0);

  const virtualizer = useVirtualizer({
    count: visible.length,
    getScrollElement: () => scrollRef.current,
    // Cards grow with error text and action rows, so every row is measured once
    // it renders; this is only the first guess.
    estimateSize: () => 184,
    overscan: 6,
    getItemKey: (index) => visible[index]?.id ?? index,
  });

  const onClearFinished = async () => {
    try {
      await clearFinished();
      toast.success("Cleared finished downloads");
    } catch (error) {
      toast.error("Could not clear the list", { description: toErrorMessage(error) });
    }
  };

  const onPauseAll = async () => {
    setStopping(true);
    const failed = await pauseAll();
    setStopping(false);
    if (failed > 0) toast.error(`Could not pause ${failed} download${failed === 1 ? "" : "s"}`);
  };

  const onCancelAll = async () => {
    setStopping(true);
    const failed = await cancelAll();
    setStopping(false);
    setConfirmCancelAll(false);
    if (failed > 0) toast.error(`Could not cancel ${failed} download${failed === 1 ? "" : "s"}`);
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Downloads"
        description={
          all.length === 0
            ? "Active and recently finished jobs appear here."
            : `${counts.downloading} downloading · ${counts.queued} queued · ${counts.paused} paused · ${formatBytes(totalDownloaded)} transferred`
        }
        actions={
          all.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2">
              {activeCount > 0 && (
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={stopping}
                  onClick={() => void onPauseAll()}
                >
                  <Pause />
                  Pause all
                </Button>
              )}
              {unfinishedCount > 0 && (
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={stopping}
                  onClick={() => setConfirmCancelAll(true)}
                >
                  <X />
                  Cancel all
                </Button>
              )}
              {finishedCount > 0 && (
                <Button variant="secondary" size="sm" onClick={() => void onClearFinished()}>
                  <Trash2 />
                  Clear finished
                </Button>
              )}
            </div>
          ) : null
        }
      />

      {all.length > 0 && (
        <Tabs value={filter} onValueChange={(value) => setFilter(value as Filter)}>
          <TabsList>
            {FILTERS.map((entry) => (
              <TabsTrigger key={entry.value} value={entry.value}>
                {entry.label}
                <span className="font-mono text-[10px] text-muted-foreground">
                  {entry.value === "all"
                    ? all.length
                    : all.filter((item) => matches(item, entry.value)).length}
                </span>
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      )}

      {all.length === 0 ? (
        <div className="glass-panel">
          <EmptyState
            icon={Inbox}
            title="Nothing in the queue"
            description="Analyze a link on the Home page and your download will show up here with live progress."
            action={
              <Button asChild>
                <Link to="/">
                  <Download />
                  Add a download
                </Link>
              </Button>
            }
          />
        </div>
      ) : visible.length === 0 ? (
        <div className="glass-panel">
          <EmptyState
            icon={ListChecks}
            title="No downloads match this filter"
            description="Switch back to All to see everything in the queue."
          />
        </div>
      ) : (
        <div
          ref={scrollRef}
          className="max-h-[calc(100vh-19rem)] min-h-[18rem] overflow-y-auto pr-1 scrollbar-thin"
        >
          <div className="relative w-full" style={{ height: `${virtualizer.getTotalSize()}px` }}>
            {virtualizer.getVirtualItems().map((virtualRow) => {
              const item = visible[virtualRow.index];
              if (!item) return null;
              return (
                <div
                  key={virtualRow.key}
                  data-index={virtualRow.index}
                  ref={virtualizer.measureElement}
                  className="absolute inset-x-0 top-0 pb-3"
                  style={{ transform: `translateY(${virtualRow.start}px)` }}
                >
                  <DownloadCard item={item} />
                </div>
              );
            })}
          </div>
        </div>
      )}

      <Dialog open={confirmCancelAll} onOpenChange={setConfirmCancelAll}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              Cancel {unfinishedCount} download{unfinishedCount === 1 ? "" : "s"}?
            </DialogTitle>
            <DialogDescription>
              Every queued, running and paused download stops and its partial file is deleted.
              Finished downloads are not affected. To keep the progress, pause them instead.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setConfirmCancelAll(false)}>
              Keep downloading
            </Button>
            <Button variant="danger" loading={stopping} onClick={() => void onCancelAll()}>
              <X />
              Cancel all
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
