import { useState } from "react";
import { Film } from "lucide-react";

import { cn } from "@/utils/cn";

interface ThumbnailProps {
  src: string | null | undefined;
  alt: string;
  className?: string;
  /** Overlaid at the bottom-right, typically a duration. */
  badge?: string | null;
}

/**
 * Remote thumbnail with a graceful fallback.
 *
 * Thumbnail hosts frequently return 403 for hotlinked images, so a failure has to
 * look intentional rather than broken. The failing URL is remembered instead of a
 * boolean so a new `src` is retried without an effect.
 */
export function Thumbnail({ src, alt, className, badge }: ThumbnailProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const usable = Boolean(src) && failedSrc !== src;

  return (
    <div
      className={cn(
        "relative shrink-0 overflow-hidden rounded-lg bg-muted/40 ring-1 ring-inset ring-border",
        className,
      )}
    >
      {src && usable ? (
        <img
          src={src}
          alt={alt}
          loading="lazy"
          draggable={false}
          onError={() => setFailedSrc(src)}
          className="size-full object-cover"
        />
      ) : (
        <div className="flex size-full items-center justify-center text-muted-foreground">
          <Film className="size-5 opacity-60" />
        </div>
      )}
      {badge && (
        <span className="absolute bottom-1 right-1 rounded bg-background/80 px-1.5 py-0.5 font-mono text-[10px] font-medium text-foreground backdrop-blur-sm">
          {badge}
        </span>
      )}
    </div>
  );
}
