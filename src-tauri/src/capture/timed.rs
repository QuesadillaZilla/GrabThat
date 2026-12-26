//! Timed captures (PRD IC-9, IC-26): the countdown and the frame around the chosen area.

use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, WebviewWindow};

use super::*;
use crate::util::err;

/// How far the frame sits outside the area, so its border doesn't cover the edge pixels.
const FRAME_PAD: f64 = 4.0;

/// The longest delay a command may ask for, in seconds. The app offers 3, 5 and 10.
pub(super) const MAX_DELAY: u32 = 60;

/// What a timed capture does when the countdown ends (PRD IC-9).
#[derive(Clone, Copy, Debug, PartialEq, Serialize, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Timed {
    Region,
    Window,
    Screen,
}

#[derive(Clone, Serialize)]
struct Tick {
    left: u32,
    total: u32,
    what: Timed,
    /// When this second began, in ms since 1970, so a page that draws it late joins in.
    at: u64,
}

/// How long the capture screen's controls take to fold into the capture button (`.folding` in
/// CaptureBar.svelte).
const FOLD: Duration = Duration::from_millis(300);

/// Timed capture (PRD IC-9). Region and window: the overlay opens now so the area can be
/// chosen; once it is, a countdown runs and then that area is captured live, so there is
/// time to open a menu or hover a tooltip. Full screen has nothing to choose: it counts
/// down, then captures.
pub fn start_timed(app: &AppHandle, secs: u32, what: Timed) -> Result<(), String> {
    ensure_permission()?;
    let secs = secs.clamp(1, MAX_DELAY);
    match what {
        Timed::Region => start_region_with(app, Mode::Image, Some(secs), Bar::Hidden),
        Timed::Window => start_region_with(app, Mode::Window, Some(secs), Bar::Hidden),
        Timed::Screen => {
            let (display, _) = display_under_cursor()?;
            let rect = (display.x, display.y, display.w, display.h);
            if countdown(app, &display, secs, what, rect)? {
                grab_fullscreen(app)
            } else {
                Ok(())
            }
        }
    }
}

/// What the frame's window draws (Frame.svelte).
#[derive(Clone, Serialize)]
#[serde(rename_all = "lowercase", tag = "kind")]
enum Framed {
    Nothing,
    /// A border along the window's own edges.
    Edge,
    /// The window covers the display: a border around this area, and everything else dimmed as
    /// on the capture screen. `fade`: the dimming comes in slowly.
    Dim { x: f64, y: f64, w: f64, h: f64, fade: bool },
}

/// Shows the click-through frame around an area (global points).
pub fn place_frame(app: &AppHandle, display: &Display, (x, y, w, h): (f64, f64, f64, f64)) {
    // Kept inside the display, so a full-screen frame stays visible.
    let x0 = (x - FRAME_PAD).max(display.x);
    let y0 = (y - FRAME_PAD).max(display.y);
    let x1 = (x + w + FRAME_PAD).min(display.x + display.w);
    let y1 = (y + h + FRAME_PAD).min(display.y + display.h);
    show_frame(app, (x0, y0, x1 - x0, y1 - y0), Framed::Edge);
}

fn show_frame(app: &AppHandle, (x, y, w, h): (f64, f64, f64, f64), what: Framed) {
    let Some(f) = app.get_webview_window(FRAME_LABEL) else { return };
    // Size first: on macOS a resize keeps the bottom-left corner, so resizing after the
    // move would shift the frame by the change in height.
    let _ = f.set_size(LogicalSize::new(w, h));
    let _ = f.set_position(LogicalPosition::new(x, y));
    let _ = f.emit("frame:draw", what);
    let _ = f.show();
    if let (Ok(p), Ok(sf)) = (f.outer_position(), f.scale_factor()) {
        let (ax, ay) = (p.x as f64 / sf, p.y as f64 / sf);
        if (ax - x).abs() > 1.5 || (ay - y).abs() > 1.5 {
            log::warn!("frame landed at {ax:.0},{ay:.0}, wanted {x:.0},{y:.0}");
        }
    }
}

/// Where the countdown goes on a display, as the middle of its button: where the capture button
/// is on a selection (`controlsAt` in selection.ts has the same numbers), or for the whole
/// screen, at the bottom. `area` and `free` (the part without the menu bar and the Dock) are
/// x, y, width and height, in points like the display.
fn button_at(what: Timed, d: &Display, area: (f64, f64, f64, f64), free: (f64, f64, f64, f64)) -> (f64, f64) {
    const GAP: f64 = 60.0; // from the area's edge to the middle of the button
    const REACH: f64 = 92.0; // from there to the far side of its label
    const HALF: f64 = 150.0;
    if what == Timed::Screen {
        return (free.0 + free.2 / 2.0, free.1 + free.3 - REACH);
    }
    let (x, y, w, h) = (area.0 - d.x, area.1 - d.y, area.2, area.3);
    let cx = (x + w / 2.0).min(d.w - HALF).max(HALF);
    let bottom = y + h;
    let cy = if bottom + GAP + REACH <= d.h {
        bottom + GAP
    } else if y - GAP - REACH >= 0.0 {
        y - GAP
    } else {
        bottom.min(d.h) - GAP
    };
    (d.x + cx, d.y + cy)
}

/// Marks a countdown as running until it's dropped, unless a newer one has started.
struct Counting<'a>(&'a AtomicU64, u64);

impl Drop for Counting<'_> {
    fn drop(&mut self) {
        let _ = self.0.compare_exchange(self.1, 0, Ordering::SeqCst, Ordering::SeqCst);
    }
}

/// A countdown is running and hasn't been stopped.
pub(super) fn counting_down(app: &AppHandle) -> bool {
    let state = app.state::<CaptureState>();
    let ticket = *state.timer_gen.lock().unwrap();
    ticket != 0 && state.counting.load(Ordering::SeqCst) == ticket
}

/// Shows the countdown on the capture button's spot, one tick a second, with a frame around
/// `area` (global points). Returns false if it was cancelled (by Esc, a click on
/// it, or a newer countdown). Blocks: call it off the main thread.
pub(super) fn countdown(
    app: &AppHandle,
    display: &Display,
    secs: u32,
    what: Timed,
    area: (f64, f64, f64, f64),
) -> Result<bool, String> {
    let done = count(app, display, secs, what, area);
    super::region::set_esc(app, false);
    done
}

fn count(app: &AppHandle, display: &Display, secs: u32, what: Timed, area: (f64, f64, f64, f64)) -> Result<bool, String> {
    let state = app.state::<CaptureState>();
    let ticket = {
        let mut g = state.timer_gen.lock().unwrap();
        *g += 1;
        *g
    };
    state.counting.store(ticket, Ordering::SeqCst);
    let _counting = Counting(&state.counting, ticket);
    // The countdown never has the keyboard, so the app in front keeps it: Esc is taken for the
    // whole Mac until this ends.
    super::region::set_esc(app, true);
    let _windows = crate::windows::need(app, crate::windows::TIMED)?;
    let win = app.get_webview_window(COUNTDOWN_LABEL).ok_or("countdown window missing")?;
    let (x, y) = button_at(what, display, area, work_area(app, display));
    let pos = LogicalPosition::new(x - COUNTDOWN_SIZE / 2.0, y - COUNTDOWN_SIZE / 2.0);
    win.set_position(pos).map_err(err)?;
    let current = || *state.timer_gen.lock().unwrap() == ticket;
    let fold = state.folding.lock().unwrap().is_some();

    for left in (1..=secs).rev() {
        if !current() {
            return Ok(false); // cancel_timed or a newer countdown handles the windows
        }
        let second = Instant::now();
        let at = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |t| t.as_millis() as u64);
        let tick = Tick { left, total: secs, what, at };
        if left == secs {
            if fold {
                // The overlay's own capture button starts counting while the controls fold into it.
                let _ = app.emit("countdown:fold", tick.clone());
                std::thread::sleep(FOLD);
                if !current() {
                    return Ok(false);
                }
            }
            take_over(app, &win, tick, || {
                if what == Timed::Screen {
                    place_frame(app, display, area);
                } else {
                    let (x, y, w, h) = (area.0 - display.x, area.1 - display.y, area.2, area.3);
                    show_frame(app, (display.x, display.y, display.w, display.h), Framed::Dim { x, y, w, h, fade: !fold });
                }
            });
            // Stopped just before they showed, so what stopped it may have hidden them too soon.
            if !current() && state.counting.load(Ordering::SeqCst) == ticket {
                hide_windows(app);
                return Ok(false);
            }
        } else {
            let _ = win.emit("countdown:tick", tick);
        }
        // The last one leaves its windows empty, so the next countdown can't open on this one.
        let length = Duration::from_millis(if left == 1 { 960 } else { 1000 });
        std::thread::sleep(length.saturating_sub(second.elapsed()));
    }
    if !current() {
        return Ok(false);
    }
    empty(app);
    std::thread::sleep(Duration::from_millis(40));
    if !current() {
        return Ok(false);
    }
    hide_windows(app);
    // Let the countdown and frame leave the screen before it is captured.
    std::thread::sleep(Duration::from_millis(150));
    Ok(current())
}

/// Shows the countdown's window and the frame once both have drawn themselves. If the capture
/// screen is still up, folded, they wait right behind it and then it goes: they look like it, so
/// nothing blinks. Changing both at once does blink, as macOS may show the two a frame apart.
fn take_over(app: &AppHandle, win: &WebviewWindow, tick: Tick, frame: impl FnOnce()) {
    let drawn = &app.state::<CaptureState>().countdown_drawn;
    drawn.store(0, Ordering::Relaxed);
    let on = app.clone();
    let _ = app.run_on_main_thread(move || {
        unseen(&on, true);
        // Now, so the app's windows look active again by the time they show.
        if let Some(pid) = *on.state::<CaptureState>().folding.lock().unwrap() {
            restore_focus(pid);
        }
    });
    frame(); // first, so the countdown is above its dimming
    let _ = win.emit("countdown:tick", tick);
    let _ = win.show();
    let since = Instant::now();
    while drawn.load(Ordering::Relaxed) < 2 && since.elapsed() < Duration::from_millis(400) {
        std::thread::sleep(Duration::from_millis(8));
    }
    log::info!("the countdown and its frame were drawn in {} ms", since.elapsed().as_millis());
    let on = app.clone();
    let _ = app.run_on_main_thread(move || unseen(&on, false));
    if app.state::<CaptureState>().folding.lock().unwrap().is_some() {
        std::thread::sleep(Duration::from_millis(40));
        end_fold(app);
    }
}

/// Hides the capture screen once its controls have folded, and gives focus back. Does nothing
/// if there's no fold, or it already ended.
pub(super) fn end_fold(app: &AppHandle) {
    if app.state::<CaptureState>().folding.lock().unwrap().is_none() {
        return;
    }
    let on = app.clone();
    let _ = app.run_on_main_thread(move || {
        let pid = on.state::<CaptureState>().folding.lock().unwrap().take();
        if let Some(pid) = pid {
            hide_overlay(&on);
            restore_focus(pid);
        }
    });
}

/// The countdown and its frame can draw but not be seen, or are shown. Main thread.
fn unseen(app: &AppHandle, on: bool) {
    #[cfg(target_os = "macos")]
    for label in [FRAME_LABEL, COUNTDOWN_LABEL] {
        if let Some(ns) = app.get_webview_window(label).and_then(|w| w.ns_window().ok()) {
            crate::macos::unseen(ns, on);
        }
    }
    #[cfg(not(target_os = "macos"))]
    let _ = (app, on);
}

/// Clears both windows, which have to be on screen for it, so they don't open on this again.
fn empty(app: &AppHandle) {
    let _ = app.emit("countdown:tick", ());
    let _ = app.emit("frame:draw", Framed::Nothing);
}

fn hide_windows(app: &AppHandle) {
    for label in [COUNTDOWN_LABEL, FRAME_LABEL] {
        if let Some(w) = app.get_webview_window(label) {
            let _ = w.hide();
        }
    }
}

/// Stops a countdown in progress.
pub fn cancel_timed(app: &AppHandle) {
    let ticket = stop(app);
    let on = app.clone();
    std::thread::spawn(move || clear_away(&on, ticket));
    bring_back(app);
}

/// Before another capture: stops a countdown in progress and waits until it's off the screen, so
/// it isn't in the picture, and doesn't take one of its own while that capture is being chosen.
/// Call it off the main thread.
pub(super) fn make_way(app: &AppHandle) {
    if app.state::<CaptureState>().counting.load(Ordering::SeqCst) == 0 {
        return;
    }
    log::info!("another capture started: the countdown stops");
    let ticket = stop(app);
    clear_away(app, ticket);
    std::thread::sleep(Duration::from_millis(150));
}

/// Stops the countdown and empties its windows, which `clear_away` then hides.
fn stop(app: &AppHandle) -> u64 {
    let ticket = {
        let state = app.state::<CaptureState>();
        let mut g = state.timer_gen.lock().unwrap();
        *g += 1;
        *g
    };
    end_fold(app);
    empty(app);
    ticket
}

fn clear_away(app: &AppHandle, ticket: u64) {
    super::region::set_esc(app, false); // at once: the countdown itself may be asleep for a second
    std::thread::sleep(Duration::from_millis(40));
    // Unless a new countdown has them by now.
    if *app.state::<CaptureState>().timer_gen.lock().unwrap() == ticket {
        hide_windows(app);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_countdown_that_ends_leaves_a_newer_one_running() {
        let now = AtomicU64::new(1);
        let old = Counting(&now, 1);
        now.store(2, Ordering::SeqCst);
        let new = Counting(&now, 2);
        drop(old);
        assert_eq!(now.load(Ordering::SeqCst), 2);
        drop(new);
        assert_eq!(now.load(Ordering::SeqCst), 0);
    }

    #[test]
    fn the_countdown_takes_the_capture_buttons_place() {
        // A second display, to the left of the main one.
        let d = Display { id: 1, x: -1000.0, y: 100.0, w: 1000.0, h: 800.0, scale: 2.0 };
        let free = (-1000.0, 125.0, 1000.0, 700.0);
        let at = |x, y, w, h| {
            let (cx, cy) = button_at(Timed::Region, &d, (d.x + x, d.y + y, w, h), free);
            (cx - d.x, cy - d.y)
        };
        assert_eq!(at(300.0, 200.0, 400.0, 200.0), (500.0, 460.0), "below");
        assert_eq!(at(300.0, 400.0, 400.0, 300.0), (500.0, 340.0), "above");
        assert_eq!(at(0.0, 0.0, 1000.0, 800.0), (500.0, 740.0), "inside");
        assert_eq!(at(0.0, 200.0, 40.0, 40.0).0, 150.0, "kept on the display");
        assert_eq!(button_at(Timed::Screen, &d, (0.0, 0.0, 0.0, 0.0), free), (-500.0, 733.0));
    }
}
