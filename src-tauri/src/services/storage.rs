//! Persistence: SQLite for download history and crash recovery, plus a JSON
//! file for settings.
//!
//! Layout under the app data directory:
//! ```text
//! {app_data}/videovault/history.db
//! {app_data}/videovault/settings.json
//! ```

use std::path::{Path, PathBuf};
use std::str::FromStr;

use chrono::{DateTime, Utc};
use parking_lot::Mutex;
use rusqlite::{params, Connection, OptionalExtension, Row};

use crate::models::download::PersistedJob;
use crate::models::{AppSettings, DownloadStatus, HistoryEntry};

use super::error::AppResult;

pub const DB_FILE: &str = "history.db";
pub const SETTINGS_FILE: &str = "settings.json";

/// Default cap for history queries so a huge library cannot stall the UI.
const DEFAULT_HISTORY_LIMIT: i64 = 1000;

pub struct Storage {
    dir: PathBuf,
    conn: Mutex<Connection>,
}

impl Storage {
    /// Opens (creating if needed) the database inside `dir`.
    pub fn new(dir: impl Into<PathBuf>) -> AppResult<Self> {
        let dir = dir.into();
        std::fs::create_dir_all(&dir)?;
        let conn = Connection::open(dir.join(DB_FILE))?;
        // WAL keeps reads from blocking the writer thread that records progress.
        conn.pragma_update(None, "journal_mode", "WAL")?;
        conn.pragma_update(None, "synchronous", "NORMAL")?;
        conn.pragma_update(None, "foreign_keys", "ON")?;

        let storage = Self {
            dir,
            conn: Mutex::new(conn),
        };
        storage.migrate()?;
        Ok(storage)
    }

    fn migrate(&self) -> AppResult<()> {
        let conn = self.conn.lock();
        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS history (
                id            TEXT PRIMARY KEY,
                title         TEXT NOT NULL,
                url           TEXT NOT NULL,
                thumbnail     TEXT,
                uploader      TEXT,
                extractor     TEXT,
                file_path     TEXT,
                file_size     INTEGER,
                duration      REAL,
                format        TEXT,
                quality       TEXT,
                status        TEXT NOT NULL,
                error         TEXT,
                downloaded_at TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_history_downloaded_at
                ON history (downloaded_at DESC);
            CREATE INDEX IF NOT EXISTS idx_history_title ON history (title);

            CREATE TABLE IF NOT EXISTS pending_downloads (
                id         TEXT PRIMARY KEY,
                payload    TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );",
        )?;
        Ok(())
    }

    pub fn dir(&self) -> &Path {
        &self.dir
    }

    // ---------------------------------------------------------------- history

    /// Inserts or replaces a history row.
    pub fn add_history(&self, entry: &HistoryEntry) -> AppResult<()> {
        let conn = self.conn.lock();
        conn.execute(
            "INSERT INTO history (
                id, title, url, thumbnail, uploader, extractor, file_path, file_size,
                duration, format, quality, status, error, downloaded_at
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)
            ON CONFLICT(id) DO UPDATE SET
                title = excluded.title,
                url = excluded.url,
                thumbnail = excluded.thumbnail,
                uploader = excluded.uploader,
                extractor = excluded.extractor,
                file_path = excluded.file_path,
                file_size = excluded.file_size,
                duration = excluded.duration,
                format = excluded.format,
                quality = excluded.quality,
                status = excluded.status,
                error = excluded.error,
                downloaded_at = excluded.downloaded_at",
            params![
                entry.id,
                entry.title,
                entry.url,
                entry.thumbnail,
                entry.uploader,
                entry.extractor,
                entry.file_path,
                entry.file_size.map(|v| v as i64),
                entry.duration,
                entry.format,
                entry.quality,
                entry.status.as_str(),
                entry.error,
                entry.downloaded_at.to_rfc3339(),
            ],
        )?;
        Ok(())
    }

    /// Returns history newest first, optionally filtered by a search term that
    /// matches the title, uploader or URL.
    pub fn list_history(&self, query: Option<&str>) -> AppResult<Vec<HistoryEntry>> {
        let conn = self.conn.lock();
        let term = query
            .map(str::trim)
            .filter(|q| !q.is_empty())
            .map(escape_like);

        let mut entries = Vec::new();
        match term {
            Some(term) => {
                let pattern = format!("%{term}%");
                let mut stmt = conn.prepare(
                    "SELECT id, title, url, thumbnail, uploader, extractor, file_path,
                            file_size, duration, format, quality, status, error, downloaded_at
                     FROM history
                     WHERE title LIKE ?1 ESCAPE '\\'
                        OR url LIKE ?1 ESCAPE '\\'
                        OR IFNULL(uploader, '') LIKE ?1 ESCAPE '\\'
                     ORDER BY downloaded_at DESC
                     LIMIT ?2",
                )?;
                let rows = stmt.query_map(params![pattern, DEFAULT_HISTORY_LIMIT], row_to_entry)?;
                for row in rows {
                    entries.push(row?);
                }
            }
            None => {
                let mut stmt = conn.prepare(
                    "SELECT id, title, url, thumbnail, uploader, extractor, file_path,
                            file_size, duration, format, quality, status, error, downloaded_at
                     FROM history
                     ORDER BY downloaded_at DESC
                     LIMIT ?1",
                )?;
                let rows = stmt.query_map(params![DEFAULT_HISTORY_LIMIT], row_to_entry)?;
                for row in rows {
                    entries.push(row?);
                }
            }
        }

        // `file_exists` is a live filesystem fact, not something worth storing.
        for entry in &mut entries {
            entry.file_exists = entry
                .file_path
                .as_ref()
                .map(|p| Path::new(p).exists())
                .unwrap_or(false);
        }
        Ok(entries)
    }

    pub fn get_history(&self, id: &str) -> AppResult<Option<HistoryEntry>> {
        let conn = self.conn.lock();
        let entry = conn
            .query_row(
                "SELECT id, title, url, thumbnail, uploader, extractor, file_path,
                        file_size, duration, format, quality, status, error, downloaded_at
                 FROM history WHERE id = ?1",
                params![id],
                row_to_entry,
            )
            .optional()?;
        Ok(entry)
    }

    /// Deletes one row; returns false when the id was unknown.
    pub fn delete_history(&self, id: &str) -> AppResult<bool> {
        let conn = self.conn.lock();
        let affected = conn.execute("DELETE FROM history WHERE id = ?1", params![id])?;
        Ok(affected > 0)
    }

    /// Empties the history table and returns the number of rows removed.
    pub fn clear_history(&self) -> AppResult<usize> {
        let conn = self.conn.lock();
        let affected = conn.execute("DELETE FROM history", [])?;
        Ok(affected)
    }

    // ------------------------------------------------------- crash recovery

    /// Records an in-flight job so it can be recovered after a crash.
    pub fn save_pending(&self, job: &PersistedJob) -> AppResult<()> {
        let payload = serde_json::to_string(job)?;
        let conn = self.conn.lock();
        conn.execute(
            "INSERT INTO pending_downloads (id, payload, updated_at) VALUES (?1, ?2, ?3)
             ON CONFLICT(id) DO UPDATE SET payload = excluded.payload,
                                          updated_at = excluded.updated_at",
            params![job.id, payload, Utc::now().to_rfc3339()],
        )?;
        Ok(())
    }

    pub fn delete_pending(&self, id: &str) -> AppResult<()> {
        let conn = self.conn.lock();
        conn.execute("DELETE FROM pending_downloads WHERE id = ?1", params![id])?;
        Ok(())
    }

    /// Loads recoverable jobs, dropping any row whose payload no longer parses.
    pub fn list_pending(&self) -> AppResult<Vec<PersistedJob>> {
        let conn = self.conn.lock();
        let mut stmt =
            conn.prepare("SELECT id, payload FROM pending_downloads ORDER BY updated_at ASC")?;
        let rows = stmt.query_map([], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
        })?;

        let mut jobs = Vec::new();
        let mut stale = Vec::new();
        for row in rows {
            let (id, payload) = row?;
            match serde_json::from_str::<PersistedJob>(&payload) {
                Ok(job) => jobs.push(job),
                Err(_) => stale.push(id),
            }
        }
        for id in stale {
            let _ = conn.execute("DELETE FROM pending_downloads WHERE id = ?1", params![id]);
        }
        Ok(jobs)
    }

    // --------------------------------------------------------------- settings

    pub fn settings_path(&self) -> PathBuf {
        self.dir.join(SETTINGS_FILE)
    }

    /// Loads settings, falling back to defaults when the file is missing or
    /// corrupt. A corrupt file is preserved as `settings.json.bak`.
    pub fn load_settings(&self) -> AppSettings {
        let path = self.settings_path();
        let mut settings = match std::fs::read_to_string(&path) {
            Ok(raw) => match serde_json::from_str::<AppSettings>(&raw) {
                Ok(settings) => settings,
                Err(_) => {
                    let _ = std::fs::rename(&path, path.with_extension("json.bak"));
                    AppSettings::default()
                }
            },
            Err(_) => AppSettings::default(),
        };
        settings.normalize();
        settings
    }

    /// Writes settings atomically so a crash mid-write cannot truncate the file.
    pub fn save_settings(&self, settings: &AppSettings) -> AppResult<()> {
        std::fs::create_dir_all(&self.dir)?;
        let path = self.settings_path();
        let temp = path.with_extension("json.tmp");
        let json = serde_json::to_string_pretty(settings)?;
        std::fs::write(&temp, json)?;
        std::fs::rename(&temp, &path)?;
        Ok(())
    }
}

fn row_to_entry(row: &Row<'_>) -> rusqlite::Result<HistoryEntry> {
    let downloaded_at: String = row.get(13)?;
    Ok(HistoryEntry {
        id: row.get(0)?,
        title: row.get(1)?,
        url: row.get(2)?,
        thumbnail: row.get(3)?,
        uploader: row.get(4)?,
        extractor: row.get(5)?,
        file_path: row.get(6)?,
        file_size: row.get::<_, Option<i64>>(7)?.map(|v| v.max(0) as u64),
        duration: row.get(8)?,
        format: row.get(9)?,
        quality: row.get(10)?,
        status: DownloadStatus::from_str(&row.get::<_, String>(11)?)
            .unwrap_or(DownloadStatus::Completed),
        error: row.get(12)?,
        downloaded_at: parse_timestamp(&downloaded_at),
        file_exists: false,
    })
}

fn parse_timestamp(raw: &str) -> DateTime<Utc> {
    DateTime::parse_from_rfc3339(raw)
        .map(|dt| dt.with_timezone(&Utc))
        .unwrap_or_else(|_| Utc::now())
}

/// Escapes LIKE wildcards so a search for `100%` does not match everything.
fn escape_like(term: &str) -> String {
    term.replace('\\', "\\\\")
        .replace('%', "\\%")
        .replace('_', "\\_")
}

/// Resolves the app data directory, creating it if needed.
pub fn resolve_data_dir(base: Option<PathBuf>) -> PathBuf {
    let base = base
        .or_else(dirs::data_dir)
        .unwrap_or_else(std::env::temp_dir);
    base.join("videovault")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::{DownloadOptions, Theme};

    fn storage() -> (tempfile::TempDir, Storage) {
        let temp = tempfile::tempdir().unwrap();
        let storage = Storage::new(temp.path()).unwrap();
        (temp, storage)
    }

    fn entry(id: &str, title: &str) -> HistoryEntry {
        HistoryEntry {
            id: id.to_string(),
            title: title.to_string(),
            url: format!("https://example.com/{id}"),
            thumbnail: None,
            uploader: Some("Some Channel".to_string()),
            extractor: Some("Generic".to_string()),
            file_path: None,
            file_size: Some(1234),
            duration: Some(61.0),
            format: Some("mp4".to_string()),
            quality: Some("1080p".to_string()),
            status: DownloadStatus::Completed,
            error: None,
            downloaded_at: Utc::now(),
            file_exists: false,
        }
    }

    #[test]
    fn creates_database_and_settings_paths() {
        let (temp, storage) = storage();
        assert!(temp.path().join(DB_FILE).exists());
        assert_eq!(storage.settings_path(), temp.path().join(SETTINGS_FILE));
    }

    #[test]
    fn history_crud_round_trip() {
        let (_temp, storage) = storage();
        storage.add_history(&entry("a", "First Video")).unwrap();
        storage.add_history(&entry("b", "Second Video")).unwrap();

        let all = storage.list_history(None).unwrap();
        assert_eq!(all.len(), 2);

        let found = storage.list_history(Some("second")).unwrap();
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].id, "b");

        assert_eq!(
            storage.get_history("a").unwrap().unwrap().title,
            "First Video"
        );
        assert!(storage.get_history("missing").unwrap().is_none());

        assert!(storage.delete_history("a").unwrap());
        assert!(!storage.delete_history("a").unwrap());
        assert_eq!(storage.list_history(None).unwrap().len(), 1);

        assert_eq!(storage.clear_history().unwrap(), 1);
        assert!(storage.list_history(None).unwrap().is_empty());
    }

    #[test]
    fn upsert_replaces_existing_row() {
        let (_temp, storage) = storage();
        storage.add_history(&entry("a", "Original")).unwrap();
        storage.add_history(&entry("a", "Updated")).unwrap();
        let all = storage.list_history(None).unwrap();
        assert_eq!(all.len(), 1);
        assert_eq!(all[0].title, "Updated");
    }

    #[test]
    fn search_matches_uploader_and_escapes_wildcards() {
        let (_temp, storage) = storage();
        storage.add_history(&entry("a", "100% Real")).unwrap();
        storage.add_history(&entry("b", "Other")).unwrap();

        assert_eq!(storage.list_history(Some("Some Channel")).unwrap().len(), 2);
        // A literal `%` must not behave as a wildcard.
        let hits = storage.list_history(Some("100%")).unwrap();
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].id, "a");
    }

    #[test]
    fn tracks_file_existence_for_history_rows() {
        let (temp, storage) = storage();
        let file = temp.path().join("video.mp4");
        std::fs::write(&file, b"data").unwrap();

        let mut present = entry("a", "Present");
        present.file_path = Some(file.to_string_lossy().to_string());
        let mut missing = entry("b", "Missing");
        missing.file_path = Some(temp.path().join("gone.mp4").to_string_lossy().to_string());

        storage.add_history(&present).unwrap();
        storage.add_history(&missing).unwrap();

        let all = storage.list_history(None).unwrap();
        let present = all.iter().find(|e| e.id == "a").unwrap();
        let missing = all.iter().find(|e| e.id == "b").unwrap();
        assert!(present.file_exists);
        assert!(!missing.file_exists);
    }

    #[test]
    fn settings_round_trip_and_defaults() {
        let (_temp, storage) = storage();
        // No file yet: defaults.
        let defaults = storage.load_settings();
        assert_eq!(defaults.theme, Theme::System);

        let saved = AppSettings {
            theme: Theme::Dark,
            concurrent_downloads: 7,
            ..Default::default()
        };
        storage.save_settings(&saved).unwrap();

        let loaded = storage.load_settings();
        assert_eq!(loaded.theme, Theme::Dark);
        assert_eq!(loaded.concurrent_downloads, 7);
    }

    #[test]
    fn corrupt_settings_file_falls_back_and_is_backed_up() {
        let (_temp, storage) = storage();
        std::fs::write(storage.settings_path(), b"{not json").unwrap();

        let loaded = storage.load_settings();
        assert_eq!(loaded.theme, Theme::System);
        assert!(storage.settings_path().with_extension("json.bak").exists());
    }

    #[test]
    fn pending_downloads_survive_and_drop_corrupt_rows() {
        let (_temp, storage) = storage();
        let job = PersistedJob {
            id: "job-1".to_string(),
            url: "https://example.com/1".to_string(),
            title: "Interrupted".to_string(),
            thumbnail: None,
            uploader: None,
            duration: None,
            extractor: None,
            options: DownloadOptions::default(),
            status: DownloadStatus::Downloading,
            progress_pct: 42.5,
            downloaded_bytes: Some(100),
            total_bytes: Some(200),
            output_path: None,
            output_dir: "/tmp".to_string(),
            output_stem: None,
            created_at: Utc::now(),
        };
        storage.save_pending(&job).unwrap();
        storage.save_pending(&job).unwrap();

        let pending = storage.list_pending().unwrap();
        assert_eq!(pending.len(), 1);
        assert_eq!(pending[0].progress_pct, 42.5);

        {
            let conn = storage.conn.lock();
            conn.execute(
                "INSERT INTO pending_downloads (id, payload, updated_at) VALUES ('bad', '{', ?1)",
                params![Utc::now().to_rfc3339()],
            )
            .unwrap();
        }
        let pending = storage.list_pending().unwrap();
        assert_eq!(pending.len(), 1, "corrupt row should be pruned");

        storage.delete_pending("job-1").unwrap();
        assert!(storage.list_pending().unwrap().is_empty());
    }
}
