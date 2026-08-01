//! Shared application state, managed by Tauri and injected into commands.

use std::collections::HashMap;
use std::sync::Arc;

use parking_lot::Mutex;

use crate::models::{AppSettings, DownloadJob};
use crate::services::{AppResult, Storage};

/// Global state handed to every command via `tauri::State`.
///
/// `jobs` is the single source of truth for in-flight downloads and owns the
/// child process handles, so pausing and cancelling only need this map.
pub struct AppState {
    pub jobs: Arc<Mutex<HashMap<String, DownloadJob>>>,
    pub storage: Arc<Storage>,
    settings: Arc<Mutex<AppSettings>>,
}

impl AppState {
    pub fn new(storage: Arc<Storage>, settings: AppSettings) -> Self {
        Self {
            jobs: Arc::new(Mutex::new(HashMap::new())),
            storage,
            settings: Arc::new(Mutex::new(settings)),
        }
    }

    /// Returns a snapshot of the current settings.
    ///
    /// Callers get a clone so no lock is held while spawning processes or doing
    /// filesystem work.
    pub fn settings(&self) -> AppSettings {
        self.settings.lock().clone()
    }

    /// Normalizes, persists and stores new settings.
    pub fn update_settings(&self, mut settings: AppSettings) -> AppResult<AppSettings> {
        settings.normalize();
        self.storage.save_settings(&settings)?;
        *self.settings.lock() = settings.clone();
        Ok(settings)
    }
}
