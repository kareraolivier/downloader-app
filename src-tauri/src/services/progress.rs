//! Parser for yt-dlp's line-oriented output.
//!
//! Two shapes are understood:
//!   * the machine readable line produced by our `--progress-template`
//!     ([`PROGRESS_MARKER`]), which is preferred because it carries exact byte
//!     counts, and
//!   * the human readable `[download]  45.2% of  12.34MiB at ...` line, used as a
//!     fallback and for the post-processing stages that have no template.

use once_cell::sync::Lazy;
use regex::Regex;

use crate::models::DownloadStage;

/// Prefix of the template line emitted via `--progress-template`.
pub const PROGRESS_MARKER: &str = "VVPROGRESS|";
/// Prefix of the `--print after_move:` line carrying the final file path.
pub const FINAL_PATH_MARKER: &str = "VVFILE|";

/// Structured byte/rate progress for a single download.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct ProgressUpdate {
    /// 0.0–100.0 when known.
    pub pct: Option<f64>,
    pub downloaded_bytes: Option<u64>,
    pub total_bytes: Option<u64>,
    /// True when `total_bytes` came from an estimate rather than Content-Length.
    pub total_is_estimate: bool,
    /// Bytes per second.
    pub speed: Option<f64>,
    /// Seconds remaining.
    pub eta: Option<u64>,
    pub fragment_index: Option<u32>,
    pub fragment_count: Option<u32>,
}

impl ProgressUpdate {
    /// Percentage, derived from byte counts when yt-dlp did not print one.
    pub fn percent(&self) -> Option<f64> {
        if let Some(pct) = self.pct {
            return Some(pct.clamp(0.0, 100.0));
        }
        match (self.downloaded_bytes, self.total_bytes) {
            (Some(done), Some(total)) if total > 0 => {
                Some(((done as f64 / total as f64) * 100.0).clamp(0.0, 100.0))
            }
            _ => match (self.fragment_index, self.fragment_count) {
                (Some(index), Some(count)) if count > 0 => {
                    Some(((index as f64 / count as f64) * 100.0).clamp(0.0, 100.0))
                }
                _ => None,
            },
        }
    }

    fn is_empty(&self) -> bool {
        self.pct.is_none()
            && self.downloaded_bytes.is_none()
            && self.total_bytes.is_none()
            && self.speed.is_none()
            && self.eta.is_none()
            && self.fragment_index.is_none()
    }
}

/// One meaningful event extracted from a yt-dlp output line.
#[derive(Debug, Clone, PartialEq)]
pub enum ParsedLine {
    Progress(ProgressUpdate),
    /// Intermediate file yt-dlp is writing to (may be a `.f137.mp4` part).
    Destination(String),
    /// Authoritative final path, from `--print after_move:filepath`.
    FinalPath(String),
    /// The target file already existed and was skipped.
    AlreadyDownloaded(String),
    StageChange(DownloadStage),
    PlaylistItem {
        index: u32,
        count: u32,
    },
    Error(String),
    Nothing,
}

static PCT_RE: Lazy<Regex> =
    Lazy::new(|| Regex::new(r"(?i)^\[download\]\s+(\d+(?:\.\d+)?)%").unwrap());
static SIZE_RE: Lazy<Regex> =
    Lazy::new(|| Regex::new(r"(?i)\bof\s+(~\s*)?(\d+(?:\.\d+)?)\s*([KMGTP]?i?B)\b").unwrap());
static SPEED_RE: Lazy<Regex> =
    Lazy::new(|| Regex::new(r"(?i)\bat\s+(\d+(?:\.\d+)?)\s*([KMGTP]?i?B)/s").unwrap());
static ETA_RE: Lazy<Regex> =
    Lazy::new(|| Regex::new(r"(?i)\bETA\s+((?:\d+:)?\d+:\d+|\d+s?)\b").unwrap());
static FRAG_RE: Lazy<Regex> = Lazy::new(|| Regex::new(r"(?i)\(frag\s+(\d+)/(\d+)\)").unwrap());
/// Matches both `[download] Destination: path` and the post-processor variant
/// `[VideoRemuxer] Remuxing video from mp4 to mkv; Destination: path`.
static DESTINATION_RE: Lazy<Regex> =
    Lazy::new(|| Regex::new(r"(?i)^\[[^\]]+\].*?Destination:\s+(.+)$").unwrap());
static MERGER_RE: Lazy<Regex> =
    Lazy::new(|| Regex::new(r#"(?i)^\[Merger\]\s+Merging formats into\s+"(.+)"\s*$"#).unwrap());
static ALREADY_RE: Lazy<Regex> =
    Lazy::new(|| Regex::new(r"(?i)^\[download\]\s+(.+?)\s+has already been downloaded").unwrap());
static PLAYLIST_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"(?i)^\[download\]\s+Downloading (?:item|video)\s+(\d+)\s+of\s+(\d+)").unwrap()
});

/// Parses a single line of yt-dlp output.
pub fn parse_line(line: &str) -> ParsedLine {
    let line = line.trim_end_matches(['\r', '\n']).trim();
    if line.is_empty() {
        return ParsedLine::Nothing;
    }

    if let Some(rest) = line.strip_prefix(FINAL_PATH_MARKER) {
        let path = rest.trim();
        if !path.is_empty() && path != "NA" {
            return ParsedLine::FinalPath(path.to_string());
        }
        return ParsedLine::Nothing;
    }

    if let Some(rest) = line.strip_prefix(PROGRESS_MARKER) {
        return match parse_template_fields(rest) {
            Some(update) => ParsedLine::Progress(update),
            None => ParsedLine::Nothing,
        };
    }

    if let Some(caps) = ALREADY_RE.captures(line) {
        return ParsedLine::AlreadyDownloaded(caps[1].trim().to_string());
    }

    if let Some(caps) = PLAYLIST_RE.captures(line) {
        let index = caps[1].parse().unwrap_or(0);
        let count = caps[2].parse().unwrap_or(0);
        return ParsedLine::PlaylistItem { index, count };
    }

    if let Some(caps) = MERGER_RE.captures(line) {
        return ParsedLine::Destination(caps[1].trim().to_string());
    }

    if let Some(caps) = DESTINATION_RE.captures(line) {
        return ParsedLine::Destination(caps[1].trim().to_string());
    }

    if let Some(update) = parse_plain_progress(line) {
        return ParsedLine::Progress(update);
    }

    if let Some(message) = parse_error(line) {
        return ParsedLine::Error(message);
    }

    if let Some(stage) = parse_stage(line) {
        return ParsedLine::StageChange(stage);
    }

    ParsedLine::Nothing
}

/// Parses `VVPROGRESS|<downloaded>|<total>|<estimate>|<speed>|<eta>|<frag>|<frags>`.
fn parse_template_fields(rest: &str) -> Option<ProgressUpdate> {
    let fields: Vec<&str> = rest.split('|').collect();
    let field = |i: usize| fields.get(i).copied().unwrap_or("");

    let total = parse_opt_u64(field(1));
    let estimate = parse_opt_u64(field(2));
    let update = ProgressUpdate {
        pct: None,
        downloaded_bytes: parse_opt_u64(field(0)),
        total_bytes: total.or(estimate),
        total_is_estimate: total.is_none() && estimate.is_some(),
        speed: parse_opt_f64(field(3)),
        eta: parse_opt_u64(field(4)),
        fragment_index: parse_opt_u64(field(5)).map(|v| v as u32),
        fragment_count: parse_opt_u64(field(6)).map(|v| v as u32),
    };

    if update.is_empty() {
        None
    } else {
        Some(update)
    }
}

/// Parses the human readable `[download] …%` line.
pub fn parse_plain_progress(line: &str) -> Option<ProgressUpdate> {
    let pct: f64 = PCT_RE.captures(line)?[1].parse().ok()?;

    let mut update = ProgressUpdate {
        pct: Some(pct.clamp(0.0, 100.0)),
        ..Default::default()
    };

    if let Some(caps) = SIZE_RE.captures(line) {
        update.total_is_estimate = caps.get(1).is_some();
        update.total_bytes = parse_size(&caps[2], &caps[3]);
        if let Some(total) = update.total_bytes {
            update.downloaded_bytes = Some(((total as f64) * pct / 100.0).round() as u64);
        }
    }

    if let Some(caps) = SPEED_RE.captures(line) {
        update.speed = parse_size_f64(&caps[1], &caps[2]);
    }

    if let Some(caps) = ETA_RE.captures(line) {
        update.eta = parse_clock(&caps[1]);
    }

    if let Some(caps) = FRAG_RE.captures(line) {
        update.fragment_index = caps[1].parse().ok();
        update.fragment_count = caps[2].parse().ok();
    }

    Some(update)
}

fn parse_error(line: &str) -> Option<String> {
    let upper = line.to_ascii_uppercase();
    if upper.starts_with("ERROR:") || upper.starts_with("ERROR ") {
        let message = line[5..].trim_start_matches(':').trim();
        if message.is_empty() {
            return Some(line.to_string());
        }
        return Some(message.to_string());
    }
    None
}

fn parse_stage(line: &str) -> Option<DownloadStage> {
    let tag = line
        .strip_prefix('[')?
        .split(']')
        .next()?
        .to_ascii_lowercase();
    let stage = match tag.as_str() {
        "merger" | "videoremuxer" | "videoconvertor" => DownloadStage::Merging,
        "extractaudio" => DownloadStage::ExtractingAudio,
        "embedsubtitle"
        | "embedthumbnail"
        | "metadata"
        | "thumbnailsconvertor"
        | "subtitlesconvertor"
        | "fixupm3u8"
        | "fixupm4a"
        | "movefiles" => DownloadStage::Embedding,
        "download" => DownloadStage::Downloading,
        "info" | "youtube" | "generic" => DownloadStage::Metadata,
        _ => return None,
    };
    Some(stage)
}

/// yt-dlp renders unavailable template fields as `NA` (and older versions as
/// `None`), so those must not be parsed as values.
fn parse_opt_u64(raw: &str) -> Option<u64> {
    let value = parse_opt_f64(raw)?;
    if value < 0.0 {
        return None;
    }
    Some(value.round() as u64)
}

fn parse_opt_f64(raw: &str) -> Option<f64> {
    let trimmed = raw.trim();
    if trimmed.is_empty()
        || trimmed.eq_ignore_ascii_case("na")
        || trimmed.eq_ignore_ascii_case("none")
        || trimmed.eq_ignore_ascii_case("unknown")
        || trimmed == "-"
    {
        return None;
    }
    trimmed.parse::<f64>().ok().filter(|v| v.is_finite())
}

fn unit_multiplier(unit: &str) -> Option<f64> {
    let unit = unit.to_ascii_lowercase();
    let multiplier = match unit.as_str() {
        "b" => 1.0,
        "kb" | "kib" => 1024.0,
        "mb" | "mib" => 1024.0 * 1024.0,
        "gb" | "gib" => 1024.0 * 1024.0 * 1024.0,
        "tb" | "tib" => 1024.0_f64.powi(4),
        "pb" | "pib" => 1024.0_f64.powi(5),
        _ => return None,
    };
    Some(multiplier)
}

/// Converts a yt-dlp size such as `12.34` + `MiB` into bytes.
pub fn parse_size(value: &str, unit: &str) -> Option<u64> {
    parse_size_f64(value, unit).map(|v| v.round() as u64)
}

fn parse_size_f64(value: &str, unit: &str) -> Option<f64> {
    let number: f64 = value.trim().parse().ok()?;
    if !number.is_finite() || number < 0.0 {
        return None;
    }
    Some(number * unit_multiplier(unit)?)
}

/// Converts `MM:SS`, `HH:MM:SS` or `12s` into seconds.
pub fn parse_clock(raw: &str) -> Option<u64> {
    let trimmed = raw.trim().trim_end_matches('s');
    if trimmed.is_empty() {
        return None;
    }
    if !trimmed.contains(':') {
        return trimmed.parse::<u64>().ok();
    }
    let mut seconds: u64 = 0;
    for part in trimmed.split(':') {
        let value: u64 = part.trim().parse().ok()?;
        seconds = seconds.checked_mul(60)?.checked_add(value)?;
    }
    Some(seconds)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn progress(line: &str) -> ProgressUpdate {
        match parse_line(line) {
            ParsedLine::Progress(update) => update,
            other => panic!("expected progress, got {other:?} for {line:?}"),
        }
    }

    #[test]
    fn parses_standard_progress_line() {
        let update = progress("[download]  45.2% of  12.34MiB at  1.23MiB/s ETA 00:08");
        assert_eq!(update.pct, Some(45.2));
        assert_eq!(update.total_bytes, Some(12_939_428));
        assert!(!update.total_is_estimate);
        assert_eq!(update.speed, Some(1.23 * 1024.0 * 1024.0));
        assert_eq!(update.eta, Some(8));
        // Downloaded bytes are derived from the percentage.
        assert_eq!(update.downloaded_bytes, Some(5_848_621));
    }

    #[test]
    fn parses_estimated_size_and_unknown_speed() {
        let update =
            progress("[download]   0.0% of ~ 50.00MiB at Unknown B/s ETA Unknown (frag 0/10)");
        assert_eq!(update.pct, Some(0.0));
        assert_eq!(update.total_bytes, Some(52_428_800));
        assert!(update.total_is_estimate);
        assert_eq!(update.speed, None);
        assert_eq!(update.eta, None);
        assert_eq!(update.fragment_index, Some(0));
        assert_eq!(update.fragment_count, Some(10));
    }

    #[test]
    fn parses_completed_line_with_elapsed_time() {
        let update = progress("[download] 100% of 12.34MiB in 00:05");
        assert_eq!(update.pct, Some(100.0));
        assert_eq!(update.eta, None);

        let update = progress("[download] 100.0% of    9.51MiB in 00:00:01 at 8.13MiB/s");
        assert_eq!(update.pct, Some(100.0));
        assert_eq!(update.speed, Some(8.13 * 1024.0 * 1024.0));
    }

    #[test]
    fn parses_hour_long_eta() {
        let update = progress("[download]   1.0% of 4.00GiB at 512.00KiB/s ETA 02:15:30");
        assert_eq!(update.eta, Some(8130));
        assert_eq!(update.total_bytes, Some(4 * 1024 * 1024 * 1024));
        assert_eq!(update.speed, Some(512.0 * 1024.0));
    }

    #[test]
    fn parses_template_line() {
        let update = progress("VVPROGRESS|1048576|10485760|NA|524288.5|18|3|120");
        assert_eq!(update.downloaded_bytes, Some(1_048_576));
        assert_eq!(update.total_bytes, Some(10_485_760));
        assert!(!update.total_is_estimate);
        assert_eq!(update.speed, Some(524_288.5));
        assert_eq!(update.eta, Some(18));
        assert_eq!(update.fragment_index, Some(3));
        assert_eq!(update.fragment_count, Some(120));
        assert_eq!(update.percent(), Some(10.0));
    }

    #[test]
    fn template_line_falls_back_to_estimated_total() {
        let update = progress("VVPROGRESS|500|NA|1000|NA|NA|NA|NA");
        assert_eq!(update.total_bytes, Some(1000));
        assert!(update.total_is_estimate);
        assert_eq!(update.speed, None);
        assert_eq!(update.percent(), Some(50.0));
    }

    #[test]
    fn template_line_with_no_values_is_ignored() {
        assert_eq!(
            parse_line("VVPROGRESS|NA|NA|NA|NA|NA|NA|NA"),
            ParsedLine::Nothing
        );
    }

    #[test]
    fn parses_destination_and_final_path() {
        assert_eq!(
            parse_line("[download] Destination: /tmp/out/video.f137.mp4"),
            ParsedLine::Destination("/tmp/out/video.f137.mp4".to_string())
        );
        assert_eq!(
            parse_line("[ExtractAudio] Destination: /tmp/out/song.mp3"),
            ParsedLine::Destination("/tmp/out/song.mp3".to_string())
        );
        assert_eq!(
            parse_line("[Merger] Merging formats into \"/tmp/out/video.mp4\""),
            ParsedLine::Destination("/tmp/out/video.mp4".to_string())
        );
        assert_eq!(
            parse_line("VVFILE|/tmp/out/final video.mp4"),
            ParsedLine::FinalPath("/tmp/out/final video.mp4".to_string())
        );
        assert_eq!(parse_line("VVFILE|NA"), ParsedLine::Nothing);
    }

    #[test]
    fn detects_already_downloaded_files() {
        assert_eq!(
            parse_line("[download] /tmp/out/video.mp4 has already been downloaded"),
            ParsedLine::AlreadyDownloaded("/tmp/out/video.mp4".to_string())
        );
    }

    #[test]
    fn detects_playlist_items_and_errors() {
        assert_eq!(
            parse_line("[download] Downloading item 2 of 10"),
            ParsedLine::PlaylistItem {
                index: 2,
                count: 10
            }
        );
        assert_eq!(
            parse_line("ERROR: [youtube] abc: Video unavailable"),
            ParsedLine::Error("[youtube] abc: Video unavailable".to_string())
        );
    }

    #[test]
    fn detects_post_processing_stages() {
        assert_eq!(
            parse_line("[Merger] something else"),
            ParsedLine::StageChange(DownloadStage::Merging)
        );
        assert_eq!(
            parse_line("[EmbedThumbnail] mp4 doesn't support..."),
            ParsedLine::StageChange(DownloadStage::Embedding)
        );
    }

    #[test]
    fn ignores_noise() {
        assert_eq!(parse_line(""), ParsedLine::Nothing);
        assert_eq!(parse_line("   "), ParsedLine::Nothing);
        assert_eq!(
            parse_line("WARNING: Falling back on generic information extractor"),
            ParsedLine::Nothing
        );
    }

    /// Verbatim output of yt-dlp 2026.07.04 with the flags this app passes, for
    /// a download that is remuxed to mkv.
    #[test]
    fn parses_real_video_download_session() {
        let session = [
            "[generic] Extracting URL: http://127.0.0.1:8931/Sample_Clip.mp4",
            "[generic] Sample_Clip: Downloading webpage",
            "[info] Sample_Clip: Downloading 1 format(s): mp4",
            "[download] Destination: /tmp/vvout/My Clip.mp4",
            "VVPROGRESS|1024|451599|NA|NA|NA|NA|NA",
            "VVPROGRESS|31744|451599|NA|27697937.627626378|0|NA|NA",
            "VVPROGRESS|451599|451599|NA|196263961.46471867|0|NA|NA",
            "[VideoRemuxer] Remuxing video from mp4 to mkv; Destination: /tmp/vvout/My Clip.mkv",
            "Deleting original file /tmp/vvout/My Clip.mp4 (pass -k to keep)",
            "VVFILE|/tmp/vvout/My Clip.mkv",
        ];
        let parsed: Vec<ParsedLine> = session.iter().map(|line| parse_line(line)).collect();

        assert_eq!(parsed[0], ParsedLine::StageChange(DownloadStage::Metadata));
        assert_eq!(
            parsed[3],
            ParsedLine::Destination("/tmp/vvout/My Clip.mp4".to_string())
        );

        // First update: byte counts only, no rate yet.
        let ParsedLine::Progress(first) = &parsed[4] else {
            panic!("expected progress, got {:?}", parsed[4]);
        };
        assert_eq!(first.downloaded_bytes, Some(1024));
        assert_eq!(first.total_bytes, Some(451_599));
        assert_eq!(first.speed, None);
        assert!(!first.total_is_estimate);

        // Mid-download: high precision float speed and an ETA of zero.
        let ParsedLine::Progress(mid) = &parsed[5] else {
            panic!("expected progress");
        };
        assert_eq!(mid.speed, Some(27_697_937.627_626_378));
        assert_eq!(mid.eta, Some(0));
        let percent = mid.percent().unwrap();
        assert!(
            (percent - 7.029).abs() < 0.001,
            "unexpected percentage {percent}"
        );

        let ParsedLine::Progress(last) = &parsed[6] else {
            panic!("expected progress");
        };
        assert_eq!(last.percent(), Some(100.0));

        // The remuxer line reports both a stage and the new destination.
        assert_eq!(
            parsed[7],
            ParsedLine::Destination("/tmp/vvout/My Clip.mkv".to_string())
        );
        assert_eq!(parsed[8], ParsedLine::Nothing);
        assert_eq!(
            parsed[9],
            ParsedLine::FinalPath("/tmp/vvout/My Clip.mkv".to_string())
        );
    }

    /// Verbatim output for an audio extraction, where the downloaded container is
    /// replaced by the extracted audio file.
    #[test]
    fn parses_real_audio_extraction_session() {
        assert_eq!(
            parse_line("[download] Destination: /tmp/vvout/Audio Take.mp4"),
            ParsedLine::Destination("/tmp/vvout/Audio Take.mp4".to_string())
        );
        assert_eq!(
            parse_line("[ExtractAudio] Destination: /tmp/vvout/Audio Take.mp3"),
            ParsedLine::Destination("/tmp/vvout/Audio Take.mp3".to_string())
        );
        assert_eq!(
            parse_line("[Metadata] Adding metadata to \"/tmp/vvout/Audio Take.mp3\""),
            ParsedLine::StageChange(DownloadStage::Embedding)
        );
        assert_eq!(
            parse_line("VVFILE|/tmp/vvout/Audio Take.mp3"),
            ParsedLine::FinalPath("/tmp/vvout/Audio Take.mp3".to_string())
        );
    }

    /// Re-running a finished download: yt-dlp skips it and only prints the path.
    #[test]
    fn parses_real_already_downloaded_session() {
        assert_eq!(
            parse_line("[download] /tmp/vvout/My Clip.mkv has already been downloaded"),
            ParsedLine::AlreadyDownloaded("/tmp/vvout/My Clip.mkv".to_string())
        );
        // "Not remuxing" carries no destination and must not be mistaken for one.
        assert_eq!(
            parse_line(
                "[VideoRemuxer] Not remuxing media file \"/tmp/vvout/My Clip.mkv\"; \
already is in target format mkv"
            ),
            ParsedLine::StageChange(DownloadStage::Merging)
        );
        // Total-only update, seen when the file is already complete.
        let ParsedLine::Progress(update) = parse_line("VVPROGRESS|NA|451727") else {
            panic!("expected progress");
        };
        assert_eq!(update.downloaded_bytes, None);
        assert_eq!(update.total_bytes, Some(451_727));
        assert_eq!(update.percent(), None);
    }

    #[test]
    fn clock_parsing_handles_all_shapes() {
        assert_eq!(parse_clock("00:08"), Some(8));
        assert_eq!(parse_clock("01:02:03"), Some(3723));
        assert_eq!(parse_clock("45s"), Some(45));
        assert_eq!(parse_clock("Unknown"), None);
        assert_eq!(parse_clock(""), None);
    }
}
