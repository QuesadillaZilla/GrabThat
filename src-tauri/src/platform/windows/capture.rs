//! Capturing: see `platform/mac/capture.rs` for what each does.

use image::RgbaImage;
use tauri::AppHandle;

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

#[cfg(windows)]
pub use real::{AreaGrabber, capture_display, capture_window, move_cursor, pointer, scroll_down, window_corners};
#[cfg(not(windows))]
pub use missing::*;

/// The picture goes up with the capture screen: nothing shows it any sooner here.
pub fn freeze_display(_app: &AppHandle, d: &Display) -> Result<RgbaImage, String> {
    capture_display(d)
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

/// Scrolling another app needs no permission. One that an administrator runs doesn't listen, though.
pub fn can_post_events() -> bool {
    cfg!(windows)
}

#[cfg(windows)]
mod real {
    use image::RgbaImage;
    use windows::Win32::UI::Input::KeyboardAndMouse::{INPUT, INPUT_0, INPUT_MOUSE, MOUSEEVENTF_WHEEL, MOUSEINPUT, SendInput};
    use windows::Win32::UI::WindowsAndMessaging::{SetCursorPos, WHEEL_DELTA};

    use super::super::super::points;
    use super::super::seen;
    pub use super::super::seen::{capture_window, pointer};
    use crate::capture::{self, Display};
    use crate::util::err;

    fn monitor(id: u32) -> Result<xcap::Monitor, String> {
        let all = xcap::Monitor::all().map_err(err)?;
        all.into_iter().find(|m| m.id().is_ok_and(|i| i == id)).ok_or_else(|| "that display is no longer there".into())
    }

    /// Without the pointer. Windows leaves out the windows that are marked so (`windows.rs`).
    pub fn capture_display(d: &Display) -> Result<RgbaImage, String> {
        monitor(d.id)?.capture_image().map_err(err)
    }

    pub fn window_corners(id: u32) -> Result<[f64; 4], String> {
        Ok([seen::corner(seen::handle(id)); 4])
    }

    /// Captures the same area of a display again and again, for a scrolling capture.
    pub struct AreaGrabber {
        on: xcap::Monitor,
        /// In pixels from the display's corner.
        area: (u32, u32, u32, u32),
    }

    impl AreaGrabber {
        /// `area` is in points from the display's top-left corner.
        pub fn new(display: u32, area: (f64, f64, f64, f64), width_px: u32, height_px: u32) -> Result<Self, String> {
            let on = monitor(display)?;
            let s = on.scale_factor().map_err(err)? as f64;
            let (w, h) = (on.width().map_err(err)?, on.height().map_err(err)?);
            if width_px == 0 || height_px == 0 || width_px > w || height_px > h {
                return Err(format!("an area of {width_px} × {height_px} doesn't fit on the display"));
            }
            // Rounding may put it a pixel over the far edge.
            let (x, y) = ((area.0 * s).round().max(0.0) as u32, (area.1 * s).round().max(0.0) as u32);
            Ok(Self { on, area: (x.min(w - width_px), y.min(h - height_px), width_px, height_px) })
        }

        pub fn grab(&self) -> Result<RgbaImage, String> {
            let (x, y, w, h) = self.area;
            self.on.capture_region(x, y, w, h).map_err(err)
        }
    }

    /// Moves the pointer to a global point.
    pub fn move_cursor(x: f64, y: f64) {
        let all = capture::displays();
        if let Some(d) = points::holding_point(&all, (x, y)).map(|i| &all[i]) {
            let (px, py) = points::to_pixels(d, (x, y));
            // SAFETY: it only takes numbers.
            if let Err(e) = unsafe { SetCursorPos(px, py) } {
                log::warn!("the pointer couldn't be moved: {e}");
            }
        }
    }

    /// Scrolls down by about this many points, over whatever the pointer is on.
    pub fn scroll_down(_x: f64, _y: f64, points: i32) {
        /// What most apps scroll for one click of the wheel: three lines.
        const A_CLICK: i32 = 100;
        let clicks = (points as f64 / A_CLICK as f64).round().max(1.0) as usize;
        // A click at a time, as a real wheel would.
        let turn = MOUSEINPUT { mouseData: -(WHEEL_DELTA as i32) as u32, dwFlags: MOUSEEVENTF_WHEEL, ..Default::default() };
        let all = vec![INPUT { r#type: INPUT_MOUSE, Anonymous: INPUT_0 { mi: turn } }; clicks];
        // SAFETY: the list outlives the call, and the size is that of one item in it.
        if unsafe { SendInput(&all, size_of::<INPUT>() as i32) } == 0 {
            log::warn!("scrolling was refused");
        }
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        /// On the real screen: GitHub's Windows has one.
        #[test]
        fn an_area_is_filmed_where_it_was_asked_for() {
            let (d, _) = capture::display_under_cursor().unwrap();
            let px = |v: f64| (v * d.scale).round() as u32;
            let g = AreaGrabber::new(d.id, (40.0, 30.0, 200.0, 100.0), px(200.0), px(100.0)).unwrap();
            for _ in 0..3 {
                assert_eq!(g.grab().unwrap().dimensions(), (px(200.0), px(100.0)));
            }
            // At the far corner, and a little past it.
            let g = AreaGrabber::new(d.id, (d.w - 99.6, d.h - 49.6, 100.0, 50.0), px(100.0), px(50.0)).unwrap();
            assert_eq!(g.grab().unwrap().dimensions(), (px(100.0), px(50.0)));
            assert!(AreaGrabber::new(d.id, (0.0, 0.0, 9e4, 9e4), 90_000, 90_000).is_err());
            assert!(AreaGrabber::new(u32::MAX, (0.0, 0.0, 9.0, 9.0), 9, 9).is_err());
        }
    }
}

/// Until Linux has a side of its own. For a whole display, `capture::screen` falls back to xcap.
#[cfg(not(windows))]
mod missing {
    use image::RgbaImage;

    use super::super::super::PointerNow;
    use super::super::NOT_YET;
    use crate::capture::Display;

    pub fn capture_display(_d: &Display) -> Result<RgbaImage, String> {
        Err(NOT_YET.into())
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

    pub fn pointer() -> Option<PointerNow> {
        None
    }

    pub fn move_cursor(_x: f64, _y: f64) {}

    pub fn scroll_down(_x: f64, _y: f64, _points: i32) {}
}
