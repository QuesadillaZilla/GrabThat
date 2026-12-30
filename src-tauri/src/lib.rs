mod actions;
mod alive;
mod clipboard;
mod capture;
mod commands;
mod dragout;
mod editor;
mod library;
mod login;
mod memory;
mod redact;
mod rename;
mod settings;
mod shortcuts;
mod stamps;
mod stitch;
mod panel;
mod recent;
mod tray;
mod transfer;
mod update;
mod util;
mod webp;
mod website;
mod windows;
#[cfg(target_os = "macos")]
mod macos;
#[cfg(target_os = "macos")]
mod menu;
mod ocr;
mod pasted;
#[cfg(target_os = "macos")]
mod print;
#[cfg(target_os = "macos")]
mod rust_card;
#[cfg(target_os = "macos")]
mod sck;
#[cfg(target_os = "macos")]
mod scroll;

use capture::CaptureState;
use library::Library;
use shortcuts::Action;
use tauri::{AppHandle, Manager};
use tauri_plugin_global_shortcut::ShortcutState;
use windows::{update_dock, ABOUT_LABEL, SETTINGS_LABEL, UPDATE_LABEL};

#[global_allocator]
static MEMORY: memory::Returning = memory::Returning;

pub use ocr::helper::{ARG as READ_TEXT, serve as read_text};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_log::Builder::new().level(log::LevelFilter::Info).build())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(move |app, shortcut, event| {
                    if event.state() != ShortcutState::Pressed {
                        return;
                    }
                    if let Some(action) = shortcuts::pressed(app, shortcut) {
                        actions::pressed(app, action);
                        return;
                    }
                    // The arrow keys, registered only while the pointer is over the card's pile.
                    if capture::card_key(app, shortcut) {
                        return;
                    }
                    // Esc, registered only while a scrolling capture or a countdown runs, or while
                    // the capture screen can't hear it.
                    #[cfg(target_os = "macos")]
                    if shortcut == &scroll::cancel_key() && scroll::control(app, "cancel") {
                        return;
                    }
                    capture::esc_pressed(app, shortcut);
                })
                .build(),
        )
        .manage(CaptureState::default())
        .manage(editor::EditorState::default())
        .manage(shortcuts::ShortcutState::default())
        .manage(update::UpdateState::default())
        .manage(panel::PanelState::default())
        .invoke_handler(tauri::generate_handler![
            commands::capture::get_frozen,
            commands::capture::overlay_ready,
            commands::capture::overlay_pointer,
            commands::capture::finish_region,
            commands::capture::finish_window,
            commands::capture::finish_screen,
            commands::capture::overlay_windows,
            commands::capture::window_corners,
            commands::capture::cancel_region,
            commands::capture::capture_in_app,
            commands::capture::cancel_timed,
            commands::capture::countdown_drawn,
            commands::capture::window_listening,
            commands::capture::overlay_prepare,
            commands::capture::scroll_control,
            commands::panel::panel_set,
            commands::panel::panel_capture,
            commands::panel::panel_close,
            commands::panel::quit_app,
            commands::library::open_library,
            commands::library::library_list,
            commands::library::app_icon,
            commands::library::library_facets,
            commands::library::library_info,
            commands::library::library_copy_info,
            commands::library::library_open_page,
            commands::library::library_favourite,
            commands::library::library_rename,
            commands::library::library_trash,
            commands::library::library_untrash,
            commands::library::library_reveal,
            commands::library::reveal_capture,
            commands::editor::editor_autosave,
            commands::editor::editor_thumb,
            commands::library::library_copy,
            commands::library::library_pin,
            commands::library::library_image,
            commands::library::library_scale,
            commands::library::library_doc,
            commands::library::library_tags,
            commands::editor::editor_unsaved,
            commands::editor::quit_ready,
            commands::editor::confirm_save_project,
            commands::editor::confirm_lose_edits,
            commands::library::library_edit,
            commands::library::library_copy_path,
            commands::library::library_set_tags,
            commands::library::library_rename_tag,
            commands::library::library_import,
            commands::library::library_import_pick,
            commands::transfer::transfer_size,
            commands::transfer::transfer_export,
            commands::transfer::transfer_look,
            commands::transfer::transfer_import,
            commands::transfer::transfer_stop,
            commands::transfer::transfer_reveal,
            commands::library::library_paste,
            commands::library::picture_new,
            commands::library::picture_new_pasted,
            commands::editor::picture_paste,
            commands::editor::picture_image,
            commands::editor::picture_keep,
            commands::editor::clipboard_count,
            commands::editor::editor_redact_scan,
            commands::editor::editor_words,
            commands::editor::copy_picture_text,
            commands::editor::open_picture_link,
            commands::library::copy_capture_path,
            commands::settings::settings_get,
            commands::settings::open_settings,
            commands::settings::open_settings_page,
            commands::settings::settings_after_capture,
            commands::settings::login_get,
            commands::settings::login_set,
            commands::library::reveal_library_folder,
            commands::library::open_app_folder,
            #[cfg(target_os = "macos")]
            commands::editor::font_families,
            #[cfg(target_os = "macos")]
            commands::editor::menu_state,
            #[cfg(target_os = "macos")]
            commands::editor::edit_native,
            commands::settings::shortcuts_get,
            commands::settings::shortcuts_recording,
            commands::settings::shortcuts_set,
            commands::settings::shortcuts_reset,
            commands::settings::settings_set,
            commands::settings::settings_folder,
            commands::settings::settings_pick_folder,
            commands::settings::settings_name_preview,
            commands::settings::settings_welcomed,
            commands::settings::settings_window_shadow,
            commands::settings::settings_pointer,
            commands::settings::settings_adjust,
            commands::settings::settings_last_used,
            commands::settings::websites_status,
            commands::settings::websites_set,
            commands::settings::websites_allow,
            commands::settings::open_accessibility_settings,
            commands::settings::quick_styles_get,
            commands::settings::quick_styles_set,
            commands::settings::colors_get,
            commands::settings::colors_set,
            commands::settings::open_github,
            commands::settings::update_status,
            commands::settings::update_check,
            commands::settings::update_set,
            commands::settings::update_skip,
            commands::settings::update_window,
            commands::settings::open_download,
            commands::settings::open_release_notes,
            commands::settings::report_bug,
            commands::settings::stamps_get,
            commands::settings::stamps_add,
            commands::settings::stamps_set,
            commands::capture::last_thumbnail,
            commands::capture::card_picture,
            commands::capture::card_grabbed,
            commands::capture::card_copy_all,
            commands::capture::card_keys,
            commands::capture::card_dismiss,
            commands::capture::card_taken,
            commands::capture::page_pong,
            commands::capture::card_try_again,
            commands::capture::panels_solid,
            commands::capture::motion_off,
            commands::library::library_start,
            commands::panel::panel_seen,
            commands::capture::card_action,
            commands::capture::card_drag,
            commands::editor::capture_drag,
            commands::capture::drag_begin,
            commands::capture::share_files,
            commands::capture::print_files,
            commands::capture::pin_image,
            commands::capture::close_pin,
            commands::editor::editor_info,
            commands::editor::editor_image,
            commands::editor::editor_export,
            commands::editor::editor_recent,
            commands::editor::editor_recent_thumb,
            commands::editor::editor_select,
            commands::editor::editor_save_project,
            commands::editor::stack_export,
            commands::editor::editor_open,
            commands::settings::permission_status,
            commands::settings::request_permission,
            commands::settings::open_privacy_settings,
            commands::settings::relaunch,
        ])
        .setup(move |app| {
            // Before anything opens the app's folders: move Snapmark's data to GrabThat's.
            rename::migrate(app.handle());

            // Menu bar app: no Dock icon.
            #[cfg(target_os = "macos")]
            app.set_activation_policy(tauri::ActivationPolicy::Accessory);

            // The capture windows (overlay, card, menu panel), made hidden now.
            windows::create_hidden(app)?;

            // Fetch ScreenCaptureKit's display list now, so the first capture doesn't wait on it.
            #[cfg(target_os = "macos")]
            if macos::has_screen_capture_access() {
                std::thread::spawn(sck::prefetch);
            }

            #[cfg(target_os = "macos")]
            app.manage(menu::MenuState::default());
            app.manage(settings::SettingsState::load(app.handle()));
            // The library: open the database, then catch up with the captures folder in the
            // background (imports, thumbnails, text recognition).
            match Library::open(app.handle()) {
                Ok(lib) => {
                    if let Ok(at) = commands::transfer::places(app.handle()) {
                        transfer::recover(&lib, &at);
                    }
                    app.manage(lib);
                    let handle = app.handle().clone();
                    std::thread::spawn(move || {
                        if let Err(e) = library::sync_folder(&handle) {
                            log::error!("library: folder sync failed: {e}");
                        }
                        dragout::clean_up();
                        if let Err(e) = pasted::clean_up(&handle) {
                            log::warn!("pasted images were not tidied: {e}");
                        }
                    });
                }
                Err(e) => log::error!("library: could not open the database: {e}"),
            }

            // ⌘Q, the Dock's Quit and logging out ask here first.
            #[cfg(target_os = "macos")]
            macos::ask_before_quitting(app.handle());

            tray::build(app)?;
            update::watch(app.handle());
            #[cfg(debug_assertions)]
            capture::fake_captures(app.handle());

            shortcuts::apply(app.handle());
            login::refresh(app.handle());

            // Opened by the user: show the library, or the welcome (in settings) if captures can't
            // work yet or none has been taken.
            // Opened at login: stay in the menu bar.
            if !std::env::args().any(|a| a == login::QUIET) {
                let opened = if commands::settings::permission_status() && welcomed(app.handle()) {
                    windows::show_library(app.handle())
                } else {
                    windows::show_settings(app.handle())
                };
                if let Err(e) = opened {
                    log::error!("could not open the first window: {e}");
                }
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            match event {
                tauri::WindowEvent::Destroyed if window.label() == SETTINGS_LABEL => {
                    // In case it closed while a shortcut was being typed.
                    shortcuts::apply(window.app_handle());
                    update_dock(window.app_handle(), Some(SETTINGS_LABEL));
                }
                tauri::WindowEvent::Destroyed if [ABOUT_LABEL, UPDATE_LABEL].contains(&window.label()) => {
                    update_dock(window.app_handle(), Some(window.label()));
                }
                tauri::WindowEvent::Destroyed if window.label() == editor::EDITOR_LABEL => {
                    capture::rest_later(window.app_handle());
                    editor::set_unsaved(window.app_handle(), false);
                    #[cfg(target_os = "macos")]
                    menu::closed(window.app_handle());
                    update_dock(window.app_handle(), Some(editor::EDITOR_LABEL));
                }
                tauri::WindowEvent::Destroyed => windows::gone(window.label()),
                tauri::WindowEvent::Focused(false) if window.label() == panel::LABEL => panel::lost_keyboard(window.app_handle()),
                #[cfg(target_os = "macos")]
                tauri::WindowEvent::Focused(on) if window.label() == editor::EDITOR_LABEL => menu::set_front(window.app_handle(), *on),
                _ => {}
            }
        })
        .build(tauri::generate_context!())
        .expect("error while running GrabThat")
        .run(|app, event| match event {
            // A capture taken just before quitting may still be on its way to the disk.
            tauri::RunEvent::Exit => {
                if !capture::wait_for_saves(std::time::Duration::from_secs(20)) {
                    log::error!("quit before every capture was saved");
                }
            }
            // Opening the app again (Finder, Dock) while it's only in the menu bar.
            #[cfg(target_os = "macos")]
            tauri::RunEvent::Reopen { .. } => {
                let open = [SETTINGS_LABEL, editor::EDITOR_LABEL].iter().any(|l| app.get_webview_window(l).is_some());
                if !open {
                    actions::perform(app, Action::Library);
                }
            }
            _ => {}
        });
}

/// Whether the welcome is behind them. Anyone with captures already is past it.
fn welcomed(app: &AppHandle) -> bool {
    let settings = app.state::<settings::SettingsState>();
    if settings.get().welcomed {
        return true;
    }
    // A library that can't be read isn't a reason to show the welcome.
    let used = library::get(app).and_then(|l| l.facets()).map_or(true, |f| f.total > 0);
    if used && let Err(e) = settings.update(|d| d.welcomed = true) {
        log::warn!("settings not saved: {e}");
    }
    used
}
