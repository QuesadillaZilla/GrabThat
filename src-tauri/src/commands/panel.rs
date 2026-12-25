//! Commands for the panel under the menu bar icon.

use tauri::{AppHandle, State};

use crate::settings::SettingsState;
use crate::shortcuts::Action;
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
