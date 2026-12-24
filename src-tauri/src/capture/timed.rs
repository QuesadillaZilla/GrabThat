//! Timed captures (PRD IC-9): the countdown panel and the frame around the chosen area.

use serde::Serialize;
use tauri::{AppHandle, Emitter, LogicalPosition, LogicalSize, Manager};

use super::*;
use crate::util::err;

/// How far the frame sits outside the area, so its border doesn't cover the edge pixels.
const FRAME_PAD: f64 = 4.0;

/// The longest delay, in seconds. The overlay offers no more than this either.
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
}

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
            if countdown(app, &display, secs, what, Some(rect))? {
                capture_fullscreen(app)
            } else {
                Ok(())
            }
        }
    }
}

/// Timed capture with any delay: the overlay opens with its delay choices showing.
pub fn start_timed_choice(app: &AppHandle) -> Result<(), String> {
    start_region_with(app, Mode::Image, None, Bar::Delay)
}

/// Shows the click-through frame around an area (global points).
pub fn place_frame(app: &AppHandle, display: &Display, (x, y, w, h): (f64, f64, f64, f64)) {
    let Some(f) = app.get_webview_window(FRAME_LABEL) else { return };
    // Kept inside the display, so a full-screen frame stays visible.
    let x0 = (x - FRAME_PAD).max(display.x);
    let y0 = (y - FRAME_PAD).max(display.y);
    let x1 = (x + w + FRAME_PAD).min(display.x + display.w);
    let y1 = (y + h + FRAME_PAD).min(display.y + display.h);
    // Size first: on macOS a resize keeps the bottom-left corner, so resizing after the
    // move would shift the frame by the change in height.
    let _ = f.set_size(LogicalSize::new(x1 - x0, y1 - y0));
    let _ = f.set_position(LogicalPosition::new(x0, y0));
    let _ = f.show();
    if let (Ok(p), Ok(sf)) = (f.outer_position(), f.scale_factor()) {
        let (ax, ay) = (p.x as f64 / sf, p.y as f64 / sf);
        if (ax - x0).abs() > 1.5 || (ay - y0).abs() > 1.5 {
            log::warn!("frame landed at {ax:.0},{ay:.0}, wanted {x0:.0},{y0:.0}");
        }
    }
}

/// Shows the countdown in the middle of a display, one tick a second, with a frame around
/// `area` (global points) if given. Returns false if it was cancelled (by a click on it, or
/// a newer countdown). Blocks: call it off the main thread.
pub(super) fn countdown(
    app: &AppHandle,
    display: &Display,
    secs: u32,
    what: Timed,
    area: Option<(f64, f64, f64, f64)>,
) -> Result<bool, String> {
    let state = app.state::<CaptureState>();
    let ticket = {
        let mut g = state.timer_gen.lock().unwrap();
        *g += 1;
        *g
    };
    let win = app.get_webview_window(COUNTDOWN_LABEL).ok_or("countdown window missing")?;
    let pos = LogicalPosition::new(
        display.x + (display.w - COUNTDOWN_SIZE) / 2.0,
        display.y + (display.h - COUNTDOWN_SIZE) / 2.0,
    );
    win.set_position(pos).map_err(err)?;
    let current = || *state.timer_gen.lock().unwrap() == ticket;
    let frame = app.get_webview_window(FRAME_LABEL);
    if let Some(area) = area {
        place_frame(app, display, area);
    }
    let hide_all = || {
        let _ = win.hide();
        if let Some(f) = &frame {
            let _ = f.hide();
        }
    };

    for left in (1..=secs).rev() {
        if !current() {
            return Ok(false); // cancel_timed or a newer countdown handles the windows
        }
        let _ = win.emit("countdown:tick", Tick { left, total: secs, what });
        if left == secs {
            let _ = win.show();
        }
        std::thread::sleep(std::time::Duration::from_secs(1));
    }
    if !current() {
        return Ok(false);
    }
    hide_all();
    // Let the countdown and frame leave the screen before it is captured.
    std::thread::sleep(std::time::Duration::from_millis(150));
    Ok(current())
}

/// Stops a countdown in progress.
pub fn cancel_timed(app: &AppHandle) {
    *app.state::<CaptureState>().timer_gen.lock().unwrap() += 1;
    for label in [COUNTDOWN_LABEL, FRAME_LABEL] {
        if let Some(w) = app.get_webview_window(label) {
            let _ = w.hide();
        }
    }
    bring_back(app);
}
