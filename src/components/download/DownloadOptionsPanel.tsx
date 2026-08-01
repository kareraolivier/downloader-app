import { useMemo } from "react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { FolderOpen, RotateCcw, Wand2 } from "lucide-react";
import { toast } from "sonner";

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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { SimpleTooltip } from "@/components/ui/tooltip";
import { isDesktopRuntime, toErrorMessage } from "@/services/tauri";
import { useSettingsStore } from "@/stores/useSettingsStore";
import type { AudioFormat, Container, DownloadOptions, Quality, VideoInfo } from "@/types";
import { AUDIO_FORMAT_VALUES, CONTAINER_VALUES, QUALITY_VALUES } from "@/types";
import { FILENAME_TEMPLATE_PRESETS } from "@/utils/constants";
import { formatBytes } from "@/utils/format";
import { AUDIO_FORMAT_LABELS, CONTAINER_LABELS, QUALITY_LABELS } from "@/utils/labels";

interface DownloadOptionsPanelProps {
  options: DownloadOptions;
  onChange: (patch: Partial<DownloadOptions>) => void;
  onReset: () => void;
  /** Present after an analysis; narrows the quality list to what exists. */
  info?: VideoInfo | null;
}

function ToggleRow({
  id,
  label,
  hint,
  checked,
  disabled,
  onCheckedChange,
}: {
  id: string;
  label: string;
  hint?: string;
  checked: boolean;
  disabled?: boolean;
  onCheckedChange: (value: boolean) => void;
}) {
  return (
    <div className="flex items-start justify-between gap-4 py-2">
      <div className="min-w-0">
        <Label htmlFor={id} className={disabled ? "opacity-60" : undefined}>
          {label}
        </Label>
        {hint && <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{hint}</p>}
      </div>
      <Switch
        id={id}
        checked={checked}
        disabled={disabled}
        onCheckedChange={onCheckedChange}
        className="mt-0.5 shrink-0"
      />
    </div>
  );
}

export function DownloadOptionsPanel({
  options,
  onChange,
  onReset,
  info,
}: DownloadOptionsPanelProps) {
  const settings = useSettingsStore((state) => state.settings);
  const audioOnly = options.audio_only || options.quality === "audio";

  // Offering 4320p for a 720p video is worse than offering nothing, so the list is
  // narrowed to what this video actually has once metadata is available.
  const qualityChoices = useMemo<Quality[]>(() => {
    if (!info || info.available_qualities.length === 0) return [...QUALITY_VALUES];
    const available = new Set(info.available_qualities);
    return QUALITY_VALUES.filter(
      (quality) =>
        quality === "best" || quality === "worst" || quality === "audio" || available.has(quality),
    );
  }, [info]);

  const explicitFormats = useMemo(() => {
    if (!info) return [];
    return info.formats.slice(0, 60);
  }, [info]);

  const chooseFolder = async () => {
    if (!isDesktopRuntime()) {
      toast.error("Folder picking needs the desktop app");
      return;
    }
    try {
      const selected = await openDialog({
        directory: true,
        multiple: false,
        defaultPath: options.output_dir ?? (settings.download_dir || undefined),
        title: "Choose a destination folder",
      });
      if (typeof selected === "string") onChange({ output_dir: selected });
    } catch (error) {
      toast.error("Could not open the folder picker", { description: toErrorMessage(error) });
    }
  };

  return (
    <section className="glass-panel glass-sheen overflow-hidden">
      <div className="flex items-center justify-between gap-3 px-5 pt-4">
        <div>
          <h2 className="font-display text-base font-semibold">Download options</h2>
          <p className="text-xs text-muted-foreground">
            Anything left untouched follows your global settings.
          </p>
        </div>
        <SimpleTooltip label="Restore default options">
          <Button variant="ghost" size="icon-sm" onClick={onReset}>
            <RotateCcw />
            <span className="sr-only">Reset options</span>
          </Button>
        </SimpleTooltip>
      </div>

      <Tabs defaultValue="basics" className="px-5 pb-5 pt-3">
        <TabsList>
          <TabsTrigger value="basics">Basics</TabsTrigger>
          <TabsTrigger value="subtitles">Subtitles & metadata</TabsTrigger>
          <TabsTrigger value="advanced">Advanced</TabsTrigger>
        </TabsList>

        <TabsContent value="basics" className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="quality">Quality</Label>
              <Select
                value={options.quality}
                onValueChange={(value) => onChange({ quality: value as Quality })}
              >
                <SelectTrigger id="quality">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {qualityChoices.map((quality) => (
                    <SelectItem key={quality} value={quality}>
                      {QUALITY_LABELS[quality]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="container">{audioOnly ? "Audio format" : "Container"}</Label>
              {audioOnly ? (
                <Select
                  value={options.audio_format}
                  onValueChange={(value) => onChange({ audio_format: value as AudioFormat })}
                >
                  <SelectTrigger id="container">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {AUDIO_FORMAT_VALUES.map((format) => (
                      <SelectItem key={format} value={format}>
                        {AUDIO_FORMAT_LABELS[format]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <Select
                  value={options.container}
                  onValueChange={(value) => onChange({ container: value as Container })}
                >
                  <SelectTrigger id="container">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CONTAINER_VALUES.map((container) => (
                      <SelectItem key={container} value={container}>
                        {CONTAINER_LABELS[container]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>
          </div>

          <Separator />

          <ToggleRow
            id="audio-only"
            label="Audio only"
            hint="Strips the video track and converts to the chosen audio format."
            checked={options.audio_only}
            onCheckedChange={(audio_only) => onChange({ audio_only })}
          />
          <ToggleRow
            id="playlist"
            label="Download the whole playlist"
            hint={
              info?.playlist_count
                ? `This link contains ${info.playlist_count} items.`
                : "Applies when the link points at a playlist, album or channel."
            }
            checked={options.playlist}
            onCheckedChange={(playlist) => onChange({ playlist })}
          />
        </TabsContent>

        <TabsContent value="subtitles" className="space-y-1">
          <ToggleRow
            id="download-subtitles"
            label="Download subtitles"
            hint="Saves separate subtitle files next to the video."
            checked={options.download_subtitles}
            onCheckedChange={(download_subtitles) => onChange({ download_subtitles })}
          />
          <ToggleRow
            id="embed-subtitles"
            label="Embed subtitles"
            hint="Muxes the subtitle tracks into the file. Requires ffmpeg."
            checked={options.embed_subtitles}
            onCheckedChange={(embed_subtitles) => onChange({ embed_subtitles })}
          />

          <div className="space-y-1.5 py-2">
            <Label htmlFor="subtitle-langs">Subtitle languages</Label>
            <Input
              id="subtitle-langs"
              value={options.subtitle_langs ?? ""}
              placeholder={settings.default_subtitle_langs || "en,en-US"}
              onChange={(event) => onChange({ subtitle_langs: event.target.value.trim() || null })}
              className="font-mono text-xs"
            />
            <p className="text-xs text-muted-foreground">
              Comma separated yt-dlp language codes, or <code className="font-mono">all</code>.
              {info && info.subtitles.length > 0 && (
                <>
                  {" "}
                  Available:{" "}
                  <span className="font-mono">
                    {Array.from(new Set(info.subtitles.map((track) => track.lang)))
                      .slice(0, 12)
                      .join(", ")}
                  </span>
                </>
              )}
            </p>
          </div>

          <Separator />

          <ToggleRow
            id="embed-metadata"
            label="Embed metadata"
            hint="Writes title, uploader and date into the file's tags."
            checked={options.embed_metadata}
            onCheckedChange={(embed_metadata) => onChange({ embed_metadata })}
          />
          <ToggleRow
            id="embed-thumbnail"
            label="Embed thumbnail as cover art"
            checked={options.embed_thumbnail}
            onCheckedChange={(embed_thumbnail) => onChange({ embed_thumbnail })}
          />
          <ToggleRow
            id="thumbnail-file"
            label="Save the thumbnail as a separate image"
            checked={options.download_thumbnail_file}
            onCheckedChange={(download_thumbnail_file) => onChange({ download_thumbnail_file })}
          />
        </TabsContent>

        <TabsContent value="advanced" className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="filename-template">Filename template</Label>
            <div className="flex gap-2">
              <Input
                id="filename-template"
                value={options.filename_template ?? ""}
                placeholder={settings.filename_template}
                onChange={(event) =>
                  onChange({ filename_template: event.target.value.trim() || null })
                }
                className="font-mono text-xs"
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
                      onSelect={() => onChange({ filename_template: preset.value })}
                    >
                      <span className="flex-1">{preset.label}</span>
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
            <p className="text-xs text-muted-foreground">
              yt-dlp output template. Leave empty to use{" "}
              <code className="font-mono">{settings.filename_template}</code>.
            </p>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="output-dir">Destination folder</Label>
            <div className="flex gap-2">
              <Input
                id="output-dir"
                value={options.output_dir ?? ""}
                placeholder={settings.download_dir || "Global download folder"}
                onChange={(event) => onChange({ output_dir: event.target.value.trim() || null })}
                className="font-mono text-xs"
              />
              <Button variant="secondary" onClick={() => void chooseFolder()}>
                <FolderOpen />
                Browse
              </Button>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="speed-cap">Speed limit (KiB/s)</Label>
              <Input
                id="speed-cap"
                type="number"
                min={0}
                step={128}
                value={options.max_speed_kbps ?? ""}
                placeholder={
                  settings.max_speed_kbps ? String(settings.max_speed_kbps) : "Unlimited"
                }
                onChange={(event) => {
                  const parsed = Number.parseInt(event.target.value, 10);
                  onChange({
                    max_speed_kbps: Number.isFinite(parsed) && parsed > 0 ? parsed : null,
                  });
                }}
                className="font-mono text-xs"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="format-id">Exact format</Label>
              <Select
                value={options.format_id ?? "__auto__"}
                onValueChange={(value) =>
                  onChange({ format_id: value === "__auto__" ? null : value })
                }
                disabled={explicitFormats.length === 0}
              >
                <SelectTrigger id="format-id">
                  <SelectValue placeholder="Automatic" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__auto__">Automatic (use quality)</SelectItem>
                  {explicitFormats.length > 0 && <SelectSeparator />}
                  {explicitFormats.map((format) => (
                    <SelectItem key={format.format_id} value={format.format_id}>
                      <span className="font-mono text-xs">{format.format_id}</span>{" "}
                      {format.quality_label} · {format.ext}
                      {format.filesize !== null && ` · ${formatBytes(format.filesize)}`}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                {explicitFormats.length === 0
                  ? "Analyze a link to choose a specific stream."
                  : "Overrides the quality selection."}
              </p>
            </div>
          </div>

          <Separator />

          <ToggleRow
            id="restrict-filenames"
            label="ASCII-only filenames"
            hint="Replaces accents and symbols so the file is safe on any filesystem."
            checked={options.restrict_filenames}
            onCheckedChange={(restrict_filenames) => onChange({ restrict_filenames })}
          />
        </TabsContent>
      </Tabs>
    </section>
  );
}
