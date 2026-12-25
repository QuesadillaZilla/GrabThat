//! What a shortcut, the tray menu or the menu bar asks for: captures run on their own thread
//! and report failures on the card.

use std::sync::Arc;

use tauri::AppHandle;

use crate::shortcuts::Action;
use crate::{capture, editor, panel, windows};
#[cfg(target_os = "macos")]
use crate::scroll;

/// Starts a timed capture on a background thread (the countdown sleeps between ticks).
pub fn timed(app: &AppHandle, secs: u32, what: capture::Timed) {
    run_capture(app, move |app| capture::start_timed(app, secs, what));
}

/// Runs a capture action off the main thread and reports failures to the user.
fn run_capture(app: &AppHandle, f: impl Fn(&AppHandle) -> Result<(), String> + Send + Sync + 'static) {
    let what = move |app: &AppHandle| {
        panel::step_aside(app);
        f(app)
    };
    capture::attempt(app, Arc::new(what));
}

/// Does what a menu item stands for.
pub fn perform(app: &AppHandle, action: Action) {
    match action {
        Action::Region => run_capture(app, region),
        Action::Window => run_capture(app, capture::start_window_capture),
        Action::Full => run_capture(app, capture::capture_fullscreen),
        Action::Text => run_capture(app, capture::start_text_capture),
        Action::Timed => timed(app, 5, capture::Timed::Region),
        Action::Scroll => scrolling(app),
        Action::Repeat => run_capture(app, capture::repeat_last_region),
        Action::Library => {
            if let Err(e) = windows::show_library(app) {
                log::error!("opening the library failed: {e}");
            }
        }
    }
}

/// Opens a file picked by the user, from a menu.
pub fn open_from_menu(app: &AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || {
        if let Err(e) = editor::open_file(&app, None) {
            log::error!("opening a file failed: {e}");
        }
    });
}

/// Does what a pressed shortcut stands for. The capture one opens the capture screen with its
/// bar; from a menu, the kind has been chosen, so `perform` goes straight to it.
pub fn pressed(app: &AppHandle, action: Action) {
    match action {
        Action::Region => run_capture(app, |app| if finish_scrolling(app) { Ok(()) } else { capture::start_capture_screen(app) }),
        a => perform(app, a),
    }
}

fn region(app: &AppHandle) -> Result<(), String> {
    if finish_scrolling(app) { Ok(()) } else { capture::start_region_capture(app) }
}

/// Finishes the scrolling capture in progress. False if there is none.
fn finish_scrolling(app: &AppHandle) -> bool {
    #[cfg(target_os = "macos")]
    return scroll::control(app, "done");
    #[cfg(not(target_os = "macos"))]
    {
        let _ = app;
        false
    }
}

/// Starts a scrolling capture, or finishes the one in progress.
fn scrolling(app: &AppHandle) {
    #[cfg(target_os = "macos")]
    run_capture(app, scroll::start_or_finish);
    #[cfg(not(target_os = "macos"))]
    let _ = app;
}
