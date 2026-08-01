import { Skeleton } from "@/components/ui/skeleton";

/** Mirrors the layout of `VideoDetails` so the swap-in does not shift the page. */
export function AnalyzeSkeleton() {
  return (
    <section className="glass-panel overflow-hidden" aria-busy aria-live="polite">
      <span className="sr-only">Reading video metadata…</span>
      <div className="flex flex-col gap-5 p-5 lg:flex-row">
        <Skeleton className="aspect-video w-full shrink-0 lg:w-80" />
        <div className="flex-1 space-y-3">
          <div className="flex gap-2">
            <Skeleton className="h-5 w-20 rounded-full" />
            <Skeleton className="h-5 w-24 rounded-full" />
          </div>
          <Skeleton className="h-6 w-4/5" />
          <Skeleton className="h-6 w-2/5" />
          <div className="grid gap-2 pt-2 sm:grid-cols-2">
            {Array.from({ length: 6 }).map((_, index) => (
              <Skeleton key={index} className="h-4 w-40" />
            ))}
          </div>
        </div>
      </div>
      <div className="border-t border-border/60 p-5">
        <Skeleton className="h-10 w-72 rounded-lg" />
        <div className="mt-4 space-y-2">
          {Array.from({ length: 4 }).map((_, index) => (
            <Skeleton key={index} className="h-6 w-full" />
          ))}
        </div>
      </div>
    </section>
  );
}
