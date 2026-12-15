import { useMemo, useState } from "react";
import { motion } from "framer-motion";
import {
  Captions,
  ChevronDown,
  Eye,
  HardDrive,
  Heart,
  ListVideo,
  Radio,
  Star,
  ThumbsUp,
  Timer,
  UserRound,
} from "lucide-react";

import { Thumbnail } from "@/components/Thumbnail";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { SimpleTooltip } from "@/components/ui/tooltip";
import { favoriteCandidates, useAnalyzeStore } from "@/stores/useAnalyzeStore";
import type { DownloadOptions, VideoInfo } from "@/types";
import { estimateSize, selectedFormat } from "@/utils/estimate";
import {
  formatBitrate,
  formatBytes,
  formatCount,
  formatDuration,
  formatUploadDate,
} from "@/utils/format";
import { siteLabel } from "@/utils/url";

interface VideoDetailsProps {
  info: VideoInfo;
  options: DownloadOptions;
}

function MetaItem({
  icon: Icon,
  label,
  value,
}: {
  icon: typeof Eye;
  label: string;
  value: string;
}) {
  return (
    <div className="flex items-center gap-2 text-sm">
      <Icon className="size-4 shrink-0 text-muted-foreground" />
      <span className="text-muted-foreground">{label}</span>
      <span className="truncate font-medium text-foreground">{value}</span>
    </div>
  );
}

export function VideoDetails({ info, options }: VideoDetailsProps) {
  const [descriptionOpen, setDescriptionOpen] = useState(false);
  const favorites = useAnalyzeStore((state) => state.favorites);
  const toggleFavorite = useAnalyzeStore((state) => state.toggleFavorite);

  const candidates = useMemo(() => favoriteCandidates(info), [info]);
  const videoFormats = useMemo(
    () => info.formats.filter((format) => !format.is_audio_only),
    [info],
  );
  const audioFormats = useMemo(() => info.formats.filter((format) => format.is_audio_only), [info]);
  const highlighted = selectedFormat(info, options);
  const estimate = estimateSize(info, options);

  const manualSubtitles = info.subtitles.filter((track) => !track.auto_generated);
  const autoSubtitles = info.subtitles.filter((track) => track.auto_generated);

  return (
    <motion.section
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
      className="glass-panel glass-sheen overflow-hidden"
    >
      <div className="flex flex-col gap-5 p-5 lg:flex-row">
        <Thumbnail
          src={info.thumbnail}
          alt={info.title}
          badge={info.duration_string}
          className="aspect-video w-full lg:w-80"
        />

        <div className="min-w-0 flex-1 space-y-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant="accent">{siteLabel(info.webpage_url)}</Badge>
            {info.is_live && (
              <Badge variant="danger">
                <Radio />
                Live
              </Badge>
            )}
            {highlighted && (
              <Badge variant="outline">
                {highlighted.quality_label} · {highlighted.ext}
              </Badge>
            )}
          </div>

          <h2 className="font-display text-xl font-semibold leading-snug text-foreground">
            {info.title}
          </h2>

          {(info.playlist_title || info.playlist_count !== null) && (
            <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
              <ListVideo className="size-4 shrink-0" />
              <span>
                From playlist{" "}
                {info.playlist_title && (
                  <span className="text-foreground">{info.playlist_title}</span>
                )}
                {" · only this video will be downloaded"}
              </span>
            </p>
          )}

          <div className="grid gap-2 sm:grid-cols-2">
            {info.uploader && (
              <div className="flex items-center gap-2 text-sm">
                <UserRound className="size-4 shrink-0 text-muted-foreground" />
                <span className="truncate font-medium text-foreground">{info.uploader}</span>
                {candidates
                  .filter((candidate) => candidate.kind === "creator")
                  .map((candidate) => {
                    const active = favorites.some((item) => item.id === candidate.id);
                    return (
                      <SimpleTooltip
                        key={candidate.id}
                        label={active ? "Remove from favorites" : "Save this creator"}
                      >
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          onClick={() => toggleFavorite(candidate)}
                        >
                          <Star className={active ? "fill-accent text-accent" : undefined} />
                          <span className="sr-only">Toggle favorite creator</span>
                        </Button>
                      </SimpleTooltip>
                    );
                  })}
              </div>
            )}
            <MetaItem
              icon={Timer}
              label="Duration"
              value={info.duration_string ?? formatDuration(info.duration)}
            />
            <MetaItem icon={Eye} label="Views" value={formatCount(info.view_count)} />
            <MetaItem icon={ThumbsUp} label="Likes" value={formatCount(info.like_count)} />
            <MetaItem icon={Heart} label="Published" value={formatUploadDate(info.upload_date)} />
            <MetaItem
              icon={HardDrive}
              label="Estimated size"
              value={estimate === null ? "Unknown" : formatBytes(estimate)}
            />
          </div>

          {info.description && (
            <div>
              <button
                type="button"
                onClick={() => setDescriptionOpen((open) => !open)}
                className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline"
              >
                <ChevronDown
                  className={`size-3.5 transition-transform ${descriptionOpen ? "rotate-180" : ""}`}
                />
                {descriptionOpen ? "Hide description" : "Show description"}
              </button>
              {descriptionOpen && (
                <ScrollArea className="mt-2 max-h-40 rounded-md bg-background/30 p-3">
                  <p className="whitespace-pre-wrap text-xs leading-relaxed text-muted-foreground">
                    {info.description}
                  </p>
                </ScrollArea>
              )}
            </div>
          )}
        </div>
      </div>

      <Separator />

      <Tabs defaultValue="video" className="px-5 pb-5 pt-4">
        <TabsList>
          <TabsTrigger value="video">Video · {videoFormats.length}</TabsTrigger>
          <TabsTrigger value="audio">Audio · {audioFormats.length}</TabsTrigger>
          <TabsTrigger value="subtitles">Subtitles · {info.subtitles.length}</TabsTrigger>
          <TabsTrigger value="chapters">Chapters · {info.chapters.length}</TabsTrigger>
        </TabsList>

        <TabsContent value="video">
          <FormatTable
            rows={videoFormats.map((format) => ({
              id: format.format_id,
              primary: format.quality_label,
              secondary: [
                format.ext.toUpperCase(),
                format.vcodec ?? "no video",
                format.fps ? `${Math.round(format.fps)} fps` : null,
                format.is_video_only ? "video only" : "muxed",
              ]
                .filter(Boolean)
                .join(" · "),
              size: formatBytes(format.filesize ?? format.filesize_approx),
              highlighted: highlighted?.format_id === format.format_id,
            }))}
            emptyLabel="This link has no separate video streams."
          />
        </TabsContent>

        <TabsContent value="audio">
          <FormatTable
            rows={audioFormats.map((format) => ({
              id: format.format_id,
              primary: format.quality_label,
              secondary: [
                format.ext.toUpperCase(),
                format.acodec ?? "unknown codec",
                formatBitrate(format.abr),
              ].join(" · "),
              size: formatBytes(format.filesize ?? format.filesize_approx),
              highlighted: highlighted?.format_id === format.format_id,
            }))}
            emptyLabel="This link has no separate audio streams."
          />
        </TabsContent>

        <TabsContent value="subtitles">
          {info.subtitles.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              No subtitles were reported for this link.
            </p>
          ) : (
            <div className="space-y-3">
              {[
                { label: "Provided", tracks: manualSubtitles },
                { label: "Auto-generated", tracks: autoSubtitles },
              ]
                .filter((group) => group.tracks.length > 0)
                .map((group) => (
                  <div key={group.label}>
                    <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                      {group.label}
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {group.tracks.map((track) => (
                        <Badge
                          key={`${group.label}-${track.lang}`}
                          variant={group.label === "Provided" ? "accent" : "neutral"}
                        >
                          <Captions />
                          {track.name ?? track.lang}
                          <span className="font-mono opacity-70">{track.lang}</span>
                        </Badge>
                      ))}
                    </div>
                  </div>
                ))}
            </div>
          )}
        </TabsContent>

        <TabsContent value="chapters">
          {info.chapters.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              This link has no chapter markers.
            </p>
          ) : (
            <ScrollArea className="max-h-64">
              <ol className="space-y-0.5 pr-3">
                {info.chapters.map((chapter, index) => (
                  <li
                    key={`${chapter.start_time}-${index}`}
                    className="flex items-center gap-3 rounded-md px-2 py-1.5 text-sm hover:bg-foreground/5"
                  >
                    <span className="w-16 shrink-0 font-mono text-xs text-accent">
                      {formatDuration(chapter.start_time)}
                    </span>
                    <span className="truncate text-foreground">{chapter.title}</span>
                  </li>
                ))}
              </ol>
            </ScrollArea>
          )}
        </TabsContent>
      </Tabs>
    </motion.section>
  );
}

interface FormatRow {
  id: string;
  primary: string;
  secondary: string;
  size: string;
  highlighted: boolean;
}

function FormatTable({ rows, emptyLabel }: { rows: FormatRow[]; emptyLabel: string }) {
  if (rows.length === 0) {
    return <p className="py-6 text-center text-sm text-muted-foreground">{emptyLabel}</p>;
  }

  return (
    <ScrollArea className="max-h-64">
      <table className="w-full text-sm">
        <thead className="sr-only">
          <tr>
            <th>Format</th>
            <th>Details</th>
            <th>Size</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr
              key={row.id}
              className={
                row.highlighted
                  ? "bg-primary/10 [&>td:first-child]:rounded-l-md [&>td:last-child]:rounded-r-md"
                  : undefined
              }
            >
              <td className="whitespace-nowrap px-2 py-1.5 font-medium text-foreground">
                {row.primary}
                {row.highlighted && (
                  <span className="ml-2 text-[10px] uppercase tracking-wider text-accent">
                    selected
                  </span>
                )}
              </td>
              <td className="px-2 py-1.5 text-xs text-muted-foreground">{row.secondary}</td>
              <td className="whitespace-nowrap px-2 py-1.5 text-right font-mono text-xs text-muted-foreground">
                {row.size}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </ScrollArea>
  );
}
