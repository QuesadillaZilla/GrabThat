//! "Pin": a capture floated on screen in its own small window, exactly where it was taken.

use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};

use super::*;
use crate::util::err;

/// "Pin": floats the last capture on screen exactly where it was taken.
pub fn pin_last(app: &AppHandle) -> Result<(), String> {
    let (img, rect) = {
        let state = app.state::<CaptureState>();
        let guard = state.last.lock().unwrap();
        let last = guard.as_ref().ok_or("no capture yet")?;
        (last.image.clone(), last.rect)
    };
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
