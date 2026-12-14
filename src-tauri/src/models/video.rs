use serde::{Deserialize, Serialize};
use serde_json::Value;

/// A single downloadable stream reported by yt-dlp.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct VideoFormat {
    pub format_id: String,
    pub ext: String,
    pub resolution: Option<String>,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub fps: Option<f64>,
    pub vcodec: Option<String>,
    pub acodec: Option<String>,
    pub filesize: Option<u64>,
    pub filesize_approx: Option<u64>,
    pub tbr: Option<f64>,
    pub abr: Option<f64>,
    pub format_note: Option<String>,
    pub quality_label: String,
    pub is_audio_only: bool,
    pub is_video_only: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct SubtitleTrack {
    pub lang: String,
    pub name: Option<String>,
    pub ext: Option<String>,
    /// True for machine generated captions (`automatic_captions`).
    pub auto_generated: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct Chapter {
    pub title: String,
    pub start_time: f64,
    pub end_time: Option<f64>,
}

/// Normalized metadata for a single video, derived from `yt-dlp -J`.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct VideoInfo {
    pub id: String,
    pub title: String,
    pub thumbnail: Option<String>,
    pub uploader: Option<String>,
    pub uploader_url: Option<String>,
    /// Duration in seconds.
    pub duration: Option<f64>,
    pub duration_string: Option<String>,
    /// `YYYYMMDD` as reported by yt-dlp.
    pub upload_date: Option<String>,
    pub description: Option<String>,
    pub view_count: Option<u64>,
    pub like_count: Option<u64>,
    pub is_live: bool,
    pub formats: Vec<VideoFormat>,
    pub subtitles: Vec<SubtitleTrack>,
    pub chapters: Vec<Chapter>,
    pub webpage_url: String,
    pub extractor: Option<String>,
    /// Distinct height labels (e.g. `["2160p", "1080p", "720p"]`), highest first.
    pub available_qualities: Vec<String>,
    /// Set when the URL resolved to a playlist.
    pub playlist_title: Option<String>,
    pub playlist_count: Option<u64>,
    /// Every video of the playlist, when the URL points at one. Each entry is
    /// queued as its own download.
    pub playlist_entries: Vec<PlaylistEntry>,
}

/// One video of a playlist, from a flat (`--flat-playlist`) listing.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct PlaylistEntry {
    pub id: String,
    pub url: String,
    pub title: String,
    pub duration: Option<f64>,
    pub thumbnail: Option<String>,
    pub uploader: Option<String>,
}

/// Result of listing a playlist.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct PlaylistExpansion {
    pub title: Option<String>,
    pub entries: Vec<PlaylistEntry>,
}

/// Placeholder titles YouTube keeps in lists for videos that cannot be played.
const UNAVAILABLE_TITLES: [&str; 3] = ["[Private video]", "[Deleted video]", "[Unavailable video]"];

impl PlaylistExpansion {
    /// Reads `yt-dlp -J --flat-playlist` output.
    ///
    /// Nested playlists (a channel's Videos/Shorts tabs) are skipped: an empty
    /// result tells the caller to fall back to one yt-dlp run over the whole URL.
    pub fn from_flat_json(root: &Value) -> Self {
        let is_list = matches!(
            root.get("_type").and_then(Value::as_str),
            Some("playlist") | Some("multi_video")
        );
        if !is_list {
            return Self::default();
        }

        let mut seen = std::collections::HashSet::new();
        let entries = root
            .get("entries")
            .and_then(Value::as_array)
            .map(|entries| {
                entries
                    .iter()
                    .filter_map(PlaylistEntry::from_flat_json)
                    .filter(|entry| seen.insert(entry.url.clone()))
                    .collect()
            })
            .unwrap_or_default();

        Self {
            title: as_string(root.get("title")),
            entries,
        }
    }
}

impl PlaylistEntry {
    fn from_flat_json(value: &Value) -> Option<Self> {
        let obj = value.as_object()?;
        if obj.get("_type").and_then(Value::as_str) == Some("playlist") {
            return None;
        }
        // Channel tabs and nested lists come back as YoutubeTab URL entries.
        if obj.get("ie_key").and_then(Value::as_str) == Some("YoutubeTab") {
            return None;
        }
        let url = as_string(obj.get("webpage_url")).or_else(|| as_string(obj.get("url")))?;
        if !(url.starts_with("https://") || url.starts_with("http://")) {
            return None;
        }
        let title = as_string(obj.get("title")).unwrap_or_else(|| url.clone());
        if UNAVAILABLE_TITLES.contains(&title.as_str()) {
            return None;
        }
        Some(Self {
            id: as_string(obj.get("id")).unwrap_or_default(),
            title,
            duration: as_f64(obj.get("duration")),
            thumbnail: best_thumbnail(obj),
            uploader: as_string(obj.get("uploader")).or_else(|| as_string(obj.get("channel"))),
            url,
        })
    }
}

fn as_string(value: Option<&Value>) -> Option<String> {
    match value {
        Some(Value::String(s)) if !s.is_empty() => Some(s.clone()),
        Some(Value::Number(n)) => Some(n.to_string()),
        _ => None,
    }
}

fn as_u64(value: Option<&Value>) -> Option<u64> {
    match value {
        Some(Value::Number(n)) => n.as_f64().and_then(|f| {
            if f.is_finite() && f >= 0.0 {
                Some(f.round() as u64)
            } else {
                None
            }
        }),
        Some(Value::String(s)) => s.parse::<u64>().ok(),
        _ => None,
    }
}

fn as_f64(value: Option<&Value>) -> Option<f64> {
    match value {
        Some(Value::Number(n)) => n.as_f64().filter(|f| f.is_finite()),
        Some(Value::String(s)) => s.parse::<f64>().ok().filter(|f| f.is_finite()),
        _ => None,
    }
}

/// yt-dlp uses the literal string "none" to mean "this stream has no such track".
fn codec(value: Option<&Value>) -> Option<String> {
    as_string(value).filter(|s| s != "none")
}

fn seconds_to_clock(total: f64) -> String {
    if !total.is_finite() || total < 0.0 {
        return "0:00".to_string();
    }
    let total = total.round() as u64;
    let (h, m, s) = (total / 3600, (total % 3600) / 60, total % 60);
    if h > 0 {
        format!("{h}:{m:02}:{s:02}")
    } else {
        format!("{m}:{s:02}")
    }
}

impl VideoFormat {
    fn from_json(value: &Value) -> Option<Self> {
        let obj = value.as_object()?;
        let format_id = as_string(obj.get("format_id"))?;

        let vcodec = codec(obj.get("vcodec"));
        let acodec = codec(obj.get("acodec"));
        let height = as_u64(obj.get("height")).map(|h| h as u32);
        let width = as_u64(obj.get("width")).map(|w| w as u32);
        let fps = as_f64(obj.get("fps")).filter(|f| *f > 0.0);
        let abr = as_f64(obj.get("abr")).filter(|f| *f > 0.0);
        let tbr = as_f64(obj.get("tbr")).filter(|f| *f > 0.0);
        let format_note = as_string(obj.get("format_note"));

        // Storyboard / manifest-only entries are not downloadable media.
        let ext = as_string(obj.get("ext")).unwrap_or_else(|| "unknown".to_string());
        if ext == "mhtml" {
            return None;
        }

        let is_audio_only = vcodec.is_none() && acodec.is_some();
        let is_video_only = acodec.is_none() && vcodec.is_some();

        let quality_label = if is_audio_only {
            match abr {
                Some(rate) => format!("{}kbps audio", rate.round() as u64),
                None => format_note.clone().unwrap_or_else(|| "audio".to_string()),
            }
        } else if let Some(h) = height {
            match fps {
                Some(f) if f.round() > 30.0 => format!("{}p{}", h, f.round() as u64),
                _ => format!("{h}p"),
            }
        } else {
            format_note
                .clone()
                .or_else(|| as_string(obj.get("resolution")))
                .unwrap_or_else(|| format_id.clone())
        };

        Some(Self {
            format_id,
            ext,
            resolution: as_string(obj.get("resolution")),
            width,
            height,
            fps,
            vcodec,
            acodec,
            filesize: as_u64(obj.get("filesize")),
            filesize_approx: as_u64(obj.get("filesize_approx")),
            tbr,
            abr,
            format_note,
            quality_label,
            is_audio_only,
            is_video_only,
        })
    }
}

impl VideoInfo {
    /// Builds a `VideoInfo` from the raw `yt-dlp -J` document.
    ///
    /// yt-dlp's JSON is only loosely specified and varies per extractor, so every
    /// field is read defensively and missing values degrade to `None` instead of
    /// failing the whole analysis.
    pub fn from_ytdlp_json(root: &Value) -> Self {
        // A playlist URL yields `_type: "playlist"`; use the first entry as the
        // representative video but keep the playlist context.
        let (node, playlist_title, playlist_count) = match root.get("_type").and_then(Value::as_str)
        {
            Some("playlist") | Some("multi_video") => {
                let first = root
                    .get("entries")
                    .and_then(Value::as_array)
                    .and_then(|entries| entries.iter().find(|e| e.is_object()))
                    .cloned()
                    .unwrap_or_else(|| Value::Object(Default::default()));
                let count = as_u64(root.get("playlist_count")).or_else(|| {
                    root.get("entries")
                        .and_then(Value::as_array)
                        .map(|e| e.len() as u64)
                });
                (first, as_string(root.get("title")), count)
            }
            _ => (root.clone(), None, None),
        };

        let obj = node.as_object().cloned().unwrap_or_default();

        let mut formats: Vec<VideoFormat> = obj
            .get("formats")
            .and_then(Value::as_array)
            .map(|arr| arr.iter().filter_map(VideoFormat::from_json).collect())
            .unwrap_or_default();

        // Some extractors expose a single stream at the top level only.
        if formats.is_empty() {
            if let Some(f) = VideoFormat::from_json(&node) {
                formats.push(f);
            }
        }

        formats.sort_by(|a, b| {
            b.height
                .unwrap_or(0)
                .cmp(&a.height.unwrap_or(0))
                .then(
                    b.tbr
                        .unwrap_or(0.0)
                        .partial_cmp(&a.tbr.unwrap_or(0.0))
                        .unwrap_or(std::cmp::Ordering::Equal),
                )
                .then(a.format_id.cmp(&b.format_id))
        });

        let mut available_qualities: Vec<String> = Vec::new();
        for f in formats.iter().filter(|f| !f.is_audio_only) {
            if let Some(h) = f.height {
                let label = format!("{h}p");
                if !available_qualities.contains(&label) {
                    available_qualities.push(label);
                }
            }
        }

        let mut subtitles = Vec::new();
        collect_subtitles(obj.get("subtitles"), false, &mut subtitles);
        collect_subtitles(obj.get("automatic_captions"), true, &mut subtitles);

        let chapters = obj
            .get("chapters")
            .and_then(Value::as_array)
            .map(|arr| {
                arr.iter()
                    .map(|c| {
                        let start = as_f64(c.get("start_time")).unwrap_or(0.0);
                        Chapter {
                            title: as_string(c.get("title"))
                                .unwrap_or_else(|| seconds_to_clock(start)),
                            start_time: start,
                            end_time: as_f64(c.get("end_time")),
                        }
                    })
                    .collect()
            })
            .unwrap_or_default();

        let duration = as_f64(obj.get("duration")).filter(|d| *d > 0.0);
        let webpage_url = as_string(obj.get("webpage_url"))
            .or_else(|| as_string(obj.get("original_url")))
            .or_else(|| as_string(obj.get("url")))
            .unwrap_or_default();

        Self {
            id: as_string(obj.get("id")).unwrap_or_default(),
            title: as_string(obj.get("title"))
                .or_else(|| as_string(obj.get("fulltitle")))
                .unwrap_or_else(|| "Unknown title".to_string()),
            thumbnail: best_thumbnail(&obj),
            uploader: as_string(obj.get("uploader"))
                .or_else(|| as_string(obj.get("channel")))
                .or_else(|| as_string(obj.get("uploader_id"))),
            uploader_url: as_string(obj.get("uploader_url"))
                .or_else(|| as_string(obj.get("channel_url"))),
            duration,
            duration_string: as_string(obj.get("duration_string"))
                .or_else(|| duration.map(seconds_to_clock)),
            upload_date: as_string(obj.get("upload_date")),
            description: as_string(obj.get("description")),
            view_count: as_u64(obj.get("view_count")),
            like_count: as_u64(obj.get("like_count")),
            is_live: obj.get("is_live").and_then(Value::as_bool).unwrap_or(false),
            formats,
            subtitles,
            chapters,
            webpage_url,
            extractor: as_string(obj.get("extractor_key"))
                .or_else(|| as_string(obj.get("extractor"))),
            available_qualities,
            playlist_title,
            playlist_count,
            playlist_entries: Vec::new(),
        }
    }
}

fn collect_subtitles(value: Option<&Value>, auto: bool, out: &mut Vec<SubtitleTrack>) {
    let Some(map) = value.and_then(Value::as_object) else {
        return;
    };
    for (lang, tracks) in map {
        if out
            .iter()
            .any(|t| t.lang == *lang && t.auto_generated == auto)
        {
            continue;
        }
        let first = tracks.as_array().and_then(|a| a.first());
        out.push(SubtitleTrack {
            lang: lang.clone(),
            name: first.and_then(|t| as_string(t.get("name"))),
            ext: first.and_then(|t| as_string(t.get("ext"))),
            auto_generated: auto,
        });
    }
}

fn best_thumbnail(obj: &serde_json::Map<String, Value>) -> Option<String> {
    if let Some(url) = as_string(obj.get("thumbnail")) {
        return Some(url);
    }
    let thumbs = obj.get("thumbnails")?.as_array()?;
    thumbs
        .iter()
        .filter(|t| as_string(t.get("url")).is_some())
        .max_by_key(|t| {
            (
                as_f64(t.get("preference")).unwrap_or(-1000.0) as i64,
                as_u64(t.get("width")).unwrap_or(0),
            )
        })
        .and_then(|t| as_string(t.get("url")))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn parses_minimal_document() {
        let info = VideoInfo::from_ytdlp_json(&json!({
            "id": "abc123",
            "title": "Example Video",
            "webpage_url": "https://example.com/watch?v=abc123",
            "duration": 125.0,
            "extractor_key": "Youtube",
            "thumbnails": [
                { "url": "https://img/small.jpg", "width": 120, "preference": -10 },
                { "url": "https://img/large.jpg", "width": 1280, "preference": 0 }
            ],
            "formats": [
                {
                    "format_id": "137", "ext": "mp4", "height": 1080, "width": 1920,
                    "fps": 30, "vcodec": "avc1.640028", "acodec": "none", "filesize": 12345
                },
                {
                    "format_id": "140", "ext": "m4a", "vcodec": "none",
                    "acodec": "mp4a.40.2", "abr": 128.0
                },
                {
                    "format_id": "sb0", "ext": "mhtml", "vcodec": "none", "acodec": "none"
                }
            ]
        }));

        assert_eq!(info.title, "Example Video");
        assert_eq!(info.duration_string.as_deref(), Some("2:05"));
        assert_eq!(info.thumbnail.as_deref(), Some("https://img/large.jpg"));
        // The storyboard format is dropped.
        assert_eq!(info.formats.len(), 2);
        assert_eq!(info.available_qualities, vec!["1080p".to_string()]);

        let video = &info.formats[0];
        assert_eq!(video.quality_label, "1080p");
        assert!(video.is_video_only);
        assert!(!video.is_audio_only);

        let audio = &info.formats[1];
        assert_eq!(audio.quality_label, "128kbps audio");
        assert!(audio.is_audio_only);
    }

    #[test]
    fn labels_high_framerate_video() {
        let info = VideoInfo::from_ytdlp_json(&json!({
            "title": "HFR",
            "formats": [{
                "format_id": "315", "ext": "webm", "height": 2160, "fps": 59.94,
                "vcodec": "vp9", "acodec": "none"
            }]
        }));
        assert_eq!(info.formats[0].quality_label, "2160p60");
    }

    #[test]
    fn unwraps_playlist_to_first_entry() {
        let info = VideoInfo::from_ytdlp_json(&json!({
            "_type": "playlist",
            "title": "My Playlist",
            "playlist_count": 3,
            "entries": [
                { "id": "one", "title": "First", "webpage_url": "https://example.com/1" },
                { "id": "two", "title": "Second" }
            ]
        }));
        assert_eq!(info.title, "First");
        assert_eq!(info.playlist_title.as_deref(), Some("My Playlist"));
        assert_eq!(info.playlist_count, Some(3));
    }

    #[test]
    fn collects_manual_and_automatic_subtitles() {
        let info = VideoInfo::from_ytdlp_json(&json!({
            "title": "Subs",
            "subtitles": { "en": [{ "ext": "vtt", "name": "English" }] },
            "automatic_captions": { "fr": [{ "ext": "vtt" }] }
        }));
        assert_eq!(info.subtitles.len(), 2);
        assert!(info
            .subtitles
            .iter()
            .any(|s| s.lang == "en" && !s.auto_generated));
        assert!(info
            .subtitles
            .iter()
            .any(|s| s.lang == "fr" && s.auto_generated));
    }

    #[test]
    fn flat_playlist_lists_playable_videos_once() {
        let expansion = PlaylistExpansion::from_flat_json(&json!({
            "_type": "playlist",
            "title": "Mix",
            "entries": [
                {
                    "_type": "url", "ie_key": "Youtube", "id": "a",
                    "url": "https://www.youtube.com/watch?v=a", "title": "A", "duration": 61,
                    "uploader": "Someone",
                    "thumbnails": [{ "url": "https://i.ytimg.com/a.jpg", "width": 336 }]
                },
                { "_type": "url", "id": "b", "url": "https://www.youtube.com/watch?v=b", "title": "[Private video]" },
                { "_type": "url", "id": "a", "url": "https://www.youtube.com/watch?v=a", "title": "A again" },
                { "_type": "url", "ie_key": "YoutubeTab", "url": "https://www.youtube.com/@x/videos" },
                { "_type": "url", "id": "c", "url": "javascript:alert(1)" },
                { "_type": "url", "id": "d", "url": "https://www.youtube.com/watch?v=d" }
            ]
        }));
        assert_eq!(expansion.title.as_deref(), Some("Mix"));
        assert_eq!(expansion.entries.len(), 2);
        let first = &expansion.entries[0];
        assert_eq!(first.url, "https://www.youtube.com/watch?v=a");
        assert_eq!(first.title, "A");
        assert_eq!(first.duration, Some(61.0));
        assert_eq!(first.uploader.as_deref(), Some("Someone"));
        assert_eq!(
            first.thumbnail.as_deref(),
            Some("https://i.ytimg.com/a.jpg")
        );
        // Missing titles fall back to the URL.
        assert_eq!(
            expansion.entries[1].title,
            "https://www.youtube.com/watch?v=d"
        );
    }

    #[test]
    fn flat_listing_of_a_single_video_is_empty() {
        let expansion = PlaylistExpansion::from_flat_json(&json!({ "id": "x", "title": "Video" }));
        assert!(expansion.entries.is_empty());
        assert!(expansion.title.is_none());
    }
}
