//! Commands for the settings window: export settings, shortcuts, launch at login, and the
//! Screen Recording permission.

use tauri::{AppHandle, State};
use tauri_plugin_opener::OpenerExt;

use crate::shortcuts::{self, Action};
use crate::util::err;
use crate::{editor, login, settings, stamps, update, website, windows};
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

/// Whether window captures include the window's shadow (PRD IC-4).
#[tauri::command]
pub fn settings_window_shadow(state: State<'_, settings::SettingsState>, on: bool) -> Result<(), String> {
    state.update(|d| d.window_shadow_off = !on)
}

/// Whether captures show the mouse pointer (PRD IC-13). Also switched from the overlay.
#[tauri::command]
pub fn settings_pointer(state: State<'_, settings::SettingsState>, on: bool) -> Result<(), String> {
    state.update(|d| d.show_pointer = on)
}

/// Whether a selection on the capture screen stays to be adjusted before it's captured (PRD IC-3).
#[tauri::command]
pub fn settings_adjust(state: State<'_, settings::SettingsState>, on: bool) -> Result<(), String> {
    state.update(|d| d.capture_on_release = !on)
}

/// Remembers the exact size typed into the overlay, to offer it again.
#[tauri::command]
pub fn settings_last_used(state: State<'_, settings::SettingsState>, size: (u32, u32)) -> Result<(), String> {
    state.update(|d| d.last_size = Some(size))
}

/// Whether captures keep their web address, and whether macOS lets GrabThat read it.
#[tauri::command]
pub fn websites_status(state: State<'_, settings::SettingsState>) -> (bool, bool) {
    (state.get().save_websites, website::allowed())
}

#[tauri::command]
pub fn websites_set(state: State<'_, settings::SettingsState>, on: bool) -> Result<(), String> {
    state.update(|d| d.save_websites = on)
}

/// Asks macOS for Accessibility. True if it's already allowed.
#[tauri::command]
pub fn websites_allow() -> bool {
    website::ask()
}

/// Opens System Settings at Accessibility.
#[tauri::command]
pub fn open_accessibility_settings(app: AppHandle) -> Result<(), String> {
    app.opener()
        .open_url("x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility", None::<&str>)
        .map_err(err)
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

/// The color picker's recent and saved colors, as the page wrote them.
#[tauri::command]
pub async fn colors_get(app: AppHandle) -> Result<serde_json::Value, String> {
    settings::colors(&app)
}

#[tauri::command]
pub async fn colors_set(app: AppHandle, colors: serde_json::Map<String, serde_json::Value>) -> Result<(), String> {
    settings::set_colors(&app, &colors)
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

/// The GitHub link in About.
#[tauri::command]
pub fn open_github(app: AppHandle) -> Result<(), String> {
    app.opener().open_url(update::GITHUB, None::<&str>).map_err(err)
}

#[tauri::command]
pub fn update_status(app: AppHandle) -> update::Status {
    update::status(&app)
}

/// Check Now in Settings.
#[tauri::command]
pub async fn update_check(app: AppHandle) -> Result<(), String> {
    update::check(&app, true).map_err(|e| {
        log::warn!("update check: {e}");
        "Couldn't reach GitHub. Try again in a little while.".into()
    })
}

#[tauri::command]
pub async fn update_set(app: AppHandle, on: bool) -> Result<(), String> {
    update::set_on(&app, on)
}

#[tauri::command]
pub async fn update_skip(app: AppHandle) -> Result<(), String> {
    update::skip(&app)
}

#[tauri::command]
pub async fn update_window(app: AppHandle) -> Result<(), String> {
    windows::show_update(&app)
}

/// The newest release's page, with its download.
#[tauri::command]
pub fn open_download(app: AppHandle) -> Result<(), String> {
    app.opener().open_url(format!("{}/releases/latest", update::GITHUB), None::<&str>).map_err(err)
}

/// The page of the version that's running.
#[tauri::command]
pub fn open_release_notes(app: AppHandle) -> Result<(), String> {
    let url = format!("{}/releases/tag/v{}", update::GITHUB, app.package_info().version);
    app.opener().open_url(url, None::<&str>).map_err(err)
}

#[tauri::command]
pub async fn report_bug(app: AppHandle) -> Result<(), String> {
    app.opener().open_url(update::bug_report_url(&app)?, None::<&str>).map_err(err)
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
