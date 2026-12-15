# Changelog

All notable changes to VideoVault are listed here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and versions follow
[Semantic Versioning](https://semver.org/). Each release's section becomes its GitHub release notes.

## [Unreleased]

## [0.2.1] - 2026-12-15

### Fixed

- Cancel and Pause now really stop a download. Before, the process doing the actual download
  (and the ffmpeg it started) kept running, and the job could stay on "Downloading" forever.
- Pausing a download while it was still starting no longer gets ignored.
- Analyzing a link and starting a download are fast again. VideoVault now installs the unpacked
  yt-dlp build, which starts in a fraction of a second instead of 10–20 seconds on macOS, and
  analysis no longer lists the whole playlist first.
- The window no longer freezes while a download starts.

### Added

- Pause all and Cancel all on the Downloads page. Each download's Cancel button is now labelled.

### Removed

- Whole-playlist downloads. A link to a video inside a playlist downloads that video only; a
  link to a whole YouTube playlist or channel is refused in batch mode.

## [0.2.0] - 2026-12-14

### Fixed

- YouTube downloads failing with "HTTP Error 403: Forbidden". VideoVault now installs and updates
  its own copy of yt-dlp, verified against the official checksums, and gives yt-dlp a JavaScript
  runtime (deno, Node.js or bun) even when launched from Finder or the Start menu.
- Playlists downloading only their first video.

### Added

- Whole playlists: a playlist link, including a YouTube `watch?v=…&list=…` link, queues every
  video as its own download, in a folder named after the playlist. Works in batch mode too.
- Unlimited simultaneous downloads, now the default. Set any limit you like in Settings.
- In-app update check, and a "Check for updates" button on the About page.
- Linux `.rpm` package, and a Docker script to build the Linux installers from any computer.
- Settings shows which JavaScript runtime yt-dlp uses, and whether yt-dlp is managed by VideoVault.

### Changed

- Without ffmpeg, downloads fall back to single-file formats instead of failing.

## [0.1.0] - 2026-08-01

### Added

- First release.

[Unreleased]: https://github.com/kareraolivier/downloader-app/compare/v0.2.1...HEAD
[0.2.1]: https://github.com/kareraolivier/downloader-app/compare/v0.2.0...v0.2.1
[0.2.0]: https://github.com/kareraolivier/downloader-app/compare/05e1aca...v0.2.0
[0.1.0]: https://github.com/kareraolivier/downloader-app/commit/05e1aca
