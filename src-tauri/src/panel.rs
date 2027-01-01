//! The panel under the menu bar icon (PRD SH-9, MenuPanel.svelte): opening and closing it, and
//! getting it out of the way of a capture. A right click on the icon still gives the plain menu.

use std::sync::Mutex;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, Instant};

use tauri::{AppHandle, Emitter, Manager};

use crate::capture;
use crate::platform::{desktop, panel as window};
use crate::side;

pub const LABEL: &str = "menu";
/// The window is bigger than the panel drawn in it, which leaves room for the panel's shadow.
/// The page has the same numbers.
const PANEL_W: f64 = 384.0;
const PANEL_H: f64 = 202.0;
const SIDE: f64 = 48.0;
const TOP: f64 = 12.0;
const BOTTOM: f64 = 66.0;
pub const SIZE: (f64, f64) = (PANEL_W + 2.0 * SIDE, TOP + PANEL_H + BOTTOM);
/// Where macOS puts a popover's body under a menu bar icon: 13 below the icon's button, which is 22
/// tall in the middle of the menu bar. The arrow's tip then reaches a little into a tall menu bar.
const BUTTON: f64 = 22.0;
const BELOW: f64 = 13.0;
/// The least room between the panel and the screen's sides.
const EDGE: f64 = 8.0;

/// While it's open GrabThat is the active app, for the keyboard. If its window just went, macOS
/// would bring GrabThat's next one, the Library, to the front. So closing makes it invisible at
/// once, gives the front back, and only then hides the window (`send_back`).
#[derive(Default)]
pub struct PanelState {
    /// When it opened, or None while it's closed (its window may still be there, invisible).
    open: Mutex<Option<Instant>>,
    /// Goes up with every opening and closing, so what one left to do later stops at the next.
    turn: AtomicU64,
    /// The app that was in front when it opened, if it wasn't GrabThat: it gets the front back.
    before: Mutex<Option<i32>>,
    /// The app the front is on its way back to.
    returning: Mutex<Option<i32>>,
    /// When a click elsewhere last closed it.
    left: Mutex<Option<Instant>>,
}

fn shown(app: &AppHandle) -> Option<tauri::WebviewWindow> {
    let open = app.state::<PanelState>().open.lock().unwrap().is_some();
    app.get_webview_window(LABEL).filter(|_| open)
}

fn turn(app: &AppHandle) -> u64 {
    app.state::<PanelState>().turn.load(Ordering::SeqCst)
}

/// Makes the panel's window invisible, or visible.
fn ghost(app: &AppHandle, on: bool) {
    if let Some(w) = app.get_webview_window(LABEL) {
        window::ghost(app, &w, on);
    }
}

/// A click on the icon: opens the panel, or closes it.
pub fn clicked(app: &AppHandle, icon: tauri::Rect) {
    if close(app, true) {
        return;
    }
    if just_left(app) {
        return;
    }
    if let Err(e) = open(app, icon) {
        log::error!("the menu bar panel did not open: {e}");
    }
}

/// A click may just have closed it, by landing outside it: the same one mustn't open it again.
pub fn just_left(app: &AppHandle) -> bool {
    app.state::<PanelState>().left.lock().unwrap().is_some_and(|t| t.elapsed() < Duration::from_millis(300))
}

fn open(app: &AppHandle, icon: tauri::Rect) -> Result<(), String> {
    let screen = capture::display_under_cursor()?.0;
    let at = desktop::from_pixels(&screen, icon.position.to_physical::<f64>(screen.scale).into());
    let size = icon.size.to_logical::<f64>(screen.scale);
    let (x, y) = place((at.0, at.1, size.width, size.height), (screen.x, screen.w));
    bring_up(app, (x, y), None, at.0 + size.width / 2.0 - x - SIDE, true) // the arrow points at the icon
}

/// Shows its window at a place, and tells the page `how` to draw itself. Without `keyboard`, the app
/// in front stays there.
pub fn bring_up(app: &AppHandle, at: (f64, f64), size: Option<(f64, f64)>, how: impl serde::Serialize + Clone, keyboard: bool) -> Result<(), String> {
    let w = app.get_webview_window(LABEL).ok_or("its window is missing")?;
    {
        let front = desktop::frontmost_app().map(|a| a.pid).filter(|p| *p != std::process::id() as i32);
        let state = app.state::<PanelState>();
        // Opened again before the last closing gave the front back: still to that app.
        let returning = state.returning.lock().unwrap().take();
        *state.before.lock().unwrap() = front.or(returning);
    }
    {
        let state = app.state::<PanelState>();
        state.turn.fetch_add(1, Ordering::SeqCst);
        *state.open.lock().unwrap() = Some(Instant::now());
    }
    ghost(app, false);
    desktop::place(&w, at, size).map_err(crate::util::err)?;
    let _ = w.emit_to(LABEL, "menu:open", how);
    if keyboard {
        w.show().map_err(crate::util::err)?;
        let _ = w.set_focus();
    } else {
        desktop::show_behind(&w).map_err(crate::util::err)?;
    }
    let handle = app.clone();
    window::watch_clicks_elsewhere(Some(Box::new(move || {
        // macOS now and then reports a press on the panel's own buttons here too (SH-11), so
        // what counts is where it was.
        if shown(&handle).is_some_and(|w| window::pointer_in(&w).is_some_and(on_panel)) {
            log::info!("a click on the menu bar panel was reported as elsewhere: ignored");
            return;
        }
        left(&handle, "a click elsewhere");
    })));
    Ok(())
}

/// The window's top left corner: the panel centered under the icon, kept on its screen.
/// `icon` is x, y, width and height; `screen` is its left edge and width.
fn place(icon: (f64, f64, f64, f64), screen: (f64, f64)) -> (f64, f64) {
    let x = icon.0 + icon.2 / 2.0 - PANEL_W / 2.0;
    let last = screen.0 + screen.1 - PANEL_W - EDGE;
    (x.min(last).max(screen.0 + EDGE) - SIDE, icon.1 + ((icon.3 + BUTTON) / 2.0 + BELOW).ceil() - TOP)
}

/// Whether a point in the window is on the panel drawn in it, not on the room for its shadow.
fn on_panel((x, y): (f64, f64)) -> bool {
    (SIDE..SIDE + PANEL_W).contains(&x) && (TOP..TOP + PANEL_H).contains(&y)
}

/// Closes the panel if it's open, and says whether it was. `back` returns to the app that was
/// in front before it; without, a window of GrabThat's is about to come up.
pub fn close(app: &AppHandle, back: bool) -> bool {
    let Some(before) = end(app) else { return false };
    match before.filter(|_| back) {
        Some(pid) => send_back(app, pid),
        None => {
            if let Some(w) = app.get_webview_window(LABEL) {
                let _ = w.hide();
            }
        }
    }
    true
}

/// The panel is closed as far as anyone can see; its window is still to be hidden. Gives the app
/// that was in front before, or None if it wasn't open.
fn end(app: &AppHandle) -> Option<Option<i32>> {
    let w = shown(app)?;
    let state = app.state::<PanelState>();
    state.turn.fetch_add(1, Ordering::SeqCst);
    *state.open.lock().unwrap() = None;
    ghost(app, true);
    let _ = w.emit_to(LABEL, "menu:closed", ());
    let _ = app.run_on_main_thread(|| window::watch_clicks_elsewhere(None));
    let before = state.before.lock().unwrap().take();
    side::closed(app);
    Some(before)
}

/// Gives the front back to an app, then hides the panel's invisible window.
fn send_back(app: &AppHandle, pid: i32) {
    *app.state::<PanelState>().returning.lock().unwrap() = Some(pid);
    let (app, mine) = (app.clone(), turn(app));
    std::thread::spawn(move || {
        for i in 0..40 {
            if turn(&app) != mine {
                return; // opened again
            }
            // More than once: after a quick click GrabThat may only now be becoming active.
            if i % 5 == 0 {
                let on = app.clone();
                let _ = app.run_on_main_thread(move || {
                    if turn(&on) == mine {
                        desktop::activate_app(pid);
                    }
                });
            }
            std::thread::sleep(Duration::from_millis(15));
            if i >= 4 && desktop::frontmost_app().is_none_or(|a| a.pid != std::process::id() as i32) {
                break;
            }
        }
        hide(&app, mine);
    });
}

/// Hides the invisible window, unless the panel was opened again since.
fn hide(app: &AppHandle, mine: u64) {
    let on = app.clone();
    let _ = app.run_on_main_thread(move || {
        if turn(&on) != mine {
            return;
        }
        on.state::<PanelState>().returning.lock().unwrap().take();
        if let Some(w) = on.get_webview_window(LABEL) {
            let _ = w.hide();
        }
    });
}

/// The user clicked somewhere else, or another window took over.
fn left(app: &AppHandle, why: &str) {
    if side::stays(app) {
        return;
    }
    let Some(before) = end(app) else { return };
    log::info!("the menu bar panel closed: {why}");
    let state = app.state::<PanelState>();
    *state.left.lock().unwrap() = Some(Instant::now());
    *state.returning.lock().unwrap() = before;
    let (app, mine) = (app.clone(), turn(app));
    std::thread::spawn(move || {
        // What was clicked gets the front by itself. The menu bar and the desktop's edges don't
        // take it: the panel still has the keyboard then.
        std::thread::sleep(Duration::from_millis(120));
        if turn(&app) != mine {
            return;
        }
        let still = app.get_webview_window(LABEL).is_some_and(|w| w.is_focused().unwrap_or(false));
        match before.filter(|_| still) {
            Some(pid) => send_back(&app, pid),
            None => hide(&app, mine),
        }
    });
}

/// The panel's window lost the keyboard. Right after opening that's only the closing before it,
/// still giving the front back: it takes the keyboard again.
pub fn lost_keyboard(app: &AppHandle) {
    const SETTLE: Duration = Duration::from_millis(300);
    let opened = *app.state::<PanelState>().open.lock().unwrap();
    if opened.is_none_or(|t| t.elapsed() > SETTLE) {
        return left(app, "it lost the keyboard");
    }
    let (app, mine) = (app.clone(), turn(app));
    std::thread::spawn(move || {
        std::thread::sleep(SETTLE);
        let on = app.clone();
        let _ = app.run_on_main_thread(move || {
            if turn(&on) == mine
                && let Some(w) = shown(&on)
                && !w.is_focused().unwrap_or(true)
            {
                let _ = w.set_focus();
            }
        });
    });
}

/// Before a capture: closes the panel, and waits until it's off the screen and the app that was
/// in front is there again, so the capture shows neither the panel nor the wrong app's name.
/// Call it off the main thread.
pub fn step_aside(app: &AppHandle) {
    let before = *app.state::<PanelState>().before.lock().unwrap();
    if !close(app, true) {
        return;
    }
    if let Some(pid) = before {
        for _ in 0..25 {
            if desktop::frontmost_app().is_some_and(|a| a.pid == pid) {
                break;
            }
            std::thread::sleep(Duration::from_millis(20));
        }
    }
    std::thread::sleep(Duration::from_millis(150));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_drawn_panel_counts_as_the_panel() {
        assert!(on_panel((SIDE + 25.0, TOP + 170.0)), "the delay button");
        assert!(on_panel((SIDE, TOP)));
        assert!(!on_panel((SIDE - 1.0, TOP + 100.0)), "its shadow");
        assert!(!on_panel((SIDE + 100.0, TOP + PANEL_H)), "below it");
        assert!(!on_panel((SIDE + 100.0, -5.0)), "the menu bar");
    }

    #[test]
    fn the_panel_sits_under_the_icon_and_stays_on_its_screen() {
        // Centered under an icon in the middle.
        assert_eq!(place((700.0, 0.0, 30.0, 24.0), (0.0, 1440.0)), (715.0 - PANEL_W / 2.0 - SIDE, 36.0 - TOP));
        // A notched Mac's taller menu bar.
        assert_eq!(place((700.0, 0.0, 30.0, 33.0), (0.0, 1440.0)).1, 41.0 - TOP);
        // An icon near the right edge.
        assert_eq!(place((1400.0, 0.0, 30.0, 24.0), (0.0, 1440.0)).0, 1440.0 - PANEL_W - EDGE - SIDE);
        // The left edge of a second screen, to the left of the main one.
        assert_eq!(place((-1900.0, 0.0, 30.0, 24.0), (-1920.0, 1920.0)).0, -1920.0 + EDGE - SIDE);
    }
}
