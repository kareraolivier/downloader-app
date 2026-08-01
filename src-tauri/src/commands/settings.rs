//! Settings commands.

use tauri::{AppHandle, Manager};

use crate::models::AppSettings;
use crate::services::security;
use crate::state::AppState;

use super::{to_message, CommandResult};

/// Current settings, with defaults filled in.
#[tauri::command]
pub fn get_settings(app: AppHandle) -> AppSettings {
    app.state::<AppState>().settings()
}

/// Validates, persists and applies new settings, returning the normalized result.
///
/// The download directory is created and canonicalized here so the frontend
/// learns immediately if the chosen folder is unusable.
#[tauri::command]
pub fn update_settings(app: AppHandle, settings: AppSettings) -> CommandResult<AppSettings> {
    let mut settings = settings;
    settings.normalize();

    let resolved = security::prepare_output_dir(&settings.download_dir).map_err(to_message)?;
    settings.download_dir = resolved.to_string_lossy().to_string();

    app.state::<AppState>()
        .update_settings(settings)
        .map_err(to_message)
}

/// Resets every setting to its default value.
#[tauri::command]
pub fn reset_settings(app: AppHandle) -> CommandResult<AppSettings> {
    app.state::<AppState>()
        .update_settings(AppSettings::default())
        .map_err(to_message)
}
