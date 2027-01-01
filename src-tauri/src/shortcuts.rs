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

use crate::platform::words;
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
    chosen(app, a).map(|s| written(&s))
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
            return Err(format!("{} is already used for {}.", written(&s), other.shortcut_label()));
        }
        if crate::platform::shortcuts::used_by_system(&s) {
            return Err(words::used_by_system(&written(&s)));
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
            return Err(format!("{} is already used for {}.", written(&d.unwrap()), other.shortcut_label()));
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
        return Err(words::NEEDS_MORE.into());
    }
    if s.mods == Modifiers::SUPER {
        return Err(words::TOO_COMMON.into());
    }
    Ok(())
}

/// A shortcut in one piece, such as ⇧⌘1 or Ctrl+Shift+1.
fn written(s: &Shortcut) -> String {
    keys(s).join(words::BETWEEN)
}

/// The keys of a shortcut, as the system writes them and in the order macOS shows them.
fn keys(s: &Shortcut) -> Vec<String> {
    let mut out: Vec<String> = [Modifiers::CONTROL, Modifiers::ALT, Modifiers::SHIFT, Modifiers::SUPER]
        .into_iter()
        .zip(words::MODIFIERS)
        .filter(|(m, _)| s.mods.contains(*m))
        .map(|(_, t)| t.to_string())
        .collect();
    let k = s.key.to_string();
    let name = match k.as_str() {
        "Space" => "Space",
        "Enter" => words::ENTER,
        "Tab" => words::TAB,
        "Backspace" => words::BACKSPACE,
        "Delete" => words::DELETE,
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

#[cfg(test)]
mod tests {
    use super::*;

    fn s(t: &str) -> Shortcut {
        t.parse().unwrap()
    }

    #[test]
    fn shown_with_the_systems_own_names_in_its_order() {
        let [control, alt, shift, main] = crate::platform::words::MODIFIERS;
        assert_eq!(keys(&s("shift+control+Digit1")), [control, shift, "1"]);
        assert_eq!(keys(&s("super+alt+KeyK")), [alt, main, "K"]);
        assert_eq!(keys(&s("control+ArrowUp")), [control, "↑"]);
        assert_eq!(keys(&s("F6")), ["F6"]);
        if cfg!(target_os = "macos") {
            assert_eq!([control, alt, shift, main].concat(), "⌃⌥⇧⌘");
        }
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
}
