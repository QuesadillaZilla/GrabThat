//! What a picture from Windows needs before it looks as it does on the screen: a window's round
//! corners and its shadow, which its picture comes without, and the see-through parts of the pointer.
//!
//! It's only used there, but it's plain arithmetic, so it's tested everywhere.

use image::{Rgba, RgbaImage};

/// Makes a window's picture solid, but for its corners, which are `r` pixels round.
pub fn rounded(img: &mut RgbaImage, r: f64) {
    let (w, h) = (img.width() as f64, img.height() as f64);
    let r = r.min(w / 2.0).min(h / 2.0).max(0.0);
    for (x, y, p) in img.enumerate_pixels_mut() {
        let (x, y) = (x as f64 + 0.5, y as f64 + 0.5);
        // How far into a corner's square it is, if it's in one.
        let (dx, dy) = ((r - x).max(x - (w - r)), (r - y).max(y - (h - r)));
        let seen = if dx > 0.0 && dy > 0.0 { (r - dx.hypot(dy) + 0.5).clamp(0.0, 1.0) } else { 1.0 };
        p[3] = (seen * 255.0).round() as u8;
    }
}

/// The window on a clear background, with a shadow like the one Windows draws. `s` is pixels a point.
pub fn with_shadow(img: &RgbaImage, s: f64) -> RgbaImage {
    /// In points: how far the shadow spreads and falls, and how dark it is.
    const SPREAD: f64 = 24.0;
    const FALLS: f64 = 10.0;
    const DARK: f32 = 0.34;
    let (spread, falls) = ((SPREAD * s).round() as usize, (FALLS * s).round() as usize);
    let room = spread + falls;
    let (w, h) = (img.width() as usize + room * 2, img.height() as usize + room * 2);
    let mut dark = vec![0f32; w * h];
    for (x, y, p) in img.enumerate_pixels() {
        dark[(y as usize + room + falls) * w + x as usize + room] = p[3] as f32 / 255.0 * DARK;
    }
    // Three box blurs are as good as a real one. Together they reach `spread`.
    let reach = spread / 3;
    for _ in 0..3 {
        blur(&mut dark, w, h, reach);
    }
    let mut out = RgbaImage::from_fn(w as u32, h as u32, |x, y| Rgba([0, 0, 0, (dark[y as usize * w + x as usize] * 255.0).round() as u8]));
    image::imageops::overlay(&mut out, img, room as i64, room as i64);
    out
}

/// Each value becomes the average of those up to `reach` away, first along the rows and then down.
fn blur(v: &mut [f32], w: usize, h: usize, reach: usize) {
    let mut line = vec![0f32; w.max(h)];
    let size = (reach * 2 + 1) as f32;
    let mut along = |start: usize, step: usize, n: usize| {
        for (i, l) in line[..n].iter_mut().enumerate() {
            *l = v[start + i * step];
        }
        let mut sum: f32 = line[..n.min(reach)].iter().sum();
        for i in 0..n {
            if i + reach < n {
                sum += line[i + reach];
            }
            if i > reach {
                sum -= line[i - reach - 1];
            }
            v[start + i * step] = (sum / size).max(0.0);
        }
    };
    (0..h).for_each(|y| along(y * w, 1, w));
    (0..w).for_each(|x| along(x, w, h));
}

/// A picture with its see-through parts, from how it looks on black and on white. Some pointers turn
/// what's under them the opposite color, which a picture can't: those parts come out black.
#[allow(clippy::cast_possible_truncation)]
pub fn from_black_and_white(black: &RgbaImage, white: &RgbaImage) -> RgbaImage {
    RgbaImage::from_fn(black.width(), black.height(), |x, y| {
        let (b, w) = (black.get_pixel(x, y), white.get_pixel(x, y));
        let sum = |p: &Rgba<u8>| p[0] as i32 + p[1] as i32 + p[2] as i32;
        if sum(b) > sum(w) + 30 {
            return Rgba([0, 0, 0, 255]);
        }
        let clear = (0..3).map(|i| w[i].saturating_sub(b[i])).min().unwrap_or(0);
        let a = 255 - clear;
        if a == 0 {
            return Rgba([0; 4]);
        }
        let c = |i: usize| (b[i] as u32 * 255 / a as u32).min(255) as u8;
        Rgba([c(0), c(1), c(2), a])
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::util::opaque_box;

    #[test]
    fn only_the_corners_are_see_through() {
        let mut img = RgbaImage::from_pixel(60, 40, Rgba([9, 8, 7, 0]));
        rounded(&mut img, 8.0);
        for (x, y) in [(0, 0), (59, 0), (0, 39), (59, 39)] {
            assert_eq!(img.get_pixel(x, y)[3], 0, "{x},{y}");
        }
        for (x, y) in [(8, 0), (0, 8), (30, 20), (51, 39)] {
            assert_eq!(img.get_pixel(x, y).0, [9, 8, 7, 255], "{x},{y}");
        }
        rounded(&mut img, 0.0);
        assert!(img.pixels().all(|p| p[3] == 255), "square");
    }

    #[test]
    fn a_shadow_goes_around_the_window_and_leaves_it_alone() {
        let mut img = RgbaImage::from_pixel(200, 120, Rgba([200, 100, 50, 255]));
        rounded(&mut img, 8.0);
        for s in [1.0, 1.25, 1.5, 2.0] {
            let out = with_shadow(&img, s);
            let (x, y, w, h) = opaque_box(&out).unwrap();
            assert_eq!((w, h), (200, 120), "the app finds the window by its solid part");
            assert_eq!((x * 2 + w, y * 2 + h), out.dimensions(), "in the middle");
            assert_eq!(out.get_pixel(x + 100, y + 60).0, [200, 100, 50, 255]);
            let below = out.get_pixel(x + 100, y + h + 2)[3];
            let above = out.get_pixel(x + 100, y - 3)[3];
            assert!(below > above && below < 120, "{below} under it and {above} over it");
            assert!((0..out.width()).all(|x| out.get_pixel(x, 0)[3] == 0 && out.get_pixel(x, out.height() - 1)[3] <= 1), "it fades out before the edge");
        }
    }

    #[test]
    fn a_pointer_keeps_its_colors_and_edges() {
        let on = |c: u8| RgbaImage::from_fn(5, 1, |x, _| match x {
            0 => Rgba([c, c, c, 0]),                              // nothing there
            1 => Rgba([255, 255, 255, 0]),                        // white
            2 => Rgba([0, 0, 0, 0]),                              // black
            3 => Rgba([c / 2, c / 2, c / 2, 0]),                  // a black edge, half there
            _ => Rgba([255 - c, 255 - c, 255 - c, 0]),            // the opposite of what's under it
        });
        let p = from_black_and_white(&on(0), &on(255));
        assert_eq!(p.get_pixel(0, 0)[3], 0);
        assert_eq!(p.get_pixel(1, 0).0, [255, 255, 255, 255]);
        assert_eq!(p.get_pixel(2, 0).0, [0, 0, 0, 255]);
        assert_eq!(p.get_pixel(3, 0).0, [0, 0, 0, 128]);
        assert_eq!(p.get_pixel(4, 0).0, [0, 0, 0, 255]);
    }
}
