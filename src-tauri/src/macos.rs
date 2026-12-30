//! macOS-specific glue: overlay window level, cursor location, Screen Recording permission.

use objc2::runtime::{AnyClass, AnyObject, Imp, ProtocolObject, Sel};
use objc2::rc::Retained;
use objc2::{AnyThread, MainThreadMarker, msg_send, sel};
use objc2_app_kit::{
    NSAnimatablePropertyContainer, NSAnimationContext, NSApplication, NSAutoresizingMaskOptions, NSEvent, NSPasteboard, NSPasteboardItem, NSVisualEffectView,
    NSWindow, NSWindowCollectionBehavior, NSWorkspace,
};
use objc2_foundation::{NSArray, NSData, NSDictionary, NSNumber, NSPoint, NSRect, NSSize, NSString, NSURL};

#[link(name = "CoreGraphics", kind = "framework")]
unsafe extern "C" {
    fn CGPreflightScreenCaptureAccess() -> bool;
    fn CGRequestScreenCaptureAccess() -> bool;
}

/// True if this process already has the Screen Recording permission.
pub fn has_screen_capture_access() -> bool {
    unsafe { CGPreflightScreenCaptureAccess() }
}

/// Asks the OS for Screen Recording permission. The first call shows the system prompt;
/// later calls return the current state. macOS needs an app restart after granting.
pub fn request_screen_capture_access() -> bool {
    unsafe { CGRequestScreenCaptureAccess() }
}

/// Mouse location in global "top-left origin" points (the same space CGDisplayBounds uses).
/// `primary_height` is the height in points of the primary display, used to flip AppKit's
/// bottom-left origin.
pub fn cursor_location_top_left(primary_height: f64) -> (f64, f64) {
    let p = NSEvent::mouseLocation();
    (p.x, primary_height - p.y)
}

/// A pointer: its picture, the spot it points at (global top-left-origin points), that spot
/// within the picture, and the picture's size, both in points.
type PointerNow = (image::RgbaImage, (f64, f64), (f64, f64), (f64, f64));

/// The pointer showing right now, whichever app set it, drawn big enough to stay sharp when
/// it's made larger.
pub fn pointer() -> Option<PointerNow> {
    use objc2_app_kit::{NSBitmapImageFileType, NSBitmapImageRep, NSCursor};
    use objc2_foundation::{NSPoint, NSRect, NSSize};
    const DETAIL: f64 = 4.0;

    objc2::rc::autoreleasepool(|_| {
        // Apple would rather ScreenCaptureKit drew it into the screenshot, but then it couldn't
        // be moved or deleted afterwards. If a future macOS says None, it's left out.
        #[allow(deprecated)]
        let cursor = NSCursor::currentSystemCursor()?;
        let event = objc2_core_graphics::CGEvent::new(None)?;
        let at = objc2_core_graphics::CGEvent::location(Some(&event));
        let (spot, picture) = (cursor.hotSpot(), cursor.image());
        let size = picture.size();
        let mut big = NSRect::new(NSPoint::new(0.0, 0.0), NSSize::new(size.width * DETAIL, size.height * DETAIL));
        // SAFETY: the rectangle outlives the call, and there are no hints.
        let cg = unsafe { picture.CGImageForProposedRect_context_hints(&mut big, None, None) }?;
        let bitmap = NSBitmapImageRep::initWithCGImage(NSBitmapImageRep::alloc(), &cg);
        // SAFETY: no properties are given.
        let png = unsafe { bitmap.representationUsingType_properties(NSBitmapImageFileType::PNG, &NSDictionary::new()) }?;
        let image = image::load_from_memory_with_format(&png.to_vec(), image::ImageFormat::Png).ok()?.to_rgba8();
        Some((image, (at.x, at.y), (spot.x, spot.y), (size.width, size.height)))
    })
}

/// Lifts the capture overlay above the menu bar and Dock, and lets it appear on every
/// Space, including over full-screen apps. Must run on the main thread.
pub fn make_overlay_window(ns_window: *mut std::ffi::c_void) {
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
pub fn put_up_still(app: &tauri::AppHandle, shot: crate::sck::Shot, area: (f64, f64, f64, f64)) {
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
                take_down_still();
            }
        });
    });
}

/// Takes the still down now, and lets go of its picture. Main thread.
pub fn take_down_still() {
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
pub fn lock_overlay_frame(ns_window: *mut std::ffi::c_void) {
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

/// The app that was in front when a capture started, so focus can go back to it.
#[derive(Clone, Debug)]
pub struct FrontApp {
    pub pid: i32,
    pub name: String,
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

/// Whether an app opens web addresses: a browser, or near enough.
pub fn opens_websites(pid: i32) -> bool {
    let app = objc2_app_kit::NSRunningApplication::runningApplicationWithProcessIdentifier(pid);
    let web = objc2_foundation::NSURL::URLWithString(&objc2_foundation::NSString::from_str("https://example.com"));
    let (Some(home), Some(web)) = (app.and_then(|a| a.bundleURL()).and_then(|u| u.path()), web) else { return false };
    let browsers = objc2_app_kit::NSWorkspace::sharedWorkspace().URLsForApplicationsToOpenURL(&web);
    browsers.iter().any(|b| b.path().is_some_and(|p| p == home))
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

/// Whether ⌃ is held down.
pub fn control_held() -> bool {
    NSEvent::modifierFlags_class().contains(objc2_app_kit::NSEventModifierFlags::Control)
}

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

/// Makes a window invisible and lets clicks through it, while it stays open and keeps the
/// keyboard; or undoes that. Main thread.
pub fn ghost(ns_window: *mut std::ffi::c_void, on: bool) {
    if let Some(window) = window_at(ns_window) {
        window.setAlphaValue(if on { 0.0 } else { 1.0 });
        window.setIgnoresMouseEvents(on);
    }
}

/// Lets a floating panel draw itself above the capture overlay without being seen (fully
/// transparent, WebKit might not draw it), or shows it, back at its own level. Main thread.
pub fn unseen(ns_window: *mut std::ffi::c_void, on: bool) {
    if let Some(window) = window_at(ns_window) {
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

/// Keeps a window's glass (Tauri's blur effect, which fills the window) to one part of it:
/// x, y, width and height from the top left. Main thread.
pub fn place_glass(ns_window: *mut std::ffi::c_void, (x, y, w, h): (f64, f64, f64, f64)) {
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

fn window_at<'a>(ns_window: *mut std::ffi::c_void) -> Option<&'a NSWindow> {
    // SAFETY: Tauri hands us a valid NSWindow pointer that lives as long as the window, and the
    // windows this is used for are only hidden, never closed.
    (!ns_window.is_null()).then(|| unsafe { &*(ns_window as *const NSWindow) })
}

/// Where the pointer is, in points from a window's top left corner. Main thread.
pub fn pointer_from_top_left(ns_window: *mut std::ffi::c_void) -> Option<(f64, f64)> {
    let f = window_at(ns_window)?.frame();
    let at = NSEvent::mouseLocation(); // from the bottom left, like the frame
    Some((at.x - f.origin.x, f.origin.y + f.size.height - at.y))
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
pub static MOTION_OFF: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// Nothing should move: the Mac's Reduce Motion, or GrabThat's own switch.
pub fn still() -> bool {
    MOTION_OFF.load(std::sync::atomic::Ordering::Relaxed) || NSWorkspace::sharedWorkspace().accessibilityDisplayShouldReduceMotion()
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

/// A window on screen, for window capture (PRD IC-4). Bounds are global top-left-origin
/// points, the same space as `capture::Display`.
#[derive(Clone, Debug, serde::Serialize)]
pub struct WindowInfo {
    pub id: u32,
    pub pid: i32,
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
    pub app: String,
    pub title: String,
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

/// Whether nothing in front of a window hides any of it, by a list from `covering_windows`.
pub fn is_clear(all: &[WindowInfo], id: u32) -> bool {
    let Some(at) = all.iter().position(|w| w.id == id) else { return false };
    let w = &all[at];
    let over = |a: f64, aw: f64, b: f64, bw: f64| (a + aw).min(b + bw) - a.max(b) > 1.0;
    !all[..at].iter().any(|f| over(f.x, f.w, w.x, w.w) && over(f.y, f.h, w.y, w.h))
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

// ---- Auto-scroll (PRD IC-10) -----------------------------------------------------------------

/// True if GrabThat may send scroll events to other apps (the Accessibility permission).
pub fn can_post_events() -> bool {
    // Either says so: the first may only notice after GrabThat is reopened.
    objc2_core_graphics::CGPreflightPostEventAccess() || crate::website::allowed()
}

/// Moves the pointer to a global top-left-origin point.
pub fn move_cursor(x: f64, y: f64) {
    objc2_core_graphics::CGWarpMouseCursorPosition(objc2_foundation::NSPoint::new(x, y));
}

/// Scrolls down by `points` over a global top-left-origin point.
pub fn scroll_down(x: f64, y: f64, points: i32) {
    use objc2_core_graphics::{CGEvent, CGEventTapLocation, CGScrollEventUnit};
    // In wheel-sized pieces, as a real scroll would come.
    let mut left = points;
    while left > 0 {
        let n = left.min(100);
        left -= n;
        let Some(e) = CGEvent::new_scroll_wheel_event2(None, CGScrollEventUnit::Pixel, 1, -n, 0, 0) else { return };
        CGEvent::set_location(Some(&e), objc2_foundation::NSPoint::new(x, y));
        CGEvent::post(CGEventTapLocation::HIDEventTap, Some(&e));
    }
}

static APP: std::sync::OnceLock<tauri::AppHandle> = std::sync::OnceLock::new();

/// AppKit's "may I quit?": yes, unless the editor has unsaved work. Then the answer is "not
/// now", and the app quits by itself once the editor has saved or asked.
extern "C-unwind" fn should_terminate(_this: &AnyObject, _cmd: Sel, _sender: *mut AnyObject) -> usize {
    match APP.get() {
        Some(app) if crate::editor::has_unsaved(app) => {
            crate::editor::quit(app);
            0 // NSTerminateCancel
        }
        _ => 1, // NSTerminateNow
    }
}

/// Makes ⌘Q, the Dock's Quit and logging out go through `editor::quit`. Tauri's app delegate
/// doesn't answer this question, so the method is added to it. Must run on the main thread.
pub fn ask_before_quitting(app: &tauri::AppHandle) {
    let _ = APP.set(app.clone());
    let Some(mtm) = MainThreadMarker::new() else { return };
    let ns = NSApplication::sharedApplication(mtm);
    let delegate: *mut AnyObject = unsafe { msg_send![&*ns, delegate] };
    if delegate.is_null() {
        return log::warn!("no app delegate: quitting won't ask about unsaved work");
    }
    // SAFETY: the function matches applicationShouldTerminate:'s signature (NSUInteger return,
    // one object argument), and the class outlives the app.
    let added = unsafe {
        let class = (*delegate).class() as *const AnyClass as *mut AnyClass;
        let imp: extern "C-unwind" fn(&AnyObject, Sel, *mut AnyObject) -> usize = should_terminate;
        objc2::ffi::class_addMethod(class, sel!(applicationShouldTerminate:), std::mem::transmute::<extern "C-unwind" fn(&AnyObject, Sel, *mut AnyObject) -> usize, Imp>(imp), c"Q@:@".as_ptr())
    };
    if !added.as_bool() {
        log::warn!("quitting won't ask about unsaved work");
    }
}

#[link(name = "Carbon", kind = "framework")]
unsafe extern "C" {
    fn CopySymbolicHotKeys(out: *mut *mut NSArray<NSDictionary<NSString, NSNumber>>) -> i32;
}

/// The shortcuts macOS has switched on for itself, as (key code, Carbon modifier flags).
pub fn system_shortcuts() -> Vec<(i64, i64)> {
    let mut raw = std::ptr::null_mut();
    // SAFETY: on success this hands over a CFArray of CFDictionaries (toll-free bridged) that we
    // own; `from_raw` takes that ownership and releases it.
    let list = unsafe {
        if CopySymbolicHotKeys(&mut raw) != 0 {
            return Vec::new();
        }
        Retained::from_raw(raw)
    };
    let Some(list) = list else { return Vec::new() };
    let num = |d: &NSDictionary<NSString, NSNumber>, k: &str| d.objectForKey(&NSString::from_str(k)).map(|n| n.as_i64());
    list.iter()
        .filter(|d| num(d, "kHISymbolicHotKeyEnabled") == Some(1))
        .filter_map(|d| Some((num(&d, "kHISymbolicHotKeyCode")?, num(&d, "kHISymbolicHotKeyModifiers")? & 0x1b00)))
        .collect()
}

/// Goes up each time anything is copied, in any app.
pub fn clipboard_count() -> i64 {
    NSPasteboard::generalPasteboard().changeCount() as i64
}

/// Whether the left mouse button is down right now, in any app.
pub fn left_button_down() -> bool {
    NSEvent::pressedMouseButtons() & 1 == 1
}

/// The files on the clipboard, when files were copied in Finder.
pub fn copied_files() -> Vec<std::path::PathBuf> {
    files_on(&NSPasteboard::generalPasteboard())
}

/// Puts picture files on the clipboard: each one as a file, for apps that paste several, and
/// as its picture.
pub fn copy_pictures(paths: &[std::path::PathBuf]) -> Result<(), String> {
    put_pictures(&NSPasteboard::generalPasteboard(), paths)
}

fn put_pictures(board: &NSPasteboard, paths: &[std::path::PathBuf]) -> Result<(), String> {
    let mut items = Vec::new();
    for path in paths {
        let item = NSPasteboardItem::new();
        let url = NSURL::fileURLWithPath(&NSString::from_str(&path.to_string_lossy()));
        let url = url.absoluteString().ok_or("the file has no address")?;
        item.setString_forType(&url, &NSString::from_str("public.file-url"));
        let kind = match path.extension().and_then(|e| e.to_str()) {
            Some("png") => Some("public.png"),
            Some("jpg" | "jpeg") => Some("public.jpeg"),
            _ => None,
        };
        if let Some(kind) = kind {
            let bytes = std::fs::read(path).map_err(crate::util::err)?;
            item.setData_forType(&NSData::with_bytes(&bytes), &NSString::from_str(kind));
        }
        items.push(ProtocolObject::from_retained(item));
    }
    board.clearContents();
    if board.writeObjects(&NSArray::from_retained_slice(&items)) { Ok(()) } else { Err("the clipboard didn't take them".into()) }
}

fn files_on(board: &NSPasteboard) -> Vec<std::path::PathBuf> {
    let Some(items) = board.pasteboardItems() else { return Vec::new() };
    let kind = NSString::from_str("public.file-url");
    items
        .iter()
        .filter_map(|i| i.stringForType(&kind))
        .filter_map(|s| NSURL::URLWithString(&s))
        // Finder may refer to a file by number; this gives its path.
        .filter_map(|u| u.filePathURL().and_then(|u| u.path()))
        .map(|p| p.to_string().into())
        .collect()
}

/// Sends an Edit menu command to whatever has the keyboard, as the system's own items do.
/// Main thread only.
pub fn edit_native(what: &str) {
    let action = match what {
        "undo" => sel!(undo:),
        "redo" => sel!(redo:),
        "cut" => sel!(cut:),
        "copy" => sel!(copy:),
        "paste" => sel!(paste:),
        "select-all" => sel!(selectAll:),
        "delete" => sel!(delete:),
        _ => return,
    };
    let Some(mtm) = MainThreadMarker::new() else { return };
    // SAFETY: standard actions, sent down the responder chain (no target).
    unsafe { NSApplication::sharedApplication(mtm).sendAction_to_from(action, None, None) };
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

/// Opens the share menu (AirDrop, Messages, Mail…) for files, beside a rectangle of the window's
/// page (x, y, width, height from the top left). Main thread.
pub fn share(ns_window: *mut std::ffi::c_void, files: &[std::path::PathBuf], [x, y, w, h]: [f64; 4]) -> Result<(), String> {
    use objc2_app_kit::NSSharingServicePicker;
    use objc2_foundation::{NSPoint, NSRect, NSRectEdge, NSSize};

    if ns_window.is_null() {
        return Err("the window is gone".into());
    }
    // SAFETY: Tauri hands us a valid NSWindow pointer that lives as long as the window.
    let window: &NSWindow = unsafe { &*(ns_window as *const NSWindow) };
    let view = window.contentView().ok_or("the window has nothing in it")?;
    let urls: Vec<Retained<AnyObject>> = files
        .iter()
        .map(|f| NSURL::fileURLWithPath(&NSString::from_str(&f.to_string_lossy())).into_super().into_super())
        .collect();
    let items = NSArray::from_retained_slice(&urls);
    // SAFETY: file URLs are what the picker takes.
    let picker = unsafe { NSSharingServicePicker::initWithItems(NSSharingServicePicker::alloc(), &items) };
    // AppKit counts up from the bottom, unless the view is flipped.
    let (top, below) = if view.isFlipped() { (y, NSRectEdge::MaxY) } else { (view.bounds().size.height - y - h, NSRectEdge::MinY) };
    picker.showRelativeToRect_ofView_preferredEdge(NSRect::new(NSPoint::new(x, top), NSSize::new(w, h)), &view, below);
    Ok(())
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

    use super::*;

    #[test]
    fn several_pictures_go_on_the_clipboard_together() {
        let dir = std::env::temp_dir();
        let files: Vec<_> = (0..3).map(|i| dir.join(format!("grab {i} {}.png", std::process::id()))).collect();
        for (i, f) in files.iter().enumerate() {
            image::RgbaImage::new(4 + i as u32, 4).save(f).unwrap();
        }
        // A clipboard of our own, so the user's is left alone.
        let board = NSPasteboard::pasteboardWithUniqueName();
        put_pictures(&board, &files).unwrap();
        assert_eq!(files_on(&board).len(), 3);
        let widths: Vec<u32> = board
            .pasteboardItems()
            .unwrap()
            .iter()
            .map(|i| image::load_from_memory(&i.dataForType(&NSString::from_str("public.png")).unwrap().to_vec()).unwrap().width())
            .collect();
        assert_eq!(widths, [4, 5, 6]);
        for f in files {
            std::fs::remove_file(f).unwrap();
        }
    }

    #[test]
    fn reads_files_copied_in_finder() {
        let file = std::env::temp_dir().join(format!("Snap märk {}.png", std::process::id()));
        std::fs::write(&file, b"x").unwrap();
        let url = NSURL::fileURLWithPath(&NSString::from_str(&file.to_string_lossy()));
        // A clipboard of our own, so the user's is left alone.
        let board = NSPasteboard::pasteboardWithUniqueName();
        let kind = NSString::from_str("public.file-url");
        // As a path, and by number as Finder may give it.
        for u in [url.clone(), url.fileReferenceURL().unwrap()] {
            board.clearContents();
            board.setString_forType(&u.absoluteString().unwrap(), &kind);
            let got = files_on(&board);
            assert_eq!(got.len(), 1);
            // The same file; macOS may spell "ä" differently in the path.
            assert_eq!(got[0].canonicalize().unwrap(), file.canonicalize().unwrap());
        }
        board.clearContents();
        board.setString_forType(&NSString::from_str("hello"), &NSString::from_str("public.utf8-plain-text"));
        assert!(files_on(&board).is_empty());
        std::fs::remove_file(&file).unwrap();
    }
}
