//! The panel's window: see `platform/mac/panel.rs`. Losing the keyboard closes the panel by itself.

use tauri::{AppHandle, WebviewWindow};

pub fn watch_clicks_elsewhere(_f: Option<Box<dyn Fn()>>) {}

pub fn ghost(_app: &AppHandle, _window: &WebviewWindow, _on: bool) {}

pub fn pointer_in(_window: &WebviewWindow) -> Option<(f64, f64)> {
    None
}
