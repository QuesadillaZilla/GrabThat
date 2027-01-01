//! GrabThat as one of the system's apps: see `platform/mac/app.rs`.

use tauri::{App, AppHandle, RunEvent, WebviewWindowBuilder, Wry};

use super::super::TitleBar;

pub fn start_quietly(_app: &mut App) {}

pub fn show_in_dock(_app: &AppHandle, _on: bool) {}

/// Windows starts a second copy instead.
pub fn reopened(_event: &RunEvent) -> bool {
    false
}

pub fn title_bar<'a>(w: WebviewWindowBuilder<'a, Wry, AppHandle>, kind: TitleBar) -> WebviewWindowBuilder<'a, Wry, AppHandle> {
    match kind {
        TitleBar::Plain | TitleBar::Strip => w,
        TitleBar::Drawn => w.decorations(false),
    }
}

pub fn control_held() -> bool {
    false
}

pub fn ask_before_quitting(_app: &AppHandle) {}

pub fn edit_native(_what: &str) {}
