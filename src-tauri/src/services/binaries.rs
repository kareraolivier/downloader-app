//! Locating and running external executables.
//!
//! Every child process in this app is spawned through [`command`] with an
//! explicit argument vector. No string is ever handed to a shell, so user input
//! (URLs, titles, paths) can never be interpreted as a command.

use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, ExitStatus, Stdio};
use std::time::{Duration, Instant};

use super::error::{AppError, AppResult};

/// Directories checked when a binary is not on `PATH`. GUI apps launched from
/// Finder or a desktop launcher frequently inherit a minimal `PATH`.
#[cfg(target_os = "macos")]
const EXTRA_DIRS: [&str; 5] = [
    "/opt/homebrew/bin",
    "/usr/local/bin",
    "/usr/bin",
    "/opt/local/bin",
    "/snap/bin",
];

#[cfg(target_os = "linux")]
const EXTRA_DIRS: [&str; 5] = [
    "/usr/local/bin",
    "/usr/bin",
    "/bin",
    "/snap/bin",
    "/var/lib/flatpak/exports/bin",
];

#[cfg(target_os = "windows")]
const EXTRA_DIRS: [&str; 2] = ["C:\\ProgramData\\chocolatey\\bin", "C:\\ffmpeg\\bin"];

#[cfg(not(any(target_os = "macos", target_os = "linux", target_os = "windows")))]
const EXTRA_DIRS: [&str; 0] = [];

#[cfg(windows)]
const EXE_SUFFIXES: [&str; 2] = [".exe", ""];
#[cfg(not(windows))]
const EXE_SUFFIXES: [&str; 1] = [""];

/// Output of a finished child process.
#[derive(Debug)]
pub struct CapturedOutput {
    pub status: ExitStatus,
    pub stdout: String,
    pub stderr: String,
}

impl CapturedOutput {
    pub fn success(&self) -> bool {
        self.status.success()
    }

    /// Best available error text, preferring stderr.
    pub fn failure_message(&self) -> String {
        let from_stderr = last_meaningful_line(&self.stderr);
        if let Some(line) = from_stderr {
            return line;
        }
        if let Some(line) = last_meaningful_line(&self.stdout) {
            return line;
        }
        match self.status.code() {
            Some(code) => format!("process exited with status {code}"),
            None => "process was terminated".to_string(),
        }
    }
}

fn last_meaningful_line(text: &str) -> Option<String> {
    text.lines()
        .map(str::trim)
        .rfind(|line| !line.is_empty() && !line.starts_with("WARNING:"))
        .map(|line| line.to_string())
}

/// Creates a `Command` with pipes configured and platform quirks handled.
pub fn command(program: &Path) -> Command {
    let mut cmd = Command::new(program);
    // Never let a child block waiting for input the GUI cannot provide.
    cmd.stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    cmd
}

/// Resolves an executable: an explicit user-configured path wins, then `PATH`,
/// then a small list of well-known install directories.
pub fn resolve_executable(configured: Option<&str>, name: &str) -> AppResult<PathBuf> {
    if let Some(raw) = configured.map(str::trim).filter(|s| !s.is_empty()) {
        let path = PathBuf::from(raw);
        if is_executable_file(&path) {
            return Ok(path);
        }
        // A configured directory is also accepted.
        for suffix in EXE_SUFFIXES {
            let candidate = path.join(format!("{name}{suffix}"));
            if is_executable_file(&candidate) {
                return Ok(candidate);
            }
        }
        return Err(AppError::PathNotAllowed(format!(
            "{raw} is not an executable file"
        )));
    }

    if let Ok(found) = which::which(name) {
        return Ok(found);
    }

    for dir in EXTRA_DIRS {
        for suffix in EXE_SUFFIXES {
            let candidate = Path::new(dir).join(format!("{name}{suffix}"));
            if is_executable_file(&candidate) {
                return Ok(candidate);
            }
        }
    }

    Err(AppError::binary_not_found(name))
}

/// Like [`resolve_executable`] but returns `None` instead of an error, for the
/// dependency check screen.
pub fn find_executable(configured: Option<&str>, name: &str) -> Option<PathBuf> {
    resolve_executable(configured, name).ok()
}

fn is_executable_file(path: &Path) -> bool {
    let Ok(meta) = std::fs::metadata(path) else {
        return false;
    };
    if !meta.is_file() {
        return false;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        meta.permissions().mode() & 0o111 != 0
    }
    #[cfg(not(unix))]
    {
        true
    }
}

/// Runs a process to completion, capturing stdout and stderr.
///
/// The child is killed if it exceeds `timeout`, which keeps a hung network call
/// from leaking a process and blocking a command handler forever.
pub fn run_capture(program: &Path, args: &[String], timeout: Duration) -> AppResult<CapturedOutput> {
    let mut child = command(program).args(args).spawn().map_err(|e| {
        if e.kind() == std::io::ErrorKind::NotFound {
            AppError::binary_not_found(program.display().to_string())
        } else {
            AppError::Io(e)
        }
    })?;

    let stdout_handle = child.stdout.take().map(spawn_reader);
    let stderr_handle = child.stderr.take().map(spawn_reader);

    let deadline = Instant::now() + timeout;
    let status = loop {
        match child.try_wait()? {
            Some(status) => break status,
            None => {
                if Instant::now() >= deadline {
                    let _ = child.kill();
                    let _ = child.wait();
                    return Err(AppError::other(format!(
                        "{} timed out after {}s",
                        program.display(),
                        timeout.as_secs()
                    )));
                }
                std::thread::sleep(Duration::from_millis(25));
            }
        }
    };

    let stdout = stdout_handle
        .and_then(|h| h.join().ok())
        .unwrap_or_default();
    let stderr = stderr_handle
        .and_then(|h| h.join().ok())
        .unwrap_or_default();

    Ok(CapturedOutput {
        status,
        stdout,
        stderr,
    })
}

fn spawn_reader<R: Read + Send + 'static>(mut reader: R) -> std::thread::JoinHandle<String> {
    std::thread::spawn(move || {
        let mut buffer = Vec::new();
        let _ = reader.read_to_end(&mut buffer);
        String::from_utf8_lossy(&buffer).to_string()
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_configured_path_that_is_not_executable() {
        let temp = tempfile::tempdir().unwrap();
        let file = temp.path().join("not-a-binary.txt");
        std::fs::write(&file, b"x").unwrap();

        let result = resolve_executable(Some(file.to_str().unwrap()), "yt-dlp");
        #[cfg(unix)]
        assert!(result.is_err());
        #[cfg(not(unix))]
        assert!(result.is_ok());
    }

    #[test]
    fn missing_binary_reports_by_name() {
        let err = resolve_executable(None, "definitely-not-installed-xyz").unwrap_err();
        assert!(matches!(err, AppError::BinaryNotFound { .. }));
        assert!(err.to_string().contains("definitely-not-installed-xyz"));
    }

    #[test]
    fn blank_configured_path_falls_through_to_lookup() {
        assert!(matches!(
            resolve_executable(Some("   "), "definitely-not-installed-xyz"),
            Err(AppError::BinaryNotFound { .. })
        ));
    }

    #[test]
    fn last_meaningful_line_skips_blanks_and_warnings() {
        let stderr = "WARNING: ignore me\nERROR: real failure\n\n";
        assert_eq!(
            last_meaningful_line(stderr).as_deref(),
            Some("ERROR: real failure")
        );
        assert_eq!(last_meaningful_line("WARNING: only a warning\n"), None);
        assert_eq!(last_meaningful_line("   \n\n"), None);
    }
}
