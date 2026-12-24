//! The panel under the menu bar icon (PRD SH-9, MenuPanel.svelte): opening and closing it, and
//! getting it out of the way of a capture. A right click on the icon still gives the plain menu.

use std::sync::Mutex;
use std::time::{Duration, Instant};

use tauri::{AppHandle, Emitter, LogicalPosition, Manager};

use crate::capture;
#[cfg(target_os = "macos")]
use crate::macos;

pub const LABEL: &str = "menu";
/// The window is bigger than the panel drawn in it, which leaves room for the panel's shadow.
/// The page has the same numbers.
const PANEL_W: f64 = 360.0;
const PANEL_H: f64 = 220.0;
const SIDE: f64 = 32.0;
const TOP: f64 = 6.0;
const BOTTOM: f64 = 48.0;
pub const SIZE: (f64, f64) = (PANEL_W + 2.0 * SIDE, TOP + PANEL_H + BOTTOM);
/// The least room between the panel and the screen's sides.
const EDGE: f64 = 8.0;

#[derive(Default)]
pub struct PanelState {
    /// The app that was in front when it opened, if it wasn't GrabThat: it gets the front back.
    before: Mutex<Option<i32>>,
    /// When a click elsewhere last closed it.
    left: Mutex<Option<Instant>>,
}

fn shown(app: &AppHandle) -> Option<tauri::WebviewWindow> {
    app.get_webview_window(LABEL).filter(|w| w.is_visible().unwrap_or(false))
}

/// A click on the icon: opens the panel, or closes it.
pub fn clicked(app: &AppHandle, icon: tauri::Rect) {
    if close(app, true) {
        return;
    }
    // This same click may just have closed it, by landing outside it.
    if app.state::<PanelState>().left.lock().unwrap().is_some_and(|t| t.elapsed() < Duration::from_millis(300)) {
        return;
    }
    if let Err(e) = open(app, icon) {
        log::error!("the menu bar panel did not open: {e}");
    }
}

fn open(app: &AppHandle, icon: tauri::Rect) -> Result<(), String> {
    let w = app.get_webview_window(LABEL).ok_or("its window is missing")?;
    let screen = capture::display_under_cursor()?.0;
    let (at, size) = (icon.position.to_logical::<f64>(screen.scale), icon.size.to_logical::<f64>(screen.scale));
    let (x, y) = place((at.x, at.y, size.width, size.height), (screen.x, screen.w));
    #[cfg(target_os = "macos")]
    {
        let front = macos::frontmost_app().map(|a| a.pid).filter(|p| *p != std::process::id() as i32);
        *app.state::<PanelState>().before.lock().unwrap() = front;
    }
    w.set_position(LogicalPosition::new(x, y)).map_err(crate::util::err)?;
    let _ = w.emit_to(LABEL, "menu:open", at.x + size.width / 2.0 - x - SIDE); // grows from the icon
    w.show().map_err(crate::util::err)?;
    let _ = w.set_focus();
    #[cfg(target_os = "macos")]
    {
        let handle = app.clone();
        macos::watch_clicks_elsewhere(Some(Box::new(move || left(&handle))));
    }
    Ok(())
}

/// The window's top left corner: the panel centered under the icon, kept on its screen.
/// `icon` is x, y, width and height; `screen` is its left edge and width.
fn place(icon: (f64, f64, f64, f64), screen: (f64, f64)) -> (f64, f64) {
    let x = icon.0 + icon.2 / 2.0 - PANEL_W / 2.0;
    let last = screen.0 + screen.1 - PANEL_W - EDGE;
    (x.min(last).max(screen.0 + EDGE) - SIDE, icon.1 + icon.3)
}

/// Closes the panel if it's open, and says whether it was. `back` returns to the app that was
/// in front before it.
pub fn close(app: &AppHandle, back: bool) -> bool {
    let Some(w) = shown(app) else { return false };
    let _ = w.hide();
    let _ = w.emit_to(LABEL, "menu:closed", ());
    let before = app.state::<PanelState>().before.lock().unwrap().take();
    #[cfg(target_os = "macos")]
    {
        let _ = app.run_on_main_thread(|| macos::watch_clicks_elsewhere(None));
        if let Some(pid) = before.filter(|_| back) {
            macos::activate_app(pid);
        }
    }
    #[cfg(not(target_os = "macos"))]
    let _ = (before, back);
    true
}

/// The user clicked somewhere else, or another window took over.
pub fn left(app: &AppHandle) {
    if close(app, false) {
        *app.state::<PanelState>().left.lock().unwrap() = Some(Instant::now());
    }
}

/// Before a capture: closes the panel, and waits until it's off the screen and the app that was
/// in front is there again, so the capture shows neither the panel nor the wrong app's name.
/// Call it off the main thread.
pub fn step_aside(app: &AppHandle) {
    let before = *app.state::<PanelState>().before.lock().unwrap();
    if !close(app, true) {
        return;
    }
    #[cfg(target_os = "macos")]
    if let Some(pid) = before {
        for _ in 0..25 {
            if macos::frontmost_app().is_some_and(|a| a.pid == pid) {
                break;
            }
            std::thread::sleep(Duration::from_millis(20));
        }
    }
    let _ = before;
    std::thread::sleep(Duration::from_millis(150));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_panel_sits_under_the_icon_and_stays_on_its_screen() {
        // Centered under an icon in the middle.
        assert_eq!(place((700.0, 0.0, 30.0, 24.0), (0.0, 1440.0)), (535.0 - SIDE, 24.0));
        // An icon near the right edge.
        assert_eq!(place((1400.0, 0.0, 30.0, 24.0), (0.0, 1440.0)).0, 1440.0 - PANEL_W - EDGE - SIDE);
        // The left edge of a second screen, to the left of the main one.
        assert_eq!(place((-1900.0, 0.0, 30.0, 24.0), (-1920.0, 1920.0)).0, -1920.0 + EDGE - SIDE);
    }
}
