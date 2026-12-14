import { AlertTriangle, Settings2 } from "lucide-react";
import { Link } from "react-router-dom";

import { Button } from "@/components/ui/button";
import { useDependencyStatus } from "@/hooks/useDependencyStatus";
import { isDesktopRuntime } from "@/services/tauri";

/**
 * Persistent warning when yt-dlp (required) or ffmpeg (needed for merging and
 * audio extraction) is missing. Hidden entirely in a browser preview, where no
 * backend probe is possible.
 */
export function DependencyBanner() {
  const { data, isPending } = useDependencyStatus();

  if (!isDesktopRuntime() || isPending || !data) return null;
  if (data.ready && data.can_merge) return null;

  const missingYtdlp = !data.ready;

  return (
    <div
      className={`glass flex flex-wrap items-center gap-3 rounded-lg px-4 py-3 ${
        missingYtdlp ? "border-danger/40 bg-danger/10" : "border-warning/40 bg-warning/10"
      }`}
      role="alert"
    >
      <AlertTriangle
        className={`size-4 shrink-0 ${missingYtdlp ? "text-danger" : "text-warning"}`}
      />
      <p className="min-w-0 flex-1 text-sm text-foreground">
        {missingYtdlp ? (
          <>
            <span className="font-medium">yt-dlp is not installed yet.</span> VideoVault downloads
            it automatically when online; you can also install it from Settings.
          </>
        ) : (
          <>
            <span className="font-medium">ffmpeg was not found.</span> High quality merges, audio
            extraction and embedding are unavailable.
          </>
        )}
      </p>
      <Button asChild size="sm" variant="secondary">
        <Link to="/settings">
          <Settings2 />
          Open settings
        </Link>
      </Button>
    </div>
  );
}
