//! What's on the screen: see `platform/mac/desktop.rs` for what each does.

use tauri::{AppHandle, WebviewWindow};

use super::super::{FrontApp, WindowInfo};
#[cfg(windows)]
use super::super::points;
use crate::capture::Display;

/// Puts a window somewhere, in global points, and makes it this size if one is given. Tauri's own
/// points go by the display the window is on now, which is wrong as it moves to one with other scaling.
#[cfg(windows)]
pub fn place(window: &WebviewWindow, (x, y): (f64, f64), size: Option<(f64, f64)>) -> tauri::Result<()> {
    let all = crate::capture::displays();
    let (w, h) = match size {
        Some(s) => s,
        None => window.outer_size()?.to_logical::<f64>(window.scale_factor()?).into(),
    };
    // By its middle: a corner may hang off the display it belongs to.
    let Some(d) = points::holding_point(&all, (x + w / 2.0, y + h / 2.0)).map(|i| all[i]) else {
        return window.set_position(tauri::LogicalPosition::new(x, y));
    };
    let (px, py) = points::to_pixels(&d, (x, y));
    let at = tauri::PhysicalPosition::new(px, py);
    // First to the display, where Windows resizes it for the scaling there, and only then its size.
    window.set_position(at)?;
    if size.is_some() {
        window.set_size(tauri::PhysicalSize::new((w * d.scale).round() as u32, (h * d.scale).round() as u32))?;
        window.set_position(at)?;
    }
    Ok(())
}

#[cfg(not(windows))]
pub fn place(window: &WebviewWindow, (x, y): (f64, f64), size: Option<(f64, f64)>) -> tauri::Result<()> {
    if let Some((w, h)) = size {
        window.set_size(tauri::LogicalSize::new(w, h))?;
    }
    window.set_position(tauri::LogicalPosition::new(x, y))
}

/// For a window that was made in its place: the builder takes that for the main display's points.
pub fn put_right(window: &WebviewWindow, at: (f64, f64), size: (f64, f64)) -> tauri::Result<()> {
    place(window, at, Some(size))
}

/// What Tauri gives as pixels on a display, in global points.
pub fn from_pixels(d: &Display, at: (f64, f64)) -> (f64, f64) {
    #[cfg(windows)]
    return points::from_pixels(d, at);
    #[cfg(not(windows))]
    (at.0 / d.scale, at.1 / d.scale)
}

pub fn cover_screen(_app: &AppHandle, _window: &WebviewWindow) -> tauri::Result<()> {
    Ok(())
}

pub fn hold_still(_app: &AppHandle, _window: &WebviewWindow) -> tauri::Result<()> {
    Ok(())
}

pub fn float(_app: &AppHandle, _window: &WebviewWindow) -> tauri::Result<()> {
    Ok(())
}

pub fn unseen(_window: &WebviewWindow, _on: bool) {}

pub fn still_done(_app: &AppHandle) {}

pub fn take_down_still(_app: &AppHandle) {}

pub fn flash(_app: &AppHandle, _area: (f64, f64, f64, f64), _on: (f64, f64, f64, f64)) {}

pub fn end_flash(_app: &AppHandle) {}

pub fn list_windows() -> Vec<WindowInfo> {
    Vec::new()
}

pub fn covering_windows() -> Vec<WindowInfo> {
    Vec::new()
}

/// Whether the taskbar hides part of a window.
pub fn under_dock(_area: (f64, f64, f64, f64)) -> bool {
    false
}

pub fn frontmost_app() -> Option<FrontApp> {
    None
}

pub fn app_name(_pid: i32) -> Option<String> {
    None
}

pub fn activate_app(_pid: i32) {}

pub fn app_icon(_name: &str) -> Option<Vec<u8>> {
    None
}

pub fn left_button_down() -> Option<bool> {
    None
}
