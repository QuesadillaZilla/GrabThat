//! Sharing: see `platform/mac/share.rs`. The interface doesn't offer it here.

use std::path::PathBuf;

use tauri::WebviewWindow;

pub fn share(_window: &WebviewWindow, _files: &[PathBuf], _beside: [f64; 4]) -> Result<(), String> {
    Err("Sharing isn't in this version yet".into())
}
