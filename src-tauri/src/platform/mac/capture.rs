//! Capturing on a Mac: the Screen Recording permission, pictures of displays and windows, the
//! pointer, and scrolling for the user.

use image::RgbaImage;
use objc2::AnyThread;
use objc2_app_kit::NSEvent;
use objc2_foundation::NSDictionary;
use tauri::AppHandle;

use super::super::PointerNow;
use super::{desktop, sck};
use crate::capture::Display;

pub use sck::{capture_window, leave_out, prefetch, window_corners, AreaGrabber};

/// What to tell someone when a capture isn't allowed yet.
pub const NOT_ALLOWED: &str = "Screen Recording permission is needed. Grant it in System Settings → Privacy & Security → Screen Recording, then restart GrabThat.";

/// Captures a whole display at its own resolution, without the pointer.
pub fn capture_display(d: &Display) -> Result<RgbaImage, String> {
    shoot(d, None)
}

/// The same, and the picture goes up over the display the moment it's taken (`desktop::put_up_still`),
/// so what moves on it stops there and not when the capture screen has drawn itself.
pub fn freeze_display(app: &AppHandle, d: &Display) -> Result<RgbaImage, String> {
    let (on, area) = (app.clone(), (d.x, d.y, d.w, d.h));
    shoot(d, Some(std::sync::Arc::new(move |shot| desktop::put_up_still(&on, shot, area))))
}

fn shoot(d: &Display, seen: Option<sck::Seen>) -> Result<RgbaImage, String> {
    sck::capture_display(d.id, (d.w * d.scale).round() as u32, (d.h * d.scale).round() as u32, seen)
}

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

/// A display as the system measures it, which on a Mac is in points already.
pub fn measured(id: u32, (x, y, w, h): (f64, f64, f64, f64), scale: f64) -> Display {
    Display { id, x, y, w, h, scale }
}

/// Which of these displays the mouse is on. The `primary` one's height flips AppKit's bottom-left
/// origin.
pub fn under_cursor(all: &[Display], primary: usize) -> Option<usize> {
    let p = NSEvent::mouseLocation();
    let (x, y) = (p.x, all.get(primary)?.h - p.y);
    all.iter().position(|d| x >= d.x && x < d.x + d.w && y >= d.y && y < d.y + d.h)
}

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
        Some(PointerNow { image, at: (at.x, at.y), hot: (spot.x, spot.y), size: (size.width, size.height) })
    })
}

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
