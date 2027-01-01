//! What the system says about itself: see `platform/mac/system.rs`.

use tauri::AppHandle;

use super::super::Permission;
use super::NOT_YET;

/// Windows has curl too, on its path.
pub const CURL: &str = "curl";

pub fn name() -> String {
    std::env::consts::OS.to_string()
}

pub fn open_settings(_app: &AppHandle, _at: Permission) -> Result<(), String> {
    Err(NOT_YET.into())
}

pub fn fonts() -> Result<Vec<String>, String> {
    Err(NOT_YET.into())
}
