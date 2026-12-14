#!/usr/bin/env bash
# Create community contribution issues for VideoVault / downloader-app.
# Usage:
#   gh auth login
#   ./scripts/create-community-issues.sh
set -euo pipefail

REPO="${REPO:-kareraolivier/downloader-app}"
export PATH="/opt/homebrew/bin:$PATH"

echo "Creating labels on $REPO..."
create_label() {
  local name="$1" color="$2" desc="$3"
  gh label create "$name" --repo "$REPO" --color "$color" --description "$desc" 2>/dev/null \
    || gh label edit "$name" --repo "$REPO" --color "$color" --description "$desc" 2>/dev/null \
    || true
}

create_label "good first issue" "7057ff" "Friendly for first-time contributors"
create_label "enhancement" "a2eeef" "New feature or improvement"
create_label "bug" "d73a4a" "Something isn't working"
create_label "documentation" "0075ca" "Docs, README, guides"
create_label "help wanted" "008672" "Extra attention is needed"
create_label "rust" "dea584" "Rust / Tauri backend"
create_label "frontend" "61dafb" "React / TypeScript UI"
create_label "packaging" "fbca04" "Build, installers, distribution"
create_label "security" "ee0707" "Security related"

create_issue() {
  local title="$1"
  shift
  local labels="$1"
  shift
  local body="$1"
  echo "→ $title"
  gh issue create --repo "$REPO" --title "$title" --label "$labels" --body "$body"
}

create_issue "Bundle yt-dlp and ffmpeg as Tauri sidecars" "enhancement,packaging,help wanted,rust" "$(cat <<'EOF'
## Summary
Today users must install `yt-dlp` and `ffmpeg` themselves (e.g. Homebrew). For a real open-source desktop app, the macOS DMG / Windows installer / Linux AppImage should ideally work out of the box.

## Why
Many users install from a DMG and never open a terminal. Missing dependencies currently block downloads and only show a banner.

## Proposed approach
1. Ship platform-specific `yt-dlp` and `ffmpeg` binaries as [Tauri external binaries / sidecars](https://v2.tauri.app/develop/sidecar/).
2. Prefer bundled binaries; fall back to system PATH / Settings overrides.
3. Document license implications (ffmpeg LGPL/GPL) in README and About.
4. Add a Settings toggle: “Use bundled binaries” vs “Use system binaries”.
5. CI: download or build sidecars per OS in `release.yml`.

## Acceptance criteria
- [ ] Fresh install on macOS/Windows/Linux can analyze + download without Homebrew/apt
- [ ] User can still override paths in Settings
- [ ] README explains bundled vs system binaries and licenses
- [ ] Release artifacts do not grow unreasonably without documenting size impact

## Skills useful
Rust, Tauri v2 packaging, CI
EOF
)"

create_issue "Enable auto-updates for GitHub Releases" "enhancement,packaging,documentation" "$(cat <<'EOF'
## Summary
The updater plugin is wired but disabled (`pubkey` is empty). Point it at this repo and document the release flow so installed apps can update from GitHub Releases.

## Current state
- Endpoint still references a placeholder org in `src-tauri/tauri.conf.json`
- `plugins.updater.pubkey` is `""`, so the plugin is not registered at startup
- `.github/workflows/release.yml` already builds with `tauri-apps/tauri-action`

## Tasks
1. Generate a Tauri updater keypair and document where the **public** key goes (never commit the private key).
2. Set `plugins.updater.endpoints` to:
   `https://github.com/kareraolivier/downloader-app/releases/latest/download/latest.json`
3. Document GitHub Secrets: `TAURI_SIGNING_PRIVATE_KEY`, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`
4. Optionally add an in-app “Check for updates” button on Settings / About when the updater is active
5. Verify a `v*` tag produces `latest.json` and that a previous build detects it

## Acceptance criteria
- [ ] Built app can check for updates against this repository’s releases
- [ ] README Auto-update section matches the real repo URL and steps
- [ ] Private key is only in CI secrets / local secure storage

## Skills useful
Tauri updater, GitHub Actions, docs
EOF
)"

create_issue "Safer pause during ffmpeg merge/remux" "bug,rust,enhancement" "$(cat <<'EOF'
## Summary
Pause currently kills the yt-dlp child with a hard kill. If the job is in the merge/remux stage, ffmpeg can be left mid-write and `--continue` may not repair the output.

## Context
See download manager pause path in `src-tauri/src/state/download_manager.rs`. Progress parsing already distinguishes stages (`merging`, `extractingaudio`, etc.).

## Proposed approach
1. If stage is downloadable bytes → pause as today (kill + resume with `--continue`).
2. If stage is merge/remux/embed → either:
   - disallow Pause and show “Wait for merge to finish”, or
   - send SIGTERM first, wait briefly, then SIGKILL; mark job failed-with-retry if output is corrupt
3. Add regression tests around stage-gated pause behavior

## Acceptance criteria
- [ ] Pausing mid-download still resumes correctly
- [ ] Pausing mid-merge does not leave a silently corrupt “completed” file
- [ ] UI copy explains when pause is unavailable

## Skills useful
Rust, process management, yt-dlp/ffmpeg pipeline knowledge
EOF
)"

create_issue "Add CONTRIBUTING.md and issue / PR templates" "documentation,good first issue" "$(cat <<'EOF'
## Summary
Help new contributors know how to set up the project, code style, and how to open good PRs.

## Deliverables
1. `CONTRIBUTING.md` covering:
   - Prerequisites (Node, Rust, yt-dlp, ffmpeg)
   - `npm install`, `npm run tauri:dev`
   - `npm test`, `cargo test` in `src-tauri`
   - Branch / commit / PR expectations
   - Code of conduct link (optional: add Contributor Covenant)
2. `.github/ISSUE_TEMPLATE/` for bug report + feature request
3. `.github/PULL_REQUEST_TEMPLATE.md` with summary + test plan checklist

## Acceptance criteria
- [ ] A new contributor can go from clone → running app using only CONTRIBUTING.md
- [ ] Opening a new issue offers bug/feature templates

## Skills useful
Technical writing, GitHub community files
EOF
)"

create_issue "Internationalization (i18n) for UI strings" "enhancement,frontend,help wanted" "$(cat <<'EOF'
## Summary
Settings already has a `language` field, but the UI strings are hardcoded English. Add a real i18n layer so the community can translate VideoVault.

## Proposed approach
1. Pick a lightweight library (e.g. `i18next` + `react-i18next`, or similar)
2. Extract user-visible strings from pages/components into locale JSON files
3. Wire Settings → Language to switch locale at runtime
4. Start with `en`; add one extra locale (e.g. `fr` or `es`) as proof
5. Document how translators add a language

## Acceptance criteria
- [ ] Changing language in Settings updates the main navigation and Home page
- [ ] Missing keys fall back to English
- [ ] README or CONTRIBUTING explains how to add a locale

## Skills useful
React, TypeScript, i18n
EOF
)"

create_issue "Playlist picker UI before batch download" "enhancement,frontend,good first issue" "$(cat <<'EOF'
## Summary
Playlist / batch download exists, but users would benefit from reviewing playlist entries (title, duration, thumbnail) and selecting which items to queue before starting.

## Proposed UX
1. When analyze detects `playlist_title` / `playlist_count`, show a playlist panel
2. List entries with checkbox select-all / select-none
3. “Queue selected” starts downloads with concurrency limits from Settings
4. Preserve existing single-video analyze flow

## Notes
Backend may need a command to fetch playlist flat entries via yt-dlp (`--flat-playlist -J`) if not already exposed. Check `analyze_url` behavior first.

## Acceptance criteria
- [ ] User can preview playlist items and choose a subset
- [ ] Selected items appear in Downloads queue
- [ ] Works with concurrent download setting

## Skills useful
React, Tauri IPC, yt-dlp JSON
EOF
)"

create_issue "Fix Playwright e2e smoke tests on Apple Silicon" "bug,frontend,good first issue" "$(cat <<'EOF'
## Summary
Playwright is configured, but local runs can fail on Apple Silicon when the browser binary arch doesn’t match the runner (`mac-arm64` vs `mac-x64`).

## Tasks
1. Reproduce with `npx playwright install` + `npm run test:e2e`
2. Pin / document the correct install command for arm64 Macs
3. Ensure CI (`ci.yml`) installs browsers in a way that works on `macos-latest`
4. Keep smoke tests minimal (app shell loads, nav works) — full Tauri e2e can be a follow-up

## Acceptance criteria
- [ ] `npm run test:e2e` passes on an M1/M2/M3 Mac after following docs
- [ ] CI e2e job is green or clearly marked optional with reason

## Skills useful
Playwright, CI, macOS tooling
EOF
)"

create_issue "Windows and Linux packaging verification checklist" "packaging,documentation,help wanted" "$(cat <<'EOF'
## Summary
`tauri.conf.json` targets NSIS/MSI and AppImage/deb, and CI builds them, but we need real-machine verification notes from Windows and Linux contributors.

## Deliverables
1. A `docs/packaging.md` (or README section) with:
   - Build commands per OS
   - Where artifacts land
   - Runtime deps (webview, yt-dlp, ffmpeg)
   - Known issues
2. Checklist issue comments from contributors who tested:
   - [ ] Windows 11 NSIS install + first download
   - [ ] Windows MSI
   - [ ] Ubuntu AppImage
   - [ ] Ubuntu/Debian `.deb`
3. File bugs for anything broken found during verification

## Skills useful
Windows/Linux desktop packaging, technical writing
EOF
)"

create_issue "Accessible keyboard navigation and focus states" "enhancement,frontend,good first issue" "$(cat <<'EOF'
## Summary
VideoVault already has some shortcuts. Improve full-keyboard usability and visible focus rings so the app is nicer for power users and accessibility.

## Tasks
1. Audit Home / Downloads / History / Settings for tab order
2. Ensure focus rings meet contrast on dark theme
3. Add shortcuts help dialog (`?` or `Cmd+/`)
4. Ensure dialogs trap focus and restore focus on close
5. Announce important status changes politely (aria-live for download complete toasts where needed)

## Acceptance criteria
- [ ] Can analyze a URL and start a download without a mouse
- [ ] Focus is always visible
- [ ] Shortcut cheat sheet is discoverable from the UI

## Skills useful
React, a11y, CSS
EOF
)"

create_issue "Download history export / import (JSON)" "enhancement,frontend,rust,good first issue" "$(cat <<'EOF'
## Summary
Let users export download history (and optionally re-import) for backup or moving machines.

## Proposed approach
- Backend commands: `export_history(path)` / `import_history(path)`
- Frontend: buttons on History page using native save/open dialogs
- Format: JSON array of `HistoryEntry`
- Import should skip duplicates by id or offer merge strategy

## Acceptance criteria
- [ ] Export creates a valid JSON file
- [ ] Import restores entries searchable in History
- [ ] Invalid files show a clear error toast

## Skills useful
Rust (rusqlite), React, Tauri dialogs
EOF
)"

create_issue "Disk space warning improvements and low-space mode" "enhancement,frontend,rust" "$(cat <<'EOF'
## Summary
Pre-flight disk checks exist. Improve UX when space is low: clearer warnings, estimated size vs free space, and optional “download anyway”.

## Tasks
1. Surface free space vs estimated size on the confirm dialog (Home)
2. Warn in Downloads when free space drops below a threshold mid-queue
3. Settings: configurable minimum free space (e.g. 1 GB reserve)
4. Pause the queue automatically when free space is critically low (optional)

## Acceptance criteria
- [ ] User sees human-readable free/needed sizes before queueing
- [ ] Critical low space is obvious and actionable
- [ ] Unit tests for size formatting / threshold helpers

## Skills useful
React, Rust disk space APIs already in backend
EOF
)"

create_issue "Add Code of Conduct and SECURITY.md" "documentation,security,good first issue" "$(cat <<'EOF'
## Summary
Standard open-source community files for a public GitHub project.

## Deliverables
1. `CODE_OF_CONDUCT.md` (Contributor Covenant 2.1 is fine)
2. `SECURITY.md` with:
   - How to report vulnerabilities privately
   - What is in scope (IPC, path traversal, command injection, updater signing)
   - What is out of scope (site ToS circumvention requests, etc.)
3. Link both from README

## Acceptance criteria
- [ ] Files exist at repo root
- [ ] README links to them
- [ ] Security contact method is clear (even if it’s “open a private advisory”)

## Skills useful
Docs, open-source community norms
EOF
)"

echo ""
echo "Done. View issues: https://github.com/$REPO/issues"
