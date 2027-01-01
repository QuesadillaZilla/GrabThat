//! What's on a Mac's screen: its windows and apps, and how GrabThat's own windows sit among them.

use objc2::rc::Retained;
use objc2::runtime::AnyObject;
use objc2::{AnyThread, MainThreadMarker};
use objc2_app_kit::{NSAnimatablePropertyContainer, NSAnimationContext, NSEvent, NSWindow, NSWindowCollectionBehavior};
use objc2_foundation::{NSDictionary, NSPoint, NSRect, NSSize, NSString};
use tauri::{AppHandle, LogicalPosition, LogicalSize, WebviewWindow};

use super::super::{FrontApp, WindowInfo};
use crate::capture::Display;

// ---- GrabThat's own windows ------------------------------------------------------------------

/// Puts a window somewhere, in global points, and makes it this size if one is given.
pub fn place(window: &WebviewWindow, (x, y): (f64, f64), size: Option<(f64, f64)>) -> tauri::Result<()> {
    // Size first, then place: macOS keeps a window's bottom edge where it is when it resizes, so
    // placing first left the full-size capture screen mostly above the display on the first capture
    // after launch.
    if let Some((w, h)) = size {
        window.set_size(LogicalSize::new(w, h))?;
    }
    window.set_position(LogicalPosition::new(x, y))
}

/// For a window that was made in its place: nothing to do, as Tauri's builder gets it right here.
pub fn put_right(_window: &WebviewWindow, _at: (f64, f64), _size: (f64, f64)) -> tauri::Result<()> {
    Ok(())
}

/// What Tauri gives as pixels on a display, in global points.
pub fn from_pixels(d: &Display, (x, y): (f64, f64)) -> (f64, f64) {
    (x / d.scale, y / d.scale)
}

/// Puts the capture screen's window over everything, on every Space.
pub fn cover_screen(app: &AppHandle, window: &WebviewWindow) -> tauri::Result<()> {
    let ns = window.ns_window()? as usize;
    app.run_on_main_thread(move || make_overlay_window(ns as *mut _))
}

/// Keeps the capture screen the size and place it has now. Call it after each time it's placed.
pub fn hold_still(app: &AppHandle, window: &WebviewWindow) -> tauri::Result<()> {
    let ns = window.ns_window()? as usize;
    let _ = app.run_on_main_thread(move || lock_overlay_frame(ns as *mut _));
    Ok(())
}

/// Floats a small window above normal ones and the Dock, on every Space.
pub fn float(app: &AppHandle, window: &WebviewWindow) -> tauri::Result<()> {
    let ns = window.ns_window()? as usize;
    app.run_on_main_thread(move || make_floating_panel(ns as *mut _))
}

/// Shows or hides a floating window without it taking the keyboard. Main thread.
pub fn show_quietly(window: &WebviewWindow, on: bool) {
    if !on {
        let _ = window.hide();
    } else if let Some(window) = window.ns_window().ok().and_then(window_at) {
        window.orderFrontRegardless();
    }
}

/// Shows a window while the app in front stays there.
pub fn show_behind(window: &WebviewWindow) -> tauri::Result<()> {
    show_quietly(window, true);
    Ok(())
}

/// Where the pointer is, in global points.
pub fn cursor() -> Option<(f64, f64)> {
    let event = objc2_core_graphics::CGEvent::new(None)?;
    let at = objc2_core_graphics::CGEvent::location(Some(&event));
    Some((at.x, at.y))
}

/// Whether an app fills a display. Only the side tab asks, which a Mac doesn't have.
pub fn full_screen(_d: &Display) -> bool {
    false
}

/// Lifts the capture overlay above the menu bar and Dock, and lets it appear on every
/// Space, including over full-screen apps. Must run on the main thread.
fn make_overlay_window(ns_window: *mut std::ffi::c_void) {
    if ns_window.is_null() {
        return;
    }
    // SAFETY: Tauri hands us a valid NSWindow pointer that lives as long as the window.
    let window: &NSWindow = unsafe { &*(ns_window as *const NSWindow) };
    // NSScreenSaverWindowLevel (1000): above the menu bar (24) and pop-up menus (101).
    window.setLevel(1000);
    // Gone at once, with no fade, when it hides.
    window.setAnimationBehavior(objc2_app_kit::NSWindowAnimationBehavior::None);
    window.setCollectionBehavior(
        NSWindowCollectionBehavior::CanJoinAllSpaces
            | NSWindowCollectionBehavior::FullScreenAuxiliary
            | NSWindowCollectionBehavior::Stationary
            | NSWindowCollectionBehavior::IgnoresCycle,
    );
    window.setHasShadow(false);
}

thread_local! {
    /// The still (see `put_up_still`), made once.
    static STILL: std::cell::OnceCell<Retained<NSWindow>> = const { std::cell::OnceCell::new() };
}
/// Which still is up, so a late timer doesn't take down a newer one. Main thread.
static STILLS: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);

/// Covers a display with the picture just taken of it, until the capture screen is up with the
/// same picture. That takes a moment, in which a video would play on and then jump back.
/// `area`: the display, in points from the top left. Clicks go through it, as if it weren't there.
pub(super) fn put_up_still(app: &tauri::AppHandle, shot: super::sck::Shot, area: (f64, f64, f64, f64)) {
    let on = app.clone();
    let _ = app.run_on_main_thread(move || {
        let shot = shot; // all of it, not only its picture, which can't change threads
        let Some(mtm) = MainThreadMarker::new() else { return };
        let Some(high) = objc2_app_kit::NSScreen::screens(mtm).firstObject().map(|s| s.frame().size.height) else { return };
        let (x, y, w, h) = area;
        let frame = NSRect::new(NSPoint::new(x, high - y - h), NSSize::new(w, h));
        STILL.with(|still| {
            let window = still.get_or_init(|| {
                // SAFETY: on the main thread, and it's never released by closing.
                let window = unsafe {
                    let window = NSWindow::initWithContentRect_styleMask_backing_defer(
                        mtm.alloc(),
                        frame,
                        objc2_app_kit::NSWindowStyleMask::Borderless,
                        objc2_app_kit::NSBackingStoreType::Buffered,
                        false,
                    );
                    window.setReleasedWhenClosed(false);
                    window
                };
                make_overlay_window(&*window as *const NSWindow as *mut _);
                window.setLevel(999); // right under the capture screen
                window.setIgnoresMouseEvents(true);
                if let Some(view) = window.contentView() {
                    view.setWantsLayer(true);
                }
                window
            });
            window.setFrame_display(frame, false);
            let Some(layer) = window.contentView().and_then(|v| v.layer()) else { return };
            // SAFETY: a CGImage is what a layer shows.
            unsafe { layer.setContents(Some(&*(&*shot.0 as *const _ as *const AnyObject))) };
            window.orderFrontRegardless();
        });
        let mine = STILLS.fetch_add(1, std::sync::atomic::Ordering::Relaxed) + 1;
        // Whatever happens to the capture screen, it doesn't stay.
        take_down_still_after(&on, mine, std::time::Duration::from_secs(3));
    });
}

/// Takes the still down once the capture screen, now up, has had time to appear over it.
pub fn still_done(app: &tauri::AppHandle) {
    take_down_still_after(app, STILLS.load(std::sync::atomic::Ordering::Relaxed), std::time::Duration::from_millis(300));
}

fn take_down_still_after(app: &tauri::AppHandle, which: u32, wait: std::time::Duration) {
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(wait);
        let _ = app.run_on_main_thread(move || {
            if STILLS.load(std::sync::atomic::Ordering::Relaxed) == which {
                drop_still();
            }
        });
    });
}

/// Takes the still down now, and lets go of its picture.
pub fn take_down_still(app: &tauri::AppHandle) {
    let _ = app.run_on_main_thread(drop_still);
}

fn drop_still() {
    STILL.with(|still| {
        let Some(window) = still.get() else { return };
        window.orderOut(None);
        if let Some(layer) = window.contentView().and_then(|v| v.layer()) {
            // SAFETY: nothing is always allowed.
            unsafe { layer.setContents(None) };
        }
    });
}

thread_local! {
    /// The outline that shows what Repeat Last Region took (see `flash`), made once.
    static FLASH: std::cell::OnceCell<Retained<NSWindow>> = const { std::cell::OnceCell::new() };
}
/// Which flash is up, or 0.
static FLASHES: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);

/// Outlines an area for a moment: what was just captured there without the capture screen. `on` is
/// its display; both in points from the top left. Clicks go through it.
pub fn flash(app: &tauri::AppHandle, (x, y, w, h): (f64, f64, f64, f64), on: (f64, f64, f64, f64)) {
    use std::sync::atomic::Ordering::Relaxed;
    static COUNT: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);
    const LINE: f64 = 3.0;
    let mine = COUNT.fetch_add(1, Relaxed) + 1;
    FLASHES.store(mine, Relaxed);
    let app = app.clone();
    let _ = app.clone().run_on_main_thread(move || {
        let Some(mtm) = MainThreadMarker::new() else { return };
        let Some(high) = objc2_app_kit::NSScreen::screens(mtm).firstObject().map(|s| s.frame().size.height) else { return };
        // Around the area, but on its display.
        let (x0, y0) = ((x - LINE).max(on.0), (y - LINE).max(on.1));
        let (x1, y1) = ((x + w + LINE).min(on.0 + on.2), (y + h + LINE).min(on.1 + on.3));
        let frame = NSRect::new(NSPoint::new(x0, high - y1), NSSize::new(x1 - x0, y1 - y0));
        FLASH.with(|flash| {
            let window = flash.get_or_init(|| {
                // SAFETY: on the main thread, and it's never released by closing.
                let window = unsafe {
                    let window = NSWindow::initWithContentRect_styleMask_backing_defer(
                        mtm.alloc(),
                        frame,
                        objc2_app_kit::NSWindowStyleMask::Borderless,
                        objc2_app_kit::NSBackingStoreType::Buffered,
                        false,
                    );
                    window.setReleasedWhenClosed(false);
                    window
                };
                make_overlay_window(&*window as *const NSWindow as *mut _);
                window.setOpaque(false);
                window.setBackgroundColor(Some(&objc2_app_kit::NSColor::clearColor()));
                window.setIgnoresMouseEvents(true);
                if let Some(view) = window.contentView() {
                    view.setWantsLayer(true);
                    if let Some(layer) = view.layer() {
                        // Tangerine, as everything about capturing is.
                        let tangerine = |a| objc2_core_graphics::CGColor::new_srgb(236.0 / 255.0, 94.0 / 255.0, 23.0 / 255.0, a);
                        layer.setBorderWidth(LINE);
                        layer.setBorderColor(Some(&tangerine(1.0)));
                        layer.setBackgroundColor(Some(&tangerine(0.14)));
                        layer.setCornerRadius(4.0);
                    }
                }
                window
            });
            window.setFrame_display(frame, true);
            window.setAlphaValue(1.0);
            window.orderFrontRegardless();
        });
        std::thread::spawn(move || {
            std::thread::sleep(std::time::Duration::from_millis(350));
            let _ = app.run_on_main_thread(move || {
                if FLASHES.load(Relaxed) == mine {
                    FLASH.with(|f| {
                        let Some(window) = f.get() else { return };
                        NSAnimationContext::runAnimationGroup(&block2::RcBlock::new(move |c: std::ptr::NonNull<NSAnimationContext>| {
                            // SAFETY: AppKit passes the context that's in effect while this runs.
                            unsafe { c.as_ref() }.setDuration(0.25);
                            window.animator().setAlphaValue(0.0);
                        }));
                    });
                }
            });
            std::thread::sleep(std::time::Duration::from_millis(300));
            if FLASHES.compare_exchange(mine, 0, Relaxed, Relaxed).is_ok() {
                let _ = app.run_on_main_thread(|| FLASH.with(|f| f.get().map(|w| w.orderOut(None)).unwrap_or_default()));
            }
        });
    });
}

/// Takes the outline away now, if it's up, and waits until it has left the screen. Not from the main thread.
pub fn end_flash(app: &tauri::AppHandle) {
    if FLASHES.swap(0, std::sync::atomic::Ordering::Relaxed) == 0 {
        return;
    }
    let _ = app.run_on_main_thread(|| FLASH.with(|f| f.get().map(|w| w.orderOut(None)).unwrap_or_default()));
    std::thread::sleep(std::time::Duration::from_millis(60));
}

/// Stops the overlay being resized or moved by the user mid-capture (it was possible to drag
/// a corner and shrink the frozen screen). The resize flag alone isn't enough, so its minimum
/// and maximum size are pinned to its current size as well; those only limit the user, not
/// `setFrame`, so call this again each time the overlay is placed on a display. Main thread.
fn lock_overlay_frame(ns_window: *mut std::ffi::c_void) {
    if ns_window.is_null() {
        return;
    }
    // SAFETY: as in `make_overlay_window`.
    let window: &NSWindow = unsafe { &*(ns_window as *const NSWindow) };
    window.setStyleMask(window.styleMask() & !objc2_app_kit::NSWindowStyleMask::Resizable);
    window.setMovable(false);
    let size = window.frame().size;
    window.setMinSize(size);
    window.setMaxSize(size);
}

pub fn frontmost_app() -> Option<FrontApp> {
    let app = objc2_app_kit::NSWorkspace::sharedWorkspace().frontmostApplication()?;
    Some(FrontApp {
        pid: app.processIdentifier(),
        name: app.localizedName().map(|n| n.to_string()).unwrap_or_default(),
    })
}

/// A running app's name, as `frontmost_app` gives it. (The window list's own name for an app
/// can differ: "Code" for Visual Studio Code.)
pub fn app_name(pid: i32) -> Option<String> {
    objc2_app_kit::NSRunningApplication::runningApplicationWithProcessIdentifier(pid)?.localizedName().map(|n| n.to_string())
}

/// Brings an app back to the front, e.g. after the capture overlay closes.
pub fn activate_app(pid: i32) {
    if pid == std::process::id() as i32 {
        return;
    }
    if let Some(app) = objc2_app_kit::NSRunningApplication::runningApplicationWithProcessIdentifier(pid) {
        #[allow(deprecated)]
        app.activateWithOptions(objc2_app_kit::NSApplicationActivationOptions::empty());
    }
}

/// Floats the after-capture card and pinned images above normal windows and the Dock,
/// on every Space.
pub fn make_floating_panel(ns_window: *mut std::ffi::c_void) {
    if ns_window.is_null() {
        return;
    }
    let window: &NSWindow = unsafe { &*(ns_window as *const NSWindow) };
    // NSStatusWindowLevel (25): above the Dock (20), below the capture overlay.
    window.setLevel(25);
    window.setCollectionBehavior(
        NSWindowCollectionBehavior::CanJoinAllSpaces
            | NSWindowCollectionBehavior::FullScreenAuxiliary
            | NSWindowCollectionBehavior::IgnoresCycle,
    );
}

/// Only the side tab uses this, which a Mac doesn't have.
pub fn edge_line(_d: &Display, _at: Option<(f64, f64, f64, f64)>) {}

/// Lets a floating panel draw itself above the capture overlay without being seen (fully
/// transparent, WebKit might not draw it), or shows it, back at its own level. Main thread.
pub fn unseen(window: &tauri::WebviewWindow, on: bool) {
    if let Some(window) = window.ns_window().ok().and_then(window_at) {
        // Never seen above the overlay: see-through before it goes up, and down before it shows.
        if on {
            window.setAlphaValue(0.01);
            window.setLevel(1001);
        } else {
            window.setLevel(25);
            window.setAlphaValue(1.0);
        }
    }
}

pub fn window_at<'a>(ns_window: *mut std::ffi::c_void) -> Option<&'a NSWindow> {
    // SAFETY: Tauri hands us a valid NSWindow pointer that lives as long as the window, and the
    // windows this is used for are only hidden, never closed.
    (!ns_window.is_null()).then(|| unsafe { &*(ns_window as *const NSWindow) })
}

/// Normal app windows on screen, front to back, leaving out invisible ones and tiny ones
/// (status items, tooltips). GrabThat's own library, editor, Settings and About windows are
/// included, so they can be captured too; its capture tools (overlay, card, countdown, frame,
/// pins) float above the normal layer, so the layer check leaves them out.
pub fn list_windows() -> Vec<WindowInfo> {
    windows_in(|layer| layer == 0.0)
}

/// Windows that can hide part of another, front to back: the normal ones, panels floating over
/// them and open menus. Not the menu bar, the Dock and what sits above them.
pub fn covering_windows() -> Vec<WindowInfo> {
    windows_in(|layer| (0.0..20.0).contains(&layer) || layer == 101.0)
}

/// Whether the Dock hides part of a window (points from the top left). A full-screen one has no
/// Dock over it. Main thread.
pub fn under_dock((x, y, w, h): (f64, f64, f64, f64)) -> bool {
    let Some(mtm) = MainThreadMarker::new() else { return true };
    let screens = objc2_app_kit::NSScreen::screens(mtm);
    let Some(high) = screens.firstObject().map(|s| s.frame().size.height) else { return true };
    let (mx, my) = (x + w / 2.0, high - y - h / 2.0);
    let Some((all, free)) = screens.iter().map(|s| (s.frame(), s.visibleFrame())).find(|(f, _)| {
        mx >= f.origin.x && mx < f.origin.x + f.size.width && my >= f.origin.y && my < f.origin.y + f.size.height
    }) else {
        return true;
    };
    let bottom = high - y - h;
    if w >= all.size.width && bottom <= all.origin.y {
        return false;
    }
    bottom < free.origin.y - 1.0 || x < free.origin.x - 1.0 || x + w > free.origin.x + free.size.width + 1.0
}

fn windows_in(layers: impl Fn(f64) -> bool) -> Vec<WindowInfo> {
    use objc2::runtime::AnyObject;
    use objc2_core_graphics::{kCGNullWindowID, CGWindowListCopyWindowInfo, CGWindowListOption};
    use objc2_foundation::{NSArray, NSDictionary, NSNumber, NSString};

    let Some(list) = CGWindowListCopyWindowInfo(
        CGWindowListOption::OptionOnScreenOnly | CGWindowListOption::ExcludeDesktopElements,
        kCGNullWindowID,
    ) else {
        return Vec::new();
    };
    // SAFETY: CFArray and NSArray are toll-free bridged; each entry is a CFDictionary
    // (bridged to NSDictionary) with string keys, and `list` outlives the borrow.
    let list: &NSArray<NSDictionary<NSString, AnyObject>> = unsafe { &*((&*list) as *const _ as *const _) };

    let key = |d: &NSDictionary<NSString, AnyObject>, k: &str| d.objectForKey(&NSString::from_str(k));
    let num = |d: &NSDictionary<NSString, AnyObject>, k: &str| {
        key(d, k).and_then(|o| o.downcast::<NSNumber>().ok()).map(|n| n.as_f64())
    };
    let text = |d: &NSDictionary<NSString, AnyObject>, k: &str| {
        key(d, k).and_then(|o| o.downcast::<NSString>().ok()).map(|s| s.to_string()).unwrap_or_default()
    };
    let mut out = Vec::new();
    for d in list.iter() {
        if !num(&d, "kCGWindowLayer").is_some_and(&layers)
            || num(&d, "kCGWindowAlpha").unwrap_or(1.0) <= 0.01
        {
            continue;
        }
        let Some(bounds) = key(&d, "kCGWindowBounds").and_then(|o| o.downcast::<NSDictionary>().ok()) else {
            continue;
        };
        // SAFETY: kCGWindowBounds is a dictionary of string keys to numbers.
        let bounds: &NSDictionary<NSString, AnyObject> = unsafe { &*((&*bounds) as *const _ as *const _) };
        let (Some(x), Some(y), Some(w), Some(h)) =
            (num(bounds, "X"), num(bounds, "Y"), num(bounds, "Width"), num(bounds, "Height"))
        else {
            continue;
        };
        if w < 40.0 || h < 40.0 {
            continue;
        }
        out.push(WindowInfo {
            id: num(&d, "kCGWindowNumber").unwrap_or(0.0) as u32,
            pid: num(&d, "kCGWindowOwnerPID").unwrap_or(0.0) as i32,
            x,
            y,
            w,
            h,
            app: text(&d, "kCGWindowOwnerName"),
            title: text(&d, "kCGWindowName"),
        });
    }
    out
}

/// The icon of the app with this name, as a 64 px PNG: one that's running (it may go by another
/// name than its file, like "Code"), or else one that's installed.
pub fn app_icon(name: &str) -> Option<Vec<u8>> {
    use objc2_app_kit::{NSBitmapImageFileType, NSBitmapImageRep, NSWorkspace};
    use objc2_foundation::{NSPoint, NSRect, NSSize};

    objc2::rc::autoreleasepool(|_| {
        let ws = NSWorkspace::sharedWorkspace();
        let name = NSString::from_str(name);
        let running = ws
            .runningApplications()
            .iter()
            .find(|a| a.localizedName().is_some_and(|n| n == name))
            .and_then(|a| a.bundleURL()?.path());
        #[allow(deprecated)] // nothing newer finds an app by its name
        let path = running.or_else(|| ws.fullPathForApplication(&name))?;
        let icon = ws.iconForFile(&path);
        let mut size = NSRect::new(NSPoint::new(0.0, 0.0), NSSize::new(64.0, 64.0));
        // SAFETY: the rectangle outlives the call, and there are no hints.
        let picture = unsafe { icon.CGImageForProposedRect_context_hints(&mut size, None, None) }?;
        let bitmap = NSBitmapImageRep::initWithCGImage(NSBitmapImageRep::alloc(), &picture);
        // SAFETY: no properties are given.
        let png = unsafe { bitmap.representationUsingType_properties(NSBitmapImageFileType::PNG, &NSDictionary::new()) }?;
        Some(png.to_vec())
    })
}

/// Whether the left mouse button is down right now, in any app. None if the system doesn't say.
pub fn left_button_down() -> Option<bool> {
    Some(NSEvent::pressedMouseButtons() & 1 == 1)
}

#[cfg(test)]
mod tests {
    #[test]
    fn finds_the_icon_of_an_installed_app() {
        let png = super::app_icon("Safari").expect("Safari has an icon");
        let icon = image::load_from_memory(&png).unwrap();
        assert!(icon.width() == icon.height() && (32..=256).contains(&icon.width()), "{} px", icon.width());
        assert!(super::app_icon("No Such App 4417").is_none());
    }
}
