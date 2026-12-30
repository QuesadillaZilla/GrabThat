//! Commands for the editor window: its capture, exports and projects, the recent bar, pasted
//! pictures, quitting with unsaved edits, and the menu bar it drives.

use tauri::ipc::Response;
use tauri::AppHandle;
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_opener::OpenerExt;

use crate::{editor, ocr, pasted};
#[cfg(target_os = "macos")]
use crate::{macos, menu};
#[cfg(target_os = "macos")]
use crate::util::err;

/// Writes a capture without edits to a file to drag, like `card_drag`, or to `print`.
#[tauri::command]
pub async fn capture_drag(app: AppHandle, id: u64, print: Option<bool>) -> Result<String, String> {
    editor::drag_original(&app, id, print == Some(true))
}

#[tauri::command]
pub fn editor_info(app: AppHandle) -> Result<editor::EditorInfo, String> {
    editor::info(&app)
}

#[tauri::command]
pub async fn editor_image(app: AppHandle) -> Result<Response, String> {
    editor::image(&app)
}

/// Flattened editor output: raw RGBA body, with x-width / x-height / x-action headers.
/// Async so the save dialog never blocks the main thread.
#[tauri::command]
pub async fn editor_export(app: AppHandle, request: tauri::ipc::Request<'_>) -> Result<Option<String>, String> {
    editor::export(&app, &request)
}

#[tauri::command]
pub async fn editor_autosave(app: AppHandle, id: u64, doc: Option<serde_json::Value>) -> Result<(), String> {
    editor::autosave(&app, id, doc)
}

#[tauri::command]
pub async fn editor_thumb(app: AppHandle, request: tauri::ipc::Request<'_>) -> Result<(), String> {
    editor::save_edited_thumb(&app, &request)
}

#[tauri::command]
pub async fn editor_recent(app: AppHandle, sort: Option<String>) -> Vec<editor::RecentItem> {
    editor::recent(&app, sort)
}

#[tauri::command]
pub async fn editor_recent_thumb(app: AppHandle, id: u64) -> Result<Response, String> {
    editor::recent_thumb(&app, id)
}

/// Async: an older capture is read back from its file.
#[tauri::command]
pub async fn editor_select(app: AppHandle, id: u64) -> Result<(), String> {
    editor::select_recent(&app, id)
}

/// Async so the save dialog never blocks the main thread.
#[tauri::command]
pub async fn editor_save_project(app: AppHandle, id: u64, doc: serde_json::Value, ask: bool) -> Result<Option<String>, String> {
    editor::save_project(&app, id, doc, ask)
}

/// Saves a tolerance stack as a spreadsheet, from a raw body (`editor::Sheet`). Async so the save dialog never blocks the main thread.
#[tauri::command]
pub async fn stack_export(app: AppHandle, request: tauri::ipc::Request<'_>) -> Result<Option<String>, String> {
    editor::save_sheet(&app, &request)
}

#[tauri::command]
pub async fn editor_open(app: AppHandle, path: Option<std::path::PathBuf>) -> Result<bool, String> {
    editor::open_file(&app, path)
}

/// Stores the clipboard's image, or images copied as files, for the editor to place.
#[tauri::command]
pub async fn picture_paste(app: AppHandle) -> Result<Vec<pasted::Pasted>, String> {
    pasted::paste(&app)
}

/// Keeps pixels the editor made: raw RGBA, with x-id / x-width / x-height headers.
#[tauri::command]
pub async fn picture_keep(app: AppHandle, request: tauri::ipc::Request<'_>) -> Result<(), String> {
    editor::keep_picture(&app, &request)
}

/// A pasted image as raw RGBA.
#[tauri::command]
pub async fn picture_image(app: AppHandle, id: String) -> Result<Response, String> {
    pasted::image(&app, &id).map(|i| editor::raw_with_header(&i))
}

/// Changes whenever something is copied, so the editor knows if its own copy is the latest.
#[tauri::command]
pub fn clipboard_count() -> i64 {
    #[cfg(target_os = "macos")]
    return macos::clipboard_count();
    #[cfg(not(target_os = "macos"))]
    0
}

/// The editor says whether quitting now would lose edits.
#[tauri::command]
pub fn editor_unsaved(app: AppHandle, unsaved: bool) {
    editor::set_unsaved(&app, unsaved);
}

/// The editor has saved (or been told to drop) everything after a quit was asked for.
#[tauri::command]
pub fn quit_ready(app: AppHandle) {
    editor::set_unsaved(&app, false);
    app.exit(0);
}

#[tauri::command]
pub async fn confirm_save_project(app: AppHandle, name: String) -> &'static str {
    editor::confirm_save_project(&app, &name)
}

#[tauri::command]
pub async fn confirm_lose_edits(app: AppHandle) -> bool {
    editor::confirm_lose_edits(&app)
}

/// Text recognition takes a few hundred ms: async keeps it off the main thread.
#[tauri::command]
pub async fn editor_redact_scan(app: AppHandle) -> Result<Vec<ocr::Found>, String> {
    editor::redact_scan(&app)
}

/// The words in the picture, for selecting them.
#[tauri::command]
pub async fn editor_words(app: AppHandle) -> Result<Vec<ocr::Words>, String> {
    editor::words(&app)
}

/// Copies words selected in the picture.
#[tauri::command]
pub async fn copy_picture_text(app: AppHandle, text: String) -> Result<(), String> {
    app.clipboard().write_text(text).map_err(|e| e.to_string())
}

/// Follows a link read in the picture, once the person has agreed.
#[tauri::command]
pub async fn open_picture_link(app: AppHandle, url: String) -> Result<(), String> {
    if editor::confirm_link(&app, &url)? {
        app.opener().open_url(url, None::<&str>).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// The font families on this Mac, by name. Those starting with a dot are the system's own.
#[cfg(target_os = "macos")]
#[tauri::command]
pub fn font_families() -> Result<Vec<String>, String> {
    let mtm = objc2::MainThreadMarker::new().ok_or("Fonts are listed on the main thread")?;
    let all = objc2_app_kit::NSFontManager::sharedFontManager(mtm).availableFontFamilies();
    let mut names: Vec<String> = all.iter().map(|n| n.to_string()).filter(|n| !n.starts_with('.')).collect();
    names.sort_by_key(|n| n.to_lowercase());
    Ok(names)
}

/// What the editor window has to work on, for the menu bar.
#[cfg(target_os = "macos")]
#[tauri::command]
pub fn menu_state(app: AppHandle, has: menu::Has) {
    menu::set_has(&app, has);
}

/// An Edit menu item the page left to the text field in use.
#[cfg(target_os = "macos")]
#[tauri::command]
pub fn edit_native(app: AppHandle, what: String) -> Result<(), String> {
    app.run_on_main_thread(move || macos::edit_native(&what)).map_err(err)
}
