//! Commands for a capture in progress: the overlay, timed and scrolling captures, the
//! after-capture card, dragging captures out, and pins.

use std::sync::Arc;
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
    #[cfg(target_os = "macos")]
    crate::macos::still_done(&app);
    if let Some(f) = state.frozen.lock().unwrap().as_ref() {
        log::info!("overlay visible {} ms after hotkey", f.started.elapsed().as_millis());
    }
    Ok(())
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub fn finish_region(
    app: AppHandle,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    mode: Option<capture::Mode>,
    delay: Option<u32>,
    fold: Option<bool>,
) -> Result<(), String> {
    capture::finish_region(&app, x, y, width, height, mode, delay, fold.unwrap_or(false))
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

/// How round a window's corners are, in points, clockwise from the top left. Off the main thread:
/// it takes a picture of the window.
#[cfg(target_os = "macos")]
#[tauri::command(async)]
pub fn window_corners(id: u32) -> Result<[f64; 4], String> {
    crate::sck::window_corners(id)
}

#[cfg(not(target_os = "macos"))]
#[tauri::command]
pub fn window_corners(_id: u32) -> Result<[f64; 4], String> {
    Err("not on this system".into())
}

#[tauri::command]
pub fn cancel_region(app: AppHandle) {
    capture::cancel_region(&app);
}

/// A capture started from GrabThat's own Capture button or menu: its window steps out of the
/// way first, and comes back when the capture ends (capture::bring_back).
#[tauri::command]
pub fn capture_in_app(app: AppHandle, kind: String) {
    let what = move |app: &AppHandle| {
        capture::hide_for_capture(app);
        match kind.as_str() {
            "capture" => capture::start_capture_screen(app),
            "window" => capture::start_window_capture(app),
            "full" => capture::capture_fullscreen(app),
            "text" => capture::start_text_capture(app),
            "repeat" => capture::repeat_last_region(app),
            #[cfg(target_os = "macos")]
            "scroll" => scroll::start_or_finish(app),
            _ => capture::start_region_capture(app),
        }
    };
    capture::attempt(&app, Arc::new(what));
}

#[tauri::command]
pub fn cancel_timed(app: AppHandle) {
    capture::cancel_timed(&app);
}

/// The countdown's window or its frame has drawn itself; both take over from the capture screen.
#[tauri::command]
pub fn countdown_drawn(state: State<'_, CaptureState>) {
    state.countdown_drawn.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
}

/// The countdown, its frame or the scrolling capture's panel is ready to be told what to show.
#[tauri::command]
pub fn window_listening(window: tauri::WebviewWindow) {
    crate::windows::listening(window.label());
    if window.label() == capture::CARD_LABEL {
        capture::card_loaded(window.app_handle());
    }
}

/// A page's answer to `alive::answers`.
#[tauri::command]
pub fn page_pong(window: tauri::WebviewWindow, n: u64) {
    crate::alive::answered(window.label(), n);
}

/// The card's page has what it was told to show.
#[tauri::command]
pub fn card_taken(app: AppHandle, shown: u64) {
    capture::card_taken(&app, shown);
}

/// Scrolling, text or a delay was chosen on the capture screen: what it needs is made meanwhile.
#[tauri::command]
pub fn overlay_prepare(app: AppHandle, mode: capture::Mode, timed: bool) {
    capture::get_ready(&app, Some(mode), timed);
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

/// A small picture of a capture on the card.
#[tauri::command]
pub async fn card_picture(app: AppHandle, id: u64) -> Result<Response, String> {
    capture::pile_picture(&capture::on_card(&app, id)?.finished()).map(Response::new)
}

/// A small picture of what the last Grab Text read.
#[tauri::command]
pub async fn card_grabbed(app: AppHandle) -> Result<Response, String> {
    capture::grabbed_picture(&app).map(Response::new)
}

/// Writes captures on the card to files to drag. Returns their paths, for `drag_begin`.
#[tauri::command]
pub async fn card_drag(app: AppHandle, ids: Vec<u64>) -> Result<Vec<String>, String> {
    dragout::prepare_from_card(&app, &ids)
}

/// "Copy all": every capture on the card at once. The next capture starts a new pile.
#[tauri::command]
pub async fn card_copy_all(app: AppHandle, ids: Vec<u64>) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    dragout::copy_files(dragout::prepare_from_card(&app, &ids)?)?;
    #[cfg(not(target_os = "macos"))]
    return Err("copying several pictures is only on the Mac".into());
    capture::end_burst(&app);
    Ok(())
}

/// The arrow keys go to the card while the pointer is over its pile.
#[tauri::command]
pub fn card_keys(app: AppHandle, on: bool) {
    capture::card_keys(&app, on);
}

/// Closes the card, unless something newer than `shown` has come up on it meanwhile.
#[tauri::command]
pub fn card_dismiss(app: AppHandle, shown: u64) {
    capture::dismiss_card(&app, shown);
}

/// Whether panels are solid instead of see-through (Settings), for the Rust card. The choice is
/// kept by the pages, which each say so as they load.
#[tauri::command]
pub fn panels_solid(on: bool) {
    #[cfg(target_os = "macos")]
    crate::rust_card::solid(on);
    #[cfg(not(target_os = "macos"))]
    let _ = on;
}

/// Animations are off (Settings), for what isn't a page: the corner card and how it comes and goes.
#[tauri::command]
pub fn motion_off(off: bool) {
    #[cfg(target_os = "macos")]
    crate::macos::MOTION_OFF.store(off, std::sync::atomic::Ordering::Relaxed);
    #[cfg(not(target_os = "macos"))]
    let _ = off;
}

/// Try Again on a failed capture.
#[tauri::command]
pub fn card_try_again(app: AppHandle, shown: u64) {
    capture::try_again(&app, shown);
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

/// Opens the Mac's print window for prepared files.
#[tauri::command]
pub async fn print_files(window: tauri::WebviewWindow, files: Vec<String>) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    return dragout::print(&window, files);
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (window, files);
        Err("printing is only on the Mac".into())
    }
}

/// The corner card's buttons, on one of its captures. The card takes it off the pile, or
/// closes, once the action has worked, so a failure can be said on it. Save gives the file's
/// path, or `None` if its dialog was cancelled.
#[tauri::command]
pub async fn card_action(app: AppHandle, action: String, id: u64) -> Result<Option<String>, String> {
    let done = match action.as_str() {
        "edit" => editor::open_from_card(&app, id).map(|_| None),
        "save" => {
            let c = capture::on_card(&app, id)?;
            let saved = crate::settings::save_dialog(&app, "Save Capture", &c.finished(), c.scale.into(), &c.called(&app))?;
            if saved.is_none() {
                return Ok(None);
            }
            Ok(saved)
        }
        "pin" => capture::pin_from_card(&app, id).map(|_| None),
        "copy_image" => return capture::copy_grabbed_image(&app).map(|_| None),
        other => Err(format!("unknown card action {other}")),
    }?;
    capture::dealt_with(&app, id);
    Ok(done)
}

#[tauri::command]
pub async fn pin_image(app: AppHandle, label: String) -> Result<Response, String> {
    capture::pin_png(&app, &label).map(Response::new)
}

#[tauri::command]
pub fn close_pin(app: AppHandle, label: String) {
    capture::close_pin(&app, &label);
}
