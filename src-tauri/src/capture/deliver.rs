//! What happens to every capture once it's taken: onto the clipboard, into the library
//! folder (in the background), and on to the card or the editor.

use std::io::Cursor;
use std::path::PathBuf;
use std::sync::atomic::Ordering;
use std::sync::{Arc, Condvar, Mutex};
use std::time::{Duration, Instant};

use image::codecs::png::{CompressionType, FilterType, PngEncoder};
use image::{ImageEncoder, RgbaImage};
use tauri::image::Image;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_clipboard_manager::ClipboardExt;

use super::*;
use crate::library::Library;
use crate::util::err;

/// Captures whose files are still being written. Quitting waits for these.
static SAVING: (Mutex<usize>, Condvar) = (Mutex::new(0), Condvar::new());

/// Counts as a save in progress until it's dropped, however the save ends.
struct Saving;

impl Saving {
    fn start() -> Saving {
        *SAVING.0.lock().unwrap() += 1;
        Saving
    }
}

impl Drop for Saving {
    fn drop(&mut self) {
        *SAVING.0.lock().unwrap() -= 1;
        SAVING.1.notify_all();
    }
}

/// Waits for captures being written to reach the disk. False if that took too long.
pub fn wait_for_saves(limit: Duration) -> bool {
    let left = SAVING.0.lock().unwrap();
    let (left, _) = SAVING.1.wait_timeout_while(left, limit, |n| *n > 0).unwrap();
    *left == 0
}

/// Copies the image to the clipboard first (the user is waiting on that), shows the card,
/// then saves a PNG to the library folder in the background.
pub fn deliver(
    app: &AppHandle,
    img: RgbaImage,
    started: Instant,
    kind: &'static str,
    display: Display,
    rect: (f64, f64, f64, f64),
    app_name: String,
) -> Result<(), String> {
    let (w, h) = (img.width(), img.height());
    // Whatever happens here, the capture itself is still kept and saved below.
    let copied = copy_to_clipboard(app, &img, display.scale);
    let total_ms = started.elapsed().as_millis();
    match &copied {
        Ok(()) => log::info!("{kind} capture {w}x{h} on clipboard after {total_ms} ms"),
        Err(e) => log::error!("{kind} capture {w}x{h} could not be copied: {e}"),
    }
    let saving = Saving::start();

    let img = Arc::new(img);
    let state = app.state::<CaptureState>();
    let taken = chrono::Local::now();
    // The library row is added now, so the capture's id is its library id from the start.
    let path = library_path(app);
    let lib = app.try_state::<Library>();
    let lib_id = match (&path, &lib) {
        (Ok(p), Some(lib)) => lib
            .add(p, &app_name, taken, w, h, display.scale)
            .inspect_err(|e| log::error!("library: could not add capture: {e}"))
            .ok(),
        _ => None,
    };
    let id = lib_id.map(|i| i as u64).unwrap_or_else(|| state.next_id());
    state.remember(Last {
        id,
        image: img.clone(),
        path: None,
        rect,
        app_name: app_name.clone(),
        scale: display.scale,
        taken,
    });

    let done = CaptureDone { width: w, height: h, app: app_name, total_ms, kind, text: None, lines: 0, problem: copied.err().map(|e| format!("It's in your Library, but couldn't be copied: {e}")) };
    use crate::settings::AfterCapture;
    // Captured while working in GrabThat's own window: the new capture opens in its editor,
    // whatever happens after a capture otherwise. From any other app, the setting decides.
    let window_open = app
        .get_webview_window(crate::editor::EDITOR_LABEL)
        .is_some_and(|w| w.is_visible().unwrap_or(false) && !w.is_minimized().unwrap_or(false));
    let was_hidden = HIDDEN_FOR_CAPTURE.swap(false, Ordering::Relaxed);
    let in_grabthat = was_hidden || (window_open && GRABTHAT_WAS_FRONT.load(Ordering::Relaxed));
    let after = if in_grabthat && done.problem.is_none() {
        AfterCapture::Editor
    } else {
        app.state::<crate::settings::SettingsState>().get().after_capture
    };
    match after {
        AfterCapture::Editor => {
            // Off this thread: opening the window mustn't hold up saving the file.
            let app = app.clone();
            std::thread::spawn(move || {
                if let Err(e) = crate::editor::open(&app) {
                    report_error(&app, format!("The capture is in your Library, but the editor didn't open: {e}"));
                }
            });
        }
        AfterCapture::Copy if done.problem.is_none() => {}
        _ => show_card(app, &display, &done),
    }
    let _ = app.emit("capture:done", done.clone());

    let app = app.clone();
    std::thread::spawn(move || {
        let result = path.and_then(|path| {
            // Written beside it, then moved over the empty placeholder: a crash part-way never
            // leaves a half-written PNG under the capture's name.
            let part = path.with_extension("png.part");
            let written = encode_png(&img).and_then(|png| {
                std::fs::write(&part, &png).and_then(|_| std::fs::rename(&part, &path)).map_err(|e| {
                    let _ = std::fs::remove_file(&part);
                    err(e)
                })
            });
            if written.is_err() {
                let _ = std::fs::remove_file(&path); // the empty placeholder
            }
            written.map(|_| path)
        });
        if let (Some(lib_id), Some(lib)) = (lib_id, app.try_state::<Library>()) {
            match &result {
                Ok(_) => lib.saved(lib_id, img.clone()),
                Err(_) => lib.forget(lib_id),
            }
        }
        drop(saving); // on disk (or failed): quitting needn't wait any longer
        match result {
            Ok(path) => {
                app.state::<CaptureState>().saved_to(&img, &path);
            }
            Err(e) => {
                log::error!("saving capture failed: {e}");
                let problem = format!("It couldn't be saved to the library: {e}. Use Save to keep it.");
                show_card(&app, &display, &CaptureDone { problem: Some(problem), ..done });
            }
        }
    });
    Ok(())
}

// ---- Encoding and paths ----------------------------------------------------------------------

/// PNG-encodes with fast settings: used for previews, where speed beats file size.
pub fn encode_png_fast(img: &RgbaImage) -> Result<Vec<u8>, String> {
    let mut out = Vec::new();
    PngEncoder::new_with_quality(Cursor::new(&mut out), CompressionType::Fast, FilterType::Sub)
        .write_image(img.as_raw(), img.width(), img.height(), image::ExtendedColorType::Rgba8)
        .map_err(err)?;
    Ok(out)
}

pub fn encode_png(img: &RgbaImage) -> Result<Vec<u8>, String> {
    let mut out = Vec::new();
    PngEncoder::new_with_quality(Cursor::new(&mut out), CompressionType::Default, FilterType::Adaptive)
        .write_image(img.as_raw(), img.width(), img.height(), image::ExtendedColorType::Rgba8)
        .map_err(err)?;
    Ok(out)
}

/// The export name for a capture taken now, from the name template, with an extension.
pub fn file_name(app: &AppHandle, app_name: &str, ext: &str) -> String {
    let e = crate::settings::export(app);
    format!("{}.{ext}", crate::settings::file_stem(&e.name_template, app_name, chrono::Local::now(), 0, 0))
}

/// Puts an image on the clipboard, halved to 1x first if the export settings ask for it.
pub fn copy_to_clipboard(app: &AppHandle, img: &RgbaImage, scale: f64) -> Result<(), String> {
    let e = crate::settings::export(app);
    let small = crate::settings::output_image(img, scale, &e);
    let out = small.as_ref().unwrap_or(img);
    app.clipboard().write_image(&Image::new(out.as_raw(), out.width(), out.height())).map_err(err)
}

/// Every capture is kept in the library folder, ~/Pictures/GrabThat (PRD LB-1). The name is
/// reserved by creating the file at once, so two captures in the same second can't collide
/// while the first is still being encoded.
pub fn library_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().picture_dir().map_err(err)?.join(crate::rename::PICTURES);
    std::fs::create_dir_all(&dir).map_err(err)?;
    let stamp = chrono::Local::now().format("%Y-%m-%d at %H.%M.%S");
    for n in 1..1000 {
        let name = if n == 1 { format!("GrabThat {stamp}.png") } else { format!("GrabThat {stamp} ({n}).png") };
        let path = dir.join(name);
        match std::fs::OpenOptions::new().write(true).create_new(true).open(&path) {
            Ok(_) => return Ok(path),
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(err(e)),
        }
    }
    Err("could not find a free file name".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn quitting_waits_for_a_save_in_progress() {
        let saving = Saving::start();
        assert!(!wait_for_saves(Duration::from_millis(20)), "still saving");
        let t = std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(50));
            drop(saving);
        });
        assert!(wait_for_saves(Duration::from_secs(5)));
        t.join().unwrap();
    }
}
