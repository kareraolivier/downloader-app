//! Download history commands.

use tauri::{AppHandle, Manager};

use crate::models::HistoryEntry;
use crate::state::AppState;

use super::{to_message, CommandResult};

/// Returns history newest first, optionally filtered by a search term matching
/// the title, uploader or URL.
#[tauri::command]
pub fn get_history(app: AppHandle, query: Option<String>) -> CommandResult<Vec<HistoryEntry>> {
    app.state::<AppState>()
        .storage
        .list_history(query.as_deref())
        .map_err(to_message)
}

/// Deletes one history row. The downloaded file itself is left alone.
#[tauri::command]
pub fn delete_history(app: AppHandle, id: String) -> CommandResult<bool> {
    app.state::<AppState>()
        .storage
        .delete_history(&id)
        .map_err(to_message)
}

/// Empties the history and returns how many rows were removed.
#[tauri::command]
pub fn clear_history(app: AppHandle) -> CommandResult<usize> {
    app.state::<AppState>()
        .storage
        .clear_history()
        .map_err(to_message)
}
