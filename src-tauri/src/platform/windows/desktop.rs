//! What's on the screen: see `platform/mac/desktop.rs` for what each does.

use tauri::{AppHandle, WebviewWindow};

use super::super::{FrontApp, WindowInfo};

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
