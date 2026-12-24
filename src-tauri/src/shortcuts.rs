//! Global shortcuts the user can change (PRD SH-2). Each action has a default, can be given
//! another shortcut or none, and is registered on its own, so one that fails never stops the
//! others. Clashes with GrabThat's own shortcuts and with the ones macOS has switched on are
//! refused. macOS doesn't say which shortcuts other apps use, so those can't be checked.
//!
//! One shortcut opens the capture screen, whose bar reaches every kind of capture; the kinds
//! have none of their own. A shortcut saved for one of them by an older version is ignored.

use std::sync::Mutex;

use serde::Serialize;
use tauri::menu::IconMenuItem;
use tauri::{AppHandle, Emitter, Manager, Wry};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut};

use crate::settings::SettingsState;

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Action {
    Region,
    Window,
    Full,
    Text,
    Timed,
    Scroll,
    Repeat,
    Library,
}

impl Action {
    pub const ALL: [Action; 8] =
        [Action::Region, Action::Window, Action::Full, Action::Scroll, Action::Text, Action::Timed, Action::Repeat, Action::Library];

    /// The actions that can have a shortcut.
    const WITH_SHORTCUT: [Action; 3] = [Action::Region, Action::Repeat, Action::Library];

    /// The name used in settings.json, by the web view and as the menu item's id.
    pub fn id(self) -> &'static str {
        match self {
            Action::Region => "region",
            Action::Window => "window",
            Action::Full => "full",
            Action::Text => "text",
            Action::Timed => "timed",
            Action::Scroll => "scroll",
            Action::Repeat => "repeat",
            Action::Library => "library",
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            Action::Region => "Capture Region",
            Action::Window => "Capture Window",
            Action::Full => "Capture Full Screen",
            Action::Text => "Grab Text",
            Action::Timed => "Region in 5 Seconds",
            Action::Scroll => "Scrolling Capture",
            Action::Repeat => "Repeat Last Region",
            Action::Library => "Open Library",
        }
    }

    /// What its shortcut is called: Region's opens the capture screen, for any kind.
    fn shortcut_label(self) -> &'static str {
        if self == Action::Region { "Capture" } else { self.label() }
    }

    /// ⌃⇧1 and ⌃⇧R (PRD §9): clear of the system's ⌘⇧3/4/5.
    fn default(self) -> Option<Shortcut> {
        let code = match self {
            Action::Region => Code::Digit1,
            Action::Repeat => Code::KeyR,
            _ => return None,
        };
        Some(Shortcut::new(Some(Modifiers::CONTROL | Modifiers::SHIFT), code))
    }

    pub fn from_id(id: &str) -> Option<Action> {
        Action::ALL.into_iter().find(|a| a.id() == id)
    }
}

/// What's registered now, and the menu items that show it.
#[derive(Default)]
pub struct ShortcutState {
    bound: Mutex<Vec<(Action, Shortcut)>>,
    failed: Mutex<Vec<Action>>,
    items: Mutex<Vec<(Action, IconMenuItem<Wry>)>>,
}

/// One action as the settings window shows it.
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Row {
    id: &'static str,
    label: &'static str,
    /// The symbols to show, one per key: ["⌃", "⇧", "1"]. Empty for none.
    keys: Vec<String>,
    is_default: bool,
    /// Another problem stopped it from being registered.
    failed: bool,
}

/// The action's shortcut: the user's, or the default. `None` means it has none.
fn chosen(app: &AppHandle, a: Action) -> Option<Shortcut> {
    choose(a, app.state::<SettingsState>().get().shortcuts.get(a.id()).map(String::as_str))
}

fn choose(a: Action, saved: Option<&str>) -> Option<Shortcut> {
    if !Action::WITH_SHORTCUT.contains(&a) {
        return None;
    }
    match saved {
        Some("") => None,
        // One that can't be read (an edited file) falls back to the default.
        Some(s) => s.parse().ok().or_else(|| a.default()),
        None => a.default(),
    }
}

pub fn rows(app: &AppHandle) -> Vec<Row> {
    let failed = app.state::<ShortcutState>().failed.lock().unwrap().clone();
    Action::WITH_SHORTCUT
        .into_iter()
        .map(|a| {
            let s = chosen(app, a);
            Row { id: a.id(), label: a.shortcut_label(), keys: s.map(|s| keys(&s)).unwrap_or_default(), is_default: s == a.default(), failed: failed.contains(&a) }
        })
        .collect()
}

/// The action's shortcut as text, "⌃⇧1", if it has one.
pub fn text(app: &AppHandle, a: Action) -> Option<String> {
    chosen(app, a).map(|s| keys(&s).concat())
}

/// The action behind a pressed shortcut.
pub fn pressed(app: &AppHandle, s: &Shortcut) -> Option<Action> {
    app.state::<ShortcutState>().bound.lock().unwrap().iter().find(|(_, b)| b == s).map(|(a, _)| *a)
}

/// Menu items whose titles show their shortcut.
pub fn set_menu_items(app: &AppHandle, items: Vec<(Action, IconMenuItem<Wry>)>) {
    *app.state::<ShortcutState>().items.lock().unwrap() = items;
}

pub fn menu_title(app: &AppHandle, a: Action) -> String {
    let name = if a == Action::Library { "Library…" } else { a.label() };
    match text(app, a) {
        Some(t) => format!("{name}\t{t}"),
        None => name.to_string(),
    }
}

/// Unregisters everything, e.g. while a new shortcut is being typed.
pub fn suspend(app: &AppHandle) {
    for (a, s) in std::mem::take(&mut *app.state::<ShortcutState>().bound.lock().unwrap()) {
        if let Err(e) = app.global_shortcut().unregister(s) {
            log::warn!("could not release the shortcut for {}: {e}", a.label());
        }
    }
}

/// Registers every action's shortcut and updates the menu and any open windows.
pub fn apply(app: &AppHandle) {
    suspend(app);
    let state = app.state::<ShortcutState>();
    let (mut bound, mut failed) = (Vec::new(), Vec::new());
    for a in Action::WITH_SHORTCUT {
        let Some(s) = chosen(app, a) else { continue };
        match app.global_shortcut().register(s) {
            Ok(()) => bound.push((a, s)),
            Err(e) => {
                log::error!("could not register {s} for {}: {e}", a.label());
                failed.push(a);
            }
        }
    }
    *state.bound.lock().unwrap() = bound;
    *state.failed.lock().unwrap() = failed;
    let items = state.items.lock().unwrap().clone();
    for (a, item) in items {
        let _ = item.set_text(menu_title(app, a));
    }
    let _ = app.emit("shortcuts:changed", rows(app));
}

/// Gives an action a shortcut ("control+shift+Digit1"), or none with an empty string.
pub fn set(app: &AppHandle, a: Action, accel: &str) -> Result<(), String> {
    if !Action::WITH_SHORTCUT.contains(&a) {
        return Err(format!("{} is on the capture screen, so it has no shortcut.", a.label()));
    }
    let value = if accel.is_empty() {
        String::new()
    } else {
        let s: Shortcut = accel.parse().map_err(|_| "That key can't be used in a shortcut.".to_string())?;
        allowed(&s)?;
        if let Some(other) = Action::ALL.into_iter().find(|o| *o != a && chosen(app, *o) == Some(s)) {
            return Err(format!("{} is already used for {}.", keys(&s).concat(), other.shortcut_label()));
        }
        #[cfg(target_os = "macos")]
        if used_by_macos(&s) {
            return Err(format!("macOS uses {}. You can switch it off in System Settings › Keyboard.", keys(&s).concat()));
        }
        s.to_string()
    };
    app.state::<SettingsState>().update(|d| {
        d.shortcuts.insert(a.id().into(), value);
    })
}

/// Back to the default: for one action, or all of them. Like `set`, one action's default is
/// refused while another action is using it.
pub fn reset(app: &AppHandle, a: Option<Action>) -> Result<(), String> {
    if let Some(a) = a {
        let d = a.default();
        if let Some(other) = Action::ALL.into_iter().find(|o| *o != a && d.is_some() && chosen(app, *o) == d) {
            return Err(format!("{} is already used for {}.", keys(&d.unwrap()).concat(), other.shortcut_label()));
        }
    }
    app.state::<SettingsState>().update(|d| match a {
        Some(a) => {
            d.shortcuts.remove(a.id());
        }
        None => d.shortcuts.clear(),
    })
}

/// A global shortcut works in every app, so it mustn't take over typing or common commands.
fn allowed(s: &Shortcut) -> Result<(), String> {
    let function_key = {
        let k = s.key.to_string();
        k.len() > 1 && k.starts_with('F') && k[1..].parse::<u8>().is_ok()
    };
    if s.key == Code::Escape {
        return Err("Esc is used to cancel.".into());
    }
    if function_key {
        return Ok(());
    }
    if !s.mods.intersects(Modifiers::CONTROL | Modifiers::SUPER) {
        return Err("Add ⌃ or ⌘, so it doesn't get in the way of typing.".into());
    }
    if s.mods == Modifiers::SUPER {
        return Err("Add ⌃, ⌥ or ⇧. Other apps use ⌘ with a single key.".into());
    }
    Ok(())
}

/// The symbols for a shortcut, in the order macOS shows them.
fn keys(s: &Shortcut) -> Vec<String> {
    let mut out: Vec<String> = [(Modifiers::CONTROL, "⌃"), (Modifiers::ALT, "⌥"), (Modifiers::SHIFT, "⇧"), (Modifiers::SUPER, "⌘")]
        .into_iter()
        .filter(|(m, _)| s.mods.contains(*m))
        .map(|(_, t)| t.to_string())
        .collect();
    let k = s.key.to_string();
    let name = match k.as_str() {
        "Space" => "Space",
        "Enter" => "↩",
        "Tab" => "⇥",
        "Backspace" => "⌫",
        "Delete" => "⌦",
        "ArrowUp" => "↑",
        "ArrowDown" => "↓",
        "ArrowLeft" => "←",
        "ArrowRight" => "→",
        "Minus" => "-",
        "Equal" => "=",
        "BracketLeft" => "[",
        "BracketRight" => "]",
        "Backslash" => "\\",
        "Semicolon" => ";",
        "Quote" => "'",
        "Comma" => ",",
        "Period" => ".",
        "Slash" => "/",
        "Backquote" => "`",
        _ => k.strip_prefix("Key").or_else(|| k.strip_prefix("Digit")).unwrap_or(&k),
    };
    out.push(name.to_string());
    out
}

/// Whether macOS has this shortcut switched on for itself (screenshots, Spotlight, Spaces…).
#[cfg(target_os = "macos")]
fn used_by_macos(s: &Shortcut) -> bool {
    let Some(code) = virtual_key(s.key) else { return false };
    let carbon = [(Modifiers::SUPER, 1 << 8), (Modifiers::SHIFT, 1 << 9), (Modifiers::ALT, 1 << 11), (Modifiers::CONTROL, 1 << 12)];
    let mods = carbon.iter().filter(|(m, _)| s.mods.contains(*m)).map(|(_, b)| b).sum::<i64>();
    crate::macos::system_shortcuts().contains(&(code, mods))
}

/// macOS's number for a key.
#[cfg(target_os = "macos")]
fn virtual_key(c: Code) -> Option<i64> {
    use Code::*;
    // In order from 0; Escape stands in for codes with no key we can use.
    const LOW: [Code; 52] = [
        KeyA, KeyS, KeyD, KeyF, KeyH, KeyG, KeyZ, KeyX, KeyC, KeyV, Escape, KeyB, KeyQ, KeyW, KeyE, KeyR, KeyY, KeyT, Digit1, Digit2,
        Digit3, Digit4, Digit6, Digit5, Equal, Digit9, Digit7, Minus, Digit8, Digit0, BracketRight, KeyO, KeyU, BracketLeft, KeyI, KeyP,
        Enter, KeyL, KeyJ, Quote, KeyK, Semicolon, Backslash, Comma, Slash, KeyN, KeyM, Period, Tab, Space, Backquote, Backspace,
    ];
    if c == Escape {
        return None;
    }
    LOW.iter().position(|k| *k == c).map(|i| i as i64).or(match c {
        F1 => Some(0x7a),
        F2 => Some(0x78),
        F3 => Some(0x63),
        F4 => Some(0x76),
        F5 => Some(0x60),
        F6 => Some(0x61),
        F7 => Some(0x62),
        F8 => Some(0x64),
        F9 => Some(0x65),
        F10 => Some(0x6d),
        F11 => Some(0x67),
        F12 => Some(0x6f),
        ArrowLeft => Some(0x7b),
        ArrowRight => Some(0x7c),
        ArrowDown => Some(0x7d),
        ArrowUp => Some(0x7e),
        _ => None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn s(t: &str) -> Shortcut {
        t.parse().unwrap()
    }

    #[test]
    fn shown_the_way_macos_shows_them() {
        assert_eq!(keys(&s("shift+control+Digit1")).concat(), "⌃⇧1");
        assert_eq!(keys(&s("super+alt+KeyK")).concat(), "⌥⌘K");
        assert_eq!(keys(&s("control+ArrowUp")).concat(), "⌃↑");
        assert_eq!(keys(&s("F6")).concat(), "F6");
    }

    #[test]
    fn typing_and_common_commands_are_left_alone() {
        for bad in ["KeyA", "shift+KeyA", "alt+KeyA", "super+KeyC", "control+Escape"] {
            assert!(allowed(&s(bad)).is_err(), "{bad}");
        }
        for good in ["control+shift+Digit1", "super+shift+KeyC", "control+KeyG", "F6", "shift+F6"] {
            assert!(allowed(&s(good)).is_ok(), "{good}");
        }
    }

    #[test]
    fn defaults_are_allowed_and_differ() {
        let all: Vec<Shortcut> = Action::ALL.into_iter().filter_map(Action::default).collect();
        for (i, d) in all.iter().enumerate() {
            assert!(allowed(d).is_ok());
            assert!(!all[..i].contains(d));
        }
    }

    #[test]
    fn one_shortcut_for_every_kind_of_capture() {
        assert_eq!(choose(Action::Region, None), Some(s("control+shift+Digit1")));
        assert_eq!(choose(Action::Region, Some("super+shift+KeyG")), Some(s("super+shift+KeyG")));
        assert_eq!(choose(Action::Region, Some("")), None);
        // Even one saved by an older version.
        for a in [Action::Window, Action::Full, Action::Scroll, Action::Text, Action::Timed] {
            assert_eq!((choose(a, None), choose(a, Some("control+shift+Digit2"))), (None, None));
        }
    }

    /// Depends on this Mac's keyboard settings: cargo test -- --ignored --nocapture macos_list
    #[cfg(target_os = "macos")]
    #[test]
    #[ignore]
    fn macos_list_is_readable() {
        let all = crate::macos::system_shortcuts();
        println!("{} on; ⇧⌘3: {}, ⌘Space: {}, ⌃⇧1: {}", all.len(), used_by_macos(&s("super+shift+Digit3")), used_by_macos(&s("super+Space")), used_by_macos(&s("control+shift+Digit1")));
        assert!(!all.is_empty());
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn key_numbers_match_macos() {
        for (c, n) in [(Code::KeyA, 0), (Code::KeyB, 0x0b), (Code::Digit5, 0x17), (Code::Space, 0x31), (Code::Backspace, 0x33), (Code::F12, 0x6f)] {
            assert_eq!(virtual_key(c), Some(n));
        }
    }
}
