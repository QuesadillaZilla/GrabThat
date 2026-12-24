//! The overlay's captures: freezing a display, then finishing a region, a window or the whole
//! screen once the user picks; plus Repeat Last Region and Grab Text.

use std::sync::Arc;
use std::time::Instant;

use image::RgbaImage;
use serde::Serialize;
use tauri::image::Image;
use tauri::{AppHandle, Emitter, LogicalPosition, LogicalSize, Manager};
use tauri_plugin_clipboard_manager::ClipboardExt;
use xcap::Monitor;

use super::*;
use crate::util::err;

/// What the overlay is told when it opens.
#[derive(Clone, Serialize)]
struct OverlayStart {
    mode: Mode,
    delay: Option<u32>,
}

/// Hotkey/tray entry point for region capture: freeze the display under the cursor and
/// hand it to the overlay window. The overlay shows itself once the image is drawn.
pub fn start_region_capture(app: &AppHandle) -> Result<(), String> {
    start_region(app, Mode::Image)
}

/// Grab Text (⌃⇧4): the same region selection, but the text in it goes to the clipboard.
pub fn start_text_capture(app: &AppHandle) -> Result<(), String> {
    start_region(app, Mode::Text)
}

/// Window capture (⌃⇧2): the overlay opens with windows highlighted under the pointer.
pub fn start_window_capture(app: &AppHandle) -> Result<(), String> {
    start_region(app, Mode::Window)
}

/// Scrolling capture (⌃⇧6): the overlay opens to choose the area that scrolls.
pub fn start_scroll_capture(app: &AppHandle) -> Result<(), String> {
    start_region(app, Mode::Scroll)
}
/// The windows the overlay can highlight, for the capture in progress.
pub fn overlay_windows(app: &AppHandle) -> Vec<OverlayWindow> {
    app.state::<CaptureState>().frozen.lock().unwrap().as_ref().map(|f| f.windows.clone()).unwrap_or_default()
}

fn start_region(app: &AppHandle, mode: Mode) -> Result<(), String> {
    start_region_with(app, mode, None)
}

pub(super) fn start_region_with(app: &AppHandle, mode: Mode, delay: Option<u32>) -> Result<(), String> {
    let started = Instant::now();
    ensure_permission()?;
    if app.state::<CaptureState>().frozen.lock().unwrap().is_some() {
        return Ok(()); // a selection is already on screen
    }
    let (app_name, app_pid) = front_app();
    let (display, monitor) = display_under_cursor()?;
    let image = grab(&display, &monitor)?;
    let windows = windows_on(&display);
    log::info!(
        "froze {}x{} px display in {} ms",
        image.width(),
        image.height(),
        started.elapsed().as_millis()
    );

    *app.state::<CaptureState>().frozen.lock().unwrap() =
        Some(Frozen { mode, windows, image, display, app_name, app_pid, started, delay });

    let overlay = app.get_webview_window(OVERLAY_LABEL).ok_or("overlay window missing")?;
    // Size first, then place: macOS keeps a window's bottom edge where it is when it resizes,
    // so placing first (with the overlay still at its startup size) left the full-size overlay
    // mostly above the screen on the first capture after launch.
    overlay.set_size(LogicalSize::new(display.w, display.h)).map_err(err)?;
    overlay.set_position(LogicalPosition::new(display.x, display.y)).map_err(err)?;
    #[cfg(target_os = "macos")]
    {
        // Queued after the move and resize above, so it pins the new size.
        let ns = overlay.ns_window().map_err(err)? as usize;
        let _ = app.run_on_main_thread(move || crate::macos::lock_overlay_frame(ns as *mut _));
    }
    overlay.emit("overlay:frozen", OverlayStart { mode, delay }).map_err(err)?;

    // Safety net: if the overlay never reports ready, show it anyway rather than leaving
    // the user with a hotkey that seems to do nothing.
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(1000));
        let still_waiting = app
            .state::<CaptureState>()
            .frozen
            .lock()
            .unwrap()
            .as_ref()
            .is_some_and(|f| f.started == started);
        if let Some(o) = app.get_webview_window(OVERLAY_LABEL)
            && still_waiting
            && !o.is_visible().unwrap_or(true)
        {
            log::warn!("overlay did not report ready within 1 s; showing it anyway");
            let _ = o.show();
            let _ = o.set_focus();
        }
    });
    Ok(())
}

/// Full-screen capture of the display under the cursor, straight to the clipboard.
pub fn capture_fullscreen(app: &AppHandle) -> Result<(), String> {
    let started = Instant::now();
    ensure_permission()?;
    let (app_name, app_pid) = front_app();
    let (display, monitor) = display_under_cursor()?;
    let image = grab(&display, &monitor)?;
    let from = Source::of_screen(&windows_on(&display), &app_name, app_pid);
    let rect = (display.x, display.y, display.w, display.h);
    deliver(app, image, started, "fullscreen", display, rect, from)
}

/// The frozen display as raw RGBA, prefixed with width and height (u32 little-endian).
/// Raw pixels skip encoding entirely; the overlay draws them with putImageData.
pub fn frozen_raw(app: &AppHandle) -> Result<Vec<u8>, String> {
    let state = app.state::<CaptureState>();
    let guard = state.frozen.lock().unwrap();
    let f = guard.as_ref().ok_or("no capture in progress")?;
    let raw = f.image.as_raw();
    let mut out = Vec::with_capacity(8 + raw.len());
    out.extend_from_slice(&f.image.width().to_le_bytes());
    out.extend_from_slice(&f.image.height().to_le_bytes());
    out.extend_from_slice(raw);
    Ok(out)
}

/// Crops the frozen display to the selection (given in overlay CSS pixels) and delivers it.
pub fn finish_region(app: &AppHandle, x: f64, y: f64, w: f64, h: f64, mode: Option<Mode>) -> Result<(), String> {
    let frozen = app
        .state::<CaptureState>()
        .frozen
        .lock()
        .unwrap()
        .take()
        .ok_or("no capture in progress")?;
    hide_overlay(app);
    restore_focus(frozen.app_pid);

    let (px, py, pw, ph) = crop_px(&frozen.image, frozen.display.w, (x, y, w, h));
    let d = frozen.display;
    let rect = (d.x + x, d.y + y, w, h);
    let mode = mode.unwrap_or(frozen.mode);
    if mode != Mode::Text && mode != Mode::Scroll {
        *app.state::<CaptureState>().last_region.lock().unwrap() = Some((d.id, rect.0, rect.1, w, h));
    }
    // This runs on the main thread (it's a command): cropping, the clipboard, resizing and the
    // library would freeze every window for a moment. The overlay is already gone.
    let app = app.clone();
    std::thread::spawn(move || {
        let cropped = image::imageops::crop_imm(&frozen.image, px, py, pw, ph).to_image();
        drop(frozen.image); // the whole screen isn't needed any more
        let from = Source::in_rect(&frozen.windows, &d, rect, &frozen.app_name);
        if let Err(e) = finish_crop(&app, cropped, mode, d, rect, frozen.started, from, frozen.delay) {
            log::error!("capture failed: {e}");
            report_error(&app, e);
        }
    });
    Ok(())
}

#[allow(clippy::too_many_arguments)]
fn finish_crop(
    app: &AppHandle,
    cropped: RgbaImage,
    mode: Mode,
    d: Display,
    rect: (f64, f64, f64, f64),
    started: Instant,
    from: Source,
    delay: Option<u32>,
) -> Result<(), String> {
    if mode == Mode::Text {
        return grab_text(app, cropped, started, d, from.app);
    }
    #[cfg(target_os = "macos")]
    if mode == Mode::Scroll {
        return crate::scroll::run(app, d, rect, from);
    }
    if let Some(secs) = delay {
        // Timed: the selection only marks the area. Count down, then capture it live.
        let done = countdown(app, &d, secs, Timed::Region, Some(rect))?;
        return if done { capture_rect(app, d.id, rect, Instant::now(), &from.app) } else { Ok(()) };
    }
    deliver(app, cropped, started, "region", d, rect, from)
}

/// Repeat Last Region (⌃⇧R, PRD IC-8): captures the same rectangle again at once, without
/// the overlay.
pub fn repeat_last_region(app: &AppHandle) -> Result<(), String> {
    let started = Instant::now();
    ensure_permission()?;
    let (id, x, y, w, h) = app
        .state::<CaptureState>()
        .last_region
        .lock()
        .unwrap()
        .ok_or("No region to repeat yet. Capture a region first.")?;
    let (app_name, _) = front_app();
    capture_rect(app, id, (x, y, w, h), started, &app_name)
}

/// Grabs a display now and delivers the given rectangle (global points) of it. `front` is the
/// app to name if no window fills it.
fn capture_rect(
    app: &AppHandle,
    display_id: u32,
    (x, y, w, h): (f64, f64, f64, f64),
    started: Instant,
    front: &str,
) -> Result<(), String> {
    let monitors = Monitor::all().map_err(err)?;
    let (display, monitor) = monitors
        .iter()
        .find_map(|m| display_of(m).ok().filter(|d| d.id == display_id).map(|d| (d, m.clone())))
        .ok_or("That display is no longer connected.")?;
    let image = grab(&display, &monitor)?;
    let from = Source::in_rect(&windows_on(&display), &display, (x, y, w, h), front);
    let (px, py, pw, ph) = crop_px(&image, display.w, (x - display.x, y - display.y, w, h));
    let cropped = image::imageops::crop_imm(&image, px, py, pw, ph).to_image();
    deliver(app, cropped, started, "region", display, (x, y, w, h), from)
}
/// Reads the text in a region and copies it. The image itself isn't saved or added to the
/// recent captures, but the card can still copy it if the text isn't what was wanted.
fn grab_text(app: &AppHandle, img: RgbaImage, started: Instant, display: Display, app_name: String) -> Result<(), String> {
    let t = Instant::now();
    let lines = crate::ocr::recognize(&img)?;
    log::info!("recognised {} lines in {} ms", lines.len(), t.elapsed().as_millis());
    let text = crate::ocr::layout(&lines);
    if !text.is_empty() {
        app.clipboard().write_text(text.clone()).map_err(err)?;
    }
    let total_ms = started.elapsed().as_millis();
    log::info!("grab text: {} chars on clipboard after {total_ms} ms", text.len());

    let (w, h) = (img.width(), img.height());
    *app.state::<CaptureState>().grabbed.lock().unwrap() = Some(Arc::new(img));
    let preview: String = text.chars().take(400).collect();
    let done = CaptureDone {
        width: w,
        height: h,
        app: app_name,
        total_ms,
        kind: "text",
        text: Some(preview),
        lines: lines.len(),
        problem: None,
    };
    show_card(app, &display, &done);
    Ok(())
}

/// The card's "Copy image instead" after Grab Text.
pub fn copy_grabbed_image(app: &AppHandle) -> Result<(), String> {
    let img = app.state::<CaptureState>().grabbed.lock().unwrap().clone().ok_or("nothing grabbed")?;
    app.clipboard()
        .write_image(&Image::new(img.as_raw(), img.width(), img.height()))
        .map_err(err)
}

/// Screen mode: the whole frozen display.
pub fn finish_screen(app: &AppHandle) -> Result<(), String> {
    let frozen = app.state::<CaptureState>().frozen.lock().unwrap().take().ok_or("no capture in progress")?;
    hide_overlay(app);
    restore_focus(frozen.app_pid);
    let d = frozen.display;
    if let Some(secs) = frozen.delay {
        let app = app.clone();
        std::thread::spawn(move || {
            let rect = (d.x, d.y, d.w, d.h);
            let result = countdown(&app, &d, secs, Timed::Screen, Some(rect))
                .and_then(|done| if done { capture_rect(&app, d.id, rect, Instant::now(), &frozen.app_name) } else { Ok(()) });
            if let Err(e) = result {
                log::error!("timed capture failed: {e}");
                report_error(&app, e);
            }
        });
        return Ok(());
    }
    // Off the main thread, as in `finish_region`.
    let app = app.clone();
    std::thread::spawn(move || {
        let from = Source::of_screen(&frozen.windows, &frozen.app_name, frozen.app_pid);
        if let Err(e) = deliver(&app, frozen.image, frozen.started, "fullscreen", d, (d.x, d.y, d.w, d.h), from) {
            log::error!("full-screen capture failed: {e}");
            report_error(&app, e);
        }
    });
    Ok(())
}

/// Window mode: captures one window on its own, on a transparent background, with its
/// shadow unless that's switched off (PRD IC-4). Falls back to cutting it out of the frozen screen.
pub fn finish_window(app: &AppHandle, id: u32) -> Result<(), String> {
    let frozen = app.state::<CaptureState>().frozen.lock().unwrap().take().ok_or("no capture in progress")?;
    hide_overlay(app);
    restore_focus(frozen.app_pid);
    let win = frozen.windows.iter().find(|w| w.id == id).cloned().ok_or("that window is not on this screen")?;
    let d = frozen.display;
    let rect = (d.x + win.x, d.y + win.y, win.w, win.h);
    let app = app.clone();
    // ScreenCaptureKit blocks while it works: keep it off the main thread.
    std::thread::spawn(move || {
        if let Some(secs) = frozen.delay {
            // Timed: count down first, then capture the window as it is then.
            match countdown(&app, &d, secs, Timed::Window, Some(rect)) {
                Ok(true) => {}
                Ok(false) => return,
                Err(e) => {
                    report_error(&app, e);
                    return;
                }
            }
        }
        #[cfg(target_os = "macos")]
        let live = {
            let shadow = !app.state::<crate::settings::SettingsState>().get().window_shadow_off;
            crate::sck::capture_window(id, shadow)
        };
        #[cfg(not(target_os = "macos"))]
        let live: Result<RgbaImage, String> = Err("not supported".into());
        let img = live.unwrap_or_else(|e| {
            log::warn!("window capture failed ({e}); cutting it out of the frozen screen");
            let s = frozen.image.width() as f64 / d.w;
            let (px, py) = ((win.x * s).round() as u32, (win.y * s).round() as u32);
            let pw = ((win.w * s).round() as u32).clamp(1, frozen.image.width() - px);
            let ph = ((win.h * s).round() as u32).clamp(1, frozen.image.height() - py);
            image::imageops::crop_imm(&frozen.image, px, py, pw, ph).to_image()
        });
        let mut from = Source::of(&win);
        if from.app.is_empty() {
            from.app = frozen.app_name;
        }
        let started = if frozen.delay.is_some() { Instant::now() } else { frozen.started };
        if let Err(e) = deliver(&app, img, started, "window", d, rect, from) {
            log::error!("window capture failed: {e}");
            report_error(&app, e);
        }
    });
    Ok(())
}

pub fn cancel_region(app: &AppHandle) {
    let frozen = app.state::<CaptureState>().frozen.lock().unwrap().take();
    hide_overlay(app);
    if bring_back(app) {
        return;
    }
    if let Some(f) = frozen {
        restore_focus(f.app_pid);
    }
}

fn hide_overlay(app: &AppHandle) {
    if let Some(o) = app.get_webview_window(OVERLAY_LABEL) {
        let _ = o.hide();
        // It can let go of the frozen screen now.
        let _ = o.emit("overlay:hidden", ());
    }
}

/// A rectangle in points (relative to the display's top-left corner) as a pixel crop of that
/// display's image: rounded, kept inside the image, and at least one pixel each way.
fn crop_px(image: &RgbaImage, display_w: f64, (x, y, w, h): (f64, f64, f64, f64)) -> (u32, u32, u32, u32) {
    let scale = image.width() as f64 / display_w;
    let (iw, ih) = (image.width(), image.height());
    let px = ((x * scale).round().max(0.0) as u32).min(iw.saturating_sub(1));
    let py = ((y * scale).round().max(0.0) as u32).min(ih.saturating_sub(1));
    let pw = ((w * scale).round() as u32).clamp(1, iw - px);
    let ph = ((h * scale).round() as u32).clamp(1, ih - py);
    (px, py, pw, ph)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn crop_scales_points_to_pixels_and_stays_inside() {
        let img = RgbaImage::new(200, 100); // a 100×50 pt display at 2×
        assert_eq!(crop_px(&img, 100.0, (10.0, 5.0, 20.0, 10.0)), (20, 10, 40, 20));
        // Hanging off the top-left: starts at the edge.
        assert_eq!(crop_px(&img, 100.0, (-3.0, -3.0, 10.0, 10.0)), (0, 0, 20, 20));
        // Hanging off the bottom-right: cut at the edge.
        assert_eq!(crop_px(&img, 100.0, (90.0, 40.0, 50.0, 50.0)), (180, 80, 20, 20));
        // Never empty, even past the edge or with no size.
        assert_eq!(crop_px(&img, 100.0, (150.0, 80.0, 0.0, 0.0)), (199, 99, 1, 1));
    }
}
