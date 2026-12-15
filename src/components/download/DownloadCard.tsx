import { useCallback } from "react";
import { motion } from "framer-motion";
import {
  Copy,
  ExternalLink,
  FolderOpen,
  Gauge,
  Pause,
  Play,
  RotateCcw,
  Timer,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { openFile, revealInFolder } from "@/commands/system";
import { StatusBadge } from "@/components/StatusBadge";
import { Thumbnail } from "@/components/Thumbnail";
import { Button } from "@/components/ui/button";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import { Progress } from "@/components/ui/progress";
import { SimpleTooltip } from "@/components/ui/tooltip";
import { writeClipboardText } from "@/services/clipboard";
import { toErrorMessage } from "@/services/tauri";
import { useDownloadStore } from "@/stores/useDownloadStore";
import type { DownloadProgress } from "@/types";
import { isTerminalStatus } from "@/types";
import { basename, clampPercent, formatBytes, formatPercent, truncate } from "@/utils/format";
import { isIndeterminateStage, STAGE_LABELS } from "@/utils/labels";
import { siteLabel } from "@/utils/url";

function useDownloadActions(item: DownloadProgress) {
  const { pause, resume, cancel, retry, remove } = useDownloadStore.getState();

  const run = useCallback(async (action: () => Promise<void>, failureLabel: string) => {
    try {
      await action();
    } catch (error) {
      toast.error(failureLabel, { description: toErrorMessage(error) });
    }
  }, []);

  return {
    pause: () => void run(() => pause(item.id), "Could not pause the download"),
    resume: () => void run(() => resume(item.id), "Could not resume the download"),
    cancel: () => void run(() => cancel(item.id), "Could not cancel the download"),
    retry: () => void run(() => retry(item.id), "Could not retry the download"),
    remove: () => void run(() => remove(item.id), "Could not remove the download"),
    open: () => {
      const path = item.output_path;
      if (!path) return;
      void run(() => openFile(path), "Could not open the file");
    },
    reveal: () => {
      const path = item.output_path;
      if (!path) return;
      void run(() => revealInFolder(path), "Could not reveal the file");
    },
    copyUrl: () => {
      void writeClipboardText(item.url).then((ok) => {
        if (ok) toast.success("Link copied");
      });
    },
  };
}

export function DownloadCard({ item }: { item: DownloadProgress }) {
  const actions = useDownloadActions(item);
  const percent = clampPercent(item.progress_pct);
  const indeterminate =
    isIndeterminateStage(item.stage) && item.status === "downloading" && percent === 0;
  const canPause = item.status === "downloading" || item.status === "queued";
  const canResume = item.status === "paused";
  const canRetry = item.status === "failed" || item.status === "cancelled";
  const finished = isTerminalStatus(item.status);
  const hasFile = Boolean(item.output_path) && item.status === "completed";

  const sizeText =
    item.total_bytes !== null
      ? `${formatBytes(item.downloaded_bytes ?? 0)} of ${formatBytes(item.total_bytes)}`
      : formatBytes(item.downloaded_bytes);

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <motion.article
          layout
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.98 }}
          transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          className="glass glass-sheen rounded-xl p-3.5 transition-colors hover:border-foreground/20"
        >
          <div className="flex gap-3.5">
            <Thumbnail
              src={item.thumbnail}
              alt={item.title}
              className="aspect-video w-32 sm:w-40"
            />

            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3
                    className="truncate font-medium leading-tight text-foreground"
                    title={item.title}
                  >
                    {item.title}
                  </h3>
                  <p className="mt-0.5 truncate text-xs text-muted-foreground">
                    {siteLabel(item.url)}
                    {item.playlist_index !== null && item.playlist_count !== null && (
                      <>
                        {" · "}
                        item {item.playlist_index} of {item.playlist_count}
                      </>
                    )}
                    {item.retries > 0 && ` · retry ${item.retries}`}
                  </p>
                </div>
                <StatusBadge status={item.status} className="shrink-0" />
              </div>

              {!finished && (
                <div className="space-y-1.5">
                  <Progress
                    value={percent}
                    indeterminate={indeterminate}
                    aria-label={`${item.title} progress`}
                  />
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] text-muted-foreground">
                    <span className="text-foreground">{formatPercent(percent)}</span>
                    <span>{sizeText}</span>
                    {item.speed_text && (
                      <span className="inline-flex items-center gap-1">
                        <Gauge className="size-3" />
                        {item.speed_text}
                      </span>
                    )}
                    {item.eta_text && (
                      <span className="inline-flex items-center gap-1">
                        <Timer className="size-3" />
                        {item.eta_text}
                      </span>
                    )}
                    <span className="font-sans">{STAGE_LABELS[item.stage]}</span>
                  </div>
                </div>
              )}

              {finished && item.status === "completed" && (
                <p className="truncate font-mono text-[11px] text-muted-foreground">
                  {item.output_path ? basename(item.output_path) : formatBytes(item.total_bytes)}
                  {item.total_bytes !== null && ` · ${formatBytes(item.total_bytes)}`}
                </p>
              )}

              {item.error && (
                <p className="line-clamp-2-safe text-xs text-danger" title={item.error}>
                  {truncate(item.error, 240)}
                </p>
              )}

              <div className="mt-auto flex flex-wrap items-center gap-1.5 pt-0.5">
                {canPause && (
                  <SimpleTooltip label="Stop for now and keep the partial file to resume later">
                    <Button size="sm" variant="secondary" onClick={actions.pause}>
                      <Pause />
                      Pause
                    </Button>
                  </SimpleTooltip>
                )}
                {canResume && (
                  <Button size="sm" variant="secondary" onClick={actions.resume}>
                    <Play />
                    Resume
                  </Button>
                )}
                {canRetry && (
                  <Button size="sm" variant="secondary" onClick={actions.retry}>
                    <RotateCcw />
                    Retry
                  </Button>
                )}
                {hasFile && (
                  <>
                    <Button size="sm" variant="secondary" onClick={actions.open}>
                      <ExternalLink />
                      Open
                    </Button>
                    <Button size="sm" variant="ghost" onClick={actions.reveal}>
                      <FolderOpen />
                      Reveal
                    </Button>
                  </>
                )}
                {!finished && (
                  <SimpleTooltip label="Stop for good and delete the partial file">
                    <Button
                      size="sm"
                      variant="ghost"
                      className="hover:text-danger"
                      onClick={actions.cancel}
                    >
                      <X />
                      Cancel
                    </Button>
                  </SimpleTooltip>
                )}
                {finished && (
                  <SimpleTooltip label="Remove from this list">
                    <Button size="icon-sm" variant="ghost" onClick={actions.remove}>
                      <Trash2 />
                      <span className="sr-only">Remove</span>
                    </Button>
                  </SimpleTooltip>
                )}
              </div>
            </div>
          </div>
        </motion.article>
      </ContextMenuTrigger>

      <ContextMenuContent>
        {canPause && (
          <ContextMenuItem onSelect={actions.pause}>
            <Pause />
            Pause
          </ContextMenuItem>
        )}
        {canResume && (
          <ContextMenuItem onSelect={actions.resume}>
            <Play />
            Resume
          </ContextMenuItem>
        )}
        {canRetry && (
          <ContextMenuItem onSelect={actions.retry}>
            <RotateCcw />
            Retry
          </ContextMenuItem>
        )}
        {hasFile && (
          <>
            <ContextMenuItem onSelect={actions.open}>
              <ExternalLink />
              Open file
            </ContextMenuItem>
            <ContextMenuItem onSelect={actions.reveal}>
              <FolderOpen />
              Reveal in folder
            </ContextMenuItem>
          </>
        )}
        <ContextMenuSeparator />
        <ContextMenuItem onSelect={actions.copyUrl}>
          <Copy />
          Copy source link
        </ContextMenuItem>
        {!finished ? (
          <ContextMenuItem destructive onSelect={actions.cancel}>
            <X />
            Cancel download
          </ContextMenuItem>
        ) : (
          <ContextMenuItem destructive onSelect={actions.remove}>
            <Trash2 />
            Remove from list
          </ContextMenuItem>
        )}
      </ContextMenuContent>
    </ContextMenu>
  );
}
