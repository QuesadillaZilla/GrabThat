//! The corner card: see `platform/mac/card/`. The page's (`Card.svelte`) is used here, so what's asked
//! of a drawn one never comes.

use tauri::{AppHandle, LogicalPosition, WebviewWindow};

use crate::capture::CaptureDone;

/// Whether the system draws the card, in place of the page.
pub fn on() -> bool {
    false
}

pub fn make(_app: &AppHandle) {}

pub fn show(_app: &AppHandle, _done: CaptureDone, _joins: bool, _shown: u64, _at: (f64, f64)) {}

pub fn up() -> bool {
    false
}

pub fn dismiss(_app: &AppHandle, _shown: u64) {}

pub fn edited(_app: &AppHandle, _id: u64) {}

pub fn key(_app: &AppHandle, _name: &'static str) {}

pub fn solid(_on: bool) {}

/// The page follows this by itself.
pub fn motion_off(_off: bool) {}

/// Not yet: `WS_EX_NOACTIVATE`.
pub fn stay_back(_app: &AppHandle, _window: &WebviewWindow) -> tauri::Result<()> {
    Ok(())
}

pub fn glass(_app: &AppHandle, _window: &WebviewWindow, _part: (f64, f64, f64, f64)) -> tauri::Result<()> {
    Ok(())
}

pub fn page_in(_app: &AppHandle, card: &WebviewWindow, at: (f64, f64), _there: bool) {
    let _ = card.set_position(LogicalPosition::new(at.0, at.1));
    let _ = card.show();
}

pub fn page_out(_app: &AppHandle, card: WebviewWindow, _done: impl Fn(&AppHandle) -> bool + Send + 'static) {
    let _ = card.hide();
}
