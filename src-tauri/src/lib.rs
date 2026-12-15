//! VideoVault desktop backend.
//!
//! Wiring lives here: plugins, the tray icon, shared state and the command
//! surface. All download work happens in [`state::download_manager`].

pub mod commands;
pub mod models;
pub mod services;
pub mod state;

use std::sync::Arc;

use tauri::menu::{Menu, MenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Manager, RunEvent, WindowEvent};

use services::{storage, Storage};
use state::{AppState, DownloadManager};

const TRAY_SHOW: &str = "show";
const TRAY_QUIT: &str = "quit";

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let context = tauri::generate_context!();

    let mut builder = tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_os::init())
        .plugin(tauri_plugin_shell::init());

    // The updater plugin refuses to initialize without a signing key, which
    // would take the whole app down. Register it only once a key is configured.
    #[cfg(desktop)]
    if has_updater_pubkey(&context) {
        builder = builder.plugin(tauri_plugin_updater::Builder::new().build());
    }

    builder
        .setup(|app| {
            let handle = app.handle().clone();

            // Storage lives next to the rest of the app data; fall back to a
            // platform data dir if Tauri cannot resolve one.
            let data_dir = app
                .path()
                .app_data_dir()
                .map(|dir| dir.join("videovault"))
                .unwrap_or_else(|_| storage::resolve_data_dir(None));

            // VideoVault's own yt-dlp lives here; see services::ytdlp_install.
            services::binaries::set_managed_dir(data_dir.join("bin"));

            let store = Arc::new(Storage::new(data_dir)?);
            let mut settings = store.load_settings();
            // Create the download folder now so the first download cannot fail on
            // a missing directory, and store the resolved path.
            if let Ok(resolved) = services::security::prepare_output_dir(&settings.download_dir) {
                settings.download_dir = resolved.to_string_lossy().to_string();
            }
            let _ = store.save_settings(&settings);
            let settings_auto_update = settings.auto_update_ytdlp;
            let warm_up_settings = settings.clone();

            app.manage(AppState::new(Arc::clone(&store), settings));

            // Anything left running when the app last stopped comes back paused
            // so the user can resume or discard it.
            DownloadManager::restore_pending(&handle);

            spawn_ytdlp_background_work(handle.clone(), warm_up_settings, settings_auto_update);

            #[cfg(desktop)]
            setup_tray(&handle)?;

            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                let app = window.app_handle();
                let minimize_to_tray = app
                    .try_state::<AppState>()
                    .map(|state| state.settings().minimize_to_tray)
                    .unwrap_or(false);
                if minimize_to_tray {
                    // Keep downloads running in the background.
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::video::analyze_url,
            commands::video::validate_url,
            commands::downloads::start_download,
            commands::downloads::start_downloads,
            commands::downloads::pause_download,
            commands::downloads::resume_download,
            commands::downloads::cancel_download,
            commands::downloads::retry_download,
            commands::downloads::remove_download,
            commands::downloads::list_downloads,
            commands::history::get_history,
            commands::history::delete_history,
            commands::history::clear_history,
            commands::settings::get_settings,
            commands::settings::update_settings,
            commands::settings::reset_settings,
            commands::system::open_file,
            commands::system::reveal_in_folder,
            commands::system::get_disk_space,
            commands::system::check_dependencies,
            commands::system::update_ytdlp,
        ])
        .build(context)
        .expect("error while building the VideoVault application")
        .run(|app, event| {
            if let RunEvent::ExitRequested { .. } = event {
                // Never leave orphaned yt-dlp processes behind.
                DownloadManager::shutdown(app);
            }
        });
}

/// Emitted after the background yt-dlp install/update so the UI re-checks.
pub const EVENT_DEPENDENCIES_CHANGED: &str = "dependencies-changed";

/// Off the main thread: probes the yt-dlp in use so the first analysis does
/// not wait for it, then (if enabled) installs or refreshes the managed copy.
/// Update failures (offline, GitHub down) are silent: the next launch tries
/// again, and the yt-dlp already installed keeps working meanwhile.
fn spawn_ytdlp_background_work(app: AppHandle, settings: models::AppSettings, auto_update: bool) {
    std::thread::Builder::new()
        .name("vv-ytdlp-update".to_string())
        .spawn(move || {
            services::ytdlp::warm_up(&settings);
            if !auto_update {
                return;
            }
            if let Some(result) = services::ytdlp_install::auto_update() {
                use tauri::Emitter;
                match result {
                    Ok(message) => {
                        let _ = app.emit(EVENT_DEPENDENCIES_CHANGED, message);
                    }
                    Err(error) => eprintln!("yt-dlp auto-update failed: {error}"),
                }
            }
        })
        .ok();
}

/// Reads `plugins.updater.pubkey` from the bundled config.
///
/// Serializing the config avoids depending on the shape of Tauri's private
/// plugin-config types.
#[cfg(desktop)]
fn has_updater_pubkey<R: tauri::Runtime>(context: &tauri::Context<R>) -> bool {
    serde_json::to_value(context.config())
        .ok()
        .and_then(|config| {
            config
                .get("plugins")?
                .get("updater")?
                .get("pubkey")?
                .as_str()
                .map(|key| !key.trim().is_empty())
        })
        .unwrap_or(false)
}

/// Builds the system tray with Show and Quit entries.
#[cfg(desktop)]
fn setup_tray(app: &AppHandle) -> tauri::Result<()> {
    let show = MenuItem::with_id(app, TRAY_SHOW, "Show VideoVault", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, TRAY_QUIT, "Quit", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&show, &quit])?;

    let mut tray = TrayIconBuilder::with_id("videovault-tray")
        .tooltip("VideoVault")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            TRAY_SHOW => reveal_main_window(app),
            TRAY_QUIT => {
                DownloadManager::shutdown(app);
                app.exit(0);
            }
            _ => {}
        });

    if let Some(icon) = app.default_window_icon().cloned() {
        tray = tray.icon(icon);
    }
    tray.build(app)?;
    Ok(())
}

#[cfg(desktop)]
fn reveal_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}
