//! How the card's window comes and goes, the same for the drawn card and the page's.

use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use objc2_app_kit::{NSAnimatablePropertyContainer, NSAnimationContext, NSAutoresizingMaskOptions, NSVisualEffectView, NSWindow, NSWorkspace};
use objc2_foundation::{NSPoint, NSRect, NSSize};
use tauri::{AppHandle, LogicalPosition, WebviewWindow};

use super::super::capture::{leave_out, prefetch};
use super::super::desktop::window_at;

/// Puts the page's card on screen. `there`: it's up already, so it doesn't slide in.
pub fn page_in(app: &AppHandle, card: &WebviewWindow, at: (f64, f64), there: bool) {
    let on = card.clone();
    let _ = app.run_on_main_thread(move || {
        if on.set_position(LogicalPosition::new(at.0, at.1)).is_ok()
            && let Ok(ns) = on.ns_window()
        {
            slide_in(ns, !there);
            leave_out(window_number(ns));
        }
        let _ = on.show();
    });
    // So the next capture's list of windows has the card in it, to leave out.
    std::thread::spawn(|| {
        std::thread::sleep(Duration::from_millis(400));
        prefetch();
    });
}

/// The page's card leaves, and is hidden once it has, if `done` still says so by then: a new
/// capture may have brought it back.
pub fn page_out(app: &AppHandle, card: WebviewWindow, done: impl Fn(&AppHandle) -> bool + Send + 'static) {
    let app = app.clone();
    let on = card.clone();
    let _ = app.run_on_main_thread(move || {
        // Asked for here: the window may just have been replaced.
        if let Ok(ns) = on.ns_window() {
            slide_out(ns);
        }
    });
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(270));
        let on = app.clone();
        let _ = app.run_on_main_thread(move || {
            if done(&on) {
                let _ = card.hide();
                leave_out(0); // not before: it's still there as it fades
            }
        });
    });
}

/// A click on the window leaves the app in front where it is, as on a panel of the system's own.
pub fn stay_back(app: &AppHandle, window: &WebviewWindow) -> tauri::Result<()> {
    let ns = window.ns_window()? as usize;
    app.run_on_main_thread(move || {
        let Some(window) = window_at(ns as *mut _) else { return };
        // Only a panel can ask for this openly, and Tauri's windows aren't panels.
        let ask = objc2::sel!(_setPreventsActivation:);
        if window.class().responds_to(ask) {
            // SAFETY: it's there, and takes a yes or no.
            let _: () = unsafe { objc2::msg_send![window, _setPreventsActivation: true] };
        } else {
            log::warn!("a click on the card will bring GrabThat to the front");
        }
    })
}

/// Keeps a window's glass to one part of it: x, y, width and height from the top left.
pub fn glass(app: &AppHandle, window: &WebviewWindow, part: (f64, f64, f64, f64)) -> tauri::Result<()> {
    let ns = window.ns_window()? as usize;
    app.run_on_main_thread(move || place_glass(ns as *mut _, part))
}

/// Keeps a window's glass (Tauri's blur effect, which fills the window) to one part of it:
/// x, y, width and height from the top left. Main thread.
fn place_glass(ns_window: *mut std::ffi::c_void, (x, y, w, h): (f64, f64, f64, f64)) {
    let Some(window) = window_at(ns_window) else { return };
    let Some(all) = window.contentView() else { return };
    let y = if all.isFlipped() { y } else { all.bounds().size.height - y - h };
    for view in all.subviews().iter() {
        if view.downcast_ref::<NSVisualEffectView>().is_some() {
            view.setAutoresizingMask(NSAutoresizingMaskOptions::empty());
            view.setFrame(NSRect::new(NSPoint::new(x, y), NSSize::new(w, h)));
        }
    }
}

pub fn window_number(ns_window: *mut std::ffi::c_void) -> u32 {
    window_at(ns_window).map_or(0, |w| w.windowNumber().max(0) as u32)
}

/// Moves and fades a window over some seconds, from wherever it is.
fn glide(window: &NSWindow, to: NSRect, alpha: f64, secs: f64) {
    let on = window.animator();
    NSAnimationContext::runAnimationGroup(&block2::RcBlock::new(move |c: std::ptr::NonNull<NSAnimationContext>| {
        // SAFETY: AppKit passes the context that's in effect while this runs.
        unsafe { c.as_ref() }.setDuration(secs);
        on.setAlphaValue(alpha);
        on.setFrame_display(to, true);
    }));
}

/// Animations are off in GrabThat's own settings. The pages keep the choice, and say so as they load.
static MOTION_OFF: AtomicBool = AtomicBool::new(false);

pub fn motion_off(off: bool) {
    MOTION_OFF.store(off, Ordering::Relaxed);
}

/// Nothing should move: the Mac's Reduce Motion, or GrabThat's own switch.
pub fn still() -> bool {
    MOTION_OFF.load(Ordering::Relaxed) || NSWorkspace::sharedWorkspace().accessibilityDisplayShouldReduceMotion()
}

/// The corner card comes up into the place it's been given; with `rising` false it's just
/// there. The window itself moves, so its glass does too. Main thread.
pub fn slide_in(ns_window: *mut std::ffi::c_void, rising: bool) {
    let Some(window) = window_at(ns_window) else { return };
    let to = window.frame();
    // Ends one still leaving, which would otherwise go on moving it.
    glide(window, to, 1.0, 0.0);
    if rising && !still() {
        let mut from = to;
        from.origin.y -= 18.0; // up is more here
        window.setFrame_display(from, false);
        window.setAlphaValue(0.0);
        glide(window, to, 1.0, 0.32);
    } else {
        window.setAlphaValue(1.0);
    }
}

/// The corner card leaves to the right. Main thread.
pub fn slide_out(ns_window: *mut std::ffi::c_void) {
    let Some(window) = window_at(ns_window) else { return };
    let mut to = window.frame();
    if !still() {
        to.origin.x += 24.0;
    }
    glide(window, to, 0.0, if still() { 0.0 } else { 0.25 });
}
