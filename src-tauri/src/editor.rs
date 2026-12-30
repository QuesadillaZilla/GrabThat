//! Annotation editor window (PRD ED-*): opens on a capture, keeps the session's recent
//! captures for its tray, saves and opens `.grabthat` projects (ED-13), and takes back the
//! flattened result for the clipboard, a file (EX-1) or a drag out of the window (ED-12).
//!
//! Annotations are drawn in the web view (Konva), which also flattens them at full
//! resolution and hands Rust raw RGBA. Moving the final render into Rust (PRD §8) is later.

use std::collections::HashMap;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use image::{imageops, RgbaImage};
use serde::{Deserialize, Serialize};
use tauri::ipc::{InvokeBody, Request, Response};
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind, MessageDialogResult};

use crate::capture::{self, CaptureState, Last, SESSION_ID_BASE};
use crate::settings::Called;
use crate::library::Library;
use crate::util::err;

pub const EDITOR_LABEL: &str = "editor";
const PROJECT_EXT: &str = "grabthat";
/// Projects saved before the app was renamed from Snapmark. They still open.
const OLD_PROJECT_EXT: &str = "snapmark";
/// 2 added pasted images, 3 the user's own stamps, 4 painted parts and holes that go on before a
/// cut. Projects are written as the lowest that has
/// what they use, for older versions.
const PROJECT_VERSION: u32 = 4;

/// What the editor window is showing.
#[derive(Default)]
pub struct EditorState {
    pub current: Mutex<Option<Last>>,
    /// Annotations from an opened project, handed to the web view once on its next load.
    pub pending_doc: Mutex<Option<serde_json::Value>>,
    /// Where each capture's project was opened from or last saved, by capture id.
    pub project_paths: Mutex<HashMap<u64, PathBuf>>,
    /// The editor has edits that quitting now would lose.
    pub unsaved: AtomicBool,
}

fn current(app: &AppHandle) -> Result<Last, String> {
    let cur = details_of_current(app).ok_or("no capture open")?;
    if cur.image.width() > 0 {
        return Ok(cur);
    }
    let cur = cur.loaded()?;
    if let Some(c) = app.state::<EditorState>().current.lock().unwrap().as_mut().filter(|c| c.id == cur.id) {
        c.image = cur.image.clone();
    }
    capture::rest_later(app);
    Ok(cur)
}

/// The open capture, maybe without its picture.
fn details_of_current(app: &AppHandle) -> Option<Last> {
    app.state::<EditorState>().current.lock().unwrap().clone()
}

/// Lets go of the open capture's picture until it's wanted: its window is closed.
pub fn rest(app: &AppHandle) {
    if let Some(c) = app.state::<EditorState>().current.lock().unwrap().as_mut() {
        c.rest();
    }
}

fn show(app: &AppHandle) -> Result<(), String> {
    show_view(app, View::Editor)
}

/// The window's two views: the editor and the library (PRD LB-1), like Snagit's.
#[derive(Clone, Copy, PartialEq)]
pub enum View {
    Editor,
    Library,
}

/// Brings up the editor window with the New Picture sheet open (NewPicture.svelte).
pub fn show_new(app: &AppHandle) -> Result<(), String> {
    if let Some(w) = app.get_webview_window(EDITOR_LABEL) {
        w.unminimize().and_then(|_| w.show()).and_then(|_| w.set_focus()).map_err(err)?;
        return w.emit_to(EDITOR_LABEL, "menu", "new").map_err(err);
    }
    NEW.store(true, Ordering::Relaxed);
    show_view(app, View::Editor)
}
/// The window being made starts with the New Picture sheet.
static NEW: AtomicBool = AtomicBool::new(false);

/// Brings up the editor window on a view, creating the window if needed. Showing the
/// editor view also reloads it on the current capture.
pub fn show_view(app: &AppHandle, view: View) -> Result<(), String> {
    let name = if view == View::Editor { "editor" } else { "library" };
    if let Some(w) = app.get_webview_window(EDITOR_LABEL) {
        if view == View::Editor {
            w.emit("editor:load", ()).map_err(err)?;
        }
        w.emit("workspace:view", name).map_err(err)?;
        let _ = w.unminimize();
        w.show().map_err(err)?;
        w.set_focus().map_err(err)?;
        crate::windows::update_dock(app, None);
        return Ok(());
    }
    // The first view is handed over before the page loads (a query string on the URL would
    // turn it into a path the app doesn't serve).
    let w = WebviewWindowBuilder::new(app, EDITOR_LABEL, WebviewUrl::App("index.html".into()))
        .initialization_script(format!("window.__GRABTHAT_VIEW__ = {name:?}; window.__GRABTHAT_NEW__ = {};", NEW.swap(false, Ordering::Relaxed)))
        .title("GrabThat")
        .inner_size(1440.0, 900.0)
        .min_inner_size(520.0, 420.0)
        .center();
    // The page draws its own title strip (TitleStrip.svelte, 38 px), and a Mac puts its window
    // buttons in it, 20 px in and centred; elsewhere the page draws them (WindowButtons.svelte).
    #[cfg(target_os = "macos")]
    let w = w
        .title_bar_style(tauri::TitleBarStyle::Overlay)
        .hidden_title(true)
        .traffic_light_position(tauri::LogicalPosition::new(20.0, 21.0));
    #[cfg(not(target_os = "macos"))]
    let w = w.decorations(false);
    let w = w.build().map_err(err)?;
    w.set_focus().map_err(err)?;
    crate::windows::update_dock(app, None);
    Ok(())
}

/// Opens the editor on the latest capture.
pub fn open(app: &AppHandle) -> Result<(), String> {
    let last = app
        .state::<CaptureState>()
        .last
        .lock()
        .unwrap()
        .clone()
        .ok_or("Nothing captured yet")?
        .loaded()?;
    *app.state::<EditorState>().current.lock().unwrap() = Some(last);
    show(app)
}

/// Opens the editor on a capture from the corner card.
pub fn open_from_card(app: &AppHandle, id: u64) -> Result<(), String> {
    *app.state::<EditorState>().current.lock().unwrap() = Some(capture::on_card(app, id)?);
    show(app)
}

/// Switches the editor to a capture.
pub fn select_recent(app: &AppHandle, id: u64) -> Result<(), String> {
    let last = find(app, id)?;
    *app.state::<EditorState>().current.lock().unwrap() = Some(last);
    Ok(())
}

/// A capture by id: the open one, one still in memory, or one read back from the library.
fn find(app: &AppHandle, id: u64) -> Result<Last, String> {
    if details_of_current(app).is_some_and(|c| c.id == id) {
        return current(app);
    }
    let capture = app.state::<CaptureState>();
    let found = capture.recent.lock().unwrap().iter().find(|r| r.id == id).cloned();
    match found {
        Some(l) => Ok(l),
        None if id < SESSION_ID_BASE => {
            let lib = app.try_state::<Library>().ok_or("the library isn't available")?;
            let item = lib.get(id as i64)?;
            let image = open_original(&item)?;
            let l = Last {
                id,
                image: Arc::new(image),
                path: Some(PathBuf::from(&item.path)),
                rect: (0.0, 0.0, 0.0, 0.0),
                app_name: item.app,
                scale: item.scale,
                taken: local_time(item.taken),
                pointer: None,
            };
            capture.keep(l.clone());
            capture::rest_later(app);
            Ok(l)
        }
        None => Err("that capture is no longer available".into()),
    }
}

/// A library capture's untouched image.
pub fn open_original(item: &crate::library::Item) -> Result<RgbaImage, String> {
    if item.slip.is_some() {
        return Err("This is text, without a picture.".into());
    }
    if item.missing {
        return Err(format!("The original file is missing: {}. Put it back to open this capture; its edits are kept.", item.path));
    }
    Ok(image::open(&item.path).map_err(err)?.to_rgba8())
}

/// A library capture's untouched image as raw RGBA, for the editor to draw its edits on.
/// Opened projects aren't in the library; theirs is in memory.
pub fn library_image(app: &AppHandle, id: i64) -> Result<Response, String> {
    if id as u64 >= SESSION_ID_BASE {
        return Ok(raw_with_header(&find(app, id as u64)?.image));
    }
    let lib = app.try_state::<Library>().ok_or("the library isn't available")?;
    Ok(raw_with_header(&open_original(&lib.get(id)?)?))
}

#[derive(Serialize)]
pub struct EditorInfo {
    pub id: u64,
    pub width: u32,
    pub height: u32,
    pub scale: f64,
    pub app: String,
    pub taken: String,
    pub project: Option<String>,
    /// Annotations from an opened project, if this load comes from one.
    pub doc: Option<serde_json::Value>,
    /// Annotations autosaved for this library capture, if any.
    pub saved: Option<serde_json::Value>,
}

pub fn info(app: &AppHandle) -> Result<EditorInfo, String> {
    let cur = current(app)?;
    let state = app.state::<EditorState>();
    let project = state
        .project_paths
        .lock()
        .unwrap()
        .get(&cur.id)
        .and_then(|p| p.file_name())
        .map(|n| n.to_string_lossy().into_owned());
    let doc = state.pending_doc.lock().unwrap().take();
    let saved = if cur.id < SESSION_ID_BASE {
        app.try_state::<Library>()
            .and_then(|lib| lib.doc(cur.id as i64).ok().flatten())
            .and_then(|s| serde_json::from_str(&s).ok())
    } else {
        None
    };
    Ok(EditorInfo {
        id: cur.id,
        width: cur.image.width(),
        height: cur.image.height(),
        scale: cur.scale,
        app: cur.app_name.clone(),
        taken: cur.taken.format("%H:%M").to_string(),
        project,
        doc,
        saved,
    })
}

/// Saves a library capture's annotations as they change, so they're there the next time
/// it's opened. `None` (nothing drawn) clears them. Other captures (opened projects) are
/// saved with ⌘S instead.
pub fn autosave(app: &AppHandle, id: u64, doc: Option<serde_json::Value>) -> Result<(), String> {
    if id >= SESSION_ID_BASE {
        return Ok(());
    }
    let lib = app.try_state::<Library>().ok_or("the library isn't available")?;
    let json = doc.map(|d| d.to_string());
    let was = lib.doc(id as i64)?;
    lib.set_doc(id as i64, json.as_deref())?;
    if was != json {
        capture::edited(app, id);
    }
    if json.is_none() {
        // Nothing drawn any more: the preview goes back to the plain screenshot.
        if std::fs::remove_file(lib.edited_thumb_path(id as i64)).is_ok() {
            let _ = app.emit("library:changed", id);
        }
    }
    Ok(())
}

/// Stores the editor's small render of a library capture with its annotations (a PNG in
/// the request body, the capture id in `x-id`), used as its preview in the library and tray.
pub fn save_edited_thumb(app: &AppHandle, request: &Request<'_>) -> Result<(), String> {
    let id: u64 = header(request, "x-id")?.parse().map_err(err)?;
    if id >= SESSION_ID_BASE {
        return Ok(());
    }
    let InvokeBody::Raw(png) = request.body() else {
        return Err("expected the preview as raw bytes".into());
    };
    let lib = app.try_state::<Library>().ok_or("the library isn't available")?;
    // Skip if the capture was deleted meanwhile.
    if lib.get(id as i64).is_err() {
        return Ok(());
    }
    std::fs::write(lib.edited_thumb_path(id as i64), png).map_err(err)?;
    let _ = app.emit("library:changed", id);
    Ok(())
}

pub fn raw_with_header(img: &RgbaImage) -> Response {
    let raw = img.as_raw();
    let mut out = Vec::with_capacity(8 + raw.len());
    out.extend_from_slice(&img.width().to_le_bytes());
    out.extend_from_slice(&img.height().to_le_bytes());
    out.extend_from_slice(raw);
    Response::new(out)
}

/// The capture being edited as raw RGBA (8-byte width/height header), like the overlay.
pub fn image(app: &AppHandle) -> Result<Response, String> {
    Ok(raw_with_header(&current(app)?.image))
}

// ---- Recent captures tray -------------------------------------------------------------------

/// Opens the editor on a library capture.
pub fn open_library(app: &AppHandle, id: i64) -> Result<(), String> {
    select_recent(app, id as u64)?;
    show(app)
}

#[derive(Serialize)]
pub struct RecentItem {
    pub id: u64,
    pub width: u32,
    pub height: u32,
    pub app: String,
    /// The title of the window it shows, if it had one.
    pub title: String,
    /// The name the user gave it; empty if none.
    pub given: String,
    pub taken: String,
    /// The library thumbnail file, once made. Without one the tray asks for pixels.
    pub thumb: Option<String>,
    /// The thumbnail's modified time, so an edited preview replaces the cached one.
    pub thumb_rev: i64,
}

/// The tray: opened projects from this session, then the newest library captures.
/// `sort` "modified" lists the most recently edited library captures first, labelled with
/// when they were edited.
pub fn recent(app: &AppHandle, sort: Option<String>) -> Vec<RecentItem> {
    let mut items: Vec<RecentItem> = app
        .state::<CaptureState>()
        .recent
        .lock()
        .unwrap()
        .iter()
        .filter(|r| r.id >= SESSION_ID_BASE)
        .map(|r| RecentItem {
            id: r.id,
            width: r.image.width(),
            height: r.image.height(),
            app: r.app_name.clone(),
            title: String::new(),
            given: String::new(),
            taken: r.taken.format("%H:%M").to_string(),
            thumb: None,
            thumb_rev: 0,
        })
        .collect();
    if let Some(lib) = app.try_state::<Library>() {
        let by_modified = sort.as_deref() == Some("modified");
        let q = crate::library::Query { limit: Some(RECENT_MAX as i64), sort, kind: Some("image".into()), ..Default::default() };
        for i in lib.list(&q).unwrap_or_default() {
            let when = if by_modified { i.modified } else { i.taken };
            let taken = chrono::DateTime::from_timestamp_millis(when).map(|t| t.with_timezone(&chrono::Local));
            let today = chrono::Local::now().date_naive();
            items.push(RecentItem {
                id: i.id as u64,
                width: i.width,
                height: i.height,
                app: i.app,
                title: i.title,
                given: i.given,
                taken: taken
                    .map(|t| if t.date_naive() == today { t.format("%H:%M") } else { t.format("%b %-d") }.to_string())
                    .unwrap_or_default(),
                thumb: std::path::Path::new(&i.thumb).exists().then_some(i.thumb),
                thumb_rev: i.thumb_rev,
            });
        }
    }
    // The bar ends in a card that opens the library, which has the rest.
    items.truncate(RECENT_MAX);
    items
}

/// How many captures the editor's recent bar shows.
pub const RECENT_MAX: usize = 20;

/// A small thumbnail (fits 240×150) as raw RGBA with the size header.
pub fn recent_thumb(app: &AppHandle, id: u64) -> Result<Response, String> {
    let img = app
        .state::<CaptureState>()
        .recent
        .lock()
        .unwrap()
        .iter()
        .find(|r| r.id == id)
        .map(|r| r.image.clone())
        .ok_or("no such capture")?;
    let (tw, th) = crate::util::fit(img.width(), img.height(), 240, 150);
    let small = imageops::thumbnail(&*img, tw, th);
    Ok(raw_with_header(&small))
}

// ---- Flattened output -----------------------------------------------------------------------

fn header<'a>(request: &'a Request<'_>, name: &str) -> Result<&'a str, String> {
    request
        .headers()
        .get(name)
        .and_then(|v| v.to_str().ok())
        .ok_or_else(|| format!("missing {name} header"))
}

/// Keeps pixels made in the editor (pasted.rs).
pub fn keep_picture(app: &AppHandle, request: &Request<'_>) -> Result<(), String> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("expected raw image bytes".into());
    };
    let size = |name| header(request, name)?.parse::<u32>().map_err(err);
    let img = RgbaImage::from_raw(size("x-width")?, size("x-height")?, bytes.clone()).ok_or("image size does not match")?;
    crate::pasted::keep(app, header(request, "x-id")?, &img)
}

/// Receives the flattened image (raw RGBA body, size in headers) and copies it, saves it,
/// pins it on screen, or writes it to a temp file to drag out or print. Returns the path for
/// "save", "drag" and "print".
pub fn export(app: &AppHandle, request: &Request<'_>) -> Result<Option<String>, String> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("expected raw image bytes".into());
    };
    let w: u32 = header(request, "x-width")?.parse().map_err(err)?;
    let h: u32 = header(request, "x-height")?.parse().map_err(err)?;
    let action = header(request, "x-action")?.to_string();
    let img = RgbaImage::from_raw(w, h, bytes.clone()).ok_or("image size does not match")?;

    // The size and density set in the Image panel.
    let sized = |scale: f64| crate::settings::Sizing {
        scale,
        ppi: header(request, "x-ppi").ok().and_then(|s| s.parse().ok()).filter(|p: &f64| (1.0..=10_000.0).contains(p)),
        exact: header(request, "x-exact").is_ok(),
    };

    match action.as_str() {
        "copy" => {
            // The library copies captures other than the open one, and says their scale.
            let given = header(request, "x-scale").ok().and_then(|s| s.parse().ok());
            let scale = given.or_else(|| details_of_current(app).map(|c| c.scale)).unwrap_or(1.0);
            capture::copy_to_clipboard(app, &img, sized(scale))?;
            Ok(None)
        }
        "save" => save_as(app, &img, sized),
        "pin" => {
            let id = header(request, "x-id")?.parse().map_err(err)?;
            let scale = header(request, "x-scale")?.parse().map_err(err)?;
            capture::pin_capture(app, id, img, scale)?;
            Ok(None)
        }
        "drag" | "print" => {
            let id = header(request, "x-id")?.parse().map_err(err)?;
            let (scale, called) = details(app, id)?;
            let e = if action == "print" { crate::dragout::to_print(app) } else { crate::settings::export(app) };
            crate::dragout::prepare_edited(&img, sized(scale), &called, e).map(Some)
        }
        other => Err(format!("unknown export action {other}")),
    }
}

/// Asks where to save, starting in the export folder with the default format and name.
fn save_as(app: &AppHandle, img: &RgbaImage, sized: impl Fn(f64) -> crate::settings::Sizing) -> Result<Option<String>, String> {
    let cur = details_of_current(app);
    let (scale, called) = cur
        .map(|c| (c.scale, c.called(app)))
        .unwrap_or((1.0, Called { given: String::new(), app: String::new(), taken: chrono::Local::now() }));
    crate::settings::save_dialog(app, "Export Image", img, sized(scale), &called)
}

/// A capture's scale and what its files are named after, without reading its image.
fn details(app: &AppHandle, id: u64) -> Result<(f64, Called), String> {
    if id >= SESSION_ID_BASE {
        return find(app, id).map(|c| (c.scale, c.called(app)));
    }
    let item = app.try_state::<Library>().ok_or("the library isn't available")?.get(id as i64)?;
    Ok((item.scale, item.called()))
}

pub fn local_time(ms: i64) -> chrono::DateTime<chrono::Local> {
    chrono::DateTime::from_timestamp_millis(ms)
        .map(|t| t.with_timezone(&chrono::Local))
        .unwrap_or_else(chrono::Local::now)
}

/// Writes a capture without edits to a file, to drag into another app or print. An edited one is
/// refused: its image here is the original, showing whatever was redacted.
pub fn drag_original(app: &AppHandle, id: u64, print: bool) -> Result<String, String> {
    let e = if print { crate::dragout::to_print(app) } else { crate::settings::export(app) };
    if id >= SESSION_ID_BASE {
        let c = find(app, id)?;
        return crate::dragout::prepare_capture(&c.image, c.scale, &c.called(app), e);
    }
    let item = app.try_state::<Library>().ok_or("the library isn't available")?.get(id as i64)?;
    if item.slip.is_some() {
        let text = crate::library::get(app)?.info(id as i64, "")?.text;
        return crate::dragout::prepare_text(app, &text, &item.called());
    }
    if item.edited {
        return Err("its edits are still being saved. Try again in a moment.".into());
    }
    crate::dragout::prepare_capture(&open_original(&item)?, item.scale, &item.called(), e)
}

/// A capture's scale: 2 for Retina.
pub fn scale_of(app: &AppHandle, id: u64) -> Result<f64, String> {
    details(app, id).map(|d| d.0)
}

// ---- Projects (ED-13) -------------------------------------------------------------------------
//
// A `.grabthat` file is a zip holding `manifest.json` (format version, capture details and the
// editor document), `image.png` (the untouched capture) and any pasted images in `pasted/`, so
// annotations stay editable.

#[derive(Serialize, Deserialize)]
struct Manifest {
    version: u32,
    app: String,
    scale: f64,
    taken: String,
    doc: serde_json::Value,
}

/// Saves capture `id` (the open one, or one opened earlier) plus `doc` as a project. With
/// `ask` false and a known path, saves in place. Returns the file name, or nothing if the
/// dialog was cancelled.
pub fn save_project(app: &AppHandle, id: u64, doc: serde_json::Value, ask: bool) -> Result<Option<String>, String> {
    let cur = find(app, id)?;
    let state = app.state::<EditorState>();
    let known = state.project_paths.lock().unwrap().get(&id).cloned();
    let path = match known {
        Some(p) if !ask => p,
        _ => {
            let mut called = cur.called(app);
            if called.given.is_empty() {
                called.taken = chrono::Local::now();
            }
            let stem = called.stem(&crate::settings::export(app).name_template, 0, 0);
            let picked = app
                .dialog()
                .file()
                .set_title("Save Project")
                .set_file_name(format!("{stem}.{PROJECT_EXT}"))
                .add_filter("GrabThat project", &[PROJECT_EXT])
                .blocking_save_file();
            match picked.and_then(|p| p.into_path().ok()) {
                Some(p) => p.with_extension(PROJECT_EXT),
                None => return Ok(None),
            }
        }
    };
    // Read them all first: a project missing one would lose it for good.
    let pasted = crate::pasted::used_by(&doc)
        .into_iter()
        .map(|p| {
            let png = std::fs::read(crate::pasted::path(app, &p)?).map_err(|_| "a pasted image is missing".to_string())?;
            Ok((p, png))
        })
        .collect::<Result<Vec<_>, String>>()?;
    write_project(&path, &cur, doc, &pasted)?;
    state.project_paths.lock().unwrap().insert(id, path.clone());
    Ok(path.file_name().map(|n| n.to_string_lossy().into_owned()))
}

/// Whether a document has painted parts, or holes made before one of its cuts.
fn needs_layers(doc: &serde_json::Value) -> bool {
    let cuts = doc["cuts"].as_array().map_or(0, |c| c.len() as u64);
    let mut patches = doc["patches"].as_array().into_iter().flatten();
    patches.any(|p| p["painted"].is_string() || p["at"].as_u64().is_some_and(|at| at < cuts))
}

fn write_project(path: &Path, cur: &Last, doc: serde_json::Value, pasted: &[(String, Vec<u8>)]) -> Result<(), String> {
    let manifest = Manifest {
        version: match pasted {
            _ if needs_layers(&doc) => 4,
            [] => 1,
            p if p.iter().any(|(id, _)| crate::pasted::is_stamp(id)) => 3,
            _ => 2,
        },
        app: cur.app_name.clone(),
        scale: cur.scale,
        taken: cur.taken.to_rfc3339(),
        doc,
    };
    let png = capture::encode_png_fast(&cur.image)?;
    // Write beside the target, then rename, so a failed save never leaves half a file.
    let tmp = path.with_extension("grabthat-tmp");
    {
        let file = std::fs::File::create(&tmp).map_err(err)?;
        let mut zip = zip::ZipWriter::new(file);
        let deflate = zip::write::SimpleFileOptions::default()
            .compression_method(zip::CompressionMethod::Deflated);
        let stored = zip::write::SimpleFileOptions::default()
            .compression_method(zip::CompressionMethod::Stored);
        zip.start_file("manifest.json", deflate).map_err(err)?;
        zip.write_all(&serde_json::to_vec_pretty(&manifest).map_err(err)?).map_err(err)?;
        zip.start_file("image.png", stored).map_err(err)?;
        zip.write_all(&png).map_err(err)?;
        for (id, png) in pasted {
            zip.start_file(format!("pasted/{id}.png"), stored).map_err(err)?;
            zip.write_all(png).map_err(err)?;
        }
        zip.finish().map_err(err)?;
    }
    std::fs::rename(&tmp, path).map_err(err)?;
    Ok(())
}

/// An Excel workbook the page made (`stackSheet.ts`): its files, and the name its picture goes by.
/// It comes as the length of this as JSON (4 bytes), the JSON, and then the picture.
#[derive(Deserialize)]
struct Sheet {
    id: u64,
    parts: Vec<(String, String)>,
    picture: String,
}

fn read_sheet(body: &[u8]) -> Option<(Sheet, &[u8])> {
    let (len, rest) = body.split_first_chunk::<4>()?;
    let (words, png) = rest.split_at_checked(u32::from_le_bytes(*len) as usize)?;
    Some((serde_json::from_slice(words).ok()?, png))
}

/// Saves a workbook, named after its capture. Returns the file name, or nothing if the dialog was
/// cancelled.
pub fn save_sheet(app: &AppHandle, request: &Request<'_>) -> Result<Option<String>, String> {
    let InvokeBody::Raw(body) = request.body() else { return Err("expected the workbook as raw bytes".into()) };
    let (sheet, png) = read_sheet(body).ok_or("the workbook came through broken")?;
    let mut called = find(app, sheet.id)?.called(app);
    if called.given.is_empty() {
        called.taken = chrono::Local::now();
    }
    let stem = called.stem(&crate::settings::export(app).name_template, 0, 0);
    let picked = app
        .dialog()
        .file()
        .set_title("Export to Excel")
        .set_file_name(format!("{stem} tolerance stack.xlsx"))
        .add_filter("Excel workbook", &["xlsx"])
        .blocking_save_file();
    let Some(path) = picked.and_then(|p| p.into_path().ok()) else { return Ok(None) };
    // Added, not swapped in: the name can have dots of its own.
    let path = if path.extension().is_some_and(|e| e.eq_ignore_ascii_case("xlsx")) { path } else { PathBuf::from(format!("{}.xlsx", path.display())) };
    write_sheet(&path, &sheet, png)?;
    Ok(path.file_name().map(|n| n.to_string_lossy().into_owned()))
}

fn write_sheet(path: &Path, sheet: &Sheet, png: &[u8]) -> Result<(), String> {
    // Zipped before the file is touched, so a failure never leaves half of one.
    let mut zip = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
    for (name, content) in &sheet.parts {
        zip.start_file(name.as_str(), zip::write::SimpleFileOptions::default()).map_err(err)?;
        zip.write_all(content.as_bytes()).map_err(err)?;
    }
    zip.start_file(sheet.picture.as_str(), zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Stored)).map_err(err)?;
    zip.write_all(png).map_err(err)?;
    std::fs::write(path, zip.finish().map_err(err)?.into_inner()).map_err(err)
}

/// Opens a file in the editor, asking for one if not given: a `.grabthat` project with its
/// edits, or any image, which joins the library so its edits are kept.
pub fn open_file(app: &AppHandle, path: Option<PathBuf>) -> Result<bool, String> {
    let path = match path {
        Some(p) => p,
        None => {
            let mut kinds = vec![PROJECT_EXT, OLD_PROJECT_EXT];
            kinds.extend(crate::library::extensions());
            let picked = app.dialog().file().set_title("Open").add_filter("Images and GrabThat projects", &kinds).blocking_pick_file();
            let Some(p) = picked.and_then(|p| p.into_path().ok()) else { return Ok(false) };
            p
        }
    };
    if path.extension().is_some_and(|e| e.eq_ignore_ascii_case(PROJECT_EXT) || e.eq_ignore_ascii_case(OLD_PROJECT_EXT)) {
        load_project(app, &path)?;
    } else {
        if !path.is_file() || !crate::library::readable(&path) {
            return Err("GrabThat opens images and .grabthat projects, not this kind of file".into());
        }
        let got = crate::library::import(app, &[path])?;
        let id = got.ids.first().or(got.same.first()).ok_or("GrabThat couldn't read that image")?;
        select_recent(app, *id as u64)?;
    }
    show(app)?;
    Ok(true)
}

/// A project file's document, capture and pasted images (id and PNG).
type Project = (Manifest, image::RgbaImage, Vec<(String, Vec<u8>)>);

/// The most read from each part of a project file. A project can come from anyone, and a zip
/// entry can unpack to far more than its size on disk.
const MAX_MANIFEST: u64 = 64 << 20;
const MAX_IMAGE: u64 = 512 << 20;
const MAX_PASTED: u64 = 64 << 20;

/// Reads a whole zip entry, refusing one bigger than `max`.
fn read_entry(entry: impl Read, max: u64) -> Result<Vec<u8>, String> {
    let mut out = Vec::new();
    entry.take(max + 1).read_to_end(&mut out).map_err(err)?;
    if out.len() as u64 > max {
        return Err("This project file is damaged or too large".into());
    }
    Ok(out)
}

fn read_project(path: &Path) -> Result<Project, String> {
    let file = std::fs::File::open(path).map_err(err)?;
    let mut zip = zip::ZipArchive::new(file).map_err(|_| "not a GrabThat project".to_string())?;
    let mut manifest: Manifest = {
        let bytes = read_entry(zip.by_name("manifest.json").map_err(err)?, MAX_MANIFEST)?;
        serde_json::from_slice(&bytes).map_err(err)?
    };
    if manifest.version > PROJECT_VERSION {
        return Err("This project was made by a newer GrabThat".into());
    }
    // Pixels per point: anything odd (0, negative, NaN) would break sizes and exports.
    if !(manifest.scale.is_finite() && (0.5..=8.0).contains(&manifest.scale)) {
        manifest.scale = 2.0;
    }
    let png = read_entry(zip.by_name("image.png").map_err(err)?, MAX_IMAGE)?;
    let image = image::load_from_memory(&png).map_err(err)?.to_rgba8();
    let mut pasted = Vec::new();
    for id in crate::pasted::used_by(&manifest.doc) {
        // One that's missing (or damaged) shows as an empty box instead of stopping the rest.
        if let Some(png) = zip.by_name(&format!("pasted/{id}.png")).ok().and_then(|f| read_entry(f, MAX_PASTED).ok()) {
            pasted.push((id, png));
        }
    }
    Ok((manifest, image, pasted))
}

fn load_project(app: &AppHandle, path: &Path) -> Result<(), String> {
    let (manifest, image, pasted) = read_project(path)?;
    for (id, png) in pasted {
        let to = crate::pasted::path(app, &id)?;
        if !to.exists() {
            std::fs::write(&to, &png).map_err(err)?;
        }
    }

    let capture = app.state::<CaptureState>();
    let last = Last {
        id: capture.next_id(),
        image: Arc::new(image),
        path: None,
        rect: (0.0, 0.0, 0.0, 0.0),
        app_name: manifest.app,
        scale: manifest.scale,
        taken: chrono::DateTime::parse_from_rfc3339(&manifest.taken)
            .map(|t| t.with_timezone(&chrono::Local))
            .unwrap_or_else(|_| chrono::Local::now()),
        pointer: None,
    };
    capture.remember(last.clone());
    let state = app.state::<EditorState>();
    state.project_paths.lock().unwrap().insert(last.id, path.to_path_buf());
    *state.current.lock().unwrap() = Some(last);
    *state.pending_doc.lock().unwrap() = Some(manifest.doc);
    Ok(())
}

// ---- Unsaved work -----------------------------------------------------------------------------

pub fn has_unsaved(app: &AppHandle) -> bool {
    app.state::<EditorState>().unsaved.load(Ordering::Relaxed) && app.get_webview_window(EDITOR_LABEL).is_some()
}

pub fn set_unsaved(app: &AppHandle, unsaved: bool) {
    app.state::<EditorState>().unsaved.store(unsaved, Ordering::Relaxed);
}

/// Quits, first letting the editor save or ask about unsaved work. The editor answers with the
/// `quit_ready` command, or not at all if the user cancels.
pub fn quit(app: &AppHandle) {
    if has_unsaved(app)
        && let Some(w) = app.get_webview_window(EDITOR_LABEL)
    {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
        if w.emit("editor:quit", ()).is_ok() {
            return;
        }
    }
    app.exit(0);
}

/// "Save changes?" for a project. Returns "save", "discard" or "cancel".
pub fn confirm_save_project(app: &AppHandle, name: &str) -> &'static str {
    let (save, discard) = ("Save", "Don't Save");
    let r = app
        .dialog()
        .message("Your changes will be lost if you don't save them.")
        .title(format!("Save the changes to {name}?"))
        .kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::YesNoCancelCustom(save.into(), discard.into(), "Cancel".into()))
        .blocking_show_with_result();
    match r {
        MessageDialogResult::Yes => "save",
        MessageDialogResult::No => "discard",
        MessageDialogResult::Custom(s) if s == save => "save",
        MessageDialogResult::Custom(s) if s == discard => "discard",
        _ => "cancel",
    }
}

/// Edits to a library capture couldn't be written. True to close anyway.
pub fn confirm_lose_edits(app: &AppHandle) -> bool {
    app.dialog()
        .message("GrabThat couldn't save your latest edits to the library. If you close now, they will be lost.")
        .title("Close without saving?")
        .kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::OkCancelCustom("Close Anyway".into(), "Keep Open".into()))
        .blocking_show()
}

/// Smart redact (PRD ED-17): sensitive text in the open capture, with boxes in image pixels.
pub fn redact_scan(app: &AppHandle) -> Result<Vec<crate::ocr::Found>, String> {
    let cur = current(app)?;
    let t = std::time::Instant::now();
    let found = crate::ocr::find_sensitive(&cur.image)?;
    log::info!("smart redact: {} matches in {} ms", found.len(), t.elapsed().as_millis());
    Ok(found)
}

/// The words in the open capture, with their places in image pixels (PRD OC-3).
pub fn words(app: &AppHandle) -> Result<Vec<crate::ocr::Words>, String> {
    let cur = current(app)?;
    let t = std::time::Instant::now();
    let lines = crate::ocr::words(&cur.image)?;
    log::info!("text in the picture: {} lines in {} ms", lines.len(), t.elapsed().as_millis());
    Ok(lines)
}

/// Asks before following something read in a picture, showing where it goes. Only web pages,
/// emails and phone numbers.
pub fn confirm_link(app: &AppHandle, url: &str) -> Result<bool, String> {
    let (ask, go) = match url.split(':').next().map(str::to_ascii_lowercase).as_deref() {
        Some("http" | "https") => ("Open this link?", "Open"),
        Some("mailto") => ("Start an email?", "Start Email"),
        Some("tel") => ("Call this number?", "Call"),
        _ => return Err("GrabThat can't open that".into()),
    };
    Ok(app
        .dialog()
        .message(format!("It goes to:\n{url}\n\nIt was read from the picture, so check it's right."))
        .title(ask)
        .buttons(MessageDialogButtons::OkCancelCustom(go.into(), "Cancel".into()))
        .blocking_show())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_sheet_has_its_parts() {
        let path = std::env::temp_dir().join(format!("grabthat-sheet-{}.xlsx", std::process::id()));
        let words = r#"{"id":7,"parts":[["[Content_Types].xml","<Types/>"],["xl/workbook.xml","<a>−</a>"]],"picture":"xl/media/image1.png"}"#;
        let body = [&(words.len() as u32).to_le_bytes(), words.as_bytes(), b"png"].concat();
        let (sheet, png) = read_sheet(&body).unwrap();
        assert_eq!((sheet.id, png), (7, &b"png"[..]));
        assert!(read_sheet(&body[..9]).is_none() && read_sheet(&[1]).is_none(), "cut short");
        write_sheet(&path, &sheet, png).unwrap();
        let mut zip = zip::ZipArchive::new(std::fs::File::open(&path).unwrap()).unwrap();
        assert_eq!(zip.name_for_index(0), Some("[Content_Types].xml"));
        assert_eq!(read_entry(zip.by_name("xl/workbook.xml").unwrap(), 100).unwrap(), "<a>−</a>".as_bytes());
        assert_eq!(read_entry(zip.by_name("xl/media/image1.png").unwrap(), 100).unwrap(), b"png");
        std::fs::remove_file(path).unwrap();
    }

    #[test]
    fn projects_keep_pasted_images() {
        let path = std::env::temp_dir().join(format!("grabthat-test-{}.grabthat", std::process::id()));
        let last = Last {
            id: 1,
            image: Arc::new(image::RgbaImage::from_pixel(4, 3, image::Rgba([1, 2, 3, 255]))),
            path: None,
            rect: (0.0, 0.0, 0.0, 0.0),
            app_name: "Safari".into(),
            scale: 2.0,
            taken: chrono::Local::now(),
            pointer: None,
        };
        let doc = serde_json::json!({ "anns": [{ "type": "picture", "picture": "p1" }, { "type": "picture", "picture": "gone" }] });
        write_project(&path, &last, doc.clone(), &[("p1".into(), b"pixels".to_vec())]).unwrap();
        let (manifest, image, pasted) = read_project(&path).unwrap();
        assert_eq!((manifest.version, manifest.doc), (2, doc));
        assert_eq!(image, *last.image);
        assert_eq!(pasted, [("p1".to_string(), b"pixels".to_vec())]);

        let doc = serde_json::json!({ "anns": [{ "type": "stamp", "value": "own:s1" }] });
        write_project(&path, &last, doc, &[("s1".into(), b"stamp".to_vec())]).unwrap();
        let (manifest, _, pasted) = read_project(&path).unwrap();
        assert_eq!(manifest.version, 3);
        assert_eq!(pasted, [("s1".to_string(), b"stamp".to_vec())]);

        let doc = serde_json::json!({ "anns": [], "cuts": [], "patches": [{ "painted": "f1", "items": [] }] });
        write_project(&path, &last, doc, &[("f1".into(), b"paint".to_vec())]).unwrap();
        let (manifest, _, pasted) = read_project(&path).unwrap();
        assert_eq!((manifest.version, pasted.len()), (4, 1));
        for (at, version) in [(0, 4), (1, 1)] {
            write_project(&path, &last, serde_json::json!({ "anns": [], "cuts": [{}], "patches": [{ "fill": "auto", "at": at }] }), &[]).unwrap();
            assert_eq!(read_project(&path).unwrap().0.version, version, "a hole made with {at} cuts");
        }

        // Without any, older versions can still open it.
        write_project(&path, &last, serde_json::json!({ "anns": [] }), &[]).unwrap();
        let (manifest, _, pasted) = read_project(&path).unwrap();
        assert_eq!(manifest.version, 1);
        assert!(pasted.is_empty());
        std::fs::remove_file(&path).unwrap();
    }

    #[test]
    fn project_entries_are_size_limited() {
        assert_eq!(read_entry(&b"abc"[..], 3).unwrap(), b"abc");
        assert!(read_entry(&b"abcd"[..], 3).is_err(), "one byte over the limit");
    }
}
