//! The window of the panel under the menu bar icon: what `panel.rs` can't do through Tauri.

use objc2_app_kit::NSEvent;
use tauri::{AppHandle, WebviewWindow};

use super::desktop::window_at;

/// Calls `f` on every click in another app, the menu bar included, until it's called again with
/// None. A panel needs it: opening another app's menu doesn't take the focus from it. Call on
/// the main thread.
pub fn watch_clicks_elsewhere(f: Option<Box<dyn Fn()>>) {
    use std::cell::RefCell;
    thread_local! {
        static WATCH: RefCell<Option<objc2::rc::Retained<objc2::runtime::AnyObject>>> = const { RefCell::new(None) };
    }
    if let Some(old) = WATCH.take() {
        unsafe { NSEvent::removeMonitor(&old) };
    }
    let Some(f) = f else { return };
    let mask = objc2_app_kit::NSEventMask::LeftMouseDown | objc2_app_kit::NSEventMask::RightMouseDown;
    let block = block2::RcBlock::new(move |_: std::ptr::NonNull<NSEvent>| f());
    WATCH.set(NSEvent::addGlobalMonitorForEventsMatchingMask_handler(mask, &block));
}

/// Makes a window invisible and lets clicks through it, while it stays open and keeps the
/// keyboard; or undoes that.
pub fn ghost(app: &AppHandle, window: &WebviewWindow, on: bool) {
    let Ok(ns) = window.ns_window() else { return };
    let ns = ns as usize;
    let _ = app.run_on_main_thread(move || {
        if let Some(window) = window_at(ns as *mut _) {
            window.setAlphaValue(if on { 0.0 } else { 1.0 });
            window.setIgnoresMouseEvents(on);
        }
    });
}

/// Where the pointer is, in points from a window's top left corner. Main thread.
pub fn pointer_in(window: &WebviewWindow) -> Option<(f64, f64)> {
    pointer_from_top_left(window.ns_window().ok()?)
}

pub(super) fn pointer_from_top_left(ns_window: *mut std::ffi::c_void) -> Option<(f64, f64)> {
    let f = window_at(ns_window)?.frame();
    let at = NSEvent::mouseLocation(); // from the bottom left, like the frame
    Some((at.x - f.origin.x, f.origin.y + f.size.height - at.y))
}
