//! GrabThat's windows: the ones made hidden at launch so a capture only has to move and show
//! them, the About and Settings windows, and the Dock icon that comes and goes with them.

use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

use crate::capture::{self, CARD_LABEL, OVERLAY_LABEL};
use crate::editor;
use crate::panel;
use crate::util::err;
#[cfg(target_os = "macos")]
use crate::{macos, scroll};

pub const SETTINGS_LABEL: &str = "settings";
pub const ABOUT_LABEL: &str = "about";
pub const UPDATE_LABEL: &str = "update";

/// Opens the editor window on its library view (PRD LB-1).
pub fn show_library(app: &AppHandle) -> Result<(), String> {
    editor::show_view(app, editor::View::Library)
}

/// GrabThat lives in the menu bar, but while its editor/library or settings window is open it
/// shows in the Dock and ⌘-Tab like a normal app. `closing` is a window on its way out.
pub fn update_dock(app: &AppHandle, closing: Option<&str>) {
    #[cfg(target_os = "macos")]
    {
        let open = [SETTINGS_LABEL, ABOUT_LABEL, UPDATE_LABEL, editor::EDITOR_LABEL].iter().any(|label| {
            Some(*label) != closing
                && app.get_webview_window(label).is_some_and(|w| w.is_visible().unwrap_or(false))
        });
        let policy = if open { tauri::ActivationPolicy::Regular } else { tauri::ActivationPolicy::Accessory };
        let handle = app.clone();
        let _ = app.run_on_main_thread(move || {
            let _ = handle.set_activation_policy(policy);
        });
    }
}

/// GrabThat's own About window (About.svelte), in place of the plain macOS panel.
pub fn show_about(app: &AppHandle) -> Result<(), String> {
    let w = match app.get_webview_window(ABOUT_LABEL) {
        Some(w) => w,
        None => {
            let w = WebviewWindowBuilder::new(app, ABOUT_LABEL, WebviewUrl::App("index.html".into()))
                .title("About GrabThat")
                .background_color(tauri::window::Color(30, 30, 32, 255))
                .inner_size(640.0, 400.0) // the splash artwork's shape
                .resizable(false)
                .maximizable(false)
                .minimizable(false)
                .center();
            #[cfg(target_os = "macos")]
            let w = w.title_bar_style(tauri::TitleBarStyle::Overlay).hidden_title(true);
            w.build().map_err(err)?
        }
    };
    let _ = w.show();
    let _ = w.set_focus();
    update_dock(app, None);
    Ok(())
}

/// What's new in the version on offer (Update.svelte).
pub fn show_update(app: &AppHandle) -> Result<(), String> {
    let w = match app.get_webview_window(UPDATE_LABEL) {
        Some(w) => w,
        None => {
            let w = WebviewWindowBuilder::new(app, UPDATE_LABEL, WebviewUrl::App("index.html".into()))
                .title("GrabThat Update")
                .background_color(tauri::window::Color(30, 30, 32, 255))
                .inner_size(460.0, 440.0)
                .min_inner_size(400.0, 320.0)
                .maximizable(false)
                .minimizable(false)
                .center();
            #[cfg(target_os = "macos")]
            let w = w.title_bar_style(tauri::TitleBarStyle::Overlay).hidden_title(true);
            w.build().map_err(err)?
        }
    };
    let _ = w.show();
    let _ = w.set_focus();
    update_dock(app, None);
    Ok(())
}

/// Opens the settings window (PRD SH-5), or brings it forward.
pub fn show_settings(app: &AppHandle) -> Result<(), String> {
    show_settings_on(app, "")
}

/// Opens the settings window on one of its pages (its name in Settings.svelte), or on the one
/// it's showing for "".
pub fn show_settings_on(app: &AppHandle, page: &str) -> Result<(), String> {
    let w = match app.get_webview_window(SETTINGS_LABEL) {
        Some(w) => {
            let _ = w.emit("settings:page", page);
            w
        }
        None => WebviewWindowBuilder::new(app, SETTINGS_LABEL, WebviewUrl::App("index.html".into()))
            .initialization_script(format!("window.__GRABTHAT_PAGE__ = {page:?};"))
            .title("GrabThat Settings")
            .title_bar_style(tauri::TitleBarStyle::Overlay)
            .hidden_title(true)
            .background_color(tauri::window::Color(30, 30, 32, 255))
            .inner_size(780.0, 600.0)
            .min_inner_size(700.0, 480.0)
            .maximizable(false)
            .center()
            .build()
            .map_err(err)?,
    };
    let _ = w.unminimize();
    let _ = w.show();
    let _ = w.set_focus();
    update_dock(app, None);
    Ok(())
}

// ---- Made at launch -------------------------------------------------------------------------

/// Makes the capture windows, all hidden, so a capture only has to move and show them.
pub fn create_hidden(app: &tauri::App) -> tauri::Result<()> {
    // The overlay: opaque, and set up as a full-screen shield rather than a floating panel.
    let overlay = WebviewWindowBuilder::new(app, OVERLAY_LABEL, WebviewUrl::App("index.html".into()))
        .title("GrabThat Capture")
        .decorations(false)
        .resizable(false)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .visible(false)
        .focused(false)
        .build()?;
    #[cfg(target_os = "macos")]
    {
        let ns = overlay.ns_window()? as usize;
        app.run_on_main_thread(move || macos::make_overlay_window(ns as *mut _))?;
    }
    #[cfg(not(target_os = "macos"))]
    let _ = overlay;

    // After-capture card: transparent so it can be a rounded glass panel. The blur of what's
    // behind it is macOS's (popover material, light or dark with the app), since a web page
    // can only blur its own content.
    let card = floating_panel(app, CARD_LABEL, capture::CARD_WINDOW, |b| {
        b.effects(
            tauri::window::EffectsBuilder::new()
                .effect(tauri::window::Effect::Popover)
                .state(tauri::window::EffectState::Active)
                .radius(16.0)
                .build(),
        )
    })?;
    // Only the card itself is glass; its window is bigger, for the pile that stands out of it.
    #[cfg(target_os = "macos")]
    {
        let ns = card.ns_window()? as usize;
        app.run_on_main_thread(move || macos::place_glass(ns as *mut _, capture::CARD_AT))?;
    }
    let _ = card;

    // The panel under the menu bar icon.
    floating_panel(app, panel::LABEL, panel::SIZE, |b| b.accept_first_mouse(true))?;

    // Timed-capture countdown: a small panel, shown while a countdown runs.
    floating_panel(app, capture::COUNTDOWN_LABEL, (capture::COUNTDOWN_SIZE, capture::COUNTDOWN_SIZE), |b| b)?;

    // Frame around the chosen area during a timed capture: click-through.
    let frame = floating_panel(app, capture::FRAME_LABEL, (100.0, 100.0), |b| b)?;
    frame.set_ignore_cursor_events(true)?;

    // Scrolling capture's panel: progress, Auto-scroll, Done and Cancel. Its buttons work on
    // the first click, while another app is active.
    #[cfg(target_os = "macos")]
    floating_panel(app, scroll::SCROLL_LABEL, (scroll::PANEL_W, scroll::PANEL_H), |b| b.accept_first_mouse(true))?;
    Ok(())
}

/// A hidden, transparent, borderless window that floats above other apps without taking
/// focus (a non-activating panel on macOS). `extra` adds what's particular to one of them.
fn floating_panel<'a>(
    app: &'a tauri::App,
    label: &str,
    (w, h): (f64, f64),
    extra: impl FnOnce(WebviewWindowBuilder<'a, tauri::Wry, tauri::App>) -> WebviewWindowBuilder<'a, tauri::Wry, tauri::App>,
) -> tauri::Result<WebviewWindow> {
    let builder = WebviewWindowBuilder::new(app, label, WebviewUrl::App("index.html".into()))
        .title("GrabThat")
        .decorations(false)
        .transparent(true);
    let window = extra(builder)
        .resizable(false)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .visible(false)
        .focused(false)
        .inner_size(w, h)
        .build()?;
    #[cfg(target_os = "macos")]
    {
        let ns = window.ns_window()? as usize;
        app.run_on_main_thread(move || macos::make_floating_panel(ns as *mut _))?;
    }
    Ok(window)
}
