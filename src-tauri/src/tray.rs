//! The menu bar icon's menu, and the app's menu bar (shown while a window is open), which share
//! their capture items and one handler.

use tauri::menu::{Menu, PredefinedMenuItem};
use tauri::tray::TrayIconBuilder;

use crate::actions::{open_from_menu, perform, timed, timed_choice};
use crate::commands::library::reveal_library_folder;
use crate::shortcuts::{self, Action};
use crate::{capture, editor, menu, recent, update, windows};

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
    update::set_menu(app.handle(), &menu, menu::with_icon(app.handle(), update::MENU_ID, "Update", Some("update"))?)?;
    // The menu bar, while a window is open.
    let bar = menu::CaptureItems::new(app.handle(), false)?;
    app.set_menu(menu::build(app.handle(), &bar)?)?;
    shortcuts::set_menu_items(app.handle(), tray.actions.into_iter().chain(bar.actions).collect());
    TrayIconBuilder::with_id("main")
        // Black-and-white mark that macOS tints for light and dark menu bars.
        .icon_templated(tauri::image::Image::from_bytes(include_bytes!("../icons/tray.png"))?)
        .tooltip("GrabThat")
        .menu(&menu)
        .show_menu_on_left_click(true)
        // Hears the app menu's items too.
        .on_menu_event(|app, event| match event.id().as_ref() {
            "timed-region-3" => timed(app, 3, capture::Timed::Region),
            "timed-region-10" => timed(app, 10, capture::Timed::Region),
            "timed-window-5" => timed(app, 5, capture::Timed::Window),
            "timed-screen-5" => timed(app, 5, capture::Timed::Screen),
            "timed-choose" => timed_choice(app),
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
            #[cfg(target_os = "macos")]
            id if menu::chose(app, id) => {}
            id => {
                if let Some(action) = Action::from_id(id) {
                    perform(app, action);
                }
            }
        })
        .build(app)?;
    recent::watch(app.handle(), recents);
    Ok(())
}
