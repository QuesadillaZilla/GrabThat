//! The menu bar icon, its menu (a right click; a left click opens the panel, panel.rs) and the app's
//! menu bar (shown while a window is open), which share their capture items and one handler. With a side
//! tab, the icon's menu is GrabThat's own (`side::icon_menu`).

use tauri::menu::{Menu, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::AppHandle;

use crate::actions::{open_from_menu, perform, timed};
use crate::commands::library::reveal_library_folder;
use crate::shortcuts::{self, Action};
use crate::{capture, editor, menu, panel, recent, side, update, windows};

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
    // Goes in at the top once there's a new version.
    let newer = menu::with_icon(app.handle(), update::MENU_ID, "Update", Some("update"))?;
    update::set_menu(app.handle(), &menu, newer)?;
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
    let icon = TrayIconBuilder::with_id("main")
        // Black-and-white mark that macOS tints for light and dark menu bars.
        .icon_templated(mark()?)
        .tooltip("GrabThat")
        .show_menu_on_left_click(false)
        .on_tray_icon_event(|tray, event| {
            let TrayIconEvent::Click { rect, button, button_state, .. } = event else { return };
            // ⌃-click is a right click, which brings up the menu.
            let button = if crate::platform::app::control_held() { MouseButton::Right } else { button };
            match (button, button_state) {
                // As it's let go, as with Windows' own: the taskbar takes the keyboard on the way down.
                (MouseButton::Right, MouseButtonState::Up) if side::on() => side::icon_menu(tray.app_handle(), rect),
                (_, MouseButtonState::Up) => {}
                (MouseButton::Left, _) if side::on() => side::icon_clicked(tray.app_handle()),
                (MouseButton::Left, _) => panel::clicked(tray.app_handle(), rect),
                _ => _ = panel::close(tray.app_handle(), true),
            }
        })
        // Hears the app menu's items too.
        .on_menu_event(|app, event| chosen(app, event.id().as_ref()));
    if side::on() { icon } else { icon.menu(&menu) }.build(app)?;
    #[cfg(windows)]
    crate::taskbar::watch(app.handle());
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
        id if recent::chose(app, id) => {}
        id if menu::chose(app, id) => {}
        id => {
            if let Some(action) = Action::from_id(id) {
                perform(app, action);
            }
        }
    }
}

/// The mark by the clock or in the menu bar.
pub fn mark() -> tauri::Result<tauri::image::Image<'static>> {
    tauri::image::Image::from_bytes(include_bytes!("../icons/tray.png"))
}
