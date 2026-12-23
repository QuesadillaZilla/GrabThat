//! Launch at login (PRD SH-3): a launch agent that opens the installed app, quietly, when the
//! user logs in. The file itself is the setting, so there's nothing to get out of step.

use std::path::PathBuf;

use tauri::{AppHandle, Manager};

/// Passed by the launch agent: start in the menu bar without opening a window.
pub const QUIET: &str = "--at-login";

fn agent(app: &AppHandle) -> Result<PathBuf, String> {
    let home = app.path().home_dir().map_err(|e| e.to_string())?;
    Ok(home.join("Library/LaunchAgents").join(format!("{}.plist", app.config().identifier)))
}

pub fn enabled(app: &AppHandle) -> bool {
    agent(app).is_ok_and(|p| p.exists())
}

fn plist(label: &str, exe: &str) -> String {
    let esc = |s: &str| s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;");
    format!(
        r#"<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>Label</key>
	<string>{}</string>
	<key>ProgramArguments</key>
	<array>
		<string>{}</string>
		<string>{QUIET}</string>
	</array>
	<key>RunAtLoad</key>
	<true/>
	<key>ProcessType</key>
	<string>Interactive</string>
</dict>
</plist>
"#,
        esc(label),
        esc(exe)
    )
}

pub fn set(app: &AppHandle, on: bool) -> Result<(), String> {
    let path = agent(app)?;
    if !on {
        return match std::fs::remove_file(&path) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(format!("Couldn't turn it off: {e}")),
            _ => Ok(()),
        };
    }
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let exe = exe.to_string_lossy();
    if !exe.contains(".app/Contents/MacOS/") {
        return Err("This works in the installed app, not the development version.".into());
    }
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    std::fs::write(&path, plist(&app.config().identifier, &exe)).map_err(|e| format!("Couldn't turn it on: {e}"))
}

/// If the app was moved since launch at login was turned on, points it at the new place.
pub fn refresh(app: &AppHandle) {
    if enabled(app)
        && let Err(e) = set(app, true)
    {
        log::info!("launch at login left as it was: {e}");
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn plist_escapes_the_path() {
        let p = super::plist("dev.x", "/Apps/A & B.app/Contents/MacOS/x");
        assert!(p.contains("<string>/Apps/A &amp; B.app/Contents/MacOS/x</string>"));
    }
}
