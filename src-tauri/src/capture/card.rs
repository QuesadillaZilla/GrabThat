//! The after-capture card in the screen's corner: placing it, pausing its countdown while
//! the pointer is over it, its preview, and its Save action.

use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;

use tauri::{AppHandle, Emitter, LogicalPosition, Manager};

use super::*;
use crate::util::fit;

const CARD_MARGIN: f64 = 16.0;

/// Tells the user a capture went wrong, on the corner card.
pub fn report_error(app: &AppHandle, e: String) {
    let display = display_under_cursor();
    let done = CaptureDone { width: 0, height: 0, app: String::new(), total_ms: 0, kind: "error", text: None, lines: 0, problem: Some(e) };
    if let Ok((d, _)) = display {
        show_card(app, &d, &done);
    }
}

/// Places the card at the bottom-right of the display's usable area and shows it without
/// taking focus from the app the user is working in.
pub(super) fn show_card(app: &AppHandle, display: &Display, done: &CaptureDone) {
    bring_back(app); // Grab Text, or a capture that failed
    let Some(card) = app.get_webview_window(CARD_LABEL) else { return };
    // Work area (excludes the Dock and menu bar) from Tauri's monitor list, matched by origin.
    let (mut ax, mut ay, mut aw, mut ah) = (display.x, display.y, display.w, display.h);
    if let Ok(monitors) = app.available_monitors() {
        for m in monitors {
            let s = m.scale_factor();
            let (mx, my) = (m.position().x as f64 / s, m.position().y as f64 / s);
            if (mx - display.x).abs() < 2.0 && (my - display.y).abs() < 2.0 {
                let wa = m.work_area();
                (ax, ay) = (wa.position.x as f64 / s, wa.position.y as f64 / s);
                (aw, ah) = (wa.size.width as f64 / s, wa.size.height as f64 / s);
            }
        }
    }
    let x = ax + aw - CARD_W - CARD_MARGIN;
    let y = ay + ah - CARD_H - CARD_MARGIN;
    let _ = card.set_position(LogicalPosition::new(x, y));
    let _ = card.emit("card:show", done.clone());
    let _ = card.show();
    watch_card_hover(app);
}

/// Bumped each time the card is shown, so only the newest watcher keeps going.
static CARD_SHOWN: AtomicU64 = AtomicU64::new(0);

/// Tells the card when the pointer is over it (`card:hover`), so hovering pauses its
/// countdown. The card's own mouseenter/mouseleave only come while GrabThat is the active
/// app, and after a capture another app usually is.
fn watch_card_hover(app: &AppHandle) {
    let shown = CARD_SHOWN.fetch_add(1, Ordering::Relaxed) + 1;
    let app = app.clone();
    std::thread::spawn(move || {
        let mut last: Option<bool> = None;
        while CARD_SHOWN.load(Ordering::Relaxed) == shown {
            let Some(card) = app.get_webview_window(CARD_LABEL) else { return };
            if !card.is_visible().unwrap_or(false) {
                return;
            }
            let over = match (app.cursor_position(), card.outer_position(), card.outer_size()) {
                (Ok(c), Ok(p), Ok(s)) => {
                    c.x >= p.x as f64 && c.x < (p.x + s.width as i32) as f64 && c.y >= p.y as f64 && c.y < (p.y + s.height as i32) as f64
                }
                _ => false,
            };
            if last != Some(over) {
                let _ = card.emit("card:hover", over);
                last = Some(over);
            }
            std::thread::sleep(Duration::from_millis(80));
        }
    });
}

pub fn hide_card(app: &AppHandle) {
    if let Some(card) = app.get_webview_window(CARD_LABEL) {
        let _ = card.hide();
    }
}

/// A small PNG of the last capture for the card's preview.
pub fn last_thumbnail(app: &AppHandle) -> Result<Vec<u8>, String> {
    let img = app
        .state::<CaptureState>()
        .last
        .lock()
        .unwrap()
        .as_ref()
        .map(|l| l.image.clone())
        .ok_or("no capture yet")?;
    // 2× the card's 112×66 preview box, keeping aspect ratio.
    let (tw, th) = fit(img.width(), img.height(), 224, 132);
    let thumb = image::imageops::thumbnail(img.as_ref(), tw, th);
    encode_png_fast(&thumb)
}

/// "Save": asks where, then writes a PNG there.
pub fn save_last_as(app: &AppHandle) -> Result<Option<String>, String> {
    let last = app.state::<CaptureState>().last.lock().unwrap().clone().ok_or("no capture yet")?;
    crate::settings::save_dialog(app, "Save Capture", &last.image, last.scale, &last.app_name, last.taken)
}
