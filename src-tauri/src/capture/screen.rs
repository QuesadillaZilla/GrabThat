//! Displays and grabbing their pixels, and keeping track of which app (or GrabThat window)
//! was in front when a capture started.

use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use image::RgbaImage;
use tauri::{AppHandle, Manager};
use xcap::Monitor;

use super::{Display, OverlayWindow};
use crate::util::err;

pub(super) fn display_of(m: &Monitor) -> Result<Display, String> {
    Ok(Display {
        id: m.id().map_err(err)?,
        x: m.x().map_err(err)? as f64,
        y: m.y().map_err(err)? as f64,
        w: m.width().map_err(err)? as f64,
        h: m.height().map_err(err)? as f64,
        scale: m.scale_factor().map_err(err)? as f64,
    })
}

/// Picks the display under the mouse cursor.
pub fn display_under_cursor() -> Result<(Display, Monitor), String> {
    let monitors = Monitor::all().map_err(err)?;
    #[cfg(target_os = "macos")]
    {
        let primary = monitors
            .iter()
            .find(|m| m.is_primary().unwrap_or(false))
            .or(monitors.first())
            .ok_or("no displays found")?;
        let (cx, cy) = crate::macos::cursor_location_top_left(primary.height().map_err(err)? as f64);
        for m in &monitors {
            let d = display_of(m)?;
            if cx >= d.x && cx < d.x + d.w && cy >= d.y && cy < d.y + d.h {
                return Ok((d, m.clone()));
            }
        }
    }
    let m = monitors.into_iter().next().ok_or("no displays found")?;
    Ok((display_of(&m)?, m))
}

/// Grabs a whole display at native resolution: ScreenCaptureKit first, the deprecated
/// CoreGraphics path (via xcap) only if that fails.
pub(super) fn grab(display: &Display, monitor: &Monitor) -> Result<RgbaImage, String> {
    grab_with(
        display,
        monitor,
        #[cfg(target_os = "macos")]
        None,
    )
}

/// The same, and the picture goes up over the display the moment it's taken (`macos::put_up_still`),
/// so what moves on it stops there and not when the capture screen has drawn itself.
pub(super) fn freeze(app: &AppHandle, display: &Display, monitor: &Monitor) -> Result<RgbaImage, String> {
    #[cfg(target_os = "macos")]
    {
        let (on, d) = (app.clone(), *display);
        let seen: crate::sck::Seen = std::sync::Arc::new(move |shot| crate::macos::put_up_still(&on, shot, (d.x, d.y, d.w, d.h)));
        grab_with(display, monitor, Some(seen))
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = app;
        grab_with(display, monitor)
    }
}

fn grab_with(display: &Display, monitor: &Monitor, #[cfg(target_os = "macos")] seen: Option<crate::sck::Seen>) -> Result<RgbaImage, String> {
    #[cfg(target_os = "macos")]
    {
        let (pw, ph) = ((display.w * display.scale).round() as u32, (display.h * display.scale).round() as u32);
        match crate::sck::capture_display(display.id, pw, ph, seen) {
            Ok(img) => return Ok(img),
            Err(e) => log::warn!("ScreenCaptureKit capture failed ({e}); falling back to CoreGraphics"),
        }
    }
    let _ = display;
    monitor.capture_image().map_err(err)
}

pub(super) fn ensure_permission() -> Result<(), String> {
    #[cfg(target_os = "macos")]
    if !crate::macos::has_screen_capture_access() {
        crate::macos::request_screen_capture_access();
        return Err("Screen Recording permission is needed. Grant it in System Settings → Privacy & Security → Screen Recording, then restart GrabThat.".into());
    }
    Ok(())
}

/// GrabThat's window was tucked away for a capture started from its own Capture button or
/// menu: it comes back when the capture ends, however it ends.
pub(super) static HIDDEN_FOR_CAPTURE: AtomicBool = AtomicBool::new(false);

/// Hides GrabThat's window, if it's on screen, so it isn't in the way of the capture.
pub fn hide_for_capture(app: &AppHandle) {
    let Some(w) = app.get_webview_window(crate::editor::EDITOR_LABEL) else { return };
    if !w.is_visible().unwrap_or(false) || w.is_minimized().unwrap_or(false) {
        return;
    }
    if w.hide().is_ok() {
        HIDDEN_FOR_CAPTURE.store(true, Ordering::Relaxed);
        // Let the window leave the screen before it's frozen for the capture.
        std::thread::sleep(Duration::from_millis(250));
    }
}

/// Shows GrabThat's window again if a capture hid it. True if it did.
pub fn bring_back(app: &AppHandle) -> bool {
    if !HIDDEN_FOR_CAPTURE.swap(false, Ordering::Relaxed) {
        return false;
    }
    if let Some(w) = app.get_webview_window(crate::editor::EDITOR_LABEL) {
        let _ = w.show();
        let _ = w.set_focus();
    }
    true
}

/// Whether GrabThat itself was the active app when the latest capture started.
pub(super) static GRABTHAT_WAS_FRONT: AtomicBool = AtomicBool::new(false);

/// The app in front as a capture starts (every capture asks), noting whether it was GrabThat.
pub(super) fn front_app() -> (String, Option<i32>) {
    #[cfg(target_os = "macos")]
    if let Some(a) = crate::macos::frontmost_app() {
        GRABTHAT_WAS_FRONT.store(a.pid == std::process::id() as i32, Ordering::Relaxed);
        return (a.name, Some(a.pid));
    }
    GRABTHAT_WAS_FRONT.store(false, Ordering::Relaxed);
    (String::new(), None)
}

pub(super) fn restore_focus(pid: Option<i32>) {
    #[cfg(target_os = "macos")]
    if let Some(pid) = pid {
        crate::macos::activate_app(pid);
    }
    let _ = pid;
}

/// The windows on a display, clipped to it, in points relative to its top-left corner.
pub(super) fn windows_on(display: &Display) -> Vec<OverlayWindow> {
    #[cfg(target_os = "macos")]
    {
        let covers = crate::macos::covering_windows();
        crate::macos::list_windows()
            .into_iter()
            .filter_map(|w| {
                let x0 = w.x.max(display.x);
                let y0 = w.y.max(display.y);
                let x1 = (w.x + w.w).min(display.x + display.w);
                let y1 = (w.y + w.h).min(display.y + display.h);
                (x1 - x0 >= 20.0 && y1 - y0 >= 20.0).then_some(OverlayWindow {
                    id: w.id,
                    pid: w.pid,
                    x: x0 - display.x,
                    y: y0 - display.y,
                    w: x1 - x0,
                    h: y1 - y0,
                    app: w.app,
                    title: w.title,
                    clear: crate::macos::is_clear(&covers, w.id),
                })
            })
            .collect()
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = display;
        Vec::new()
    }
}
