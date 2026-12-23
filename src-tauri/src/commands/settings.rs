//! Commands for the settings window: export settings, shortcuts, launch at login, and the
//! Screen Recording permission.

use tauri::{AppHandle, State};
use tauri_plugin_opener::OpenerExt;

use crate::shortcuts::{self, Action};
use crate::util::err;
use crate::{editor, login, settings, stamps, windows};
#[cfg(target_os = "macos")]
use crate::macos;

#[tauri::command]
pub async fn open_settings_page(app: AppHandle, page: String) -> Result<(), String> {
    windows::show_settings_on(&app, &page)
}

#[tauri::command]
pub fn settings_get(state: State<'_, settings::SettingsState>) -> settings::Settings {
    state.get()
}

#[tauri::command]
pub async fn open_settings(app: AppHandle) -> Result<(), String> {
    windows::show_settings(&app)
}

#[tauri::command]
pub fn settings_after_capture(state: State<'_, settings::SettingsState>, value: settings::AfterCapture) -> Result<(), String> {
    state.update(|d| d.after_capture = value)
}

/// The welcome is over: the app opens on the library from now on.
#[tauri::command]
pub fn settings_welcomed(state: State<'_, settings::SettingsState>) -> Result<(), String> {
    state.update(|d| d.welcomed = true)
}

#[tauri::command]
pub fn login_get(app: AppHandle) -> bool {
    login::enabled(&app)
}

#[tauri::command]
pub fn login_set(app: AppHandle, on: bool) -> Result<(), String> {
    login::set(&app, on)
}

#[tauri::command]
pub fn shortcuts_get(app: AppHandle) -> Vec<shortcuts::Row> {
    shortcuts::rows(&app)
}

/// While a new shortcut is being typed the current ones are off, so pressing one is heard by
/// the settings window instead of starting a capture.
#[tauri::command]
pub fn shortcuts_recording(app: AppHandle, on: bool) {
    if on { shortcuts::suspend(&app) } else { shortcuts::apply(&app) }
}

/// Sets an action's shortcut; an empty one switches it off.
#[tauri::command]
pub fn shortcuts_set(app: AppHandle, id: String, accel: String) -> Result<(), String> {
    let result = Action::from_id(&id).ok_or("unknown action".into()).and_then(|a| shortcuts::set(&app, a, &accel));
    shortcuts::apply(&app);
    result
}

/// Puts back the default for one action, or for all without an `id`.
#[tauri::command]
pub fn shortcuts_reset(app: AppHandle, id: Option<String>) -> Result<(), String> {
    let result = shortcuts::reset(&app, id.as_deref().and_then(Action::from_id));
    shortcuts::apply(&app);
    result
}

#[tauri::command]
pub fn settings_set(state: State<'_, settings::SettingsState>, export: settings::Export) -> Result<settings::Export, String> {
    state.set_export(export)
}

/// The folder Save dialogs open in, as shown in settings.
#[tauri::command]
pub fn settings_folder(app: AppHandle) -> Option<String> {
    let e = settings::export(&app);
    settings::folder(&app, &e).map(|p| p.to_string_lossy().into_owned())
}

#[tauri::command]
pub async fn settings_pick_folder(app: AppHandle) -> Option<String> {
    use tauri_plugin_dialog::DialogExt;
    let mut d = app.dialog().file().set_title("Default Save Folder");
    if let Some(dir) = settings::folder(&app, &settings::export(&app)) {
        d = d.set_directory(dir);
    }
    d.blocking_pick_folder().and_then(|p| p.into_path().ok()).map(|p| p.to_string_lossy().into_owned())
}

#[tauri::command]
pub fn settings_name_preview(template: String) -> String {
    settings::file_stem(&template, "Safari", chrono::Local::now(), 1470, 923)
}

/// The Quick Styles saved in the editor: each tool's looks, as the page wrote them.
#[tauri::command]
pub async fn quick_styles_get(app: AppHandle) -> Result<serde_json::Value, String> {
    settings::quick_styles(&app)
}

#[tauri::command]
pub async fn quick_styles_set(app: AppHandle, styles: serde_json::Map<String, serde_json::Value>) -> Result<(), String> {
    settings::set_quick_styles(&app, &styles)
}

/// The stamps the user added, by id. Their pictures come from `picture_image`.
#[tauri::command]
pub async fn stamps_get(app: AppHandle) -> Result<Vec<String>, String> {
    stamps::list(&app)
}

/// Adds the clipboard's image as a stamp, or asks for image files. Returns the new ones.
#[tauri::command]
pub async fn stamps_add(app: AppHandle, paste: bool) -> Result<Vec<String>, String> {
    stamps::add(&app, paste)
}

#[tauri::command]
pub async fn stamps_set(app: AppHandle, ids: Vec<String>) -> Result<(), String> {
    stamps::set(&app, &ids)
}

#[tauri::command]
pub fn permission_status() -> bool {
    #[cfg(target_os = "macos")]
    return macos::has_screen_capture_access();
    #[cfg(not(target_os = "macos"))]
    true
}

#[tauri::command]
pub fn request_permission() -> bool {
    #[cfg(target_os = "macos")]
    return macos::request_screen_capture_access();
    #[cfg(not(target_os = "macos"))]
    true
}

/// The GitHub link in About. Point it at the project's repository once that's published.
const GITHUB: &str = "https://github.com/QuesadillaZilla";

#[tauri::command]
pub fn open_github(app: AppHandle) -> Result<(), String> {
    app.opener().open_url(GITHUB, None::<&str>).map_err(err)
}

/// Opens System Settings at Screen Recording.
#[tauri::command]
pub fn open_privacy_settings(app: AppHandle) -> Result<(), String> {
    app.opener()
        .open_url("x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture", None::<&str>)
        .map_err(err)
}

/// Quits and opens again: macOS applies Screen Recording only to a fresh start. With unsaved
/// edits it only quits, so the editor can save or ask first.
#[tauri::command]
pub fn relaunch(app: AppHandle) {
    if editor::has_unsaved(&app) { editor::quit(&app) } else { app.request_restart() }
}
