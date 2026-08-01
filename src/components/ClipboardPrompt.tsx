import { AnimatePresence, motion } from "framer-motion";
import { ClipboardCheck, Download, X } from "lucide-react";
import { useNavigate } from "react-router-dom";

import { Button } from "@/components/ui/button";
import { useAnalyzeStore } from "@/stores/useAnalyzeStore";
import { useUiStore } from "@/stores/useUiStore";
import { truncate } from "@/utils/format";
import { siteLabel } from "@/utils/url";

/**
 * Floating prompt shown when a media link lands on the clipboard.
 *
 * A toast would be dismissed by the next progress toast, and a modal dialog would
 * steal focus mid-typing, so this sits above the content and waits.
 */
export function ClipboardPrompt() {
  const navigate = useNavigate();
  const clipboardUrl = useUiStore((state) => state.clipboardUrl);
  const accept = useUiStore((state) => state.acceptClipboardUrl);
  const dismiss = useUiStore((state) => state.dismissClipboardUrl);
  const setUrl = useAnalyzeStore((state) => state.setUrl);
  const analyze = useAnalyzeStore((state) => state.analyze);

  const onAccept = () => {
    if (!clipboardUrl) return;
    const url = clipboardUrl;
    accept();
    setUrl(url);
    navigate("/");
    void analyze(url);
  };

  return (
    <AnimatePresence>
      {clipboardUrl && (
        <motion.div
          initial={{ opacity: 0, y: 24, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 16, scale: 0.97 }}
          transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
          className="glass-strong pointer-events-auto fixed bottom-6 left-1/2 z-40 w-[min(30rem,calc(100vw-3rem))] -translate-x-1/2 rounded-xl p-4 shadow-glass"
          role="dialog"
          aria-label="Clipboard link detected"
        >
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg bg-accent/15 text-accent">
              <ClipboardCheck className="size-4" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="font-display text-sm font-semibold text-foreground">
                Download this video?
              </p>
              <p className="mt-0.5 truncate text-xs text-muted-foreground" title={clipboardUrl}>
                {siteLabel(clipboardUrl)} · {truncate(clipboardUrl, 72)}
              </p>
              <div className="mt-3 flex items-center gap-2">
                <Button size="sm" onClick={onAccept}>
                  <Download />
                  Analyze link
                </Button>
                <Button size="sm" variant="ghost" onClick={dismiss}>
                  Not now
                </Button>
              </div>
            </div>
            <Button
              size="icon-sm"
              variant="ghost"
              onClick={dismiss}
              aria-label="Dismiss clipboard suggestion"
            >
              <X />
            </Button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
