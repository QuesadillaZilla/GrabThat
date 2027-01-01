//! Launch at login (PRD SH-3): the installed app opens quietly when the user logs in. How that's
//! asked for is the system's (`platform/`).

use tauri::AppHandle;

pub use crate::platform::login::{enabled, set};

/// Passed when it's opened at login: start in the menu bar without opening a window.
pub const QUIET: &str = "--at-login";

/// If the app was moved since launch at login was turned on, points it at the new place.
pub fn refresh(app: &AppHandle) {
    if enabled(app)
        && let Err(e) = set(app, true)
    {
        log::info!("launch at login left as it was: {e}");
    }
}
