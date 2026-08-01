import * as React from "react";
import * as ProgressPrimitive from "@radix-ui/react-progress";

import { cn } from "@/utils/cn";
import { clampPercent } from "@/utils/format";

export interface ProgressProps extends React.ComponentPropsWithoutRef<
  typeof ProgressPrimitive.Root
> {
  /** Percentage from 0 to 100. */
  value?: number | null;
  /** Renders a sliding bar for phases with no byte progress (merging, embedding). */
  indeterminate?: boolean;
  indicatorClassName?: string;
}

const Progress = React.forwardRef<React.ComponentRef<typeof ProgressPrimitive.Root>, ProgressProps>(
  ({ className, value, indeterminate = false, indicatorClassName, ...props }, ref) => {
    const percent = clampPercent(value);
    return (
      <ProgressPrimitive.Root
        ref={ref}
        value={indeterminate ? null : percent}
        className={cn("relative h-2 w-full overflow-hidden rounded-full bg-muted/60", className)}
        {...props}
      >
        {indeterminate ? (
          <div
            className={cn(
              "h-full w-1/3 rounded-full bg-gradient-to-r from-primary via-accent to-primary animate-indeterminate-bar",
              indicatorClassName,
            )}
          />
        ) : (
          <ProgressPrimitive.Indicator
            className={cn(
              "h-full w-full flex-1 rounded-full bg-gradient-to-r from-primary to-accent transition-transform duration-300 ease-out-expo",
              indicatorClassName,
            )}
            style={{ transform: `translateX(-${100 - percent}%)` }}
          />
        )}
      </ProgressPrimitive.Root>
    );
  },
);
Progress.displayName = "Progress";

export { Progress };
