//! "Pin": a capture floated on screen in its own small window, exactly where it was taken.

use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};

use super::*;
use crate::util::err;

/// "Pin": floats the last capture on screen exactly where it was taken.
pub fn pin_last(app: &AppHandle) -> Result<(), String> {
    let last = app.state::<CaptureState>().last.lock().unwrap().clone().ok_or("no capture yet")?;
    float(app, last.finished(), last.rect)
}

/// Pins a library capture's finished image: where it was taken if it's the latest one, or in
/// the middle of the screen with the pointer, since the library doesn't keep the place.
pub fn pin_capture(app: &AppHandle, id: u64, img: RgbaImage, scale: f64) -> Result<(), String> {
    let size = (img.width() as f64 / scale, img.height() as f64 / scale);
    let was = app.state::<CaptureState>().last.lock().unwrap().as_ref().filter(|l| l.id == id).map(|l| l.rect);
    // Edits can change its size (a crop), and then the old place no longer fits it.
    let rect = match was.filter(|r| (r.2 - size.0).abs() < 2.0 && (r.3 - size.1).abs() < 2.0) {
        Some(r) => r,
        None => {
            let d = display_under_cursor()?.0;
            middle(size, (d.x, d.y, d.w, d.h))
        }
    };
    float(app, Arc::new(img), rect)
}

/// A place in the middle of a screen for something this size, made smaller if it wouldn't fit.
fn middle((w, h): (f64, f64), (x, y, sw, sh): (f64, f64, f64, f64)) -> (f64, f64, f64, f64) {
    let s = (sw * 0.8 / w).min(sh * 0.8 / h).min(1.0);
    let (w, h) = (w * s, h * s);
    (x + (sw - w) / 2.0, y + (sh - h) / 2.0, w, h)
}

fn float(app: &AppHandle, img: Arc<RgbaImage>, rect: (f64, f64, f64, f64)) -> Result<(), String> {
    let state = app.state::<CaptureState>();
    let label = {
        let mut n = state.pin_seq.lock().unwrap();
        *n += 1;
        format!("pin-{n}")
    };
    state.pins.lock().unwrap().insert(label.clone(), img);

    let (x, y, w, h) = rect;
    let win = WebviewWindowBuilder::new(app, &label, WebviewUrl::App("index.html".into()))
        .title("Pinned capture")
        .decorations(false)
        .resizable(false)
        .skip_taskbar(true)
        .always_on_top(true)
        .position(x, y)
        .inner_size(w.max(40.0), h.max(40.0))
        .build()
        .map_err(err)?;
    #[cfg(target_os = "macos")]
    {
        let ns = win.ns_window().map_err(err)? as usize;
        app.run_on_main_thread(move || crate::macos::make_floating_panel(ns as *mut _))
            .map_err(err)?;
    }
    let _ = win;
    Ok(())
}

pub fn pin_png(app: &AppHandle, label: &str) -> Result<Vec<u8>, String> {
    let img = app
        .state::<CaptureState>()
        .pins
        .lock()
        .unwrap()
        .get(label)
        .cloned()
        .ok_or("no such pin")?;
    encode_png_fast(&img)
}

pub fn close_pin(app: &AppHandle, label: &str) {
    app.state::<CaptureState>().pins.lock().unwrap().remove(label);
    if let Some(w) = app.get_webview_window(label) {
        let _ = w.close();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_pin_with_no_place_goes_in_the_middle_and_fits() {
        assert_eq!(middle((400.0, 200.0), (100.0, 0.0, 1000.0, 800.0)), (400.0, 300.0, 400.0, 200.0));
        assert_eq!(middle((2000.0, 1000.0), (0.0, 0.0, 1000.0, 1000.0)), (100.0, 300.0, 800.0, 400.0));
    }
}
