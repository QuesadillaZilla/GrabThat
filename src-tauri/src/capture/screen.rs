//! Displays and grabbing their pixels, and keeping track of which app (or GrabThat window)
//! was in front when a capture started.

use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use image::RgbaImage;
use tauri::{AppHandle, Manager};
use xcap::Monitor;

use super::{Display, OverlayWindow};
use crate::platform::{self, desktop};
use crate::util::err;

pub(super) fn display_of(m: &Monitor) -> Result<Display, String> {
    let area = (m.x().map_err(err)? as f64, m.y().map_err(err)? as f64, m.width().map_err(err)? as f64, m.height().map_err(err)? as f64);
    Ok(platform::capture::measured(m.id().map_err(err)?, area, m.scale_factor().map_err(err)? as f64))
}

/// Every display there is now.
#[cfg_attr(not(windows), allow(dead_code))]
pub fn displays() -> Vec<Display> {
    Monitor::all().unwrap_or_default().iter().filter_map(|m| display_of(m).ok()).collect()
}

/// Picks the display under the mouse cursor, or the first if the system doesn't say where that is.
pub fn display_under_cursor() -> Result<(Display, Monitor), String> {
    let monitors = Monitor::all().map_err(err)?;
    let all = monitors.iter().map(display_of).collect::<Result<Vec<_>, _>>()?;
    let primary = monitors.iter().position(|m| m.is_primary().unwrap_or(false)).unwrap_or(0);
    let i = platform::capture::under_cursor(&all, primary).unwrap_or(0);
    let (d, m) = all.into_iter().zip(monitors).nth(i).ok_or("no displays found")?;
    Ok((d, m))
}

/// Grabs a whole display at native resolution: the system's own way first, xcap's (on a Mac the
/// deprecated CoreGraphics path) only if that fails.
pub(super) fn grab(display: &Display, monitor: &Monitor) -> Result<RgbaImage, String> {
    or_xcap(platform::capture::capture_display(display), monitor)
}

/// The same, and what moves on the display stops there and then, not when the capture screen has
/// drawn itself.
pub(super) fn freeze(app: &AppHandle, display: &Display, monitor: &Monitor) -> Result<RgbaImage, String> {
    or_xcap(platform::capture::freeze_display(app, display), monitor)
}

fn or_xcap(taken: Result<RgbaImage, String>, monitor: &Monitor) -> Result<RgbaImage, String> {
    taken.or_else(|e| {
        log::warn!("capturing the display failed ({e}); falling back to xcap");
        monitor.capture_image().map_err(err)
    })
}

pub(super) fn ensure_permission() -> Result<(), String> {
    if !platform::capture::has_screen_capture_access() {
        platform::capture::request_screen_capture_access();
        return Err(platform::capture::NOT_ALLOWED.into());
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
    if let Some(a) = desktop::frontmost_app() {
        GRABTHAT_WAS_FRONT.store(a.pid == std::process::id() as i32, Ordering::Relaxed);
        return (a.name, Some(a.pid));
    }
    GRABTHAT_WAS_FRONT.store(false, Ordering::Relaxed);
    (String::new(), None)
}

pub(super) fn restore_focus(pid: Option<i32>) {
    if let Some(pid) = pid {
        desktop::activate_app(pid);
    }
}

/// The windows on a display, clipped to it, in points relative to its top-left corner.
pub(super) fn windows_on(display: &Display) -> Vec<OverlayWindow> {
    let covers = desktop::covering_windows();
    desktop::list_windows()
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
                clear: platform::is_clear(&covers, w.id),
            })
        })
        .collect()
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;

    /// On the real screen: GitHub's Windows has one.
    #[test]
    fn a_display_is_captured_in_its_own_pixels() {
        let (d, m) = display_under_cursor().unwrap();
        assert!(d.w > 0.0 && d.h > 0.0 && d.scale >= 1.0, "{d:?}");
        let img = grab(&d, &m).unwrap();
        assert_eq!((img.width(), img.height()), ((d.w * d.scale).round() as u32, (d.h * d.scale).round() as u32), "{d:?}");
    }
}
