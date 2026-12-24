//! Commands for a capture in progress: the overlay, timed and scrolling captures, the
//! after-capture card, dragging captures out, and pins.

use std::time::Instant;

use tauri::ipc::Response;
use tauri::{AppHandle, Manager, State};

use crate::capture::{self, CaptureState, OVERLAY_LABEL};
use crate::util::err;
use crate::{dragout, editor};
#[cfg(target_os = "macos")]
use crate::scroll;

/// The frozen display as raw RGBA (8-byte width/height header), for the overlay to draw.
#[tauri::command]
pub async fn get_frozen(app: AppHandle) -> Result<Response, String> {
    let t = Instant::now();
    let raw = capture::frozen_raw(&app)?;
    log::info!("prepared frozen preview ({} MB raw) in {} ms", raw.len() / 1_048_576, t.elapsed().as_millis());
    Ok(Response::new(raw))
}

/// The picture of the pointer as it was when the display was frozen, as a PNG.
#[tauri::command]
pub fn overlay_pointer(app: AppHandle) -> Result<Response, String> {
    capture::overlay_pointer(&app).map(Response::new)
}

/// Called by the overlay once the frozen image is drawn, so it never flashes a stale frame.
#[tauri::command]
pub fn overlay_ready(app: AppHandle, state: State<'_, CaptureState>) -> Result<(), String> {
    if !capture::in_progress(&app, None) {
        return Ok(()); // it ended while the picture was being drawn
    }
    let window = app.get_webview_window(OVERLAY_LABEL).ok_or("overlay window missing")?;
    window.show().map_err(err)?;
    window.set_focus().map_err(err)?;
    if let Some(f) = state.frozen.lock().unwrap().as_ref() {
        log::info!("overlay visible {} ms after hotkey", f.started.elapsed().as_millis());
    }
    Ok(())
}

#[tauri::command]
pub fn finish_region(app: AppHandle, x: f64, y: f64, width: f64, height: f64, mode: Option<capture::Mode>, delay: Option<u32>) -> Result<(), String> {
    capture::finish_region(&app, x, y, width, height, mode, delay)
}

#[tauri::command]
pub fn finish_window(app: AppHandle, id: u32, delay: Option<u32>) -> Result<(), String> {
    capture::finish_window(&app, id, delay)
}

#[tauri::command]
pub fn finish_screen(app: AppHandle, delay: Option<u32>) -> Result<(), String> {
    capture::finish_screen(&app, delay)
}

#[tauri::command]
pub fn overlay_windows(app: AppHandle) -> Vec<capture::OverlayWindow> {
    capture::overlay_windows(&app)
}

#[tauri::command]
pub fn cancel_region(app: AppHandle) {
    capture::cancel_region(&app);
}

/// A capture started from GrabThat's own Capture button or menu: its window steps out of the
/// way first, and comes back when the capture ends (capture::bring_back).
#[tauri::command]
pub fn capture_in_app(app: AppHandle, kind: String) {
    std::thread::spawn(move || {
        capture::hide_for_capture(&app);
        let f: fn(&AppHandle) -> Result<(), String> = match kind.as_str() {
            "capture" => capture::start_capture_screen,
            "window" => capture::start_window_capture,
            "full" => capture::capture_fullscreen,
            "text" => capture::start_text_capture,
            "repeat" => capture::repeat_last_region,
            #[cfg(target_os = "macos")]
            "scroll" => scroll::start_or_finish,
            _ => capture::start_region_capture,
        };
        if let Err(e) = f(&app) {
            log::error!("capture failed: {e}");
            capture::report_error(&app, e);
        }
    });
}

#[tauri::command]
pub fn cancel_timed(app: AppHandle) {
    capture::cancel_timed(&app);
}

/// The scrolling capture panel's buttons; see `scroll::control`.
#[tauri::command]
pub fn scroll_control(app: AppHandle, action: String) {
    #[cfg(target_os = "macos")]
    scroll::control(&app, &action);
    #[cfg(not(target_os = "macos"))]
    let _ = (app, action);
}

#[tauri::command]
pub async fn last_thumbnail(app: AppHandle) -> Result<Response, String> {
    capture::last_thumbnail(&app).map(Response::new)
}

/// Writes the card's capture to a file to drag. Returns its path, for `drag_begin`.
#[tauri::command]
pub async fn card_drag(app: AppHandle) -> Result<String, String> {
    dragout::prepare_last(&app, &app.state::<capture::CaptureState>())
}

/// Starts dragging prepared files. False if the mouse button was already let go.
#[tauri::command]
pub async fn drag_begin(app: AppHandle, window: tauri::WebviewWindow, files: Vec<String>) -> Result<bool, String> {
    dragout::begin(&app, window, files)
}

/// Opens the Mac's share menu for prepared files, beside something on the page.
#[tauri::command]
pub async fn share_files(window: tauri::WebviewWindow, files: Vec<String>, at: [f64; 4]) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    return dragout::share(&window, files, at);
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (window, files, at);
        Err("sharing is only on the Mac".into())
    }
}

/// The corner card's buttons. The card goes once the action has worked, so a failure can be
/// said on it. Save leaves it to the card, which stays if the dialog is cancelled (`None`).
#[tauri::command]
pub async fn card_action(app: AppHandle, action: String) -> Result<Option<String>, String> {
    match action.as_str() {
        "edit" => {
            editor::open(&app)?;
            capture::hide_card(&app);
            Ok(None)
        }
        "save" => capture::save_last_as(&app),
        "pin" => {
            capture::pin_last(&app)?;
            capture::hide_card(&app);
            Ok(None)
        }
        "copy_image" => {
            capture::copy_grabbed_image(&app)?;
            capture::hide_card(&app);
            Ok(None)
        }
        "dismiss" => {
            capture::hide_card(&app);
            Ok(None)
        }
        other => Err(format!("unknown card action {other}")),
    }
}

#[tauri::command]
pub async fn pin_image(app: AppHandle, label: String) -> Result<Response, String> {
    capture::pin_png(&app, &label).map(Response::new)
}

#[tauri::command]
pub fn close_pin(app: AppHandle, label: String) {
    capture::close_pin(&app, &label);
}
