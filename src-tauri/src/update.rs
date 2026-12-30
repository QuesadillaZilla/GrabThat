//! Tells the user when a newer GrabThat is out. Asks GitHub for the latest release shortly after
//! opening and once a day after that, unless that's switched off in Settings; it never downloads
//! or installs anything. The page's side is `src/lib/updates.svelte.ts`.
//!
//! Dev builds can pretend one is out: `GRABTHAT_FAKE_UPDATE=0.9.0 npm run tauri dev`.

use std::process::Command;
use std::sync::Mutex;
use std::time::{Duration, SystemTime};

use serde::{Deserialize, Serialize};
use tauri::menu::{IconMenuItem, Menu, PredefinedMenuItem};
use tauri::{AppHandle, Emitter, Manager, Wry};

use crate::settings::SettingsState;
use crate::util::err;

/// The project's page on GitHub.
pub const GITHUB: &str = "https://github.com/QuesadillaZilla/GrabThat";
const LATEST: &str = "https://api.github.com/repos/QuesadillaZilla/GrabThat/releases/latest";
const DAY: Duration = Duration::from_secs(24 * 60 * 60);
/// The menu bar menu's item, and what opens the What's New window.
pub const MENU_ID: &str = "update";

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Release {
    pub version: String,
    /// The release notes, as written on GitHub (Markdown).
    pub notes: String,
}

#[derive(Default)]
pub struct UpdateState {
    /// The newer version, once one has been found.
    found: Mutex<Option<Release>>,
    /// The menu bar menu, and its update item with the line under it.
    menu: Mutex<Option<MenuItems>>,
}

#[derive(Clone)]
struct MenuItems {
    menu: Menu<Wry>,
    item: IconMenuItem<Wry>,
    line: PredefinedMenuItem<Wry>,
}

/// What the pages show.
#[derive(Clone, Serialize)]
pub struct Status {
    current: String,
    release: Option<Release>,
    /// The user chose to skip `release`: only Settings still mentions it.
    skipped: bool,
    /// Checking by itself is on.
    on: bool,
}

pub fn status(app: &AppHandle) -> Status {
    let s = app.state::<SettingsState>().get();
    let release = app.state::<UpdateState>().found.lock().unwrap().clone();
    Status {
        // "0.5.0.dev" in the dev app, so it can't be mistaken for the installed one.
        current: format!("{}{}", app.package_info().version, if cfg!(debug_assertions) { ".dev" } else { "" }),
        skipped: release.as_ref().is_some_and(|r| s.skipped_version.as_deref() == Some(&r.version)),
        release,
        on: !s.update_check_off,
    }
}

/// Gives the update item its place: first in the menu bar menu, while there's something to say.
pub fn set_menu(app: &AppHandle, menu: &Menu<Wry>, item: IconMenuItem<Wry>) -> tauri::Result<()> {
    let line = PredefinedMenuItem::separator(app)?;
    *app.state::<UpdateState>().menu.lock().unwrap() = Some(MenuItems { menu: menu.clone(), item, line });
    Ok(())
}

/// Brings the windows and the menu up to date with the status.
fn changed(app: &AppHandle) {
    let s = status(app);
    // Cloned so the lock isn't held while the main thread changes the menu.
    let items = app.state::<UpdateState>().menu.lock().unwrap().clone();
    if let Some(m) = items
        && let Err(e) = show_in_menu(&m, s.release.as_ref().filter(|_| !s.skipped))
    {
        log::warn!("the update menu item was not changed: {e}");
    }
    let _ = app.emit("update:changed", s);
}

fn show_in_menu(m: &MenuItems, release: Option<&Release>) -> tauri::Result<()> {
    let shown = m.menu.get(MENU_ID).is_some();
    match release {
        Some(r) => {
            m.item.set_text(format!("Update to {}…", r.version))?;
            if !shown {
                m.menu.insert_items(&[&m.item, &m.line], 0)?;
            }
        }
        None if shown => {
            m.menu.remove(&m.item)?;
            m.menu.remove(&m.line)?;
        }
        None => {}
    }
    Ok(())
}

/// Checks by itself from now on, whenever that's switched on.
pub fn watch(app: &AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_secs(5)); // the first windows come first
        let mut last: Option<SystemTime> = None;
        loop {
            let s = app.state::<SettingsState>().get();
            // The clock rather than a day's sleep, since threads don't count time spent asleep.
            let due = last.is_none_or(|t| t.elapsed().map_or(true, |d| d >= DAY));
            if due && s.welcomed && !s.update_check_off {
                match check(&app, false) {
                    Ok(()) => last = Some(SystemTime::now()),
                    // Offline, most likely. Asked again in an hour.
                    Err(e) => log::info!("update check: {e}"),
                }
            }
            std::thread::sleep(Duration::from_secs(60 * 60));
        }
    });
}

/// Asks GitHub now. `asked`: the user did, so the answer counts even with checking off.
pub fn check(app: &AppHandle, asked: bool) -> Result<(), String> {
    let latest = latest()?;
    let newer = is_newer(&latest.version, &app.package_info().version.to_string());
    // Switched off while the answer was on its way.
    if !asked && app.state::<SettingsState>().get().update_check_off {
        return Ok(());
    }
    *app.state::<UpdateState>().found.lock().unwrap() = newer.then_some(latest);
    changed(app);
    Ok(())
}

/// Switches checking by itself on or off. On, it asks straight away; off, the notice goes.
pub fn set_on(app: &AppHandle, on: bool) -> Result<(), String> {
    app.state::<SettingsState>().update(|s| s.update_check_off = !on)?;
    if on {
        let app = app.clone();
        std::thread::spawn(move || {
            if let Err(e) = check(&app, false) {
                log::info!("update check: {e}");
            }
        });
    } else {
        *app.state::<UpdateState>().found.lock().unwrap() = None;
    }
    changed(app);
    Ok(())
}

/// Says no more about the version on offer; the next one is mentioned again.
pub fn skip(app: &AppHandle) -> Result<(), String> {
    let version = app.state::<UpdateState>().found.lock().unwrap().as_ref().map(|r| r.version.clone());
    app.state::<SettingsState>().update(|s| s.skipped_version = version)?;
    changed(app);
    Ok(())
}

fn latest() -> Result<Release, String> {
    #[cfg(debug_assertions)]
    if let Ok(version) = std::env::var("GRABTHAT_FAKE_UPDATE") {
        let notes = "A pretend release, for trying the notice.\n\n### New\n- **Show the cursor** in your captures.\n- **Rotate the whole image** from the Image panel.\n\n### Fixed\n- Long tags no longer run past the edge of a card.\n\n### Install or update\nThis part isn't shown.";
        return Ok(Release { version, notes: notes.into() });
    }
    // The system's curl rather than a networking library, for one small request a day.
    // `-q`: whatever is in the user's own .curlrc doesn't apply.
    let curl = if cfg!(target_os = "macos") { "/usr/bin/curl" } else { "curl" };
    let out = Command::new(curl)
        .args(["-q", "-fsS", "--proto", "=https", "--max-time", "15", "--max-filesize", "1000000"])
        .args(["-A", "GrabThat", "-H", "Accept: application/vnd.github+json", LATEST])
        .output()
        .map_err(err)?;
    if !out.status.success() {
        return Err(String::from_utf8_lossy(&out.stderr).trim().to_string());
    }
    parse(&out.stdout)
}

fn parse(json: &[u8]) -> Result<Release, String> {
    #[derive(Deserialize)]
    struct Answer {
        tag_name: String,
        body: Option<String>,
    }
    let a: Answer = serde_json::from_slice(json).map_err(err)?;
    let version = a.tag_name.trim_start_matches('v').to_string();
    numbers(&version).ok_or_else(|| format!("unexpected version {:?}", a.tag_name))?;
    Ok(Release { version, notes: a.body.unwrap_or_default() })
}

/// "0.1.10" → [0, 1, 10]. None for anything else.
fn numbers(v: &str) -> Option<[u32; 3]> {
    let parts: Vec<u32> = v.split('.').map(|p| p.parse().ok()).collect::<Option<_>>()?;
    parts.try_into().ok()
}

fn is_newer(latest: &str, current: &str) -> bool {
    matches!((numbers(latest), numbers(current)), (Some(l), Some(c)) if l > c)
}

/// A new issue on GitHub with the versions filled in. Nothing is sent until the user posts it.
pub fn bug_report_url(app: &AppHandle) -> Result<String, String> {
    report_url(&app.package_info().version.to_string(), &system())
}

fn report_url(version: &str, system: &str) -> Result<String, String> {
    let body = format!("**What happened?**\n\n\n**What did you expect?**\n\n\n**How can we make it happen again?**\n1. \n\n---\nGrabThat {version}, {system}");
    tauri::Url::parse_with_params(&format!("{GITHUB}/issues/new"), &[("body", body)]).map(Into::into).map_err(err)
}

/// "macOS 15.2".
fn system() -> String {
    #[cfg(target_os = "macos")]
    if let Ok(out) = Command::new("/usr/bin/sw_vers").arg("-productVersion").output() {
        return format!("macOS {}", String::from_utf8_lossy(&out.stdout).trim());
    }
    std::env::consts::OS.to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn newer_compares_numbers_not_text() {
        assert!(is_newer("0.1.10", "0.1.9"));
        assert!(is_newer("1.0.0", "0.9.9"));
        assert!(!is_newer("0.1.2", "0.1.2"));
        assert!(!is_newer("0.1.1", "0.1.2"));
        // Never offers something it can't read.
        assert!(!is_newer("0.2.0-beta", "0.1.2"));
        assert!(!is_newer("0.2", "0.1.2"));
    }

    #[test]
    fn reads_githubs_answer() {
        let r = parse(br#"{"tag_name":"v0.1.3","body":"Hi","draft":false}"#).unwrap();
        assert_eq!(r, Release { version: "0.1.3".into(), notes: "Hi".into() });
        assert_eq!(parse(br#"{"tag_name":"v0.1.3","body":null}"#).unwrap().notes, "");
        assert!(parse(br#"{"tag_name":"nightly"}"#).is_err());
        assert!(parse(b"<html>").is_err());
    }

    #[test]
    #[ignore = "asks GitHub"]
    fn github_answers() {
        let r = latest().unwrap();
        assert!(numbers(&r.version).is_some() && !r.notes.is_empty());
        println!("latest: {}", r.version);
    }

    #[test]
    fn bug_reports_carry_only_the_versions() {
        let url = report_url("0.1.2", "macOS 15.2").unwrap();
        assert!(url.starts_with("https://github.com/QuesadillaZilla/GrabThat/issues/new?body="));
        assert!(url.ends_with("GrabThat+0.1.2%2C+macOS+15.2"));
    }
}
