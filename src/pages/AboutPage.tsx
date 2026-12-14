import { useEffect, useState } from "react";
import { getName, getTauriVersion, getVersion } from "@tauri-apps/api/app";
import { arch, platform, version as osVersion } from "@tauri-apps/plugin-os";
import {
  ExternalLink,
  Github,
  Heart,
  Mail,
  RefreshCw,
  Scale,
  ShieldCheck,
  User,
  Vault,
} from "lucide-react";
import { toast } from "sonner";

import { PageHeader } from "@/components/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { announceUpdate, checkForAppUpdate } from "@/hooks/useAppUpdater";
import { useDependencyStatus } from "@/hooks/useDependencyStatus";
import { isDesktopRuntime } from "@/services/tauri";
import {
  APP_NAME,
  APP_TAGLINE,
  AUTHOR_EMAIL,
  AUTHOR_GITHUB,
  AUTHOR_NAME,
  RELEASES_URL,
  REPOSITORY_URL,
  SUPPORT_URL,
  YTDLP_SUPPORTED_SITES_URL,
} from "@/utils/constants";

const TECH_STACK = [
  { name: "Tauri 2", role: "Native shell, IPC and packaging" },
  { name: "Rust", role: "Download manager, process supervision, SQLite" },
  { name: "React 19", role: "User interface" },
  { name: "TypeScript", role: "Type-safe IPC contracts" },
  { name: "Tailwind CSS", role: "Design system" },
  { name: "Zustand + React Query", role: "State and server cache" },
  { name: "Framer Motion", role: "Motion design" },
  { name: "yt-dlp", role: "Extraction engine" },
  { name: "ffmpeg", role: "Muxing and audio conversion" },
];

interface AppFacts {
  name: string;
  version: string;
  tauri: string;
  os: string;
}

export function AboutPage() {
  const [facts, setFacts] = useState<AppFacts | null>(null);
  const [checking, setChecking] = useState(false);
  const dependencies = useDependencyStatus();

  const onCheckForUpdates = async () => {
    setChecking(true);
    const result = await checkForAppUpdate();
    setChecking(false);
    switch (result.kind) {
      case "available":
        announceUpdate(result.update);
        break;
      case "up-to-date":
        toast.success("VideoVault is up to date");
        break;
      case "unavailable":
        toast("Automatic updates are not set up in this build", {
          description: "Download the latest version from the releases page.",
          action: { label: "Open", onClick: () => window.open(RELEASES_URL, "_blank") },
        });
        break;
      case "error":
        toast.error("Could not check for updates", { description: result.message });
        break;
    }
  };

  useEffect(() => {
    if (!isDesktopRuntime()) return;
    let cancelled = false;

    void (async () => {
      try {
        const [name, version, tauri] = await Promise.all([
          getName(),
          getVersion(),
          getTauriVersion(),
        ]);
        if (cancelled) return;
        setFacts({
          name,
          version,
          tauri,
          os: `${platform()} ${osVersion()} · ${arch()}`,
        });
      } catch {
        // Version info is decorative; a failure here is not worth surfacing.
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="space-y-5">
      <PageHeader title="About" description={APP_TAGLINE} />

      <section className="glass-panel glass-sheen p-6">
        <div className="flex items-start gap-4">
          <span className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-primary to-accent text-primary-foreground shadow-glow">
            <Vault className="size-7" />
          </span>
          <div className="min-w-0">
            <h2 className="font-display text-2xl font-semibold tracking-tight">{APP_NAME}</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              A local-first desktop downloader. Nothing leaves your machine except the requests
              yt-dlp makes to the site you asked for.
            </p>
            <div className="mt-3 flex flex-wrap gap-1.5">
              <Badge variant="accent">v{facts?.version ?? "0.1.0"}</Badge>
              {facts && <Badge variant="neutral">Tauri {facts.tauri}</Badge>}
              {facts && <Badge variant="neutral">{facts.os}</Badge>}
              {dependencies.data?.ytdlp_version && (
                <Badge variant="neutral">yt-dlp {dependencies.data.ytdlp_version}</Badge>
              )}
              {dependencies.data?.ffmpeg_version && (
                <Badge variant="neutral">ffmpeg {dependencies.data.ffmpeg_version}</Badge>
              )}
            </div>
          </div>
        </div>

        <Separator className="my-5" />

        <div className="flex flex-wrap gap-2">
          <Button asChild variant="secondary" size="sm">
            <a href={REPOSITORY_URL} target="_blank" rel="noreferrer">
              <Github />
              Source code
            </a>
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void onCheckForUpdates()}
            loading={checking}
            disabled={!isDesktopRuntime()}
          >
            <RefreshCw />
            Check for updates
          </Button>
          <Button asChild variant="ghost" size="sm">
            <a href={YTDLP_SUPPORTED_SITES_URL} target="_blank" rel="noreferrer">
              <ExternalLink />
              Supported sites
            </a>
          </Button>
        </div>
      </section>

      <section className="glass-panel p-5">
        <h2 className="flex items-center gap-2 font-display text-base font-semibold">
          <Heart className="size-4 text-accent" />
          Support {APP_NAME}
        </h2>
        <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="max-w-prose text-sm text-muted-foreground">
            {APP_NAME} is free and open source, with no ads or tracking. If it saves you time, a
            donation pays for code signing and keeps updates coming.
          </p>
          <Button asChild size="sm" className="shrink-0">
            <a href={SUPPORT_URL} target="_blank" rel="noreferrer">
              <Heart />
              Donate
            </a>
          </Button>
        </div>
      </section>

      <section className="glass-panel p-5">
        <h2 className="flex items-center gap-2 font-display text-base font-semibold">
          <User className="size-4 text-accent" />
          Author
        </h2>
        <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-medium text-foreground">{AUTHOR_NAME}</p>
            <p className="mt-0.5 text-sm text-muted-foreground">
              Creator and maintainer of {APP_NAME}.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="secondary" size="sm">
              <a href={AUTHOR_GITHUB} target="_blank" rel="noreferrer">
                <Github />@{AUTHOR_GITHUB.replace("https://github.com/", "")}
              </a>
            </Button>
            <Button asChild variant="ghost" size="sm">
              <a href={`mailto:${AUTHOR_EMAIL}`}>
                <Mail />
                {AUTHOR_EMAIL}
              </a>
            </Button>
          </div>
        </div>
      </section>

      <section className="glass-panel p-5">
        <h2 className="font-display text-base font-semibold">Built with</h2>
        <ul className="mt-3 grid gap-2 sm:grid-cols-2">
          {TECH_STACK.map((item) => (
            <li key={item.name} className="rounded-lg bg-background/40 px-3 py-2">
              <p className="text-sm font-medium text-foreground">{item.name}</p>
              <p className="text-xs text-muted-foreground">{item.role}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className="glass-panel p-5">
        <h2 className="flex items-center gap-2 font-display text-base font-semibold">
          <ShieldCheck className="size-4 text-success" />
          How your data is handled
        </h2>
        <ul className="mt-3 space-y-2 text-sm leading-relaxed text-muted-foreground">
          <li>
            No account, no telemetry, no analytics. Settings and history live in a local SQLite
            database and a JSON file inside your app data folder.
          </li>
          <li>
            Cookies you point at are passed to yt-dlp for the site you are downloading from and
            nowhere else.
          </li>
          <li>
            Paths are validated before any file is opened or written, and external tools are always
            invoked with an explicit argument vector rather than through a shell.
          </li>
        </ul>
      </section>

      <section className="glass-panel p-5">
        <h2 className="flex items-center gap-2 font-display text-base font-semibold">
          <Scale className="size-4 text-accent" />
          License and responsible use
        </h2>
        <div className="mt-3 space-y-3 text-sm leading-relaxed text-muted-foreground">
          <p>
            VideoVault is released under the MIT license and is provided without warranty of any
            kind. It bundles no media and hosts nothing; it simply automates tools you could run
            yourself on the command line.
          </p>
          <p>
            <span className="font-medium text-foreground">
              You are responsible for what you download.
            </span>{" "}
            Respect each site's terms of service and the copyright of the people who made the
            content. Download your own uploads, material you have permission to keep, or works whose
            license allows it. Many sites prohibit downloading outright, and some jurisdictions
            restrict it even for personal archives.
          </p>
          <p>
            yt-dlp and ffmpeg are separate projects with their own licenses (Unlicense and LGPL/GPL
            respectively) and are not distributed as part of this application.
          </p>
        </div>
      </section>
    </div>
  );
}
