//! Capturing: see `platform/mac/capture.rs` for what each does.

use image::RgbaImage;
use tauri::AppHandle;

use super::super::PointerNow;
use super::NOT_YET;
use crate::capture::Display;

/// Never shown: there's nothing to allow.
pub const NOT_ALLOWED: &str = "";

pub fn has_screen_capture_access() -> bool {
    true
}

pub fn request_screen_capture_access() -> bool {
    true
}

pub fn prefetch() {}

/// `capture::screen` falls back to xcap.
pub fn capture_display(_d: &Display) -> Result<RgbaImage, String> {
    Err(NOT_YET.into())
}

pub fn freeze_display(_app: &AppHandle, d: &Display) -> Result<RgbaImage, String> {
    capture_display(d)
}

pub fn capture_window(_id: u32, _shadow: bool) -> Result<RgbaImage, String> {
    Err(NOT_YET.into())
}

pub fn window_corners(_id: u32) -> Result<[f64; 4], String> {
    Err(NOT_YET.into())
}

pub struct AreaGrabber;

impl AreaGrabber {
    pub fn new(_display: u32, _area: (f64, f64, f64, f64), _width_px: u32, _height_px: u32) -> Result<Self, String> {
        Err(NOT_YET.into())
    }

    pub fn grab(&self) -> Result<RgbaImage, String> {
        Err(NOT_YET.into())
    }
}

/// A display as the system measures it: Windows gives pixels.
pub fn measured(id: u32, area: (f64, f64, f64, f64), scale: f64) -> Display {
    #[cfg(windows)]
    return super::super::points::display(id, area, scale);
    #[cfg(not(windows))]
    Display { id, x: area.0, y: area.1, w: area.2, h: area.3, scale }
}

/// Which of these displays the mouse is on.
#[cfg(windows)]
pub fn under_cursor(all: &[Display], _primary: usize) -> Option<usize> {
    let mut at = windows_sys::Win32::Foundation::POINT { x: 0, y: 0 };
    // SAFETY: `at` outlives the call. It fails on the sign-in screen and while an administrator is asked for.
    let known = unsafe { windows_sys::Win32::UI::WindowsAndMessaging::GetCursorPos(&mut at) } != 0;
    known.then(|| super::super::points::holding_pixel(all, (at.x as f64, at.y as f64)))?
}

/// Not known yet: the first is used.
#[cfg(not(windows))]
pub fn under_cursor(_all: &[Display], _primary: usize) -> Option<usize> {
    None
}

pub fn pointer() -> Option<PointerNow> {
    None
}

pub fn can_post_events() -> bool {
    false
}

pub fn move_cursor(_x: f64, _y: f64) {}

pub fn scroll_down(_x: f64, _y: f64, _points: i32) {}
