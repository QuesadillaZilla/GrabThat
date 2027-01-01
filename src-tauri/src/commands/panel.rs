//! Commands for the panel under the menu bar icon.

use tauri::{AppHandle, State, WebviewWindow};

use crate::settings::SettingsState;
use crate::shortcuts::Action;
use crate::side::{self, SideTab};
use crate::{actions, capture, editor, panel};

/// Remembers what the capture button takes, and after how many seconds.
#[tauri::command]
pub fn panel_set(state: State<'_, SettingsState>, kind: String, delay: u32) -> Result<(), String> {
    state.update(|d| {
        d.menu_kind = Some(kind);
        d.menu_delay = delay;
    })
}

/// The panel's dots have opened by themselves, which they do once.
#[tauri::command]
pub fn panel_seen(state: State<'_, SettingsState>) -> Result<(), String> {
    state.update(|d| d.menu_seen = true)
}

/// The capture button. Each capture closes the panel first (panel::step_aside).
#[tauri::command]
pub fn panel_capture(app: AppHandle, kind: String, delay: u32) -> Result<(), String> {
    let action = Action::from_id(&kind).ok_or_else(|| format!("unknown capture {kind}"))?;
    let timed = match action {
        Action::Region => Some(capture::Timed::Region),
        Action::Window => Some(capture::Timed::Window),
        Action::Full => Some(capture::Timed::Screen),
        _ => None, // the rest can't wait
    };
    match timed.filter(|_| delay > 0) {
        Some(what) => actions::timed(&app, delay, what),
        None => actions::perform(&app, action),
    }
    Ok(())
}

#[tauri::command]
pub fn panel_close(app: AppHandle, back: bool) {
    panel::close(&app, back);
}

#[tauri::command]
pub fn quit_app(app: AppHandle) {
    editor::quit(&app);
}

/// A click on the side tab.
#[tauri::command]
pub fn side_open(window: WebviewWindow, app: AppHandle) -> Result<(), String> {
    side::clicked(&app, window.label())
}

/// The side tab or the sidebar being dragged: "start", "move" or "end". `grip` is where in its
/// window it was pressed, and `glide` that animations are on.
#[tauri::command]
pub fn side_drag(window: WebviewWindow, app: AppHandle, what: &str, grip: Option<(f64, f64)>, glide: bool) -> Result<(), String> {
    match what {
        "start" => side::grab(&app, window.label(), grip.ok_or("nowhere to hold it by")?),
        "move" => side::drag(&app, window.label()),
        _ => return side::drop_here(&app, window.label(), glide),
    }
    Ok(())
}

/// An arrow key on the sidebar's logo.
#[tauri::command]
pub fn side_step(app: AppHandle, x: i32, y: i32) -> Result<(), String> {
    side::step(&app, x, y)
}

/// Settings › Side tab, and the sidebar's pin.
#[tauri::command]
pub fn side_set(app: AppHandle, side_tab: SideTab) -> Result<(), String> {
    side::change(&app, |s| *s = side_tab)
}

/// The sidebar's size, in percent, as its slider moves.
#[tauri::command]
pub fn side_resize(app: AppHandle, size: f64) -> Result<(), String> {
    side::resize(&app, size)
}
