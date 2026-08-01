import { Ban, CheckCircle2, CircleAlert, Clock, Download, Pause } from "lucide-react";
import type { LucideIcon } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import type { BadgeProps } from "@/components/ui/badge";
import type { DownloadStatus } from "@/types";
import { STATUS_LABELS } from "@/utils/labels";

const PRESENTATION: Record<
  DownloadStatus,
  { icon: LucideIcon; variant: NonNullable<BadgeProps["variant"]> }
> = {
  queued: { icon: Clock, variant: "neutral" },
  downloading: { icon: Download, variant: "accent" },
  paused: { icon: Pause, variant: "warning" },
  completed: { icon: CheckCircle2, variant: "success" },
  failed: { icon: CircleAlert, variant: "danger" },
  cancelled: { icon: Ban, variant: "neutral" },
};

export function StatusBadge({ status, className }: { status: DownloadStatus; className?: string }) {
  const { icon: Icon, variant } = PRESENTATION[status];
  return (
    <Badge variant={variant} className={className}>
      <Icon />
      {STATUS_LABELS[status]}
    </Badge>
  );
}
