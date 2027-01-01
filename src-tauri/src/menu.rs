//! The Mac menu bar. Capture items act here; the ones about the open picture or the library
//! ("page:…") are done by the editor window's page (src/lib/menu.ts), which also says which of
//! them make sense right now.

use std::sync::Mutex;

use serde::Deserialize;
use tauri::image::Image;
use tauri::menu::{HELP_SUBMENU_ID, IconMenuItem, IsMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu, WINDOW_SUBMENU_ID};
use tauri::{AppHandle, Emitter, Manager, Wry};

use crate::editor::{self, EDITOR_LABEL};
use crate::platform::{CAN, words};
use crate::shortcuts::{self, Action};

const PAGE: &str = "page:";

/// What the page has to work on.
#[derive(Clone, Copy, Default, Deserialize)]
pub struct Has {
    /// The editor is showing a capture.
    capture: bool,
    /// Something drawn on it is selected.
    element: bool,
    /// Captures are selected in the library.
    chosen: bool,
}

#[derive(Clone, Copy)]
enum Needs {
    Capture,
    Element,
    Chosen,
    Either,
    /// It isn't possible on this system.
    Never,
}

#[derive(Default)]
pub struct MenuState {
    has: Mutex<Has>,
    /// The editor window has the keyboard.
    front: Mutex<bool>,
    items: Mutex<Vec<(Needs, MenuItem<Wry>)>>,
}

/// An icon for the menu bar menu (SF Symbols drawn by `design/icon/make-menu-icons.swift`),
/// shown as a template so macOS colours it to match the menu.
pub fn icon(name: &str) -> Option<Image<'static>> {
    let png: &[u8] = match name {
        "region" => include_bytes!("../icons/menu/region.png"),
        "window" => include_bytes!("../icons/menu/window.png"),
        "screen" => include_bytes!("../icons/menu/screen.png"),
        "text" => include_bytes!("../icons/menu/text.png"),
        "scroll" => include_bytes!("../icons/menu/scroll.png"),
        "repeat" => include_bytes!("../icons/menu/repeat.png"),
        "timed" => include_bytes!("../icons/menu/timed.png"),
        "library" => include_bytes!("../icons/menu/library.png"),
        "open" => include_bytes!("../icons/menu/open.png"),
        "settings" => include_bytes!("../icons/menu/settings.png"),
        "update" => include_bytes!("../icons/menu/update.png"),
        "quit" => include_bytes!("../icons/menu/quit.png"),
        _ => return None,
    };
    Image::from_bytes(png).ok()
}

/// A menu item with one of those icons.
pub fn with_icon(app: &AppHandle, id: &str, title: &str, name: Option<&str>) -> tauri::Result<IconMenuItem<Wry>> {
    let item = IconMenuItem::with_id(app, id, title, true, None, None::<&str>)?;
    if let Some(n) = name {
        item.set_icon_templated(icon(n))?;
    }
    Ok(item)
}

pub fn action_icon(a: Action) -> &'static str {
    match a {
        Action::Region | Action::Timed => "region",
        Action::Window => "window",
        Action::Full => "screen",
        Action::Text => "text",
        Action::Scroll => "scroll",
        Action::Repeat => "repeat",
        Action::Library => "library",
    }
}

/// Every capture action's menu item, and the Timed Capture submenu. Used by the tray and the
/// menu bar, which each need items of their own. Only the tray's have icons.
pub struct CaptureItems {
    pub actions: Vec<(Action, IconMenuItem<Wry>)>,
    pub timed: Submenu<Wry>,
}

impl CaptureItems {
    pub fn new(app: &AppHandle, icons: bool) -> tauri::Result<Self> {
        let pick = |name: &'static str| icons.then_some(name);
        let mut actions = Vec::new();
        for a in Action::ALL {
            actions.push((a, with_icon(app, a.id(), &shortcuts::menu_title(app, a), pick(action_icon(a)))?));
        }
        let after = |id, title, name| with_icon(app, id, title, pick(name));
        let timed = Submenu::with_items(
            app,
            "Timed Capture",
            true,
            &[
                &after("timed-region-3", "Region in 3 Seconds", "region")?,
                &actions.iter().find(|(a, _)| *a == Action::Timed).expect("every action has an item").1,
                &after("timed-region-10", "Region in 10 Seconds", "region")?,
                &PredefinedMenuItem::separator(app)?,
                &after("timed-window-5", "Window in 5 Seconds", "window")?,
                &after("timed-screen-5", "Full Screen in 5 Seconds", "screen")?,
            ],
        )?;
        if icons {
            timed.set_icon_templated(icon("timed"))?;
        }
        Ok(Self { actions, timed })
    }

    pub fn get(&self, a: Action) -> &IconMenuItem<Wry> {
        &self.actions.iter().find(|(b, _)| *b == a).expect("every action has an item").1
    }
}

/// Builds the menu bar. `capture` holds its own capture items.
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
pub fn build(app: &AppHandle, capture: &CaptureItems) -> tauri::Result<Menu<Wry>> {
    let mut gated = Vec::new();
    let page = |id: &str, title: &str, keys: Option<&str>| MenuItem::with_id(app, format!("{PAGE}{id}"), title, true, keys);
    let mut when = |needs: Needs, id: &str, title: &str, keys: Option<&str>| -> tauri::Result<MenuItem<Wry>> {
        let item = MenuItem::with_id(app, format!("{PAGE}{id}"), title, false, keys)?;
        gated.push((needs, item.clone()));
        Ok(item)
    };
    let plain = |id: &str, title: &str, keys: Option<&str>| MenuItem::with_id(app, id, title, true, keys);
    let sep = || PredefinedMenuItem::separator(app);
    let sub = |title: &str, items: &[&dyn IsMenuItem<Wry>]| Submenu::with_items(app, title, true, items);

    let package = app.package_info();
    // The name is given in full: unbundled (dev) builds would otherwise take the lowercase
    // program name for About, Hide and Quit.
    let name = &package.name;
    let grabthat = sub(
        name,
        &[
            // Opens GrabThat's own About window (About.svelte).
            &plain("about", &format!("About {name}"), None)?,
            &sep()?,
            &plain("settings", "Settings…", Some("Cmd+,"))?,
            &sep()?,
            &PredefinedMenuItem::services(app, None)?,
            &sep()?,
            &PredefinedMenuItem::hide(app, Some(&format!("Hide {name}")))?,
            &PredefinedMenuItem::hide_others(app, None)?,
            &PredefinedMenuItem::show_all(app, None)?,
            &sep()?,
            &PredefinedMenuItem::quit(app, Some(&format!("Quit {name}")))?,
        ],
    )?;
    let file = sub(
        "File",
        &[
            &page("new", "New Picture…", Some("Cmd+N"))?,
            &page("open", "Open…", Some("Cmd+O"))?,
            &page("import", "Import to Library…", Some("Cmd+Shift+I"))?,
            &sep()?,
            &when(Needs::Capture, "save", "Save Project", Some("Cmd+S"))?,
            &when(Needs::Capture, "save-as", "Save Project As…", Some("Cmd+Shift+S"))?,
            &when(Needs::Capture, "export", "Export Image…", Some("Cmd+E"))?,
            &sep()?,
            &when(if CAN.share { Needs::Either } else { Needs::Never }, "share", "Share…", None)?,
            &when(if CAN.print { Needs::Either } else { Needs::Never }, "print", "Print…", Some("Cmd+P"))?,
            &when(Needs::Either, "reveal", words::REVEAL, None)?,
            &plain("folder", "Show Captures Folder", None)?,
            &sep()?,
            &when(Needs::Chosen, "trash", words::MOVE_TO_TRASH, None)?,
            &sep()?,
            &PredefinedMenuItem::close_window(app, None)?,
        ],
    )?;
    let edit = sub(
        "Edit",
        &[
            &page("undo", "Undo", Some("Cmd+Z"))?,
            &page("redo", "Redo", Some("Cmd+Shift+Z"))?,
            &sep()?,
            &page("cut", "Cut", Some("Cmd+X"))?,
            &page("copy", "Copy", Some("Cmd+C"))?,
            &page("paste", "Paste", Some("Cmd+V"))?,
            &when(Needs::Capture, "paste-in-place", "Paste in Place", Some("Cmd+Shift+V"))?,
            &when(Needs::Element, "duplicate", "Duplicate", Some("Cmd+D"))?,
            &when(Needs::Element, "delete", "Delete", None)?,
            &page("select-all", "Select All", Some("Cmd+A"))?,
            &sep()?,
            &when(Needs::Element, "group", "Group", Some("Cmd+G"))?,
            &when(Needs::Element, "ungroup", "Ungroup", Some("Cmd+Shift+G"))?,
            &when(Needs::Element, "lock", "Lock or Unlock", Some("Cmd+L"))?,
            &sep()?,
            &when(Needs::Element, "forward", "Bring Forward", Some("Cmd+]"))?,
            &when(Needs::Element, "backward", "Send Backward", Some("Cmd+["))?,
            &sep()?,
            &when(Needs::Capture, "redact", "Find Sensitive Info…", Some("Cmd+Shift+R"))?,
            &page("find", "Search Library…", Some("Cmd+F"))?,
        ],
    )?;
    let captures = sub(
        "Capture",
        &[
            capture.get(Action::Region),
            capture.get(Action::Window),
            capture.get(Action::Full),
            capture.get(Action::Scroll),
            &capture.timed,
            &sep()?,
            capture.get(Action::Text),
            capture.get(Action::Repeat),
        ],
    )?;
    let view = sub(
        "View",
        &[
            &page("editor", "Editor", None)?,
            capture.get(Action::Library),
            &sep()?,
            &when(Needs::Capture, "zoom-in", "Zoom In", Some("Cmd+="))?,
            &when(Needs::Capture, "zoom-out", "Zoom Out", Some("Cmd+-"))?,
            &when(Needs::Capture, "fit", "Zoom to Fit", Some("Cmd+0"))?,
            &when(Needs::Capture, "actual", "Actual Size", Some("Cmd+1"))?,
            &sep()?,
            &PredefinedMenuItem::fullscreen(app, None)?,
        ],
    )?;
    let window = Submenu::with_id_and_items(
        app,
        WINDOW_SUBMENU_ID,
        "Window",
        true,
        &[&PredefinedMenuItem::minimize(app, None)?, &PredefinedMenuItem::maximize(app, Some("Zoom"))?, &sep()?, &PredefinedMenuItem::bring_all_to_front(app, None)?],
    )?;
    let help = Submenu::with_id_and_items(app, HELP_SUBMENU_ID, "Help", true, &[&plain("shortcuts", "Keyboard Shortcuts", None)?])?;

    *app.state::<MenuState>().items.lock().unwrap() = gated;
    Menu::with_items(app, &[&grabthat, &file, &edit, &captures, &view, &window, &help])
}

/// Greys out what can't be used right now.
fn refresh(app: &AppHandle) {
    let state = app.state::<MenuState>();
    let has = if *state.front.lock().unwrap() { *state.has.lock().unwrap() } else { Has::default() };
    // Copied out first: changing an item can wait for the main thread, which may want the lock.
    let items = state.items.lock().unwrap().clone();
    for (needs, item) in items {
        let _ = item.set_enabled(allowed(needs, has));
    }
}

fn allowed(needs: Needs, has: Has) -> bool {
    match needs {
        Needs::Capture => has.capture,
        Needs::Element => has.element,
        Needs::Chosen => has.chosen,
        Needs::Either => has.capture || has.chosen,
        Needs::Never => false,
    }
}

pub fn set_has(app: &AppHandle, has: Has) {
    *app.state::<MenuState>().has.lock().unwrap() = has;
    refresh(app);
}

/// The editor window got or lost the keyboard.
pub fn set_front(app: &AppHandle, front: bool) {
    *app.state::<MenuState>().front.lock().unwrap() = front;
    refresh(app);
}

/// The editor window is gone, and what was open in it.
pub fn closed(app: &AppHandle) {
    *app.state::<MenuState>().front.lock().unwrap() = false;
    set_has(app, Has::default());
}

/// Does a "page:…" item. Returns false for any other.
pub fn chose(app: &AppHandle, id: &str) -> bool {
    let Some(what) = id.strip_prefix(PAGE) else { return false };
    if *app.state::<MenuState>().front.lock().unwrap()
        && let Some(w) = app.get_webview_window(EDITOR_LABEL)
    {
        let _ = w.emit_to(EDITOR_LABEL, "menu", what);
        return true;
    }
    // Another window, such as Settings, is in front, or none.
    let done = match what {
        "open" => {
            crate::actions::open_from_menu(app);
            Ok(())
        }
        "import" => {
            let app = app.clone();
            std::thread::spawn(move || {
                let r = crate::commands::library::pick_and_import(&app).and_then(|got| if got.is_some() { crate::windows::show_library(&app) } else { Ok(()) });
                if let Err(e) = r {
                    log::error!("importing failed: {e}");
                }
            });
            Ok(())
        }
        "new" => editor::show_new(app),
        "find" => crate::windows::show_library(app),
        "editor" => editor::show_view(app, editor::View::Editor),
        // Copy, paste and the like, in a text field. Elsewhere the page's own keys do that.
        _ => {
            crate::platform::app::edit_native(what);
            Ok(())
        }
    };
    if let Err(e) = done {
        log::error!("menu item {what} failed: {e}");
    }
    true
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn items_need_something_to_work_on() {
        let has = |capture, element, chosen| Has { capture, element, chosen };
        assert!(!allowed(Needs::Either, Has::default()));
        assert!(allowed(Needs::Either, has(true, false, false)) && allowed(Needs::Either, has(false, false, true)));
        assert!(!allowed(Needs::Chosen, has(true, true, false)) && !allowed(Needs::Element, has(true, false, true)));
    }
}
