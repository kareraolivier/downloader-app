//! Download orchestration: queueing, spawning yt-dlp, progress fan-out,
//! pause/resume/cancel and history recording.
//!
//! ## Pause semantics
//! yt-dlp has no pause signal, so "pause" kills the child process and marks the
//! job paused. The partial `.part` file stays on disk and "resume" restarts
//! yt-dlp with `--continue`, which picks up where it left off.

use std::collections::VecDeque;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use chrono::{DateTime, Utc};
use parking_lot::Mutex;
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};

use crate::models::download::PersistedJob;
use crate::models::{
    AppSettings, DownloadJob, DownloadOptions, DownloadProgress, DownloadStage, DownloadStatus,
    HistoryEntry, VideoMetadataInput,
};
use crate::services::progress::{parse_line, ParsedLine, ProgressUpdate};
use crate::services::{binaries, error::AppError, error::AppResult, ffmpeg, security, ytdlp};

use super::AppState;

pub const EVENT_PROGRESS: &str = "download-progress";
pub const EVENT_COMPLETED: &str = "download-completed";
pub const EVENT_ERROR: &str = "download-error";
pub const EVENT_QUEUE_CHANGED: &str = "downloads-changed";

/// Head-room kept free on top of the estimated download size.
const DISK_MARGIN_BYTES: u64 = 256 * 1024 * 1024;
/// Required free space when the download size is unknown.
const DISK_UNKNOWN_REQUIREMENT: u64 = 500 * 1024 * 1024;
/// Cap on retained stderr lines used to build an error message.
const STDERR_TAIL_LINES: usize = 25;
/// Upper bound for the automatic retry backoff.
const MAX_BACKOFF_SECS: u64 = 30;

#[derive(Debug, Clone, Copy, Serialize)]
pub struct DiskSpace {
    pub available: u64,
    pub total: u64,
}

/// Payload of the `download-completed` event.
#[derive(Debug, Clone, Serialize)]
pub struct CompletedPayload {
    pub id: String,
    pub title: String,
    pub output_path: Option<String>,
    pub progress: DownloadProgress,
}

/// Payload of the `download-error` event.
#[derive(Debug, Clone, Serialize)]
pub struct ErrorPayload {
    pub id: String,
    pub title: String,
    pub error: String,
    pub will_retry: bool,
    pub progress: DownloadProgress,
}

/// One download to queue.
#[derive(Debug, Clone, serde::Deserialize)]
pub struct EnqueueRequest {
    pub url: String,
    #[serde(default)]
    pub options: DownloadOptions,
    #[serde(default)]
    pub metadata: VideoMetadataInput,
}

/// Data captured from a job while the jobs lock is held, so the lock can be
/// released before any process or filesystem work happens.
struct StartPlan {
    id: String,
    url: String,
    options: DownloadOptions,
    output_dir: String,
    output_stem: Option<String>,
    resume: bool,
    run_token: u64,
}

/// Shared sink written by the stdout/stderr reader threads.
#[derive(Default)]
struct OutputSink {
    last_error: Option<String>,
    tail: VecDeque<String>,
    /// Last `Destination:`/`Merging into` path, used when the authoritative
    /// `after_move` path is unavailable.
    destination: Option<String>,
    already_downloaded: Option<String>,
}

impl OutputSink {
    fn push_tail(&mut self, line: &str) {
        if self.tail.len() == STDERR_TAIL_LINES {
            self.tail.pop_front();
        }
        self.tail.push_back(line.to_string());
    }

    fn failure_message(&self) -> String {
        if let Some(error) = &self.last_error {
            return error.clone();
        }
        self.tail
            .iter()
            .rev()
            .find(|line| !line.starts_with("WARNING:") && !line.starts_with('['))
            .cloned()
            .unwrap_or_else(|| "yt-dlp exited unexpectedly".to_string())
    }
}

pub struct DownloadManager;

impl DownloadManager {
    /// Validates input, creates a queued job and starts it if a slot is free.
    pub fn enqueue(
        app: &AppHandle,
        url: &str,
        options: DownloadOptions,
        metadata: VideoMetadataInput,
    ) -> AppResult<String> {
        let request = EnqueueRequest {
            url: url.to_string(),
            options,
            metadata,
        };
        Self::enqueue_many(app, vec![request])
            .pop()
            .expect("one request yields one result")
    }

    /// Queues many downloads at once (a batch of links) with a
    /// single queue-changed event, then starts as many as the limit allows.
    /// Results are in request order; one bad item does not stop the others.
    pub fn enqueue_many(app: &AppHandle, requests: Vec<EnqueueRequest>) -> Vec<AppResult<String>> {
        let state = app.state::<AppState>();
        let settings = state.settings();

        // Fail fast if yt-dlp is missing rather than queueing doomed jobs.
        if let Err(error) = ytdlp::resolve_binary(&settings) {
            let message = error.to_string();
            return requests
                .iter()
                .map(|_| Err(AppError::other(message.clone())))
                .collect();
        }

        let mut results = Vec::with_capacity(requests.len());
        let mut created: Vec<DownloadProgress> = Vec::new();
        // Disk space only needs checking once per destination folder.
        let mut checked_dirs: Vec<PathBuf> = Vec::new();

        for request in requests {
            let result = (|| -> AppResult<String> {
                let job = prepare_job(&settings, request, &mut checked_dirs)?;
                let id = job.id.clone();
                let mut jobs = state.jobs.lock();
                let mut job = job;
                // Reserve a non-colliding filename up front; yt-dlp cannot
                // auto-rename.
                if settings.auto_rename_duplicates {
                    let dir = PathBuf::from(&job.output_dir);
                    let reserved: std::collections::HashSet<String> = jobs
                        .values()
                        .filter(|other| other.output_dir == job.output_dir)
                        .filter(|other| !other.status.is_terminal())
                        .filter_map(|other| other.output_stem.as_deref())
                        .map(str::to_ascii_lowercase)
                        .collect();
                    if let Some(stem) = reserve_stem(&dir, &job, |c| reserved.contains(c)) {
                        job.output_stem = Some(stem);
                    }
                }
                let _ = state.storage.save_pending(&job.snapshot());
                created.push(job.progress());
                jobs.insert(id.clone(), job);
                Ok(id)
            })();
            results.push(result);
        }

        for progress in &created {
            emit_progress(app, progress);
        }
        if !created.is_empty() {
            emit_queue_changed(app);
            Self::pump(app);
        }
        results
    }

    /// Kills the running process and marks the job paused, keeping the partial
    /// file for a later `--continue`.
    pub fn pause(app: &AppHandle, id: &str) -> AppResult<()> {
        let state = app.state::<AppState>();
        let progress = {
            let mut jobs = state.jobs.lock();
            let job = jobs
                .get_mut(id)
                .ok_or_else(|| AppError::JobNotFound(id.to_string()))?;

            match job.status {
                DownloadStatus::Downloading => {
                    job.pause_requested = true;
                    if let Some(child) = job.child.as_mut() {
                        binaries::kill_tree(child);
                    }
                    // The monitor thread finalizes the transition to Paused.
                    None
                }
                DownloadStatus::Queued => {
                    job.status = DownloadStatus::Paused;
                    job.stage = DownloadStage::Waiting;
                    job.touch();
                    Some(job.progress())
                }
                DownloadStatus::Paused => None,
                other => {
                    return Err(AppError::InvalidState(format!(
                        "Cannot pause a {} download",
                        other.as_str()
                    )))
                }
            }
        };

        if let Some(progress) = progress {
            emit_progress(app, &progress);
            emit_queue_changed(app);
        }
        Ok(())
    }

    /// Re-queues a paused or failed job; the next spawn adds `--continue`.
    pub fn resume(app: &AppHandle, id: &str) -> AppResult<()> {
        let state = app.state::<AppState>();
        let progress = {
            let mut jobs = state.jobs.lock();
            let job = jobs
                .get_mut(id)
                .ok_or_else(|| AppError::JobNotFound(id.to_string()))?;

            match job.status {
                DownloadStatus::Paused | DownloadStatus::Failed => {
                    job.status = DownloadStatus::Queued;
                    job.stage = DownloadStage::Waiting;
                    job.pause_requested = false;
                    job.cancel_requested = false;
                    job.resume = true;
                    job.error = None;
                    job.speed = None;
                    job.eta = None;
                    job.touch();
                    job.progress()
                }
                DownloadStatus::Downloading | DownloadStatus::Queued => return Ok(()),
                other => {
                    return Err(AppError::InvalidState(format!(
                        "Cannot resume a {} download",
                        other.as_str()
                    )))
                }
            }
        };

        let _ = persist_pending(app, id);
        emit_progress(app, &progress);
        emit_queue_changed(app);
        Self::pump(app);
        Ok(())
    }

    /// Stops a job for good and removes its partial files.
    pub fn cancel(app: &AppHandle, id: &str) -> AppResult<()> {
        let state = app.state::<AppState>();
        let settings = state.settings();

        let (finalize_now, progress) = {
            let mut jobs = state.jobs.lock();
            let job = jobs
                .get_mut(id)
                .ok_or_else(|| AppError::JobNotFound(id.to_string()))?;

            if job.status.is_terminal() {
                return Ok(());
            }

            job.cancel_requested = true;
            job.pause_requested = false;

            match job.child.as_mut() {
                Some(child) => {
                    binaries::kill_tree(child);
                    job.touch();
                    // The monitor thread performs cleanup once the process exits.
                    (false, job.progress())
                }
                None => {
                    job.status = DownloadStatus::Cancelled;
                    job.stage = DownloadStage::Waiting;
                    job.speed = None;
                    job.eta = None;
                    job.touch();
                    (true, job.progress())
                }
            }
        };

        emit_progress(app, &progress);

        if finalize_now {
            if settings.cleanup_partial_on_cancel {
                let (dir, stem) = {
                    let jobs = state.jobs.lock();
                    match jobs.get(id) {
                        Some(job) => (
                            PathBuf::from(&job.output_dir),
                            job.output_stem
                                .clone()
                                .or_else(|| job.output_path.as_deref().and_then(file_stem_of)),
                        ),
                        None => return Ok(()),
                    }
                };
                cleanup_partials(&dir, stem.as_deref());
            }
            let _ = state.storage.delete_pending(id);
            emit_queue_changed(app);
            Self::pump(app);
        }
        Ok(())
    }

    /// Restarts a failed or cancelled job from scratch, clearing the retry count.
    pub fn retry(app: &AppHandle, id: &str) -> AppResult<()> {
        let state = app.state::<AppState>();
        let progress = {
            let mut jobs = state.jobs.lock();
            let job = jobs
                .get_mut(id)
                .ok_or_else(|| AppError::JobNotFound(id.to_string()))?;

            if job.status == DownloadStatus::Downloading {
                return Err(AppError::InvalidState(
                    "This download is already running".to_string(),
                ));
            }

            job.status = DownloadStatus::Queued;
            job.stage = DownloadStage::Waiting;
            job.error = None;
            job.retries = 0;
            job.pause_requested = false;
            job.cancel_requested = false;
            // A cancelled job had its partial file removed, so start clean.
            job.resume = job.progress_pct > 0.0;
            job.speed = None;
            job.eta = None;
            job.touch();
            job.progress()
        };

        let _ = persist_pending(app, id);
        emit_progress(app, &progress);
        emit_queue_changed(app);
        Self::pump(app);
        Ok(())
    }

    /// Removes a finished job from the active list.
    pub fn forget(app: &AppHandle, id: &str) -> AppResult<()> {
        let state = app.state::<AppState>();
        {
            let mut jobs = state.jobs.lock();
            match jobs.get(id) {
                Some(job) if !job.status.is_terminal() => {
                    return Err(AppError::InvalidState(
                        "Cancel the download before removing it".to_string(),
                    ))
                }
                Some(_) => {
                    jobs.remove(id);
                }
                None => return Err(AppError::JobNotFound(id.to_string())),
            }
        }
        let _ = state.storage.delete_pending(id);
        emit_queue_changed(app);
        Ok(())
    }

    /// All known jobs, oldest first.
    pub fn list(app: &AppHandle) -> Vec<DownloadProgress> {
        let state = app.state::<AppState>();
        let jobs = state.jobs.lock();
        let mut list: Vec<DownloadProgress> = jobs.values().map(DownloadJob::progress).collect();
        list.sort_by_key(|p| p.created_at);
        list
    }

    /// Reloads jobs that were in flight when the app last stopped and marks them
    /// paused so the user can resume or cancel them.
    pub fn restore_pending(app: &AppHandle) -> usize {
        let state = app.state::<AppState>();
        let pending = match state.storage.list_pending() {
            Ok(pending) => pending,
            Err(_) => return 0,
        };

        let mut restored = 0;
        {
            let mut jobs = state.jobs.lock();
            for persisted in pending {
                if jobs.contains_key(&persisted.id) {
                    continue;
                }
                let mut job: DownloadJob = persisted.into();
                if !job.status.is_terminal() {
                    job.status = DownloadStatus::Paused;
                    job.error = Some("Interrupted when the app closed".to_string());
                }
                jobs.insert(job.id.clone(), job);
                restored += 1;
            }
        }

        if restored > 0 {
            emit_queue_changed(app);
        }
        restored
    }

    /// Kills every running child process; called during app shutdown.
    pub fn shutdown(app: &AppHandle) {
        let state = app.state::<AppState>();
        let mut jobs = state.jobs.lock();
        for job in jobs.values_mut() {
            if let Some(child) = job.child.as_mut() {
                binaries::kill_tree(child);
            }
            if job.status == DownloadStatus::Downloading || job.status == DownloadStatus::Queued {
                // Persist so the next launch can offer a resume.
                let _ = state.storage.save_pending(&job.snapshot());
            }
        }
    }

    /// Starts queued jobs until the concurrency limit is reached.
    pub fn pump(app: &AppHandle) {
        let state = app.state::<AppState>();
        let settings = state.settings();
        let limit = settings.concurrency_limit();

        let mut plans: Vec<StartPlan> = Vec::new();
        let mut started: Vec<DownloadProgress> = Vec::new();
        {
            let mut jobs = state.jobs.lock();
            let active = jobs
                .values()
                .filter(|j| j.status == DownloadStatus::Downloading)
                .count();
            let slots = match limit {
                Some(limit) => limit.saturating_sub(active),
                None => usize::MAX,
            };
            if slots == 0 {
                return;
            }

            let mut queued: Vec<(String, DateTime<Utc>)> = jobs
                .iter()
                .filter(|(_, job)| job.status == DownloadStatus::Queued)
                .map(|(id, job)| (id.clone(), job.created_at))
                .collect();
            queued.sort_by_key(|(_, created)| *created);

            for (id, _) in queued.into_iter().take(slots) {
                if let Some(job) = jobs.get_mut(&id) {
                    job.status = DownloadStatus::Downloading;
                    job.stage = DownloadStage::Metadata;
                    job.error = None;
                    job.run_token += 1;
                    job.touch();
                    plans.push(StartPlan {
                        id: job.id.clone(),
                        url: job.url.clone(),
                        options: job.options.clone(),
                        output_dir: job.output_dir.clone(),
                        output_stem: job.output_stem.clone(),
                        resume: job.resume,
                        run_token: job.run_token,
                    });
                    started.push(job.progress());
                }
            }
        }

        for progress in &started {
            emit_progress(app, progress);
        }
        if !started.is_empty() {
            emit_queue_changed(app);
        }

        for plan in plans {
            if let Err(error) = spawn_job(app, &settings, &plan) {
                fail_immediately(app, &plan.id, error.to_string());
            }
        }
    }
}

/// Builds the argument vector, spawns yt-dlp and wires up the reader threads.
fn spawn_job(app: &AppHandle, settings: &AppSettings, plan: &StartPlan) -> AppResult<()> {
    let binary = ytdlp::resolve_binary(settings)?;
    let ffmpeg_path = ffmpeg::find_binary(settings);
    let output_dir = PathBuf::from(&plan.output_dir);
    if !output_dir.is_dir() {
        std::fs::create_dir_all(&output_dir)?;
    }

    let escaped_stem = plan
        .output_stem
        .as_deref()
        .map(security::escape_output_template);

    let env_args = ytdlp::environment_args(&binary);
    let args = ytdlp::build_download_args(&ytdlp::DownloadArgsInput {
        url: &plan.url,
        options: &plan.options,
        settings,
        output_dir: &output_dir,
        literal_stem: escaped_stem.as_deref(),
        ffmpeg_path: ffmpeg_path.as_deref(),
        resume: plan.resume,
        env_args: &env_args,
    });

    let mut child = binaries::command(&binary)
        .args(&args)
        .spawn()
        .map_err(|e| {
            if e.kind() == std::io::ErrorKind::NotFound {
                AppError::binary_not_found(ytdlp::BINARY_NAME)
            } else {
                AppError::Io(e)
            }
        })?;

    let stdout = child.stdout.take();
    let stderr = child.stderr.take();

    // A pause or cancel may have landed while the process was starting; `cancel`
    // already finalized the job, a pause is finalized here.
    enum Start {
        Running,
        Abandoned,
        Paused(Box<DownloadProgress>),
    }
    let state = app.state::<AppState>();
    let mut unattached = Some(child);
    let start = {
        let mut jobs = state.jobs.lock();
        match jobs.get_mut(&plan.id) {
            Some(job) if job.run_token != plan.run_token || job.cancel_requested => {
                Start::Abandoned
            }
            Some(job) if job.pause_requested => {
                job.status = DownloadStatus::Paused;
                job.stage = DownloadStage::Waiting;
                job.pause_requested = false;
                job.resume = true;
                job.touch();
                Start::Paused(Box::new(job.progress()))
            }
            Some(job) => {
                job.stage = DownloadStage::Downloading;
                job.child = unattached.take();
                job.touch();
                Start::Running
            }
            None => Start::Abandoned,
        }
    };
    if let Some(mut child) = unattached {
        binaries::kill_tree(&mut child);
        let _ = child.wait();
    }
    match start {
        Start::Running => {}
        Start::Abandoned => return Ok(()),
        Start::Paused(progress) => {
            let _ = persist_pending(app, &plan.id);
            emit_progress(app, &progress);
            emit_queue_changed(app);
            DownloadManager::pump(app);
            return Ok(());
        }
    }

    let sink = Arc::new(Mutex::new(OutputSink::default()));
    let mut readers = Vec::new();
    if let Some(stdout) = stdout {
        readers.push(spawn_reader(
            app.clone(),
            plan.id.clone(),
            plan.run_token,
            Arc::clone(&sink),
            stdout,
        ));
    }
    if let Some(stderr) = stderr {
        readers.push(spawn_reader(
            app.clone(),
            plan.id.clone(),
            plan.run_token,
            Arc::clone(&sink),
            stderr,
        ));
    }

    let app_handle = app.clone();
    let id = plan.id.clone();
    let run_token = plan.run_token;
    std::thread::Builder::new()
        .name(format!("vv-monitor-{}", &plan.id[..8.min(plan.id.len())]))
        .spawn(move || {
            // Both pipes reach EOF when the process exits.
            for reader in readers {
                let _ = reader.join();
            }
            finalize_job(&app_handle, &id, run_token, &sink);
        })
        .map_err(AppError::Io)?;

    Ok(())
}

/// Reads one pipe line by line, applying every parsed event to the job.
fn spawn_reader<R: std::io::Read + Send + 'static>(
    app: AppHandle,
    id: String,
    run_token: u64,
    sink: Arc<Mutex<OutputSink>>,
    stream: R,
) -> std::thread::JoinHandle<()> {
    std::thread::spawn(move || {
        use std::io::{BufRead, BufReader};
        let reader = BufReader::new(stream);
        for line in reader.lines() {
            let Ok(line) = line else { break };
            let parsed = parse_line(&line);
            {
                let mut sink = sink.lock();
                sink.push_tail(line.trim());
                match &parsed {
                    ParsedLine::Error(message) => sink.last_error = Some(message.clone()),
                    ParsedLine::Destination(path) => sink.destination = Some(path.clone()),
                    ParsedLine::AlreadyDownloaded(path) => {
                        sink.already_downloaded = Some(path.clone());
                        sink.destination = Some(path.clone());
                    }
                    _ => {}
                }
            }
            apply_parsed_line(&app, &id, run_token, parsed);
        }
    })
}

/// Applies a parsed line to the job and emits a progress event when something
/// user-visible changed.
fn apply_parsed_line(app: &AppHandle, id: &str, run_token: u64, parsed: ParsedLine) {
    let state = app.state::<AppState>();
    let progress = {
        let mut jobs = state.jobs.lock();
        let Some(job) = jobs.get_mut(id) else {
            return;
        };
        // Ignore output from a process that has already been superseded.
        if job.run_token != run_token {
            return;
        }

        match parsed {
            ParsedLine::Progress(update) => {
                apply_progress(job, &update);
                Some(job.progress())
            }
            ParsedLine::FinalPath(path) => {
                job.output_path = Some(path);
                job.touch();
                None
            }
            ParsedLine::AlreadyDownloaded(path) => {
                job.output_path = Some(path);
                job.progress_pct = 100.0;
                job.touch();
                Some(job.progress())
            }
            ParsedLine::Destination(path) => {
                // Only trust this as the output path if nothing better is known.
                if job.output_path.is_none() {
                    job.output_path = Some(path);
                }
                None
            }
            ParsedLine::StageChange(stage) => {
                if job.stage != stage {
                    job.stage = stage;
                    job.touch();
                    Some(job.progress())
                } else {
                    None
                }
            }
            ParsedLine::PlaylistItem { index, count } => {
                job.playlist_index = Some(index);
                job.playlist_count = Some(count);
                job.touch();
                Some(job.progress())
            }
            ParsedLine::Error(message) => {
                job.error = Some(message);
                job.touch();
                None
            }
            ParsedLine::Nothing => None,
        }
    };

    if let Some(progress) = progress {
        emit_progress(app, &progress);
    }
}

fn apply_progress(job: &mut DownloadJob, update: &ProgressUpdate) {
    if let Some(pct) = update.percent() {
        job.progress_pct = pct;
    }
    if let Some(done) = update.downloaded_bytes {
        job.downloaded_bytes = Some(done);
    }
    if let Some(total) = update.total_bytes {
        job.total_bytes = Some(total);
    }
    // Speed and ETA disappear between fragments; keep the last known values
    // rather than flickering to "—".
    if update.speed.is_some() {
        job.speed = update.speed;
    }
    if update.eta.is_some() {
        job.eta = update.eta;
    }
    if job.stage != DownloadStage::Downloading {
        job.stage = DownloadStage::Downloading;
    }
    job.touch();
}

/// Reaps the process and decides the terminal state of the job.
fn finalize_job(app: &AppHandle, id: &str, run_token: u64, sink: &Arc<Mutex<OutputSink>>) {
    let state = app.state::<AppState>();
    let settings = state.settings();

    // Take ownership of the child so `wait` can run without holding the lock.
    let child = {
        let mut jobs = state.jobs.lock();
        match jobs.get_mut(id) {
            Some(job) if job.run_token == run_token => job.child.take(),
            _ => return,
        }
    };
    let exit_ok = match child {
        Some(mut child) => child.wait().map(|status| status.success()).unwrap_or(false),
        // Nothing to reap: another path already finalized this run.
        None => return,
    };

    let (destination, already_downloaded, failure_message) = {
        let sink = sink.lock();
        (
            sink.destination.clone(),
            sink.already_downloaded.clone(),
            sink.failure_message(),
        )
    };

    enum Outcome {
        Completed(DownloadProgress),
        Paused(DownloadProgress),
        Cancelled(DownloadProgress, Option<String>),
        Failed(DownloadProgress, String),
        Retrying(DownloadProgress, String, u64),
    }

    let outcome = {
        let mut jobs = state.jobs.lock();
        let Some(job) = jobs.get_mut(id) else {
            return;
        };
        if job.run_token != run_token {
            return;
        }

        job.speed = None;
        job.eta = None;

        if job.cancel_requested {
            job.status = DownloadStatus::Cancelled;
            job.stage = DownloadStage::Waiting;
            job.cancel_requested = false;
            job.touch();
            let stem = job
                .output_stem
                .clone()
                .or_else(|| job.output_path.as_deref().and_then(file_stem_of));
            Outcome::Cancelled(job.progress(), stem)
        } else if job.pause_requested {
            job.status = DownloadStatus::Paused;
            job.stage = DownloadStage::Waiting;
            job.pause_requested = false;
            job.resume = true;
            job.touch();
            Outcome::Paused(job.progress())
        } else if exit_ok {
            job.status = DownloadStatus::Completed;
            job.stage = DownloadStage::Finished;
            job.progress_pct = 100.0;
            job.error = None;
            job.resume = false;

            if job.output_path.is_none() {
                job.output_path = already_downloaded.clone().or(destination.clone());
            }
            // Prefer a path that actually exists on disk.
            if let Some(path) = job.output_path.clone() {
                if !Path::new(&path).exists() {
                    if let Some(fallback) = destination.filter(|d| Path::new(d).exists()) {
                        job.output_path = Some(fallback);
                    }
                }
            }
            if let (Some(path), None) = (job.output_path.as_deref(), job.total_bytes) {
                job.total_bytes = std::fs::metadata(path).ok().map(|m| m.len());
            }
            if let Some(total) = job.total_bytes {
                job.downloaded_bytes = Some(total);
            }
            job.touch();
            Outcome::Completed(job.progress())
        } else {
            let message = failure_message;
            let retry_limit = settings.auto_retry_limit;
            if job.retries < retry_limit && is_retriable(&message) {
                job.retries += 1;
                job.status = DownloadStatus::Queued;
                job.stage = DownloadStage::Waiting;
                job.resume = true;
                job.error = Some(message.clone());
                job.touch();
                let backoff = (1u64 << job.retries.min(5)).min(MAX_BACKOFF_SECS);
                Outcome::Retrying(job.progress(), message, backoff)
            } else {
                job.status = DownloadStatus::Failed;
                job.stage = DownloadStage::Waiting;
                job.error = Some(message.clone());
                job.touch();
                Outcome::Failed(job.progress(), message)
            }
        }
    };

    match outcome {
        Outcome::Completed(progress) => {
            record_history(app, id);
            let _ = state.storage.delete_pending(id);
            emit_progress(app, &progress);
            let title = progress.title.clone();
            let _ = app.emit(
                EVENT_COMPLETED,
                CompletedPayload {
                    id: id.to_string(),
                    title: title.clone(),
                    output_path: progress.output_path.clone(),
                    progress,
                },
            );
            if settings.notifications_enabled {
                notify(app, "Download complete", &title);
            }
            emit_queue_changed(app);
            DownloadManager::pump(app);
        }
        Outcome::Paused(progress) => {
            let _ = persist_pending(app, id);
            emit_progress(app, &progress);
            emit_queue_changed(app);
            DownloadManager::pump(app);
        }
        Outcome::Cancelled(progress, stem) => {
            if settings.cleanup_partial_on_cancel {
                let dir = job_output_dir(app, id);
                cleanup_partials(Path::new(&dir), stem.as_deref());
            }
            let _ = state.storage.delete_pending(id);
            emit_progress(app, &progress);
            emit_queue_changed(app);
            DownloadManager::pump(app);
        }
        Outcome::Failed(progress, message) => {
            record_history(app, id);
            let _ = state.storage.delete_pending(id);
            emit_progress(app, &progress);
            let _ = app.emit(
                EVENT_ERROR,
                ErrorPayload {
                    id: id.to_string(),
                    title: progress.title.clone(),
                    error: message.clone(),
                    will_retry: false,
                    progress,
                },
            );
            if settings.notifications_enabled {
                notify(app, "Download failed", &message);
            }
            emit_queue_changed(app);
            DownloadManager::pump(app);
        }
        Outcome::Retrying(progress, message, backoff) => {
            let _ = persist_pending(app, id);
            emit_progress(app, &progress);
            let _ = app.emit(
                EVENT_ERROR,
                ErrorPayload {
                    id: id.to_string(),
                    title: progress.title.clone(),
                    error: message,
                    will_retry: true,
                    progress,
                },
            );
            emit_queue_changed(app);

            // Back off before the retry so a flaky network gets time to recover.
            let app_handle = app.clone();
            std::thread::spawn(move || {
                std::thread::sleep(Duration::from_secs(backoff));
                DownloadManager::pump(&app_handle);
            });
        }
    }
}

/// Marks a job failed without ever having spawned a process.
fn fail_immediately(app: &AppHandle, id: &str, message: String) {
    let state = app.state::<AppState>();
    let progress = {
        let mut jobs = state.jobs.lock();
        let Some(job) = jobs.get_mut(id) else {
            return;
        };
        job.status = DownloadStatus::Failed;
        job.stage = DownloadStage::Waiting;
        job.error = Some(message.clone());
        job.child = None;
        job.touch();
        job.progress()
    };

    record_history(app, id);
    let _ = state.storage.delete_pending(id);
    emit_progress(app, &progress);
    let _ = app.emit(
        EVENT_ERROR,
        ErrorPayload {
            id: id.to_string(),
            title: progress.title.clone(),
            error: message,
            will_retry: false,
            progress,
        },
    );
    emit_queue_changed(app);
}

fn record_history(app: &AppHandle, id: &str) {
    let state = app.state::<AppState>();
    let entry = {
        let jobs = state.jobs.lock();
        jobs.get(id).map(HistoryEntry::from_job)
    };
    if let Some(entry) = entry {
        let _ = state.storage.add_history(&entry);
    }
}

fn persist_pending(app: &AppHandle, id: &str) -> AppResult<()> {
    let state = app.state::<AppState>();
    let snapshot: Option<PersistedJob> = {
        let jobs = state.jobs.lock();
        jobs.get(id).map(DownloadJob::snapshot)
    };
    match snapshot {
        Some(snapshot) => state.storage.save_pending(&snapshot),
        None => Ok(()),
    }
}

fn job_output_dir(app: &AppHandle, id: &str) -> String {
    let state = app.state::<AppState>();
    let jobs = state.jobs.lock();
    jobs.get(id)
        .map(|job| job.output_dir.clone())
        .unwrap_or_default()
}

fn emit_progress(app: &AppHandle, progress: &DownloadProgress) {
    let _ = app.emit(EVENT_PROGRESS, progress);
}

fn emit_queue_changed(app: &AppHandle) {
    let _ = app.emit(EVENT_QUEUE_CHANGED, ());
}

fn notify(app: &AppHandle, title: &str, body: &str) {
    use tauri_plugin_notification::NotificationExt;
    let _ = app.notification().builder().title(title).body(body).show();
}

/// Chooses a free filename stem for a job, based on the known title.
fn reserve_stem(
    output_dir: &Path,
    job: &DownloadJob,
    reserved: impl Fn(&str) -> bool,
) -> Option<String> {
    let title = job.title.trim();
    if title.is_empty() || title == "Preparing…" {
        return None;
    }
    let sanitized = security::sanitize_filename(title);
    Some(security::unique_stem_with(output_dir, &sanitized, reserved))
}

/// Validates one request and builds its job, without touching shared state.
fn prepare_job(
    settings: &AppSettings,
    request: EnqueueRequest,
    checked_dirs: &mut Vec<PathBuf>,
) -> AppResult<DownloadJob> {
    let EnqueueRequest {
        url,
        options,
        metadata,
    } = request;
    let validated = security::validate_url(&url)?;

    let requested_dir = options
        .output_dir
        .as_deref()
        .map(str::trim)
        .filter(|d| !d.is_empty())
        .unwrap_or(settings.download_dir.as_str());
    let output_dir = security::prepare_output_dir(requested_dir)?;

    if !checked_dirs.contains(&output_dir) {
        ensure_disk_space(&output_dir, metadata.filesize)?;
        checked_dirs.push(output_dir.clone());
    }

    Ok(DownloadJob::new(
        uuid::Uuid::new_v4().to_string(),
        validated.to_string(),
        options,
        output_dir.to_string_lossy().to_string(),
        metadata,
    ))
}

fn file_stem_of(path: &str) -> Option<String> {
    Path::new(path)
        .file_stem()
        .map(|s| s.to_string_lossy().to_string())
}

/// Deletes yt-dlp's in-progress artifacts for a cancelled job.
fn cleanup_partials(dir: &Path, stem: Option<&str>) {
    let Some(stem) = stem else { return };
    if stem.is_empty() {
        return;
    }
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    let stem_lower = stem.to_ascii_lowercase();
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        let lower = name.to_ascii_lowercase();
        if !lower.starts_with(&stem_lower) {
            continue;
        }
        // Only remove partial artifacts, never a finished file from a prior run.
        if lower.ends_with(".part") || lower.ends_with(".ytdl") || lower.contains(".part-frag") {
            let _ = std::fs::remove_file(entry.path());
        }
    }
}

/// Fails fast when the destination volume cannot hold the download.
fn ensure_disk_space(dir: &Path, estimated: Option<u64>) -> AppResult<()> {
    let available = match fs2::available_space(dir) {
        Ok(available) => available,
        // Not being able to query the volume is not a reason to block a download.
        Err(_) => return Ok(()),
    };
    let needed = match estimated {
        Some(size) if size > 0 => size.saturating_add(DISK_MARGIN_BYTES),
        _ => DISK_UNKNOWN_REQUIREMENT,
    };
    if available < needed {
        return Err(AppError::InsufficientDiskSpace {
            needed_mb: needed / (1024 * 1024),
            available_mb: available / (1024 * 1024),
        });
    }
    Ok(())
}

/// Reports free and total space for the volume containing `path`.
pub fn disk_space(path: &Path) -> AppResult<DiskSpace> {
    // An unsaved directory may not exist yet; walk up to the nearest ancestor.
    let mut probe = path.to_path_buf();
    while !probe.exists() {
        match probe.parent() {
            Some(parent) if parent != probe => probe = parent.to_path_buf(),
            _ => break,
        }
    }
    let available = fs2::available_space(&probe).map_err(AppError::Io)?;
    let total = fs2::total_space(&probe).map_err(AppError::Io)?;
    Ok(DiskSpace { available, total })
}

/// Decides whether a failure is worth retrying automatically.
///
/// Transient transport problems are retried; anything that says the media is
/// unavailable or the request is rejected is permanent and must surface at once.
pub fn is_retriable(message: &str) -> bool {
    let lower = message.to_ascii_lowercase();

    const PERMANENT: [&str; 12] = [
        "video unavailable",
        "private video",
        "members-only",
        "has been removed",
        "copyright",
        "requested format is not available",
        "sign in to confirm",
        "age-restricted",
        "is not a valid url",
        "unsupported url",
        "no video formats found",
        "account has been terminated",
    ];
    if PERMANENT.iter().any(|needle| lower.contains(needle)) {
        return false;
    }

    const TRANSIENT: [&str; 14] = [
        "timed out",
        "timeout",
        "connection reset",
        "connection aborted",
        "connection refused",
        "connection error",
        "temporary failure",
        "network is unreachable",
        "name or service not known",
        "getaddrinfo",
        "remote end closed",
        "incomplete read",
        "unable to download webpage",
        "read error",
    ];
    if TRANSIENT.iter().any(|needle| lower.contains(needle)) {
        return true;
    }

    // 5xx and 429 are server-side and worth another attempt.
    lower.contains("http error 5") || lower.contains("http error 429")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn retries_transient_network_failures() {
        assert!(is_retriable("ERROR: unable to download webpage: timed out"));
        assert!(is_retriable("Connection reset by peer"));
        assert!(is_retriable("HTTP Error 503: Service Unavailable"));
        assert!(is_retriable("HTTP Error 429: Too Many Requests"));
        assert!(is_retriable("[Errno -2] Name or service not known"));
    }

    #[test]
    fn does_not_retry_permanent_failures() {
        assert!(!is_retriable("ERROR: Video unavailable"));
        assert!(!is_retriable("ERROR: This is a private video."));
        assert!(!is_retriable("ERROR: Requested format is not available"));
        assert!(!is_retriable("HTTP Error 404: Not Found"));
        assert!(!is_retriable("Unsupported URL: https://example.com"));
    }

    #[test]
    fn permanent_signals_win_over_transient_ones() {
        // A permanent reason mentioning "connection" must not be retried.
        assert!(!is_retriable(
            "ERROR: Video unavailable (connection error while checking)"
        ));
    }

    #[test]
    fn disk_check_rejects_impossible_downloads() {
        let temp = tempfile::tempdir().unwrap();
        // Larger than any real volume.
        let huge = Some(u64::MAX / 2);
        assert!(matches!(
            ensure_disk_space(temp.path(), huge),
            Err(AppError::InsufficientDiskSpace { .. })
        ));
        // A small download on a working volume is allowed.
        assert!(ensure_disk_space(temp.path(), Some(1024)).is_ok());
    }

    #[test]
    fn disk_space_walks_up_to_an_existing_ancestor() {
        let temp = tempfile::tempdir().unwrap();
        let missing = temp.path().join("does").join("not").join("exist");
        let space = disk_space(&missing).unwrap();
        assert!(space.total > 0);
        assert!(space.available <= space.total);
    }

    #[test]
    fn cleanup_removes_only_partial_artifacts() {
        let temp = tempfile::tempdir().unwrap();
        let dir = temp.path();
        for name in [
            "Clip.mp4.part",
            "Clip.f137.mp4.part",
            "Clip.mp4.ytdl",
            "Clip.mp4",
            "Other.mp4.part",
        ] {
            std::fs::write(dir.join(name), b"x").unwrap();
        }

        cleanup_partials(dir, Some("Clip"));

        assert!(!dir.join("Clip.mp4.part").exists());
        assert!(!dir.join("Clip.f137.mp4.part").exists());
        assert!(!dir.join("Clip.mp4.ytdl").exists());
        // The finished file and unrelated partials are untouched.
        assert!(dir.join("Clip.mp4").exists());
        assert!(dir.join("Other.mp4.part").exists());
    }

    #[test]
    fn cleanup_is_a_noop_without_a_stem() {
        let temp = tempfile::tempdir().unwrap();
        std::fs::write(temp.path().join("a.part"), b"x").unwrap();
        cleanup_partials(temp.path(), None);
        cleanup_partials(temp.path(), Some(""));
        assert!(temp.path().join("a.part").exists());
    }

    #[test]
    fn output_sink_prefers_parsed_error_over_tail() {
        let mut sink = OutputSink::default();
        sink.push_tail("[download] Destination: /tmp/a.mp4");
        sink.push_tail("some noise");
        assert_eq!(sink.failure_message(), "some noise");

        sink.last_error = Some("Video unavailable".to_string());
        assert_eq!(sink.failure_message(), "Video unavailable");
    }

    #[test]
    fn output_sink_tail_is_bounded() {
        let mut sink = OutputSink::default();
        for i in 0..100 {
            sink.push_tail(&format!("line {i}"));
        }
        assert_eq!(sink.tail.len(), STDERR_TAIL_LINES);
        assert_eq!(sink.tail.back().unwrap(), "line 99");
    }
}
