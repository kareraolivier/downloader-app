import type { HTMLAttributes } from "react";

import { cn } from "@/utils/cn";

/** Shimmering placeholder used while metadata, history or settings load. */
function Skeleton({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div aria-hidden className={cn("skeleton-shimmer rounded-md", className)} {...props} />;
}

export { Skeleton };
