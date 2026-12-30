//! Commands for the library: listing, tagging, importing, trashing, and getting at the files
//! behind captures.

use tauri::ipc::Response;
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_opener::OpenerExt;

use crate::capture::{self, CaptureState};
use crate::library::{self, Library};
use crate::util::err;
use crate::{editor, pasted, windows};

#[tauri::command]
pub fn open_library(app: AppHandle) -> Result<(), String> {
    windows::show_library(&app)
}

/// The icon of the app with this name, as a PNG; empty if there's none here now.
#[tauri::command]
pub async fn app_icon(name: String) -> Response {
    #[cfg(target_os = "macos")]
    let png = crate::macos::app_icon(&name);
    #[cfg(not(target_os = "macos"))]
    let png: Option<Vec<u8>> = { let _ = name; None };
    Response::new(png.unwrap_or_default())
}

#[tauri::command]
pub async fn library_list(lib: State<'_, Library>, query: library::Query) -> Result<Vec<library::Item>, String> {
    lib.list(&query)
}

#[tauri::command]
pub async fn library_facets(lib: State<'_, Library>) -> Result<library::Facets, String> {
    lib.facets()
}

#[tauri::command]
pub fn library_favourite(app: AppHandle, lib: State<'_, Library>, id: i64, on: bool) -> Result<(), String> {
    lib.set_favourite(id, on)?;
    let _ = app.emit("library:changed", id);
    Ok(())
}

/// Names a capture (empty: back to the name it came with), and its file too if asked.
#[tauri::command]
pub async fn library_rename(app: AppHandle, id: i64, given: String, file: Option<bool>) -> Result<(), String> {
    let lib = library::get(&app)?;
    lib.rename(id, &given)?;
    let moved = if file == Some(true) { lib.rename_file(id, &crate::settings::export(&app).name_template).map(|p| capture::file_moved(&app, id as u64, &p)) } else { Ok(()) };
    let _ = app.emit("library:changed", 0);
    moved
}

#[tauri::command]
pub async fn library_set_tags(app: AppHandle, lib: State<'_, Library>, ids: Vec<i64>, add: Vec<String>, remove: Vec<String>) -> Result<(), String> {
    lib.set_tags(&ids, &add, &remove)?;
    let _ = app.emit("library:changed", 0);
    Ok(())
}

/// One capture's tags, for the editor's Tags button.
#[tauri::command]
pub async fn library_tags(lib: State<'_, Library>, id: i64) -> Result<Vec<String>, String> {
    Ok(lib.get(id)?.tags)
}

/// Renames a tag everywhere; an empty name removes it from every capture.
#[tauri::command]
pub async fn library_rename_tag(app: AppHandle, lib: State<'_, Library>, from: String, to: String) -> Result<(), String> {
    lib.rename_tag(&from, &to)?;
    let _ = app.emit("library:changed", 0);
    Ok(())
}

/// Imports images or folders dropped on the library (PRD LB-7).
#[tauri::command]
pub async fn library_import(app: AppHandle, paths: Vec<String>) -> Result<library::Imported, String> {
    let paths: Vec<std::path::PathBuf> = paths.into_iter().map(Into::into).collect();
    library::import(&app, &paths)
}

/// Adds the clipboard's image to the library.
#[tauri::command]
pub async fn library_paste(app: AppHandle) -> Result<library::Imported, String> {
    pasted::paste_new(&app)
}

/// Makes a blank picture (`color` "#RRGGBB", or none for see-through) and opens it.
#[tauri::command]
pub async fn picture_new(app: AppHandle, width: u32, height: u32, color: Option<String>) -> Result<(), String> {
    editor::open_library(&app, pasted::new_blank(&app, width, height, color.as_deref())?)
}

/// Makes a new picture of what's on the clipboard and opens it.
#[tauri::command]
pub async fn picture_new_pasted(app: AppHandle) -> Result<(), String> {
    editor::open_library(&app, pasted::new_from_clipboard(&app)?)
}

/// Asks for images to import. `None` when the user cancels.
#[tauri::command]
pub async fn library_import_pick(app: AppHandle) -> Result<Option<library::Imported>, String> {
    pick_and_import(&app)
}

pub(crate) fn pick_and_import(app: &AppHandle) -> Result<Option<library::Imported>, String> {
    use tauri_plugin_dialog::DialogExt;
    let picked = app
        .dialog()
        .file()
        .set_title("Import Images")
        .add_filter("Images", &library::extensions())
        .blocking_pick_files();
    let Some(picked) = picked else { return Ok(None) };
    let paths: Vec<std::path::PathBuf> = picked.into_iter().filter_map(|p| p.into_path().ok()).collect();
    library::import(app, &paths).map(Some)
}

/// Moves captures to the Trash. Returns a token for `library_untrash`, good for half a minute,
/// or `None` if this can't be undone (they can still be put back from the Trash).
#[tauri::command]
pub async fn library_trash(app: AppHandle, ids: Vec<i64>) -> Result<Option<u64>, String> {
    let token = library::get(&app)?.trash(&ids);
    let _ = app.emit("library:changed", 0);
    if let Ok(Some(t)) = token {
        library::expire_undo(&app, t);
    }
    token
}

/// Undoes a move to the Trash.
#[tauri::command]
pub async fn library_untrash(app: AppHandle, token: u64) -> Result<(), String> {
    let result = library::get(&app)?.untrash(token);
    let _ = app.emit("library:changed", 0);
    result
}

/// Shows any capture's file in Finder: a library capture, or one in memory that has a file.
#[tauri::command]
pub fn reveal_capture(app: AppHandle, id: u64) -> Result<(), String> {
    let path = capture_file(&app, id)?;
    app.opener().reveal_item_in_dir(&path).map_err(err)
}

#[tauri::command]
pub fn library_reveal(app: AppHandle, lib: State<'_, Library>, id: i64) -> Result<(), String> {
    let item = lib.get(id)?;
    app.opener().reveal_item_in_dir(&item.path).map_err(err)
}

/// Copies a library capture's image to the clipboard. Only for captures without annotations:
/// the file is the untouched original, so copying an edited one would undo its redactions.
/// The editor draws and copies those (`copyCapture` in Editor.svelte).
#[tauri::command]
pub async fn library_copy(app: AppHandle, id: i64) -> Result<(), String> {
    let item = library::get(&app)?.get(id)?;
    if item.edited {
        return Err("This capture has edits. Open it in the editor to copy it.".into());
    }
    let img = editor::open_original(&item)?;
    crate::clipboard::write_image(&app, &img)
}

/// Pins a library capture on screen. Edited ones come from the page that draws their edits
/// (`pinCapture` in persistence.svelte.ts), as with `library_copy`.
#[tauri::command]
pub async fn library_pin(app: AppHandle, id: i64) -> Result<(), String> {
    let item = library::get(&app)?.get(id)?;
    if item.edited {
        return Err("This capture has edits. Open it in the editor to pin it.".into());
    }
    capture::pin_capture(&app, id as u64, editor::open_original(&item)?, item.scale)
}

/// A library capture's untouched image, for the editor to draw its annotations on.
#[tauri::command]
pub async fn library_image(app: AppHandle, id: i64) -> Result<Response, String> {
    editor::library_image(&app, id)
}

#[tauri::command]
pub async fn library_scale(app: AppHandle, id: u64) -> Result<f64, String> {
    editor::scale_of(&app, id)
}

/// The start of a very tall or very wide capture, larger than its thumbnail, for the menu's
/// pile. Only for one without edits: the file doesn't have what they hide.
#[tauri::command]
pub async fn library_start(app: AppHandle, id: i64) -> Result<Response, String> {
    let item = library::get(&app)?.get(id)?;
    if item.edited {
        return Err("this capture has edits".into());
    }
    capture::pile_picture(&editor::open_original(&item)?).map(Response::new)
}

/// A library capture's annotations, if it has any.
#[tauri::command]
pub fn library_doc(lib: State<'_, Library>, id: i64) -> Result<Option<serde_json::Value>, String> {
    lib.doc(id)?.map(|s| serde_json::from_str(&s).map_err(err)).transpose()
}

#[tauri::command]
pub fn library_copy_path(app: AppHandle, id: i64) -> Result<(), String> {
    let item = library::get(&app)?.get(id)?;
    app.clipboard().write_text(item.path).map_err(err)
}

/// Everything known about a capture, for its Info panel (PRD LB-13).
#[tauri::command]
pub async fn library_info(app: AppHandle, id: i64) -> Result<library::Info, String> {
    library::get(&app)?.info(id, &crate::settings::export(&app).name_template)
}

/// Copies one thing from a capture's Info panel.
#[tauri::command]
pub async fn library_copy_info(app: AppHandle, id: i64, what: String) -> Result<(), String> {
    let info = library::get(&app)?.info(id, &crate::settings::export(&app).name_template)?;
    let text = match what.as_str() {
        "url" => info.url,
        "title" => info.item.title,
        "text" => info.text,
        _ => return Err("Nothing to copy".into()),
    };
    app.clipboard().write_text(text).map_err(err)
}

/// Opens the page a capture shows, in the usual browser.
#[tauri::command]
pub async fn library_open_page(app: AppHandle, id: i64) -> Result<(), String> {
    let info = library::get(&app)?.info(id, &crate::settings::export(&app).name_template)?;
    let url = crate::website::openable(&info.url).ok_or("This capture has no web address")?;
    app.opener().open_url(url, None::<&str>).map_err(err)
}

/// The file behind a library capture or one of this session's captures.
fn capture_file(app: &AppHandle, id: u64) -> Result<std::path::PathBuf, String> {
    if id < capture::SESSION_ID_BASE {
        return Ok(library::get(app)?.get(id as i64)?.path.into());
    }
    app.state::<CaptureState>()
        .recent
        .lock()
        .unwrap()
        .iter()
        .find(|r| r.id == id)
        .and_then(|r| r.path.clone())
        .ok_or_else(|| "This capture isn't saved as a file".to_string())
}

#[tauri::command]
pub fn copy_capture_path(app: AppHandle, id: u64) -> Result<(), String> {
    let path = capture_file(&app, id)?;
    app.clipboard().write_text(path.to_string_lossy().into_owned()).map_err(err)
}

/// Shows the folder captures are kept in.
#[tauri::command]
pub fn reveal_library_folder(app: AppHandle) -> Result<(), String> {
    let dir = app.path().picture_dir().map_err(err)?.join(crate::rename::PICTURES);
    std::fs::create_dir_all(&dir).map_err(err)?;
    app.opener().open_path(dir.to_string_lossy(), None::<&str>).map_err(err)
}

/// From the Dev page of Settings: the log's folder, or the one the settings are kept in.
#[tauri::command]
pub fn open_app_folder(app: AppHandle, log: bool) -> Result<(), String> {
    let dir = if log { app.path().app_log_dir() } else { app.path().app_config_dir() }.map_err(err)?;
    std::fs::create_dir_all(&dir).map_err(err)?;
    // Their names end in ".app", so macOS would try to start them: shows a file inside instead.
    let file = dir.join(if log { "GrabThat.log" } else { "settings.json" });
    app.opener().reveal_item_in_dir(if file.exists() { file } else { dir }).map_err(err)
}

#[tauri::command]
pub async fn library_edit(app: AppHandle, id: i64) -> Result<(), String> {
    editor::open_library(&app, id)
}
