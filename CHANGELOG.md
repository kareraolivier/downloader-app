# Changelog

All notable changes to VideoVault are listed here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and versions follow
[Semantic Versioning](https://semver.org/). Each release's section becomes its GitHub release notes.

## [Unreleased]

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

[Unreleased]: https://github.com/kareraolivier/downloader-app/compare/v0.2.0...HEAD
[0.2.0]: https://github.com/kareraolivier/downloader-app/compare/05e1aca...v0.2.0
[0.1.0]: https://github.com/kareraolivier/downloader-app/commit/05e1aca
