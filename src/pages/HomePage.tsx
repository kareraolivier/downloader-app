import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  ClipboardPaste,
  Download,
  ExternalLink,
  Layers,
  Link2,
  Search,
  Sparkles,
  Star,
  Trash2,
  TriangleAlert,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { DependencyBanner } from "@/components/DependencyBanner";
import { AnalyzeSkeleton } from "@/components/video/AnalyzeSkeleton";
import { DownloadOptionsPanel } from "@/components/download/DownloadOptionsPanel";
import { VideoDetails } from "@/components/video/VideoDetails";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { SimpleTooltip } from "@/components/ui/tooltip";
import { describeDiskWarning, useDownloadLauncher } from "@/hooks/useDownloadLauncher";
import { readClipboardUrl } from "@/services/clipboard";
import { useAnalyzeStore } from "@/stores/useAnalyzeStore";
import { useUiStore } from "@/stores/useUiStore";
import { estimateTotalSize } from "@/utils/estimate";
import { formatBytes, formatRelativeDate } from "@/utils/format";
import { extractUrls, isValidUrl, parseBatchInput, siteLabel } from "@/utils/url";

export function HomePage() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragActive, setDragActive] = useState(false);

  const url = useAnalyzeStore((state) => state.url);
  const setUrl = useAnalyzeStore((state) => state.setUrl);
  const analyze = useAnalyzeStore((state) => state.analyze);
  const analyzing = useAnalyzeStore((state) => state.analyzing);
  const error = useAnalyzeStore((state) => state.error);
  const info = useAnalyzeStore((state) => state.info);
  const clearResult = useAnalyzeStore((state) => state.clearResult);
  const options = useAnalyzeStore((state) => state.options);
  const setOptions = useAnalyzeStore((state) => state.setOptions);
  const resetOptions = useAnalyzeStore((state) => state.resetOptions);
  const recentUrls = useAnalyzeStore((state) => state.recentUrls);
  const removeRecent = useAnalyzeStore((state) => state.removeRecent);
  const clearRecents = useAnalyzeStore((state) => state.clearRecents);
  const favorites = useAnalyzeStore((state) => state.favorites);
  const removeFavorite = useAnalyzeStore((state) => state.removeFavorite);
  const batchMode = useAnalyzeStore((state) => state.batchMode);
  const setBatchMode = useAnalyzeStore((state) => state.setBatchMode);
  const batchText = useAnalyzeStore((state) => state.batchText);
  const setBatchText = useAnalyzeStore((state) => state.setBatchText);

  const focusRequest = useUiStore((state) => state.focusUrlRequest);
  const analyzeRequest = useUiStore((state) => state.analyzeRequest);

  const { launch, busy, warning, confirmWarning, dismissWarning } = useDownloadLauncher();

  const batch = useMemo(() => parseBatchInput(batchText), [batchText]);
  const estimate = useMemo(() => (info ? estimateTotalSize(info, options) : null), [info, options]);

  const runAnalyze = useCallback(
    (candidate?: string) => {
      if (batchMode) return;
      void analyze(candidate);
    },
    [analyze, batchMode],
  );

  // Shortcut requests are counters, and `runAnalyze` changes identity whenever
  // batch mode flips. Tracking the last handled counter keeps an unrelated
  // re-render from replaying the request.
  const handledFocus = useRef(0);
  const handledAnalyze = useRef(0);

  useEffect(() => {
    if (focusRequest === handledFocus.current) return;
    handledFocus.current = focusRequest;
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [focusRequest]);

  useEffect(() => {
    if (analyzeRequest === handledAnalyze.current) return;
    handledAnalyze.current = analyzeRequest;
    runAnalyze();
  }, [analyzeRequest, runAnalyze]);

  const pasteFromClipboard = async () => {
    const clipboardUrl = await readClipboardUrl();
    if (!clipboardUrl) {
      toast.error("No link on the clipboard", {
        description: "Copy a video URL first, then try again.",
      });
      return;
    }
    if (batchMode) {
      setBatchText(batchText ? `${batchText.trimEnd()}\n${clipboardUrl}` : clipboardUrl);
      return;
    }
    setUrl(clipboardUrl);
    void analyze(clipboardUrl);
  };

  const onDrop = (event: React.DragEvent) => {
    event.preventDefault();
    setDragActive(false);
    const text =
      event.dataTransfer.getData("text/uri-list") || event.dataTransfer.getData("text/plain");
    const [dropped] = extractUrls(text);
    if (!dropped) {
      toast.error("That drop did not contain a link");
      return;
    }
    if (batchMode) {
      setBatchText(batchText ? `${batchText.trimEnd()}\n${dropped}` : dropped);
      return;
    }
    setUrl(dropped);
    void analyze(dropped);
  };

  const startSingle = () => {
    if (!info) return;
    const wholeList = options.playlist && info.playlist_count !== null;
    void launch({
      // For a playlist, `webpage_url` is its first video; keep the list link.
      urls: [wholeList ? url : info.webpage_url || url],
      options,
      playlist:
        wholeList && info.playlist_entries.length > 0
          ? { title: info.playlist_title, entries: info.playlist_entries }
          : undefined,
      metadata: {
        title: info.title,
        thumbnail: info.thumbnail,
        uploader: info.uploader,
        duration: info.duration,
        extractor: info.extractor,
        filesize: estimate,
      },
      estimatedBytes: estimate,
    });
  };

  const startBatch = () => {
    if (batch.urls.length === 0) {
      toast.error("No valid links found", { description: "Add one link per line." });
      return;
    }
    void launch({ urls: batch.urls, options, estimatedBytes: null });
  };

  return (
    <div className="space-y-6">
      <DependencyBanner />

      <motion.section
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
        className="space-y-5"
      >
        <div className="space-y-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-accent/25 bg-accent/10 px-2.5 py-1 text-[11px] font-medium uppercase tracking-wider text-accent">
            <Sparkles className="size-3" />
            Paste. Analyze. Download.
          </span>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
            What would you like to <span className="text-gradient">keep</span>?
          </h1>
          <p className="max-w-2xl text-sm text-muted-foreground">
            Drop in a link from any site yt-dlp supports. VideoVault reads the available streams
            first, so you always know what you are about to save.
          </p>
        </div>

        <div
          onDragOver={(event) => {
            event.preventDefault();
            setDragActive(true);
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={onDrop}
          className={`glass-panel glass-sheen p-4 transition-colors duration-150 ${
            dragActive ? "border-accent/60 bg-accent/10" : ""
          }`}
        >
          {batchMode ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <Label htmlFor="batch-input">One link per line</Label>
                <span className="text-xs text-muted-foreground">
                  {batch.urls.length} valid
                  {batch.invalid.length > 0 && ` · ${batch.invalid.length} ignored`}
                </span>
              </div>
              <Textarea
                id="batch-input"
                value={batchText}
                onChange={(event) => setBatchText(event.target.value)}
                placeholder={"https://example.com/watch?v=one\nhttps://example.com/watch?v=two"}
                className="min-h-[140px] font-mono text-xs"
                spellCheck={false}
              />
            </div>
          ) : (
            <div className="flex flex-col gap-2 sm:flex-row">
              <div className="relative flex-1">
                <Link2 className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  ref={inputRef}
                  value={url}
                  onChange={(event) => setUrl(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      runAnalyze();
                    }
                  }}
                  placeholder="Paste a video link — YouTube, Vimeo, TikTok, and hundreds more"
                  spellCheck={false}
                  autoComplete="off"
                  className="h-12 pl-9 pr-9 text-sm"
                  aria-label="Video URL"
                />
                {url && (
                  <button
                    type="button"
                    onClick={clearResult}
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground transition-colors hover:text-foreground"
                    aria-label="Clear link"
                  >
                    <X className="size-4" />
                  </button>
                )}
              </div>
              <div className="flex gap-2">
                <Button variant="secondary" size="lg" onClick={() => void pasteFromClipboard()}>
                  <ClipboardPaste />
                  Paste
                </Button>
                <Button
                  size="lg"
                  onClick={() => runAnalyze()}
                  loading={analyzing}
                  disabled={url.trim().length === 0}
                >
                  <Search />
                  Analyze
                </Button>
              </div>
            </div>
          )}

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Button
                variant={batchMode ? "accent" : "ghost"}
                size="sm"
                onClick={() => setBatchMode(!batchMode)}
              >
                <Layers />
                {batchMode ? "Batch mode on" : "Batch / playlist mode"}
              </Button>
              {batchMode && (
                <Button size="sm" onClick={startBatch} loading={busy}>
                  <Download />
                  Queue {batch.urls.length || ""} download{batch.urls.length === 1 ? "" : "s"}
                </Button>
              )}
            </div>
            <p className="font-mono text-[11px] text-muted-foreground">⌘V paste · ⌘↵ analyze</p>
          </div>

          {batchMode && batch.invalid.length > 0 && (
            <p className="mt-2 text-xs text-warning">
              Ignoring {batch.invalid.length} line{batch.invalid.length === 1 ? "" : "s"} that are
              not http(s) links.
            </p>
          )}

          {error && (
            <p className="mt-3 flex items-start gap-2 text-sm text-danger" role="alert">
              <TriangleAlert className="mt-0.5 size-4 shrink-0" />
              <span>{error}</span>
            </p>
          )}
        </div>
      </motion.section>

      {analyzing && <AnalyzeSkeleton />}

      {!analyzing && info && (
        <>
          <VideoDetails info={info} options={options} />

          <DownloadOptionsPanel
            options={options}
            onChange={setOptions}
            onReset={resetOptions}
            info={info}
          />

          <div className="glass-panel flex flex-wrap items-center justify-between gap-3 p-4">
            <div className="min-w-0">
              <p className="text-sm font-medium text-foreground">
                {options.playlist && info.playlist_count
                  ? `Ready to download ${info.playlist_count} items`
                  : "Ready to download"}
              </p>
              <p className="text-xs text-muted-foreground">
                Estimated size {estimate === null ? "unknown" : formatBytes(estimate)} · saving as{" "}
                {options.audio_only || options.quality === "audio"
                  ? options.audio_format.toUpperCase()
                  : options.container === "auto"
                    ? "the source container"
                    : options.container.toUpperCase()}
              </p>
            </div>
            <Button size="lg" onClick={startSingle} loading={busy}>
              <Download />
              Start download
            </Button>
          </div>
        </>
      )}

      {!analyzing && !info && (recentUrls.length > 0 || favorites.length > 0) && (
        <div className="grid gap-4 lg:grid-cols-2">
          {recentUrls.length > 0 && (
            <section className="glass-panel p-4">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="font-display text-sm font-semibold text-foreground">Recent links</h2>
                <Button variant="ghost" size="sm" onClick={clearRecents}>
                  <Trash2 />
                  Clear
                </Button>
              </div>
              <ul className="space-y-1">
                {recentUrls.slice(0, 6).map((recent) => (
                  <li key={recent.url} className="group flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setUrl(recent.url);
                        void analyze(recent.url);
                      }}
                      className="min-w-0 flex-1 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-foreground/5"
                    >
                      <span className="block truncate text-sm text-foreground">
                        {recent.title ?? recent.url}
                      </span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {recent.site} · {formatRelativeDate(recent.at)}
                      </span>
                    </button>
                    <SimpleTooltip label="Forget this link">
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        className="opacity-0 transition-opacity group-hover:opacity-100"
                        onClick={() => removeRecent(recent.url)}
                      >
                        <X />
                        <span className="sr-only">Remove</span>
                      </Button>
                    </SimpleTooltip>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {favorites.length > 0 && (
            <section className="glass-panel p-4">
              <h2 className="mb-3 font-display text-sm font-semibold text-foreground">Favorites</h2>
              <ul className="space-y-1">
                {favorites.map((favorite) => (
                  <li key={favorite.id} className="group flex items-center gap-2">
                    <span className="flex min-w-0 flex-1 items-center gap-2 px-2 py-1.5">
                      <Star className="size-3.5 shrink-0 fill-accent text-accent" />
                      <span className="truncate text-sm text-foreground">{favorite.label}</span>
                      <Badge variant="neutral">{favorite.kind}</Badge>
                    </span>
                    <SimpleTooltip label="Open in browser">
                      <Button asChild variant="ghost" size="icon-sm">
                        <a href={favorite.url} target="_blank" rel="noreferrer">
                          <ExternalLink />
                          <span className="sr-only">Open {favorite.label}</span>
                        </a>
                      </Button>
                    </SimpleTooltip>
                    <SimpleTooltip label="Remove favorite">
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        className="opacity-0 transition-opacity group-hover:opacity-100"
                        onClick={() => removeFavorite(favorite.id)}
                      >
                        <X />
                        <span className="sr-only">Remove favorite</span>
                      </Button>
                    </SimpleTooltip>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}

      {!analyzing && !info && url.trim().length > 0 && !isValidUrl(url) && (
        <p className="text-xs text-muted-foreground">
          {siteLabel(url) === "Unknown site"
            ? "That does not look like a link yet."
            : `Ready to analyze a link from ${siteLabel(url)}.`}
        </p>
      )}

      <Dialog open={warning !== null} onOpenChange={(open) => !open && dismissWarning()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {warning?.insufficient ? "Not enough disk space" : "Low disk space"}
            </DialogTitle>
            <DialogDescription>{warning ? describeDiskWarning(warning) : null}</DialogDescription>
          </DialogHeader>
          {warning && (
            <dl className="grid grid-cols-2 gap-3 rounded-lg bg-background/40 p-3 text-sm">
              <div>
                <dt className="text-xs text-muted-foreground">Free space</dt>
                <dd className="font-mono text-foreground">{formatBytes(warning.disk.available)}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Volume size</dt>
                <dd className="font-mono text-foreground">{formatBytes(warning.disk.total)}</dd>
              </div>
            </dl>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={dismissWarning}>
              Cancel
            </Button>
            <Button
              variant={warning?.insufficient ? "danger" : "default"}
              onClick={() => void confirmWarning()}
            >
              Download anyway
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
