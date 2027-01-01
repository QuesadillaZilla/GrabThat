//! The menu bar icon, its menu (a right click; a left click opens the panel, panel.rs) and the app's menu bar (shown while a window is open), which share
//! their capture items and one handler.

use tauri::menu::{CheckMenuItem, IconMenuItem, Menu, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Listener, Wry};

use crate::actions::{open_from_menu, perform, timed};
use crate::commands::library::reveal_library_folder;
use crate::shortcuts::{self, Action};
use crate::{capture, editor, menu, panel, recent, side, update, windows};

const SIDE_TAB: &str = "side-tab";

/// Builds the tray icon with its menu, and the menu bar.
pub fn build(app: &tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    let tray = menu::CaptureItems::new(app.handle(), true)?;
    let recents = recent::submenu(app.handle())?;
    recents.set_icon_templated(menu::icon("timed"))?;
    let project = menu::with_icon(app.handle(), "project", "Open…", Some("open"))?;
    let settings = menu::with_icon(app.handle(), "settings", "Settings…", Some("settings"))?;
    let quit = menu::with_icon(app.handle(), "quit", "Quit GrabThat", Some("quit"))?;
    let sep = PredefinedMenuItem::separator(app)?;
    let sep2 = PredefinedMenuItem::separator(app)?;
    let menu = Menu::with_items(
        app,
        &[
            tray.get(Action::Region),
            tray.get(Action::Window),
            tray.get(Action::Full),
            tray.get(Action::Text),
            tray.get(Action::Scroll),
            tray.get(Action::Repeat),
            &tray.timed,
            &sep,
            &recents,
            tray.get(Action::Library),
            &project,
            &sep2,
            &settings,
            &quit,
        ],
    )?;
    let menu = if side::on() { small(app, &tray, &settings, &quit)? } else { menu };
    // Goes in at the top once there's a new version.
    let newer = menu::with_icon(app.handle(), update::MENU_ID, "Update", Some("update"))?;
    update::set_menu(app.handle(), &menu, newer.clone())?;
    #[cfg(windows)]
    let colored = vec![(tray.get(Action::Region).clone(), "region"), (tray.get(Action::Library).clone(), "library"), (settings.clone(), "settings"), (quit.clone(), "quit"), (newer, "update")];
    // The menu bar, while a window is open. Elsewhere it would go in every window, under GrabThat's own
    // title bars and on the side tab too. The pages know the shortcuts themselves.
    #[cfg(target_os = "macos")]
    let bar = {
        let bar = menu::CaptureItems::new(app.handle(), false)?;
        app.set_menu(menu::build(app.handle(), &bar)?)?;
        bar.actions
    };
    #[cfg(not(target_os = "macos"))]
    let bar = Vec::new();
    shortcuts::set_menu_items(app.handle(), tray.actions.into_iter().chain(bar).collect());
    TrayIconBuilder::with_id("main")
        // Black-and-white mark that macOS tints for light and dark menu bars.
        .icon_templated(mark()?)
        .tooltip("GrabThat")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_tray_icon_event(|tray, event| {
            let TrayIconEvent::Click { rect, button, button_state: MouseButtonState::Down, .. } = event else { return };
            // ⌃-click is a right click, which brings up the menu.
            let button = if crate::platform::app::control_held() { MouseButton::Right } else { button };
            match button {
                MouseButton::Left if side::on() => side::icon_clicked(tray.app_handle()),
                MouseButton::Left => panel::clicked(tray.app_handle(), rect),
                _ => _ = panel::close(tray.app_handle(), true),
            }
        })
        // Hears the app menu's items too.
        .on_menu_event(|app, event| chosen(app, event.id().as_ref()))
        .build(app)?;
    #[cfg(windows)]
    crate::taskbar::watch(app.handle(), colored);
    recent::watch(app.handle(), recents);
    Ok(())
}

/// Does what a menu item stands for.
pub fn chosen(app: &AppHandle, id: &str) {
    // Windows stops when a window is made while it's still telling the app about a click.
    #[cfg(windows)]
    {
        let (app, id) = (app.clone(), id.to_string());
        std::thread::spawn(move || perform_item(&app, &id));
    }
    #[cfg(not(windows))]
    perform_item(app, id);
}

fn perform_item(app: &AppHandle, id: &str) {
    match id {
        "timed-region-3" => timed(app, 3, capture::Timed::Region),
        "timed-region-10" => timed(app, 10, capture::Timed::Region),
        "timed-window-5" => timed(app, 5, capture::Timed::Window),
        "timed-screen-5" => timed(app, 5, capture::Timed::Screen),
        "about" => {
            if let Err(e) = windows::show_about(app) {
                log::error!("opening About failed: {e}");
            }
        }
        update::MENU_ID => {
            if let Err(e) = windows::show_update(app) {
                log::error!("opening the update window failed: {e}");
            }
        }
        "settings" => {
            if let Err(e) = windows::show_settings(app) {
                log::error!("opening settings failed: {e}");
            }
        }
        "shortcuts" => {
            if let Err(e) = windows::show_settings_on(app, "shortcuts") {
                log::error!("opening settings failed: {e}");
            }
        }
        "folder" => {
            if let Err(e) = reveal_library_folder(app.clone()) {
                log::error!("showing the captures folder failed: {e}");
            }
        }
        "project" => open_from_menu(app),
        "quit" => editor::quit(app),
        SIDE_TAB => {
            if let Err(e) = side::change(app, |s| s.on = !s.on) {
                log::error!("the side tab was not changed: {e}");
            }
        }
        id if recent::chose(app, id) => {}
        id if menu::chose(app, id) => {}
        id => {
            if let Some(action) = Action::from_id(id) {
                perform(app, action);
            }
        }
    }
}

/// The menu where the side tab takes the panel's place: only what's wanted when the sidebar isn't.
/// Every other command is in the sidebar and the windows.
fn small(app: &tauri::App, items: &menu::CaptureItems, settings: &IconMenuItem<Wry>, quit: &IconMenuItem<Wry>) -> Result<Menu<Wry>, Box<dyn std::error::Error>> {
    let tab = CheckMenuItem::with_id(app, SIDE_TAB, "Show the Side Tab", true, side::shown(app.handle()), None::<&str>)?;
    let line = || PredefinedMenuItem::separator(app);
    let menu = Menu::with_items(app, &[items.get(Action::Region), items.get(Action::Library), &line()?, &tab, settings, &line()?, quit])?;
    // It can be switched in Settings too.
    let on = app.handle().clone();
    app.listen_any("side:changed", move |_| {
        if let Err(e) = tab.set_checked(side::shown(&on)) {
            log::warn!("the menu's side tab item is out of date: {e}");
        }
    });
    Ok(menu)
}

/// The mark by the clock or in the menu bar.
pub fn mark() -> tauri::Result<tauri::image::Image<'static>> {
    tauri::image::Image::from_bytes(include_bytes!("../icons/tray.png"))
}
