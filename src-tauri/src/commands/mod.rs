//! Tauri command surface.
//!
//! Every command returns `Result<T, String>`: internal [`AppError`]s are
//! converted with `to_string` so the renderer always receives a readable
//! message instead of an opaque error object.

pub mod downloads;
pub mod history;
pub mod settings;
pub mod system;
pub mod video;

use crate::services::AppError;

/// Shared alias for command results.
pub type CommandResult<T> = Result<T, String>;

/// Converts an internal error into the string the frontend receives.
pub(crate) fn to_message(error: AppError) -> String {
    error.to_string()
}
