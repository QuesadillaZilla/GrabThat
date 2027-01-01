//! Opening at login: see `platform/mac/login.rs`.

use tauri::AppHandle;

pub fn enabled(_app: &AppHandle) -> bool {
    false
}

pub fn set(_app: &AppHandle, _on: bool) -> Result<(), String> {
    Err("Opening at login isn't in this version yet".into())
}
