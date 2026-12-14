import { useMemo, useState } from "react";
import type { ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { AnimatePresence, motion } from "framer-motion";
import {
  CheckCircle2,
  CircleAlert,
  FolderOpen,
  HardDrive,
  RefreshCw,
  RotateCcw,
  Save,
  Undo2,
  Wand2,
} from "lucide-react";
import { toast } from "sonner";

import { getDiskSpace, updateYtdlp } from "@/commands/system";
import { PageHeader } from "@/components/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { DEPENDENCY_QUERY_KEY, useDependencyStatus } from "@/hooks/useDependencyStatus";
import { applyTheme } from "@/hooks/useTheme";
import { isDesktopRuntime, TauriUnavailableError, toErrorMessage } from "@/services/tauri";
import { useSettingsStore } from "@/stores/useSettingsStore";
import type { AppSettings, DiskSpace, Theme } from "@/types";
import {
  MAX_AUTO_RETRY_LIMIT,
  MAX_CONCURRENT_DOWNLOADS,
  THEME_VALUES,
  UNLIMITED_CONCURRENT_DOWNLOADS,
} from "@/types";
import { FILENAME_TEMPLATE_PRESETS } from "@/utils/constants";
import { formatBytes, formatSpeedLimit } from "@/utils/format";
import { THEME_LABELS } from "@/utils/labels";

function Section({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <section className="glass-panel glass-sheen p-5">
      <div className="mb-4">
        <h2 className="font-display text-base font-semibold text-foreground">{title}</h2>
        {description && <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>}
      </div>
      <div className="space-y-4">{children}</div>
    </section>
  );
}

function ToggleField({
  id,
  label,
  hint,
  checked,
  onCheckedChange,
}: {
  id: string;
  label: string;
  hint?: string;
  checked: boolean;
  onCheckedChange: (value: boolean) => void;
}) {
  return (
    <div className="flex items-start justify-between gap-6">
      <div className="min-w-0">
        <Label htmlFor={id}>{label}</Label>
        {hint && <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{hint}</p>}
      </div>
      <Switch
        id={id}
        checked={checked}
        onCheckedChange={onCheckedChange}
        className="mt-0.5 shrink-0"
      />
    </div>
  );
}

export function SettingsPage() {
  const settings = useSettingsStore((state) => state.settings);
  const loaded = useSettingsStore((state) => state.loaded);
  const saving = useSettingsStore((state) => state.saving);
  const save = useSettingsStore((state) => state.save);
  const resetSettings = useSettingsStore((state) => state.reset);

  // `null` means "no local edits"; the form then renders the stored settings
  // directly. The backend normalizes what it persists, so rebasing on every store
  // update is what keeps the form honest about what was actually saved.
  const [draft, setDraft] = useState<AppSettings | null>(null);
  const [baseline, setBaseline] = useState(settings);
  const [updatingYtdlp, setUpdatingYtdlp] = useState(false);
  // Remembers the typed limit so toggling "Unlimited" off restores it.
  const [lastConcurrencyLimit, setLastConcurrencyLimit] = useState(() =>
    settings.concurrent_downloads > 0 ? settings.concurrent_downloads : 5,
  );
  const queryClient = useQueryClient();
  const dependencies = useDependencyStatus();

  if (baseline !== settings) {
    setBaseline(settings);
    setDraft(null);
  }

  const form = draft ?? settings;
  const unlimited = form.concurrent_downloads === UNLIMITED_CONCURRENT_DOWNLOADS;
  const dirty = useMemo(
    () => draft !== null && JSON.stringify(draft) !== JSON.stringify(settings),
    [draft, settings],
  );

  const disk = useQuery<DiskSpace | null>({
    queryKey: ["disk-space", settings.download_dir],
    queryFn: async () => {
      try {
        return await getDiskSpace(settings.download_dir);
      } catch (error) {
        if (error instanceof TauriUnavailableError) return null;
        throw error;
      }
    },
    retry: false,
  });

  const patch = (changes: Partial<AppSettings>) =>
    setDraft((current) => ({ ...(current ?? settings), ...changes }));

  const discard = () => {
    setDraft(null);
    applyTheme(settings.theme);
  };

  const onSave = async () => {
    try {
      await save(form);
      toast.success("Settings saved");
      void queryClient.invalidateQueries({ queryKey: DEPENDENCY_QUERY_KEY });
      void disk.refetch();
    } catch (error) {
      toast.error("Could not save settings", { description: toErrorMessage(error) });
    }
  };

  const onReset = async () => {
    try {
      await resetSettings();
      toast.success("Settings restored to defaults");
    } catch (error) {
      toast.error("Could not reset settings", { description: toErrorMessage(error) });
    }
  };

  const pickPath = async (
    key: "download_dir" | "cookies_path" | "ffmpeg_path" | "ytdlp_path",
    directory: boolean,
    title: string,
  ) => {
    if (!isDesktopRuntime()) {
      toast.error("File pickers need the desktop app");
      return;
    }
    try {
      const selected = await openDialog({
        directory,
        multiple: false,
        title,
        defaultPath: form[key] || form.download_dir || undefined,
      });
      if (typeof selected === "string") {
        patch({ [key]: selected } as Partial<AppSettings>);
      }
    } catch (error) {
      toast.error("Could not open the picker", { description: toErrorMessage(error) });
    }
  };

  const onUpdateYtdlp = async () => {
    setUpdatingYtdlp(true);
    try {
      const message = await updateYtdlp();
      toast.success("yt-dlp is ready", { description: message.slice(0, 300) });
      void queryClient.invalidateQueries({ queryKey: DEPENDENCY_QUERY_KEY });
    } catch (error) {
      toast.error("yt-dlp could not be updated", { description: toErrorMessage(error) });
    } finally {
      setUpdatingYtdlp(false);
    }
  };

  if (!loaded) {
    return (
      <div className="space-y-5">
        <PageHeader title="Settings" />
        {Array.from({ length: 3 }).map((_, index) => (
          <Skeleton key={index} className="h-56 w-full rounded-xl" />
        ))}
      </div>
    );
  }

  const status = dependencies.data;
  const usedRatio =
    disk.data && disk.data.total > 0
      ? ((disk.data.total - disk.data.available) / disk.data.total) * 100
      : 0;

  return (
    <div className="space-y-5 pb-24">
      <PageHeader
        title="Settings"
        description="Preferences are stored locally in your app data folder."
        actions={
          <Button variant="ghost" size="sm" onClick={() => void onReset()}>
            <RotateCcw />
            Restore defaults
          </Button>
        }
      />

      <Section title="Downloads" description="Where files land and how many run at the same time.">
        <div className="space-y-1.5">
          <Label htmlFor="download-dir">Download folder</Label>
          <div className="flex gap-2">
            <Input
              id="download-dir"
              value={form.download_dir}
              onChange={(event) => patch({ download_dir: event.target.value })}
              className="font-mono text-xs"
              spellCheck={false}
            />
            <Button
              variant="secondary"
              onClick={() => void pickPath("download_dir", true, "Choose a download folder")}
            >
              <FolderOpen />
              Browse
            </Button>
          </div>
          {disk.data && (
            <div className="pt-1">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-1.5">
                  <HardDrive className="size-3.5" />
                  {formatBytes(disk.data.available)} free of {formatBytes(disk.data.total)}
                </span>
                <span className="font-mono">{usedRatio.toFixed(0)}% used</span>
              </div>
              <Progress
                value={usedRatio}
                className="mt-1.5 h-1.5"
                indicatorClassName={usedRatio > 92 ? "from-danger to-danger" : undefined}
              />
            </div>
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-3">
              <Label htmlFor="concurrent">Simultaneous downloads</Label>
              <div className="flex items-center gap-2">
                <Label htmlFor="concurrent-unlimited" className="text-xs text-muted-foreground">
                  Unlimited
                </Label>
                <Switch
                  id="concurrent-unlimited"
                  checked={unlimited}
                  onCheckedChange={(checked) =>
                    patch({
                      concurrent_downloads: checked
                        ? UNLIMITED_CONCURRENT_DOWNLOADS
                        : lastConcurrencyLimit,
                    })
                  }
                />
              </div>
            </div>
            <Input
              id="concurrent"
              type="number"
              min={1}
              max={MAX_CONCURRENT_DOWNLOADS}
              disabled={unlimited}
              value={unlimited ? "" : form.concurrent_downloads}
              placeholder="No limit"
              onChange={(event) => {
                const parsed = Number.parseInt(event.target.value, 10);
                const next = Number.isFinite(parsed)
                  ? Math.min(Math.max(parsed, 1), MAX_CONCURRENT_DOWNLOADS)
                  : 1;
                setLastConcurrencyLimit(next);
                patch({ concurrent_downloads: next });
              }}
              className="font-mono text-xs"
            />
            <p className="text-xs text-muted-foreground">
              {unlimited
                ? "Every queued download starts at once, including each video of a playlist."
                : "Downloads beyond this number wait in the queue."}
            </p>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="speed-limit">Global speed limit (KiB/s)</Label>
            <Input
              id="speed-limit"
              type="number"
              min={0}
              step={128}
              value={form.max_speed_kbps ?? ""}
              placeholder="Unlimited"
              onChange={(event) => {
                const parsed = Number.parseInt(event.target.value, 10);
                patch({ max_speed_kbps: Number.isFinite(parsed) && parsed > 0 ? parsed : null });
              }}
              className="font-mono text-xs"
            />
            <p className="text-xs text-muted-foreground">
              Currently {formatSpeedLimit(form.max_speed_kbps)}.
            </p>
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="global-template">Filename template</Label>
          <div className="flex gap-2">
            <Input
              id="global-template"
              value={form.filename_template}
              onChange={(event) => patch({ filename_template: event.target.value })}
              className="font-mono text-xs"
              spellCheck={false}
            />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="secondary" size="icon" aria-label="Filename presets">
                  <Wand2 />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuLabel>Presets</DropdownMenuLabel>
                {FILENAME_TEMPLATE_PRESETS.map((preset) => (
                  <DropdownMenuItem
                    key={preset.value}
                    onSelect={() => patch({ filename_template: preset.value })}
                  >
                    {preset.label}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="subtitle-defaults">Default subtitle languages</Label>
          <Input
            id="subtitle-defaults"
            value={form.default_subtitle_langs}
            onChange={(event) => patch({ default_subtitle_langs: event.target.value })}
            className="font-mono text-xs"
            spellCheck={false}
          />
        </div>

        <Separator />

        <ToggleField
          id="auto-rename"
          label="Rename duplicates automatically"
          hint="Adds a counter instead of overwriting a file that already exists."
          checked={form.auto_rename_duplicates}
          onCheckedChange={(auto_rename_duplicates) => patch({ auto_rename_duplicates })}
        />
        <ToggleField
          id="cleanup-partial"
          label="Delete partial files when cancelling"
          checked={form.cleanup_partial_on_cancel}
          onCheckedChange={(cleanup_partial_on_cancel) => patch({ cleanup_partial_on_cancel })}
        />

        <div className="space-y-1.5">
          <Label htmlFor="retry-limit">Automatic retries</Label>
          <Input
            id="retry-limit"
            type="number"
            min={0}
            max={MAX_AUTO_RETRY_LIMIT}
            value={form.auto_retry_limit}
            onChange={(event) => {
              const parsed = Number.parseInt(event.target.value, 10);
              patch({
                auto_retry_limit: Number.isFinite(parsed)
                  ? Math.min(Math.max(parsed, 0), MAX_AUTO_RETRY_LIMIT)
                  : 0,
              });
            }}
            className="font-mono text-xs"
          />
          <p className="text-xs text-muted-foreground">
            How many times a transient network failure is retried before giving up.
          </p>
        </div>
      </Section>

      <Section title="Appearance" description="Theme and language.">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="theme">Theme</Label>
            <Select
              value={form.theme}
              onValueChange={(value) => {
                const theme = value as Theme;
                patch({ theme });
                // Previewed immediately without persisting, so the choice is
                // visible while other edits are still pending.
                applyTheme(theme);
              }}
            >
              <SelectTrigger id="theme">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {THEME_VALUES.map((theme) => (
                  <SelectItem key={theme} value={theme}>
                    {THEME_LABELS[theme]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="language">Interface language</Label>
            <Input
              id="language"
              value={form.language}
              onChange={(event) => patch({ language: event.target.value })}
              className="font-mono text-xs"
            />
            <p className="text-xs text-muted-foreground">
              BCP-47 code. Only <code className="font-mono">en</code> ships today; the value is
              stored for future translations.
            </p>
          </div>
        </div>
      </Section>

      <Section title="System" description="Notifications, tray behaviour and updates.">
        <ToggleField
          id="notifications"
          label="Desktop notifications"
          hint="Notifies you when a download finishes or fails."
          checked={form.notifications_enabled}
          onCheckedChange={(notifications_enabled) => patch({ notifications_enabled })}
        />
        <ToggleField
          id="minimize-tray"
          label="Keep running in the tray when the window is closed"
          hint="Downloads continue in the background."
          checked={form.minimize_to_tray}
          onCheckedChange={(minimize_to_tray) => patch({ minimize_to_tray })}
        />
        <ToggleField
          id="auto-update-app"
          label="Check for VideoVault updates"
          checked={form.auto_update_app}
          onCheckedChange={(auto_update_app) => patch({ auto_update_app })}
        />
        <ToggleField
          id="auto-update-ytdlp"
          label="Keep yt-dlp up to date automatically"
          hint="VideoVault installs its own copy of yt-dlp and checks for a new release twice a day. YouTube stops working with old versions within weeks."
          checked={form.auto_update_ytdlp}
          onCheckedChange={(auto_update_ytdlp) => patch({ auto_update_ytdlp })}
        />
      </Section>

      <Section
        title="Dependencies"
        description="VideoVault drives yt-dlp and ffmpeg; leave the paths empty to search your PATH."
      >
        <div className="grid gap-3 sm:grid-cols-3">
          {[
            {
              name: "yt-dlp",
              found: status?.ready ?? false,
              path: status?.ytdlp,
              version: status?.ytdlp_version,
              required: true,
              note: status?.ytdlp_managed ? "Managed by VideoVault" : null,
            },
            {
              name: "ffmpeg",
              found: status?.can_merge ?? false,
              path: status?.ffmpeg,
              version: status?.ffmpeg_version,
              required: false,
              note: null,
            },
            {
              name: "JavaScript runtime",
              found: Boolean(status?.js_runtime),
              path: status?.js_runtime_path,
              version: status?.js_runtime ?? null,
              required: false,
              note: status?.js_runtime ? null : "Install deno or Node.js for full YouTube quality",
            },
          ].map((dependency) => (
            <div key={dependency.name} className="rounded-lg bg-background/40 p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-foreground">{dependency.name}</span>
                {dependencies.isPending ? (
                  <Skeleton className="h-5 w-20 rounded-full" />
                ) : dependency.found ? (
                  <Badge variant="success">
                    <CheckCircle2 />
                    {dependency.version ?? "found"}
                  </Badge>
                ) : (
                  <Badge variant={dependency.required ? "danger" : "warning"}>
                    <CircleAlert />
                    Not found
                  </Badge>
                )}
              </div>
              <p
                className="mt-1 truncate font-mono text-[11px] text-muted-foreground"
                title={dependency.path ?? undefined}
              >
                {dependency.path ?? "Not on PATH"}
              </p>
              {dependency.note && (
                <p className="mt-0.5 text-[11px] text-muted-foreground">{dependency.note}</p>
              )}
            </div>
          ))}
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void dependencies.refetch()}
            loading={dependencies.isFetching}
          >
            <RefreshCw />
            Re-check
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void onUpdateYtdlp()}
            loading={updatingYtdlp}
          >
            <RefreshCw />
            {status?.ready ? "Update yt-dlp" : "Install yt-dlp"}
          </Button>
        </div>

        <Separator />

        <div className="space-y-1.5">
          <Label htmlFor="ytdlp-path">yt-dlp binary</Label>
          <div className="flex gap-2">
            <Input
              id="ytdlp-path"
              value={form.ytdlp_path ?? ""}
              placeholder="Search PATH"
              onChange={(event) => patch({ ytdlp_path: event.target.value.trim() || null })}
              className="font-mono text-xs"
              spellCheck={false}
            />
            <Button
              variant="secondary"
              onClick={() => void pickPath("ytdlp_path", false, "Locate the yt-dlp binary")}
            >
              <FolderOpen />
              Browse
            </Button>
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="ffmpeg-path">ffmpeg binary</Label>
          <div className="flex gap-2">
            <Input
              id="ffmpeg-path"
              value={form.ffmpeg_path ?? ""}
              placeholder="Search PATH"
              onChange={(event) => patch({ ffmpeg_path: event.target.value.trim() || null })}
              className="font-mono text-xs"
              spellCheck={false}
            />
            <Button
              variant="secondary"
              onClick={() => void pickPath("ffmpeg_path", false, "Locate the ffmpeg binary")}
            >
              <FolderOpen />
              Browse
            </Button>
          </div>
        </div>
      </Section>

      <Section
        title="Network"
        description="Proxy and cookies for links that need a signed-in session."
      >
        <div className="space-y-1.5">
          <Label htmlFor="proxy">Proxy</Label>
          <Input
            id="proxy"
            value={form.proxy ?? ""}
            placeholder="socks5://127.0.0.1:1080"
            onChange={(event) => patch({ proxy: event.target.value.trim() || null })}
            className="font-mono text-xs"
            spellCheck={false}
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="cookies">Cookies file</Label>
          <div className="flex gap-2">
            <Input
              id="cookies"
              value={form.cookies_path ?? ""}
              placeholder="Netscape cookies.txt"
              onChange={(event) => patch({ cookies_path: event.target.value.trim() || null })}
              className="font-mono text-xs"
              spellCheck={false}
            />
            <Button
              variant="secondary"
              onClick={() => void pickPath("cookies_path", false, "Choose a cookies file")}
            >
              <FolderOpen />
              Browse
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            Only used for the sites you download from. Never uploaded anywhere.
          </p>
        </div>
      </Section>

      <AnimatePresence>
        {dirty && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 20 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="glass-strong fixed bottom-6 left-1/2 z-40 flex -translate-x-1/2 items-center gap-3 rounded-xl px-4 py-3 shadow-glass"
          >
            <span className="text-sm text-muted-foreground">You have unsaved changes</span>
            <Button variant="ghost" size="sm" onClick={discard}>
              <Undo2 />
              Discard
            </Button>
            <Button size="sm" loading={saving} onClick={() => void onSave()}>
              <Save />
              Save changes
            </Button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
