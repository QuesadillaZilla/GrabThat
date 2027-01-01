//! The shortcuts the system keeps for itself: see `platform/mac/shortcuts.rs`. Windows has no list of
//! them; registering one that's taken fails instead.

use tauri_plugin_global_shortcut::Shortcut;

pub fn used_by_system(_s: &Shortcut) -> bool {
    false
}
