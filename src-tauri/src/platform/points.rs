//! Points and pixels on Windows, which counts everything in pixels: where displays, windows and the
//! pointer are, whatever the scaling. The rest of the app counts in points, as a Mac does.
//!
//! A display keeps the corner Windows gives it, in pixels, and is as big as it is in points. So two
//! displays with different scaling never overlap, and a point says which one it's on. There are gaps
//! between them instead, which nothing is ever in.
//!
//! It's only used there, but it's plain arithmetic, so it's tested everywhere.

use crate::capture::Display;

/// A display at this place, in pixels.
pub fn display(id: u32, (x, y, w, h): (f64, f64, f64, f64), scale: f64) -> Display {
    let scale = if scale.is_finite() && scale > 0.0 { scale } else { 1.0 };
    Display { id, x, y, w: w / scale, h: h / scale, scale }
}

/// A place on a display, from pixels to points.
pub fn from_pixels(d: &Display, (x, y): (f64, f64)) -> (f64, f64) {
    (d.x + (x - d.x) / d.scale, d.y + (y - d.y) / d.scale)
}

/// The same place in pixels again.
pub fn to_pixels(d: &Display, (x, y): (f64, f64)) -> (i32, i32) {
    ((d.x + (x - d.x) * d.scale).round() as i32, (d.y + (y - d.y) * d.scale).round() as i32)
}

/// Which display has a place given in pixels.
pub fn holding_pixel(all: &[Display], at: (f64, f64)) -> Option<usize> {
    nearest(all.iter().map(|d| (d.x, d.y, d.w * d.scale, d.h * d.scale)), at)
}

/// Whether a window, by its edges in pixels, fills a display. One that's only maximized reaches past
/// the edges too when the taskbar hides itself, but still has a title bar.
pub fn fills(d: &Display, (left, top, right, bottom): (i32, i32, i32, i32), maximized: bool) -> bool {
    let (w, h) = (d.w * d.scale, d.h * d.scale);
    !maximized && left as f64 <= d.x && top as f64 <= d.y && right as f64 >= (d.x + w).round() && bottom as f64 >= (d.y + h).round()
}

/// Which display has a place given in points.
pub fn holding_point(all: &[Display], at: (f64, f64)) -> Option<usize> {
    nearest(all.iter().map(|d| (d.x, d.y, d.w, d.h)), at)
}

/// The one a place is on, or else the nearest: a window may hang off an edge.
fn nearest(areas: impl Iterator<Item = (f64, f64, f64, f64)>, (px, py): (f64, f64)) -> Option<usize> {
    // The far edges belong to the next display.
    let off = |p: f64, from: f64, size: f64| if p < from { from - p } else if p >= from + size { p - (from + size) + 1.0 } else { 0.0 };
    areas
        .map(|(x, y, w, h)| off(px, x, w).hypot(off(py, y, h)))
        .enumerate()
        .min_by(|a, b| a.1.total_cmp(&b.1))
        .map(|(i, _)| i)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 4K at 150% in the middle, one at 100% to its right, and one at 125% to its left and higher up.
    fn desk() -> [Display; 3] {
        [
            display(1, (0.0, 0.0, 3840.0, 2160.0), 1.5),
            display(2, (3840.0, 200.0, 1920.0, 1080.0), 1.0),
            display(3, (-2560.0, -300.0, 2560.0, 1440.0), 1.25),
        ]
    }

    #[test]
    fn a_full_screen_window_covers_all_of_its_display() {
        let [a, b, _] = desk();
        assert!(fills(&a, (0, 0, 3840, 2160), false));
        assert!(!fills(&b, (0, 0, 3840, 2160), false), "on another one");
        assert!(!fills(&a, (0, 0, 3840, 2088), false), "the taskbar is there");
        assert!(!fills(&a, (-8, -8, 3848, 2168), true), "maximized, with the taskbar hidden");
    }

    #[test]
    fn a_display_is_as_big_as_it_looks() {
        let [a, b, c] = desk();
        assert_eq!((a.w, a.h), (2560.0, 1440.0));
        assert_eq!((b.x, b.y, b.w, b.h), (3840.0, 200.0, 1920.0, 1080.0));
        assert_eq!((c.x, c.y, c.w, c.h), (-2560.0, -300.0, 2048.0, 1152.0));
        assert_eq!(display(4, (0.0, 0.0, 800.0, 600.0), 0.0).w, 800.0, "no scaling given");
    }

    #[test]
    fn every_pixel_goes_to_points_and_back() {
        let all = desk();
        for (i, d) in all.iter().enumerate() {
            let (w, h) = ((d.w * d.scale) as i32, (d.h * d.scale) as i32);
            for (dx, dy) in [(0, 0), (1, 1), (7, 333), (w / 2, h / 2), (w - 1, h - 1)] {
                let px = (d.x as i32 + dx, d.y as i32 + dy);
                let at = (px.0 as f64, px.1 as f64);
                assert_eq!(holding_pixel(&all, at), Some(i), "{px:?}");
                let p = from_pixels(d, at);
                assert_eq!(holding_point(&all, p), Some(i), "{px:?} is {p:?} in points");
                assert_eq!(to_pixels(d, p), px);
            }
        }
    }

    #[test]
    fn a_place_off_every_display_goes_to_the_nearest() {
        let all = desk();
        assert_eq!(holding_pixel(&all, (9000.0, 400.0)), Some(1));
        assert_eq!(holding_point(&all, (2700.0, 500.0)), Some(0), "in the gap beside the middle one");
        assert_eq!(holding_point(&all, (-2600.0, 0.0)), Some(2));
        assert_eq!(holding_point(&[], (0.0, 0.0)), None);
    }

    #[test]
    fn a_window_in_a_corner_stays_in_it() {
        // The card, at the bottom right of each display.
        let (w, h) = (420.0, 380.0);
        for d in desk() {
            let (x, y) = to_pixels(&d, (d.x + d.w - w, d.y + d.h - h));
            assert_eq!(x as f64 + (w * d.scale).round(), d.x + d.w * d.scale);
            assert_eq!(y as f64 + (h * d.scale).round(), d.y + d.h * d.scale);
        }
    }
}
