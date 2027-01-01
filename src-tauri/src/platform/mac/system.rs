//! What a Mac says about itself: its version, fonts and settings, and the tools that come with it.

use std::process::Command;

use tauri::AppHandle;
use tauri_plugin_opener::OpenerExt;

use super::super::Permission;
use crate::util::err;

/// Where the system's curl is.
pub const CURL: &str = "/usr/bin/curl";

/// "macOS 15.2".
pub fn name() -> String {
    match Command::new("/usr/bin/sw_vers").arg("-productVersion").output() {
        Ok(out) => format!("macOS {}", String::from_utf8_lossy(&out.stdout).trim()),
        Err(_) => std::env::consts::OS.to_string(),
    }
}

/// Opens System Settings where a permission is given.
pub fn open_settings(app: &AppHandle, at: Permission) -> Result<(), String> {
    let page = match at {
        Permission::ScreenRecording => "Privacy_ScreenCapture",
        Permission::Accessibility => "Privacy_Accessibility",
    };
    app.opener().open_url(format!("x-apple.systempreferences:com.apple.preference.security?{page}"), None::<&str>).map_err(err)
}

/// The font families on this Mac, by name. Those starting with a dot are the system's own.
pub fn fonts() -> Result<Vec<String>, String> {
    let mtm = objc2::MainThreadMarker::new().ok_or("Fonts are listed on the main thread")?;
    let all = objc2_app_kit::NSFontManager::sharedFontManager(mtm).availableFontFamilies();
    let mut names: Vec<String> = all.iter().map(|n| n.to_string()).filter(|n| !n.starts_with('.')).collect();
    names.sort_by_key(|n| n.to_lowercase());
    Ok(names)
}
