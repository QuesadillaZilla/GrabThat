//! Lossless WebP through Google's own encoder, which packs screenshots into about half the room
//! of a PNG. (The `image` crate's encoder is far weaker.) Every pixel comes back as it was, the
//! ones under see-through parts too.

use libwebp_sys as w;

/// The longest side a WebP can have.
pub const SIDE: u32 = 16_383;

/// Packs `rgba` (four bytes a pixel). None if the encoder gives up, or for a side over `SIDE`.
pub fn pack(rgba: &[u8], width: u32, height: u32) -> Option<Vec<u8>> {
    if width == 0 || height == 0 || width > SIDE || height > SIDE || rgba.len() != width as usize * height as usize * 4 {
        return None;
    }
    let mut config = w::WebPConfig::new().ok()?;
    let mut picture = w::WebPPicture::new().ok()?;
    // SAFETY: both were set up by the library, `rgba` holds height × width × 4 bytes as checked, and
    // the writer outlives the call that writes to it. Everything it allocated is freed below.
    unsafe {
        // 6 of 9: the levels above take seven times as long for 5% less.
        if w::WebPConfigLosslessPreset(&mut config, 6) == 0 {
            return None;
        }
        config.exact = 1;
        picture.use_argb = 1;
        picture.width = width as i32;
        picture.height = height as i32;
        let mut out = std::mem::MaybeUninit::<w::WebPMemoryWriter>::uninit();
        w::WebPMemoryWriterInit(out.as_mut_ptr());
        let mut out = out.assume_init();
        picture.writer = Some(w::WebPMemoryWrite);
        picture.custom_ptr = (&raw mut out).cast();
        let done = w::WebPPictureImportRGBA(&mut picture, rgba.as_ptr(), width as i32 * 4) != 0 && w::WebPEncode(&config, &mut picture) != 0;
        w::WebPPictureFree(&mut picture);
        let bytes = (done && !out.mem.is_null()).then(|| std::slice::from_raw_parts(out.mem, out.size).to_vec());
        w::WebPMemoryWriterClear(&mut out);
        bytes
    }
}

/// Unpacks into `out`, which must be exactly as large as the picture is said to be.
pub fn unpack(webp: &[u8], width: u32, height: u32, out: &mut [u8]) -> bool {
    let (mut iw, mut ih) = (0, 0);
    if width > SIDE || height > SIDE || out.len() != width as usize * height as usize * 4 {
        return false;
    }
    // SAFETY: the library is told how long both slices are, and stays inside them.
    unsafe {
        w::WebPGetInfo(webp.as_ptr(), webp.len(), &mut iw, &mut ih) != 0
            && (iw as u32, ih as u32) == (width, height)
            && !w::WebPDecodeRGBAInto(webp.as_ptr(), webp.len(), out.as_mut_ptr(), out.len(), width as i32 * 4).is_null()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_pixel_comes_back_even_unseen_ones() {
        let (w, h) = (97u32, 61u32);
        let px: Vec<u8> = (0..w * h).flat_map(|i| [(i * 7) as u8, (i / 3) as u8, (i * i) as u8, [0, 128, 255][i as usize % 3]]).collect();
        let packed = pack(&px, w, h).unwrap();
        let mut back = vec![0; px.len()];
        assert!(unpack(&packed, w, h, &mut back));
        assert_eq!(px, back);
        assert!(!unpack(&packed, w, h + 1, &mut vec![0; (w * (h + 1) * 4) as usize]), "not the size it says");
        assert!(!unpack(&packed[..packed.len() / 2], w, h, &mut back), "cut off");
        assert!(!unpack(b"nonsense", w, h, &mut back));
        assert!(pack(&px, w, h + 1).is_none());
    }
}
