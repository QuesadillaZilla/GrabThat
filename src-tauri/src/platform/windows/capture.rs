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

/// None: the first display is used.
pub fn cursor_location_top_left(_primary_height: f64) -> Option<(f64, f64)> {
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
