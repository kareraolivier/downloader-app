//! Locating and running external executables.
//!
//! Every child process in this app is spawned through [`command`] with an
//! explicit argument vector. No string is ever handed to a shell, so user input
//! (URLs, titles, paths) can never be interpreted as a command.

use std::ffi::OsString;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, ExitStatus, Stdio};
use std::time::{Duration, Instant};

use once_cell::sync::OnceCell;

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
const EXTRA_DIRS: [&str; 3] = [
    "C:\\ProgramData\\chocolatey\\bin",
    "C:\\ffmpeg\\bin",
    "C:\\Program Files\\nodejs",
];

#[cfg(not(any(target_os = "macos", target_os = "linux", target_os = "windows")))]
const EXTRA_DIRS: [&str; 0] = [];

/// Per-user install locations, relative to the home directory (deno, bun,
/// pipx, scoop, winget …).
#[cfg(not(windows))]
const HOME_DIRS: [&str; 4] = [".deno/bin", ".bun/bin", ".local/bin", ".cargo/bin"];
#[cfg(windows)]
const HOME_DIRS: [&str; 5] = [
    ".deno\\bin",
    ".bun\\bin",
    "scoop\\shims",
    "AppData\\Local\\Microsoft\\WinGet\\Links",
    "AppData\\Local\\Programs\\nodejs",
];

#[cfg(windows)]
const EXE_SUFFIXES: [&str; 2] = [".exe", ""];
#[cfg(not(windows))]
const EXE_SUFFIXES: [&str; 1] = [""];

/// JavaScript runtimes yt-dlp can use to solve YouTube's player challenges, in
/// yt-dlp's own order of preference. Without one, YouTube serves only a
/// fraction of its formats and many downloads fail with HTTP 403.
pub const JS_RUNTIMES: [&str; 3] = ["deno", "node", "bun"];

/// Folder holding binaries the app installs itself (the managed yt-dlp).
static MANAGED_DIR: OnceCell<PathBuf> = OnceCell::new();

/// Registers the app-managed binary folder. Called once during setup.
pub fn set_managed_dir(dir: PathBuf) {
    let _ = MANAGED_DIR.set(dir);
}

pub fn managed_dir() -> Option<&'static Path> {
    MANAGED_DIR.get().map(PathBuf::as_path)
}

/// Platform file name for an executable called `name`.
pub fn exe_name(name: &str) -> String {
    if cfg!(windows) {
        format!("{name}.exe")
    } else {
        name.to_string()
    }
}

/// Every directory searched after `PATH`, most specific first.
pub fn extra_dirs() -> Vec<PathBuf> {
    let mut dirs: Vec<PathBuf> = Vec::new();
    if let Some(managed) = managed_dir() {
        dirs.push(managed.to_path_buf());
    }
    if let Some(home) = dirs::home_dir() {
        dirs.extend(HOME_DIRS.iter().map(|rel| home.join(rel)));
    }
    dirs.extend(EXTRA_DIRS.iter().map(PathBuf::from));
    dirs
}

/// `PATH` for child processes: the inherited one plus [`extra_dirs`].
///
/// yt-dlp looks up ffmpeg and its JavaScript runtime on `PATH`. An app started
/// from Finder, the Start menu or a desktop launcher does not inherit the
/// shell's `PATH`, so without this yt-dlp cannot see Homebrew's deno or ffmpeg.
pub fn child_path_env() -> Option<OsString> {
    let mut entries: Vec<PathBuf> = std::env::var_os("PATH")
        .map(|path| std::env::split_paths(&path).collect())
        .unwrap_or_default();
    for dir in extra_dirs() {
        if dir.is_dir() && !entries.contains(&dir) {
            entries.push(dir);
        }
    }
    std::env::join_paths(entries).ok()
}

/// Finds the first JavaScript runtime yt-dlp supports, as `(name, path)`.
pub fn find_js_runtime() -> Option<(&'static str, PathBuf)> {
    JS_RUNTIMES
        .iter()
        .find_map(|name| find_executable(None, name).map(|path| (*name, path)))
}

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
    if let Some(path) = child_path_env() {
        cmd.env("PATH", path);
    }

    // Each child leads its own process group so [`kill_tree`] can stop
    // everything it started: the real yt-dlp behind a PyInstaller launcher,
    // and the ffmpeg it runs for merging.
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        cmd.process_group(0);
    }

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    cmd
}

/// Kills `child` and every process it started.
///
/// Killing only the direct child is not enough: a one-file yt-dlp build is a
/// launcher whose real work happens in a child process, and yt-dlp hands
/// merging and HLS downloads to ffmpeg. Those survive their parent, keep
/// downloading, and hold the output pipes open so the job never finishes.
pub fn kill_tree(child: &mut Child) {
    #[cfg(unix)]
    {
        // [`command`] made the child a process group leader, so its pid is
        // the group id. Only signal it while the child is unreaped: after
        // `wait` the id could belong to an unrelated process.
        if matches!(child.try_wait(), Ok(None)) {
            if let Ok(pgid) = libc::pid_t::try_from(child.id()) {
                // SAFETY: `kill` has no memory-safety requirements; a negative
                // pid addresses the process group.
                unsafe {
                    libc::kill(-pgid, libc::SIGKILL);
                }
            }
        }
    }

    #[cfg(windows)]
    {
        if matches!(child.try_wait(), Ok(None)) {
            // `/T` ends the whole tree; `/F` does not wait for it to agree.
            let _ = command(Path::new("taskkill"))
                .args(["/PID", &child.id().to_string(), "/T", "/F"])
                .output();
        }
    }

    let _ = child.kill();
}

/// Resolves an executable: an explicit user-configured path wins, then the
/// app-managed copy, then `PATH`, then a list of well-known install directories.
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

    if let Some(managed) = managed_dir() {
        let candidate = managed.join(exe_name(name));
        if is_executable_file(&candidate) {
            return Ok(candidate);
        }
    }

    if let Ok(found) = which::which(name) {
        return Ok(found);
    }

    for dir in extra_dirs() {
        for suffix in EXE_SUFFIXES {
            let candidate = dir.join(format!("{name}{suffix}"));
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

pub fn is_executable_file(path: &Path) -> bool {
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
pub fn run_capture(
    program: &Path,
    args: &[String],
    timeout: Duration,
) -> AppResult<CapturedOutput> {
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
                    kill_tree(&mut child);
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

    /// The cancel bug: killing a launcher left the process doing the real work
    /// running, holding the output pipe open.
    #[cfg(unix)]
    #[test]
    fn kill_tree_stops_grandchildren_and_closes_pipes() {
        use std::io::BufRead;

        // Like a PyInstaller launcher: the shell starts a worker and waits.
        let mut child = command(Path::new("/bin/sh"))
            .args(["-c", "sleep 300 & echo $!; wait"])
            .spawn()
            .unwrap();
        let mut stdout = std::io::BufReader::new(child.stdout.take().unwrap());
        let mut line = String::new();
        stdout.read_line(&mut line).unwrap();
        let worker: libc::pid_t = line.trim().parse().unwrap();
        // SAFETY: signal 0 only checks that the process exists.
        let alive = |pid: libc::pid_t| unsafe { libc::kill(pid, 0) } == 0;
        assert!(alive(worker));

        kill_tree(&mut child);
        let _ = child.wait();

        // The worker is gone, so the pipe reaches EOF instead of hanging.
        let mut rest = String::new();
        std::io::Read::read_to_string(&mut stdout, &mut rest).unwrap();
        let deadline = Instant::now() + Duration::from_secs(5);
        while alive(worker) && Instant::now() < deadline {
            std::thread::sleep(Duration::from_millis(20));
        }
        assert!(!alive(worker), "worker {worker} survived kill_tree");
    }
}
