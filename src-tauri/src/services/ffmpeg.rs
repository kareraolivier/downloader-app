//! ffmpeg discovery. ffmpeg is required for merging separate audio/video
//! streams, remuxing and audio extraction; yt-dlp is told where to find it via
//! `--ffmpeg-location`.

use std::path::{Path, PathBuf};
use std::time::Duration;

use crate::models::AppSettings;

use super::binaries;
use super::error::{AppError, AppResult};

pub const BINARY_NAME: &str = "ffmpeg";

const VERSION_TIMEOUT: Duration = Duration::from_secs(20);

/// Locates ffmpeg, preferring the path configured in settings.
pub fn resolve_binary(settings: &AppSettings) -> AppResult<PathBuf> {
    binaries::resolve_executable(settings.ffmpeg_path.as_deref(), BINARY_NAME)
}

/// Locates ffmpeg without failing; downloads of pre-muxed single streams work
/// without it.
pub fn find_binary(settings: &AppSettings) -> Option<PathBuf> {
    resolve_binary(settings).ok()
}

/// Extracts the short version string from `ffmpeg -version`.
pub fn version(binary: &Path) -> AppResult<String> {
    let output = binaries::run_capture(binary, &["-version".to_string()], VERSION_TIMEOUT)?;
    if !output.success() {
        return Err(AppError::Ffmpeg(output.failure_message()));
    }
    let first_line = output
        .stdout
        .lines()
        .next()
        .unwrap_or_default()
        .trim()
        .to_string();
    Ok(parse_version(&first_line))
}

/// `ffmpeg version 8.1.2 Copyright (c) …` becomes `8.1.2`.
fn parse_version(first_line: &str) -> String {
    first_line
        .split_whitespace()
        .nth(2)
        .unwrap_or(first_line)
        .to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extracts_version_number() {
        assert_eq!(
            parse_version("ffmpeg version 8.1.2 Copyright (c) 2000-2026 the FFmpeg developers"),
            "8.1.2"
        );
        assert_eq!(
            parse_version("ffmpeg version n7.1-11-g3980415adf Copyright (c) 2000-2024"),
            "n7.1-11-g3980415adf"
        );
        assert_eq!(parse_version("weird output"), "weird output");
    }
}
