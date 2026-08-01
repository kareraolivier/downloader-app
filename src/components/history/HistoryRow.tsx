import { Copy, ExternalLink, FileWarning, FolderOpen, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { openFile, revealInFolder } from "@/commands/system";
import { StatusBadge } from "@/components/StatusBadge";
import { Thumbnail } from "@/components/Thumbnail";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import { SimpleTooltip } from "@/components/ui/tooltip";
import { writeClipboardText } from "@/services/clipboard";
import { toErrorMessage } from "@/services/tauri";
import type { HistoryEntry } from "@/types";
import { basename, formatBytes, formatDuration, formatRelativeDate } from "@/utils/format";
import { siteLabel } from "@/utils/url";

interface HistoryRowProps {
  entry: HistoryEntry;
  onDelete: (id: string) => void;
  onReuse: (url: string) => void;
}

export function HistoryRow({ entry, onDelete, onReuse }: HistoryRowProps) {
  const canOpen = entry.file_exists && Boolean(entry.file_path);

  const withFile = (action: (path: string) => Promise<void>, failureLabel: string) => () => {
    const path = entry.file_path;
    if (!path) return;
    void action(path).catch((error: unknown) => {
      toast.error(failureLabel, { description: toErrorMessage(error) });
    });
  };

  const copyUrl = () => {
    void writeClipboardText(entry.url).then((ok) => {
      if (ok) toast.success("Link copied");
    });
  };

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <article className="glass flex items-center gap-3 rounded-lg p-2.5 transition-colors hover:border-foreground/20">
          <Thumbnail
            src={entry.thumbnail}
            alt={entry.title}
            className="aspect-video w-24 shrink-0"
            badge={entry.duration !== null ? formatDuration(entry.duration) : null}
          />

          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-2">
              <h3 className="truncate text-sm font-medium text-foreground" title={entry.title}>
                {entry.title}
              </h3>
              {entry.status !== "completed" && <StatusBadge status={entry.status} />}
            </div>

            <p className="mt-0.5 truncate text-xs text-muted-foreground">
              {[
                entry.uploader ?? siteLabel(entry.url),
                formatRelativeDate(entry.downloaded_at),
                entry.file_size !== null ? formatBytes(entry.file_size) : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>

            <div className="mt-1 flex flex-wrap items-center gap-1.5">
              {entry.quality && <Badge variant="outline">{entry.quality}</Badge>}
              {entry.format && <Badge variant="neutral">{entry.format.toUpperCase()}</Badge>}
              {entry.file_path && !entry.file_exists && (
                <Badge variant="warning">
                  <FileWarning />
                  File moved or deleted
                </Badge>
              )}
            </div>

            {entry.error && (
              <p className="mt-1 truncate text-xs text-danger" title={entry.error}>
                {entry.error}
              </p>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {canOpen && (
              <>
                <SimpleTooltip label={basename(entry.file_path)}>
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    onClick={withFile(openFile, "Could not open the file")}
                  >
                    <ExternalLink />
                    <span className="sr-only">Open file</span>
                  </Button>
                </SimpleTooltip>
                <SimpleTooltip label="Reveal in folder">
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    onClick={withFile(revealInFolder, "Could not reveal the file")}
                  >
                    <FolderOpen />
                    <span className="sr-only">Reveal in folder</span>
                  </Button>
                </SimpleTooltip>
              </>
            )}
            <SimpleTooltip label="Remove from history">
              <Button size="icon-sm" variant="ghost" onClick={() => onDelete(entry.id)}>
                <Trash2 />
                <span className="sr-only">Delete history entry</span>
              </Button>
            </SimpleTooltip>
          </div>
        </article>
      </ContextMenuTrigger>

      <ContextMenuContent>
        {canOpen && (
          <>
            <ContextMenuItem onSelect={withFile(openFile, "Could not open the file")}>
              <ExternalLink />
              Open file
            </ContextMenuItem>
            <ContextMenuItem onSelect={withFile(revealInFolder, "Could not reveal the file")}>
              <FolderOpen />
              Reveal in folder
            </ContextMenuItem>
            <ContextMenuSeparator />
          </>
        )}
        <ContextMenuItem onSelect={() => onReuse(entry.url)}>
          <ExternalLink />
          Download again
        </ContextMenuItem>
        <ContextMenuItem onSelect={copyUrl}>
          <Copy />
          Copy source link
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem destructive onSelect={() => onDelete(entry.id)}>
          <Trash2 />
          Remove from history
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}
