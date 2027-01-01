//! Everything that talks to the system the app runs on. The rest of the app asks for what it needs
//! here, such as "capture this window", and never calls the system itself.
//!
//! There's a side for each system, `mac` and `windows`, and both offer the same functions. One that's
//! missing stops the build for that system, which GitHub checks for Windows with every change. What
//! can be worked out without the system belongs here or in the rest of the app, not in a side.
//!
//! - `capture`: pictures of displays and windows, the pointer, and scrolling for the user
//! - `desktop`: the windows and apps on screen, and how GrabThat's own windows sit among them
//! - `text`: reading the text in a picture
//! - `clipboard`: pictures and files on it
//! - `share`, `print`: the system's own windows for them
//! - `app`: GrabThat as one of its apps, with the Dock, title bars, quitting and the menu bar
//! - `panel`, `card`: what the menu bar panel's window needs, and the corner card
//! - `shortcuts`, `login`, `website`: the system's own shortcuts, opening at login, and a browser's page
//! - `taskbar`: the taskbar button's menu and the taskbar's color, which only Windows has
//! - `words`: what it calls things, and `CAN`: what GrabThat can do there
//! - `system`, `files`, `memory`: its name, fonts and settings, files and disks, and the allocator
//!
//! Positions are global points from the top left of the main display, as in `capture::Display`.
//! Windows counts in pixels: `points` is how its side gets from one to the other. `spans` makes lines
//! of the words it reads, `dib` the pictures its clipboard takes,
//! and `density` reads how large a picture was on screen.

#[cfg_attr(target_os = "macos", allow(dead_code))]
mod density;
#[cfg_attr(not(windows), allow(dead_code))]
mod dib;
#[cfg_attr(not(windows), allow(dead_code))]
mod looks;
#[cfg_attr(not(windows), allow(dead_code))]
mod points;
#[cfg_attr(not(windows), allow(dead_code))]
mod spans;

#[cfg(target_os = "macos")]
mod mac;
#[cfg(target_os = "macos")]
pub use mac::{CAN, app, capture, card, clipboard, desktop, files, login, memory, panel, print, share, shortcuts, system, text, website, words};

// Linux uses it too, but for its words, until it has a side of its own.
#[cfg(not(target_os = "macos"))]
mod windows;
#[cfg(not(target_os = "macos"))]
pub use windows::{CAN, app, capture, card, clipboard, desktop, files, login, memory, panel, print, share, shortcuts, system, text, website};
#[cfg(target_os = "windows")]
pub use windows::{taskbar, words};

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
mod linux;
#[cfg(not(any(target_os = "macos", target_os = "windows")))]
pub use linux::words;

/// What GrabThat can do on this system, and what it has to ask for first. Each side says it in `CAN`,
/// and every page gets it before it loads (`src/lib/can.ts`), so nothing is offered that can't work.
#[derive(Clone, Copy, Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Can {
    /// The system's share menu and print window.
    pub share: bool,
    pub print: bool,
    /// Open by itself when the user logs in.
    pub open_at_login: bool,
    /// Keep the address of a browser's page.
    pub read_websites: bool,
    /// Scroll another app during a scrolling capture.
    pub auto_scroll: bool,
    /// Seeing the screen needs the user's permission, and so does reading or scrolling other apps.
    pub asks_to_see: bool,
    pub asks_to_control: bool,
    /// The side tab, in place of a menu bar.
    pub side_tab: bool,
}

/// `CAN`, except that a debug build started with `GRABTHAT_SIDE_TAB` has the side tab on any system, to
/// try it out there.
pub fn can() -> Can {
    #[cfg(debug_assertions)]
    if std::env::var_os("GRABTHAT_SIDE_TAB").is_some() {
        return Can { side_tab: true, ..CAN };
    }
    CAN
}

impl Can {
    /// The script that tells a page.
    pub fn script(&self) -> String {
        format!("window.__GRABTHAT_CAN__ = {};", serde_json::to_string(self).expect("only yes and no"))
    }
}

/// The app that was in front when a capture started, so focus can go back to it.
#[derive(Clone, Debug)]
pub struct FrontApp {
    pub pid: i32,
    pub name: String,
}

/// A window on screen, for window capture (PRD IC-4). Bounds are global top-left-origin
/// points, the same space as `capture::Display`.
#[derive(Clone, Debug, serde::Serialize)]
pub struct WindowInfo {
    pub id: u32,
    pub pid: i32,
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
    pub app: String,
    pub title: String,
}

/// The mouse pointer at one moment.
pub struct PointerNow {
    pub image: image::RgbaImage,
    /// The spot it points at.
    pub at: (f64, f64),
    /// That spot within the picture, and the picture's size, both in points.
    pub hot: (f64, f64),
    pub size: (f64, f64),
}

/// A permission that's given in the system's settings.
#[derive(Clone, Copy, Debug)]
pub enum Permission {
    ScreenRecording,
    Accessibility,
}

/// What's at the top of a window.
#[derive(Clone, Copy, Debug)]
pub enum TitleBar {
    /// The system's.
    Plain,
    /// The page has a strip there, with room for a Mac's window buttons.
    Strip,
    /// The same, and where the system can't put its buttons in the strip, the page draws them.
    Drawn,
}

/// How hard to look for text. Quick is only for finding where it is.
#[derive(Clone, Copy, Debug)]
pub enum Effort {
    Careful,
    Quick,
}

/// A file's name, without its extension, as Windows can have it. It refuses a few more characters than
/// a Mac, the names of old devices whatever comes after a dot, and a dot or space at the end.
#[cfg_attr(target_os = "macos", allow(dead_code))]
pub fn windows_name(stem: &str) -> String {
    let clean: String = stem.chars().map(|c| if "<>:\"/\\|?*".contains(c) || c.is_control() { '-' } else { c }).collect();
    let clean = clean.trim_end_matches(['.', ' ']);
    let device = clean.split('.').next().unwrap_or_default().trim_end().to_uppercase();
    let numbered = |kind: &str| device.strip_prefix(kind).is_some_and(|n| n.chars().count() == 1 && "123456789¹²³".contains(n));
    let taken = ["CON", "PRN", "AUX", "NUL", "CONIN$", "CONOUT$"].contains(&device.as_str()) || numbered("COM") || numbered("LPT");
    if taken { format!("_{clean}") } else { clean.to_string() }
}

/// Whether nothing in front of a window hides any of it, by a list from `desktop::covering_windows`.
pub fn is_clear(all: &[WindowInfo], id: u32) -> bool {
    let Some(at) = all.iter().position(|w| w.id == id) else { return false };
    let w = &all[at];
    let over = |a: f64, aw: f64, b: f64, bw: f64| (a + aw).min(b + bw) - a.max(b) > 1.0;
    !all[..at].iter().any(|f| over(f.x, f.w, w.x, w.w) && over(f.y, f.h, w.y, w.h))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_name_is_one_windows_takes() {
        for (name, as_file) in [
            ("Safari 2026-12-21 at 09.05.07", "Safari 2026-12-21 at 09.05.07"),
            ("What's <this>? \"A|B\" *", "What's -this-- -A-B- -"),
            ("Wait... ", "Wait"),
            ("con", "_con"),
            ("Aux.old", "_Aux.old"),
            ("COM1", "_COM1"),
            ("LPT²", "_LPT²"),
            ("COM10", "COM10"),
            ("Console", "Console"),
        ] {
            assert_eq!(windows_name(name), as_file);
        }
    }

    #[test]
    fn a_page_is_told_everything_by_the_names_it_uses() {
        let page = include_str!("../../../src/lib/can.ts");
        let told = CAN.script();
        let names: Vec<_> = told.split('"').skip(1).step_by(2).collect();
        assert_eq!(names.len(), 8, "{told}");
        for name in names {
            assert!(page.contains(&format!("  {name}: ")), "can.ts doesn't have {name}");
        }
    }

    #[test]
    fn a_window_is_clear_until_something_in_front_overlaps_it() {
        let win = |id, x, y| WindowInfo { id, pid: 1, x, y, w: 100.0, h: 100.0, app: String::new(), title: String::new() };
        // Front to back: 2 lies over 3's corner, and 1 only touches 2's side.
        let all = [win(1, 200.0, 0.0), win(2, 100.0, 0.0), win(3, 50.0, 50.0)];
        assert!(is_clear(&all, 1) && is_clear(&all, 2) && !is_clear(&all, 3));
        assert!(!is_clear(&all, 4), "one that's gone");
    }
}
