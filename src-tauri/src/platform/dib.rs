//! Pictures and lists of files as Windows keeps them on its clipboard. It's only used there, but it's
//! only bytes, so it's tested everywhere.

use image::RgbaImage;

/// Whether any of it is see-through.
pub fn see_through(img: &RgbaImage) -> bool {
    img.pixels().any(|p| p[3] != 255)
}

/// The kind nearly every app takes, which has nothing see-through: that goes on white. Without it
/// Windows would make one itself, and shadows and clear corners would come out black.
pub fn plain(img: &RgbaImage) -> Vec<u8> {
    let mut out = header(40, img);
    rows(img, &mut out, |p| {
        let on_white = |c: u8| ((c as u32 * p[3] as u32 + 255 * (255 - p[3] as u32) + 127) / 255) as u8;
        [on_white(p[2]), on_white(p[1]), on_white(p[0]), 255]
    });
    out
}

/// The newer kind, which keeps what's see-through.
pub fn with_alpha(img: &RgbaImage) -> Vec<u8> {
    const MASKS: u32 = 3;
    let mut out = header(124, img);
    out[16..20].copy_from_slice(&MASKS.to_le_bytes());
    for (at, mask) in [(40, 0x00ff_0000u32), (44, 0x0000_ff00), (48, 0x0000_00ff), (52, 0xff00_0000)] {
        out[at..at + 4].copy_from_slice(&mask.to_le_bytes());
    }
    out[56..60].copy_from_slice(&0x7352_4742u32.to_le_bytes()); // "sRGB"
    out[108..112].copy_from_slice(&4u32.to_le_bytes()); // for photos
    rows(img, &mut out, |p| [p[2], p[1], p[0], p[3]]);
    out
}

/// What both start with: how long this is, the size, one plane and 32 bits for each pixel.
fn header(long: u32, img: &RgbaImage) -> Vec<u8> {
    let (w, h) = img.dimensions();
    let mut out = Vec::with_capacity(long as usize + img.as_raw().len());
    out.resize(long as usize, 0);
    out[0..4].copy_from_slice(&long.to_le_bytes());
    out[4..8].copy_from_slice(&(w as i32).to_le_bytes());
    out[8..12].copy_from_slice(&(h as i32).to_le_bytes());
    out[12..14].copy_from_slice(&1u16.to_le_bytes());
    out[14..16].copy_from_slice(&32u16.to_le_bytes());
    out[20..24].copy_from_slice(&(w * h * 4).to_le_bytes());
    out
}

/// The bottom row comes first.
fn rows(img: &RgbaImage, out: &mut Vec<u8>, pixel: impl Fn(&[u8; 4]) -> [u8; 4]) {
    let row = img.width() as usize * 4;
    for r in img.as_raw().chunks_exact(row.max(4)).rev() {
        out.extend(r.as_chunks::<4>().0.iter().flat_map(&pixel));
    }
}

/// Files, as File Explorer puts them there: where the list starts, that it's in wide letters, and
/// each path with a zero after it, and one more at the end.
pub fn files<'a>(paths: impl IntoIterator<Item = &'a str>) -> Vec<u8> {
    let mut out = vec![0u8; 20];
    out[0] = 20;
    out[16] = 1;
    let letters = paths.into_iter().flat_map(|p| p.encode_utf16().chain([0])).chain([0]);
    out.extend(letters.flat_map(u16::to_le_bytes));
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::Rgba;

    /// Two by two: red and clear over half-clear black and blue.
    fn four() -> RgbaImage {
        let mut i = RgbaImage::from_pixel(2, 2, Rgba([255, 0, 0, 255]));
        i.put_pixel(1, 0, Rgba([0, 0, 0, 0]));
        i.put_pixel(0, 1, Rgba([0, 0, 0, 128]));
        i.put_pixel(1, 1, Rgba([0, 0, 255, 255]));
        i
    }

    /// The pixels again, from the top, as red, green, blue and how solid.
    fn opened(dib: &[u8]) -> RgbaImage {
        let number = |at: usize| u32::from_le_bytes(dib[at..at + 4].try_into().unwrap());
        let (start, w, h) = (number(0) as usize, number(4), number(8));
        assert_eq!(dib.len(), start + (w * h * 4) as usize);
        RgbaImage::from_fn(w, h, |x, y| {
            let at = start + (((h - 1 - y) * w + x) * 4) as usize;
            Rgba([dib[at + 2], dib[at + 1], dib[at], dib[at + 3]])
        })
    }

    #[test]
    fn see_through_parts_are_kept_or_go_on_white() {
        let img = four();
        assert!(see_through(&img) && !see_through(&RgbaImage::from_pixel(1, 1, Rgba([1, 2, 3, 255]))));
        assert_eq!(opened(&with_alpha(&img)), img);
        let plain = opened(&plain(&img));
        assert_eq!(plain.pixels().map(|p| [p[0], p[1], p[2]]).collect::<Vec<_>>(), [[255, 0, 0], [255, 255, 255], [127, 127, 127], [0, 0, 255]]);
    }

    #[test]
    fn files_are_listed_one_after_another() {
        let b = files([r"C:\a.png", r"C:\ä.png"]);
        let text: Vec<u16> = b[20..].as_chunks::<2>().0.iter().map(|c| u16::from_le_bytes(*c)).collect();
        assert_eq!(String::from_utf16(&text).unwrap(), "C:\\a.png\0C:\\ä.png\0\0");
        assert_eq!((b[0], b[16]), (20, 1));
    }
}
