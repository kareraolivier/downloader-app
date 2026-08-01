use thiserror::Error;

pub type AppResult<T> = Result<T, AppError>;

/// Internal error type. Tauri commands convert this to a `String` via
/// [`AppError::to_string`] so the frontend always receives a readable message.
#[derive(Debug, Error)]
pub enum AppError {
    #[error("Invalid URL: {0}")]
    InvalidUrl(String),

    #[error("Only http and https URLs are supported")]
    UnsupportedScheme,

    #[error("{name} was not found. Install it or set its path in Settings.")]
    BinaryNotFound { name: String },

    #[error("yt-dlp failed: {0}")]
    YtDlp(String),

    #[error("ffmpeg failed: {0}")]
    Ffmpeg(String),

    #[error("Could not read yt-dlp output: {0}")]
    Parse(String),

    #[error("Download {0} was not found")]
    JobNotFound(String),

    #[error("{0}")]
    InvalidState(String),

    #[error("Not enough disk space: {needed_mb} MB required, {available_mb} MB available")]
    InsufficientDiskSpace { needed_mb: u64, available_mb: u64 },

    #[error("Path is not allowed: {0}")]
    PathNotAllowed(String),

    #[error("File not found: {0}")]
    FileNotFound(String),

    #[error("{0}")]
    Io(#[from] std::io::Error),

    #[error("Malformed JSON: {0}")]
    Json(#[from] serde_json::Error),

    #[error("Database error: {0}")]
    Database(#[from] rusqlite::Error),

    #[error("{0}")]
    Other(String),
}

impl AppError {
    pub fn binary_not_found(name: impl Into<String>) -> Self {
        AppError::BinaryNotFound { name: name.into() }
    }

    pub fn other(message: impl Into<String>) -> Self {
        AppError::Other(message.into())
    }
}

impl From<AppError> for String {
    fn from(error: AppError) -> Self {
        error.to_string()
    }
}

impl serde::Serialize for AppError {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_str(&self.to_string())
    }
}
