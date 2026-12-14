# VideoVault

A local-first desktop video downloader. VideoVault wraps [yt-dlp](https://github.com/yt-dlp/yt-dlp)
and [ffmpeg](https://ffmpeg.org) in a native Tauri window: paste a link, inspect the streams the
site actually offers, then download exactly the quality, container and audio format you want.

Nothing is uploaded anywhere. There is no account, no telemetry and no cloud component — the app
talks to the site you asked for and to your own filesystem.

## Download

**[Get the latest release](https://github.com/kareraolivier/downloader-app/releases/latest)**:

| Platform | File                                                              |
| -------- | ----------------------------------------------------------------- |
| Windows  | `VideoVault_x.y.z_x64-setup.exe` (or the `.msi`)                  |
| macOS    | `…_aarch64.dmg` for Apple silicon, `…_x64.dmg` for Intel Macs     |
| Linux    | `.AppImage` (any distro), `.deb` (Debian/Ubuntu), `.rpm` (Fedora) |

The installers are not code-signed yet, so the first launch shows a warning:

- **macOS**: "VideoVault cannot be opened because Apple cannot check it for malicious software".
  Click **Done**, open **System Settings → Privacy & Security**, scroll down to the VideoVault
  message and click **Open Anyway**, then confirm. You only do this once.
- **Windows**: "Windows protected your PC". Click **More info**, then **Run anyway**.

VideoVault is free. If it is useful to you, please consider [supporting it](#support).

---

## Table of contents

- [Features](#features)
- [Architecture](#architecture)
- [Prerequisites](#prerequisites)
- [Install](#install)
- [Development](#development)
- [Testing](#testing)
- [Packaging](#packaging)
- [Continuous integration](#continuous-integration)
- [Auto-update](#auto-update)
- [Versioning and releases](#versioning-and-releases)
- [Security model](#security-model)
- [Configuration and data locations](#configuration-and-data-locations)
- [Troubleshooting](#troubleshooting)
- [Support](#support)
- [License and responsible use](#license-and-responsible-use)

---

## Features

- **Analyze before you download.** Every link is inspected first, so you see the title, uploader,
  duration, chapters, subtitle tracks, every available stream and an estimated file size before a
  single byte is written.
- **Full format control.** Quality up to 8K, container (MP4/MKV/WebM/MOV), audio-only extraction to
  MP3/M4A/AAC/Opus/Vorbis/FLAC/WAV, subtitle download or embedding, thumbnail and metadata
  embedding, ASCII-safe filenames and yt-dlp output templates.
- **A real download queue.** Unlimited simultaneous downloads by default (or a limit you set), pause
  and resume through partial files, cancel with cleanup, automatic retries with backoff, and crash
  recovery for jobs that were running when the app last closed.
- **Live progress.** Per-job percentage, speed, ETA, byte counts and pipeline stage (metadata,
  downloading, merging, extracting audio, embedding) streamed from the backend over Tauri events.
- **Clipboard detection.** Copy a link anywhere and VideoVault offers to analyze it, once per link.
- **Batch and playlists.** Paste many links at once. A playlist link (including a YouTube
  `watch?v=…&list=…` link) is listed in full and every video is queued as its own download, in a
  folder named after the playlist.
- **yt-dlp that stays current.** VideoVault installs the official yt-dlp release into its app data
  folder (checksum-verified) and updates it twice a day, because YouTube breaks old versions
  within weeks. It also hands yt-dlp a JavaScript runtime (deno, Node.js or bun) for YouTube's
  player challenges, even when the app is launched from Finder or the Start menu.
- **History.** Searchable record of everything downloaded, with open/reveal actions and a flag when
  a file has since been moved or deleted.
- **Desktop citizenship.** Native folder and file pickers, OS notifications, tray icon, system
  theme following, and keyboard shortcuts throughout.
- **Pre-flight disk space check** in both the UI and the backend, so a download cannot silently
  fill a volume.

## Architecture

```
app/
├── src/                        React 19 frontend
│   ├── commands/               One thin wrapper per Rust #[tauri::command]
│   ├── services/               IPC helper, event subscriptions, clipboard, notifications
│   ├── stores/                 Zustand: settings, downloads, analysis, UI
│   ├── hooks/                  Events, clipboard polling, shortcuts, theme, launcher
│   ├── components/ui/          shadcn-style primitives over Radix
│   ├── components/             Feature components (download card, video details, …)
│   ├── layouts/                App shell
│   ├── pages/                  Home, Downloads, History, Settings, About
│   ├── types/                  TypeScript mirrors of the Rust serde models
│   └── utils/                  Formatting, URL parsing, size estimation, labels
└── src-tauri/                  Rust backend
    ├── src/commands/           IPC surface (video, downloads, history, settings, system)
    ├── src/models/             Serde models — the contract for src/types
    ├── src/services/           yt-dlp/ffmpeg drivers, storage, security, progress parsing
    └── src/state/              App state and the download manager
```

### The frontend/backend contract

The Rust models are the single source of truth. `src/types/` mirrors them field for field, in
snake_case, with `Option<T>` represented as `T | null`:

| Rust                                 | TypeScript          |
| ------------------------------------ | ------------------- |
| `models::video::VideoInfo`           | `types/video.ts`    |
| `models::download::DownloadOptions`  | `types/download.ts` |
| `models::download::DownloadProgress` | `types/download.ts` |
| `models::settings::AppSettings`      | `types/settings.ts` |
| `models::history::HistoryEntry`      | `types/history.ts`  |
| `commands::system::DependencyStatus` | `types/system.ts`   |
| `state::download_manager::DiskSpace` | `types/system.ts`   |

Commands (`src/commands/`): `analyze_url`, `validate_url`, `start_download`, `pause_download`,
`resume_download`, `cancel_download`, `retry_download`, `remove_download`, `list_downloads`,
`get_history`, `delete_history`, `clear_history`, `get_settings`, `update_settings`,
`reset_settings`, `open_file`, `reveal_in_folder`, `get_disk_space`, `check_dependencies`,
`update_ytdlp`.

Events (`src/services/events.ts`), emitted by `state::download_manager`:

| Event                | Payload            | Meaning                                  |
| -------------------- | ------------------ | ---------------------------------------- |
| `download-progress`  | `DownloadProgress` | Any user-visible change to a job         |
| `download-completed` | `CompletedPayload` | A job finished successfully              |
| `download-error`     | `ErrorPayload`     | A job failed; `will_retry` marks a retry |
| `downloads-changed`  | `null`             | The queue's shape changed; re-list it    |

### State management

- **Zustand** owns client state: settings (mirrored from the backend), the active download map
  (updated from events), analysis input and results, and UI flags. Recent links, favorites and
  option preferences persist to `localStorage`.
- **React Query** owns backend reads that are not event-driven: history, dependency status and disk
  space. Retries are disabled because a local IPC failure is a real error, not a flaky hop.

## Prerequisites

| Tool    | Version       | Why                                                |
| ------- | ------------- | -------------------------------------------------- |
| Node.js | 20 or newer   | Frontend build and tooling                         |
| Rust    | stable, 1.77+ | Tauri backend                                      |
| yt-dlp  | —             | Installed and updated by the app automatically     |
| ffmpeg  | recent        | Strongly recommended: merging, audio extraction    |
| deno    | recent        | Recommended (or Node.js/bun): full YouTube formats |

Platform toolchains for Tauri 2 (Xcode Command Line Tools on macOS, MSVC Build Tools + WebView2 on
Windows, `libwebkit2gtk-4.1-dev` and friends on Linux) are documented at
<https://tauri.app/start/prerequisites/>.

Installing the external tools (yt-dlp itself needs no install):

```bash
# macOS
brew install ffmpeg deno

# Windows
winget install Gyan.FFmpeg
winget install DenoLand.Deno

# Debian / Ubuntu
sudo apt install ffmpeg
curl -fsSL https://deno.land/install.sh | sh
```

Without ffmpeg, downloads fall back to single-file formats (YouTube: 360p). Without a JavaScript
runtime, YouTube offers fewer formats.

VideoVault searches your `PATH` and the usual install locations. If a binary lives somewhere
unusual, set its path in **Settings → Dependencies**; the page shows what was found and which
versions are in use.

## Install

```bash
git clone https://github.com/kareraolivier/downloader-app.git
cd downloader-app
npm install
```

## Development

```bash
npm run tauri:dev     # Rust backend + Vite with hot reload (the normal workflow)
npm run dev           # Frontend only, in a browser at http://localhost:1420
```

Running `npm run dev` alone is useful for pure UI work. There is no IPC bridge in a plain browser,
so every command rejects with `TauriUnavailableError` and the app degrades to an empty, still
navigable shell.

Other scripts:

```bash
npm run typecheck     # tsc --noEmit, strict
npm run lint          # ESLint (flat config, typescript-eslint, react-hooks)
npm run format        # Prettier
npm run test          # Vitest unit tests
npm run test:coverage # Vitest with V8 coverage
npm run test:e2e      # Playwright smoke tests
npm run build         # Typecheck + production frontend bundle
```

### Keyboard shortcuts

| Shortcut         | Action                                    |
| ---------------- | ----------------------------------------- |
| `⌘/Ctrl + V`     | Focus the URL field on Home               |
| `⌘/Ctrl + Enter` | Analyze the current link                  |
| `⌘/Ctrl + L`     | Jump to the URL field                     |
| `⌘/Ctrl + B`     | Collapse or expand the sidebar            |
| `⌘/Ctrl + 1…5`   | Home, Downloads, History, Settings, About |

## Testing

- **Unit tests** (Vitest + jsdom) cover the pure logic that the UI leans on: byte/speed/duration
  formatting, class merging, URL validation and batch parsing, and download size estimation. A
  smoke test mounts the whole app without a Tauri bridge to prove the shell still renders.
- **End-to-end tests** (Playwright) drive the Vite dev server in Chromium and check routing, the
  app shell and client-side URL validation. They are deliberately smoke-level: anything that
  actually downloads needs a real backend and a real network.

```bash
npm run test
npx playwright install chromium   # once
npm run test:e2e
```

## Packaging

```bash
npm run tauri:build
```

Artifacts land in `src-tauri/target/release/bundle/`:

| Platform | Targets                                           |
| -------- | ------------------------------------------------- |
| macOS    | `.app` bundle and `.dmg` disk image               |
| Windows  | NSIS `.exe` installer and `.msi`                  |
| Linux    | `.AppImage`, `.deb` and `.rpm` (depend on ffmpeg) |

Targets are configured in `src-tauri/tauri.conf.json`. Build each platform on that platform, in
CI (`.github/workflows/release.yml` builds macOS arm64 + x64, Windows and Linux on every `v*`
tag), or — for Linux only — in Docker from any machine:

````bash
scripts/build-linux-docker.sh             # x86_64 .deb, .rpm and .AppImage → dist-linux/amd64
ARCH=arm64 scripts/build-linux-docker.sh  # aarch64
``` Apple notarization and Windows code signing need
credentials in the environment; see the release workflow for the variable names.

## Continuous integration

- `.github/workflows/ci.yml` — on every push and pull request: format check, ESLint, `tsc`, Vitest,
  `cargo fmt`, `cargo clippy -D warnings`, `cargo test`, and a full `tauri build` on macOS, Windows
  and Ubuntu to prove the bundle still assembles.
- `.github/workflows/release.yml` — on a `v*` tag: builds signed bundles for all three platforms
  with `tauri-apps/tauri-action`, generates `latest.json` for the updater, and publishes a draft
  GitHub release.

## Auto-update

When **Check for VideoVault updates** is on (Settings → System), the app asks
`https://github.com/kareraolivier/downloader-app/releases/latest/download/latest.json` for a newer
version at startup and offers **Install and restart**. The About page has a manual **Check for
updates** button.

Updates are signed, and the updater stays switched off until a signing key exists:
`src-tauri/src/lib.rs` only registers the plugin when `plugins.updater.pubkey` is set. To turn it
on (once):

1. Generate a key pair, choosing a password when asked:
   `npm run tauri signer generate -- -w ~/.tauri/videovault.key`
2. Put the **public** key (`~/.tauri/videovault.key.pub`) in `plugins.updater.pubkey` in
   `src-tauri/tauri.conf.json` and commit it.
3. In GitHub → Settings → Secrets and variables → Actions, add `TAURI_SIGNING_PRIVATE_KEY` (the
   contents of `~/.tauri/videovault.key`) and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`.

From then on the release workflow adds `src-tauri/tauri.updater.conf.json`, which signs the
bundles and publishes `latest.json`. Keep the private key safe and backed up: if you lose it,
installed copies can no longer be updated automatically.

Users can turn update checks off in **Settings → System**. Updating yt-dlp is separate: the app's
own copy in `{app data}/videovault/bin` is checked in the background at most every 12 hours, and
**Settings → Dependencies → Update yt-dlp** forces a check. That copy takes precedence over
Homebrew/apt/winget installs; a binary path set explicitly in Settings wins over both.

## Versioning and releases

Versions follow [Semantic Versioning](https://semver.org): **PATCH** (0.2.1) for fixes, **MINOR**
(0.3.0) for new features, **MAJOR** (1.0.0) for changes that break saved settings or data. The
version lives in `package.json`; `tauri.conf.json` reads it from there and the release script
keeps `src-tauri/Cargo.toml` in step.

To release:

1. Under `## [Unreleased]` in `CHANGELOG.md`, describe what changed. Rename that heading to
   `## [x.y.z] - YYYY-MM-DD`, add a new empty `## [Unreleased]` above it, and commit.
2. `npm run release -- x.y.z`. This checks that the working tree is clean and the changelog entry
   exists, bumps the version, runs the tests, then commits and tags `vx.y.z`.
3. `git push && git push origin vx.y.z`. GitHub Actions builds every installer into a **draft**
   release, with that changelog section as its notes.
4. On the [Releases page](https://github.com/kareraolivier/downloader-app/releases), check the files
   and press **Publish release**. Users with auto-update on get it at their next launch.

## Security model

- **No shell.** yt-dlp and ffmpeg are spawned with explicit argument vectors, never through a
  shell, so a title or path containing quotes, spaces or `;` cannot become a command.
- **Path validation.** Every path that is opened, revealed or written is validated and canonicalized
  by `services::security` first, and filenames are sanitized to a single safe path component.
- **URL validation.** Only `http` and `https` URLs are accepted, on both sides of the IPC boundary.
- **Least-privilege IPC.** `src-tauri/capabilities/default.json` grants only the specific plugin
  permissions the app uses (dialog, notification, clipboard read/write, opener, process, os, and
  scoped filesystem access). Nothing else is reachable from the webview.
- **Local data only.** Settings, history and pending jobs live in your app data folder. Cookies you
  point at are passed to yt-dlp for the site you are downloading from and are never transmitted
  anywhere else.
- **No remote code.** The frontend is bundled at build time; no scripts are fetched at runtime
  beyond the Google Fonts stylesheet referenced by `index.html`.

## Configuration and data locations

| Platform | Location                                                       |
| -------- | -------------------------------------------------------------- |
| macOS    | `~/Library/Application Support/com.videovault.app/videovault/` |
| Windows  | `%APPDATA%\com.videovault.app\videovault\`                     |
| Linux    | `~/.local/share/com.videovault.app/videovault/`                |

That folder holds `settings.json` and the SQLite database with history and pending downloads.
Downloads themselves default to `~/Downloads/VideoVault`.

## Troubleshooting

**"yt-dlp is not installed yet."** The app downloads it on first launch; this needs access to
github.com. Press **Install yt-dlp** in Settings → Dependencies to retry, or set a binary path.

**YouTube fails with "HTTP Error 403: Forbidden".** yt-dlp is out of date or has no JavaScript
runtime. Press **Update yt-dlp**, and check that Settings → Dependencies shows a JavaScript runtime.

**Downloads stop at "Merging…" or audio extraction fails.** ffmpeg is missing. Install it and
re-check dependencies.

**A site returns an extraction error.** yt-dlp changes constantly as sites do. Update it first
(Settings → Dependencies → Update yt-dlp) before filing a bug here.

**A link needs a sign-in.** Export your cookies to a Netscape `cookies.txt` and point Settings →
Network at it.

**Progress looks stuck at 100%.** The download is finished but ffmpeg is still muxing or embedding;
the stage line under the progress bar says which.

## Support

VideoVault is free and open source. If you'd like to help, you can
[sponsor the project on GitHub](https://github.com/sponsors/kareraolivier). Donations pay for code
signing (so the install warnings go away) and keep updates coming. Bug reports and pull requests
are just as welcome.

## License and responsible use

VideoVault is released under the [MIT license](LICENSE) and comes with no warranty of any kind. It
bundles no media and hosts nothing; it automates tools you could run yourself on the command line.

**You are responsible for what you download.** Respect each site's terms of service and the
copyright of the people who made the content. Use VideoVault for your own uploads, for material you
have permission to keep, or for works whose license allows it. Many sites prohibit downloading
outright, and some jurisdictions restrict it even for personal archives. Do not use this software
to redistribute other people's work.

yt-dlp (Unlicense) and ffmpeg (LGPL/GPL) are separate projects with their own licenses and are not
distributed as part of this application.
````
