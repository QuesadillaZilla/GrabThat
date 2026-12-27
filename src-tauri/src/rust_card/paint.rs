//! A capture made into the small picture that lies on the card: the same as `PilePicture.svelte`.
//! It's drawn once, when it arrives; moving it about is then up to the graphics chip.

use image::{Rgba, RgbaImage, imageops};

use super::motion::{Fit, Tear, fit_shape, torn_edge};

/// A picture's size in points, and how many pixels it's drawn with for each.
pub const PIC: (f64, f64) = (168.0, 104.0);
const PX: f64 = 2.0;

/// `small` is the capture made smaller, or only its start if that's all that shows; w and h are
/// the capture's own size.
pub fn picture(small: &RgbaImage, w: u32, h: u32, per_point: f64, seed: u64) -> RgbaImage {
    let (pw, ph) = ((PIC.0 * PX) as u32, (PIC.1 * PX) as u32);
    let f = fit_shape(w as f64, h as f64, PIC.0, PIC.1, per_point);
    let mut out = if f.blur { haze(small, pw, ph) } else { RgbaImage::new(pw, ph) };
    let sharp = sharp(small, &f, pw, ph, seed);
    if f.blur {
        let (blur, dy, dark) = if f.tear == Tear::None { (5.0, 1.0, 0.45) } else { (1.5, 1.5, 0.4) };
        let shade = image::GrayImage::from_fn(pw, ph, |x, y| image::Luma([sharp.get_pixel(x, y).0[3]]));
        let shade = imageops::blur(&shade, (blur / 2.0 * PX) as f32);
        let drop = (dy * PX) as u32;
        for (x, y, p) in out.enumerate_pixels_mut() {
            let a = if y >= drop { shade.get_pixel(x, y - drop).0[0] as f64 / 255.0 * dark } else { 0.0 };
            for c in &mut p.0[..3] {
                *c = (*c as f64 * (1.0 - a)) as u8;
            }
        }
    }
    imageops::overlay(&mut out, &sharp, 0, 0);
    out
}

/// The capture itself, with its torn edge.
fn sharp(small: &RgbaImage, f: &Fit, pw: u32, ph: u32, seed: u64) -> RgbaImage {
    let ratio = small.width() as f64 / small.height() as f64;
    // Of one that's cut off, `small` is only the start.
    let (w, h) = match f.tear {
        Tear::None => (f.w, f.h),
        Tear::Bottom => (f.w, f.w / ratio),
        Tear::Right => (f.h * ratio, f.h),
    };
    let px = |v: f64| ((v * PX).round() as u32).max(1);
    let made = imageops::resize(small, px(w), px(h), imageops::FilterType::CatmullRom);
    let mut out = RgbaImage::new(pw, ph);
    imageops::overlay(&mut out, &made, (f.x * PX).round() as i64, (f.y * PX).round() as i64);
    if f.tear != Tear::None {
        let (along, deep) = if f.tear == Tear::Bottom { PIC } else { (PIC.1, PIC.0) };
        let edge = torn_edge(along, deep, seed);
        let limit = |at: f64| {
            let i = edge.partition_point(|p| p.0 <= at).clamp(1, edge.len() - 1);
            let ((a, x), (b, y)) = (edge[i - 1], edge[i]);
            x + (y - x) * ((at - a) / (b - a)).clamp(0.0, 1.0)
        };
        for (x, y, p) in out.enumerate_pixels_mut() {
            let (a, d) = if f.tear == Tear::Bottom { (x, y) } else { (y, x) };
            let in_by = limit((a as f64 + 0.5) / PX) * PX - d as f64;
            p.0[3] = (p.0[3] as f64 * in_by.clamp(0.0, 1.0)) as u8;
        }
    }
    out
}

/// The blurred copy behind a capture that doesn't fill the picture: 18 points past it all round.
fn haze(small: &RgbaImage, pw: u32, ph: u32) -> RgbaImage {
    // Worked out at half a pixel per point: it has no detail.
    let (w, h) = (((PIC.0 + 36.0) / 2.0) as u32, ((PIC.1 + 36.0) / 2.0) as u32);
    let k = (w as f64 / small.width() as f64).max(h as f64 / small.height() as f64);
    let (cw, ch) = ((w as f64 / k).max(1.0) as u32, (h as f64 / k).max(1.0) as u32);
    let part = imageops::crop_imm(small, (small.width().saturating_sub(cw)) / 2, (small.height().saturating_sub(ch)) / 2, cw, ch);
    let blurred = imageops::blur(&imageops::resize(&*part, w, h, imageops::FilterType::Triangle), 5.5);
    let mut out = imageops::resize(&*imageops::crop_imm(&blurred, 9, 9, w - 18, h - 18), pw, ph, imageops::FilterType::Triangle);
    for p in out.pixels_mut() {
        let c = p.0.map(|v| v as f64);
        let gray = 0.213 * c[0] + 0.715 * c[1] + 0.072 * c[2];
        let v = |i: usize| ((gray + (c[i] - gray) * 1.35) * 0.82).clamp(0.0, 255.0) as u8;
        *p = Rgba([v(0), v(1), v(2), p.0[3]]);
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn draws_every_shape_to_its_edges() {
        for (w, h) in [(1440, 900), (390, 844), (300, 390), (440, 63), (40, 30), (1, 1)] {
            let p = picture(&RgbaImage::from_pixel(w, h, Rgba([200, 40, 40, 255])), w, h, 2.0, 3);
            assert_eq!(p.dimensions(), (336, 208));
            assert!(p.pixels().all(|p| p.0[3] >= 253), "{w} × {h} has gaps");
        }
    }
}
