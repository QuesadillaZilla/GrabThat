//! Reading text: see `platform/mac/text.rs`. `Windows.Media.Ocr` reads on the PC itself, in the
//! languages added in Windows' settings. It gives words and not letters (`platform/spans.rs`).

use std::ops::Range;

use image::RgbaImage;

use super::super::{Effort, spans};
use crate::ocr::Piece;

pub struct Seen {
    pub text: String,
    pub area: spans::Area,
    line: spans::Line,
}

impl Seen {
    pub fn part(&self, range: &Range<usize>) -> Option<spans::Area> {
        self.line.part(range)
    }
}

impl From<spans::Line> for Seen {
    fn from(line: spans::Line) -> Seen {
        Seen { text: line.text.clone(), area: line.area, line }
    }
}

#[cfg(not(windows))]
pub fn read(_img: &RgbaImage, _piece: Piece, _effort: Effort) -> Result<Vec<Seen>, String> {
    Err("Reading text isn't in this version yet".into())
}

/// Reads the text in one piece of an image: as it is when it's quick, and enlarged when it's careful.
#[cfg(windows)]
pub fn read(img: &RgbaImage, p: Piece, effort: Effort) -> Result<Vec<Seen>, String> {
    use image::imageops::{FilterType, crop_imm, resize};
    use windows::Graphics::Imaging::{BitmapPixelFormat, SoftwareBitmap};
    use windows::Media::Ocr::OcrEngine;
    use windows::Storage::Streams::DataWriter;

    let failed = |e: windows::core::Error| format!("Windows couldn't read the text: {}", e.message());
    // Having no language for it isn't told apart from other trouble, so the list is asked too.
    let engine = OcrEngine::TryCreateFromUserProfileLanguages().or_else(|e| {
        let first = OcrEngine::AvailableRecognizerLanguages().and_then(|l| l.GetAt(0)).map_err(|_| e)?;
        OcrEngine::TryCreateFromLanguage(&first)
    });
    let engine = engine.map_err(|_| "Windows has no language to read text with. Add one in Windows Settings, under Time & language.".to_string())?;

    let most = OcrEngine::MaxImageDimension().map_err(failed)? as usize;
    let by = match effort {
        Effort::Careful => spans::enlarge(p.w, p.h, most),
        Effort::Quick => spans::enlarge(p.w, p.h, most).min(1.0),
    };
    let piece = crop_imm(img, p.x as u32, p.y as u32, p.w as u32, p.h as u32);
    let mut pixels = if by == 1.0 {
        piece.to_image()
    } else {
        let side = |v: usize| ((v as f64 * by) as u32).max(1);
        resize(&*piece, side(p.w), side(p.h), FilterType::Triangle)
    };
    let (w, h) = pixels.dimensions();
    for px in pixels.pixels_mut() {
        // Blue first, and nothing see-through, as on a Mac.
        px.0 = [px[2], px[1], px[0], 255];
    }

    let found = (|| {
        let writer = DataWriter::new()?;
        writer.WriteBytes(pixels.as_raw())?;
        let bitmap = SoftwareBitmap::CreateCopyFromBuffer(&writer.DetachBuffer()?, BitmapPixelFormat::Bgra8, w as i32, h as i32)?;
        let result = engine.RecognizeAsync(&bitmap)?.join()?;
        // There's none when it couldn't tell, such as for a picture with no text.
        let angle = result.TextAngle().and_then(|a| a.Value()).unwrap_or(0.0);
        let (w, h) = (w as f64, h as f64);
        let mut out = Vec::new();
        for line in result.Lines()? {
            let mut words = Vec::new();
            for word in line.Words()? {
                let r = word.BoundingRect()?;
                words.push((word.Text()?.to_string(), (r.X as f64, r.Y as f64, r.Width as f64, r.Height as f64)));
            }
            // Put in lines while they're straight, and where they really are after that.
            out.extend(spans::lines(words, 1.0).into_iter().map(|l| l.moved(|a| {
                let (x, y, aw, ah) = spans::tilted(a, angle, (w, h));
                (x / w, y / h, aw / w, ah / h)
            })));
        }
        Ok(out)
    })()
    .map_err(failed)?;
    Ok(found.into_iter().map(Seen::from).collect())
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;
    use windows::Win32::Foundation::COLORREF;
    use windows::Win32::Graphics::Gdi::*;
    use windows::core::HSTRING;

    /// Black text on white, as Windows itself draws it, with its top left at 20, 20.
    fn written(rows: &[&str], tall: i32) -> RgbaImage {
        let (w, h) = (700, 40 + rows.len() as i32 * tall * 2);
        // SAFETY: what's made here is let go of here, and `bits` holds w × h × 4 bytes until then.
        unsafe {
            let dc = CreateCompatibleDC(None);
            let head = BITMAPINFOHEADER { biSize: size_of::<BITMAPINFOHEADER>() as u32, biWidth: w, biHeight: -h, biPlanes: 1, biBitCount: 32, ..Default::default() };
            let mut bits = std::ptr::null_mut();
            let map = CreateDIBSection(Some(dc), &BITMAPINFO { bmiHeader: head, ..Default::default() }, DIB_RGB_COLORS, &mut bits, None, 0).unwrap();
            let all = std::slice::from_raw_parts_mut(bits.cast::<u8>(), (w * h * 4) as usize);
            all.fill(255);
            let font = CreateFontW(-tall, 0, 0, 0, 400, 0, 0, 0, DEFAULT_CHARSET, OUT_DEFAULT_PRECIS, CLIP_DEFAULT_PRECIS, CLEARTYPE_QUALITY, 0, &HSTRING::from("Segoe UI"));
            let before = (SelectObject(dc, map.into()), SelectObject(dc, font.into()));
            SetTextColor(dc, COLORREF(0));
            for (i, row) in rows.iter().enumerate() {
                let text: Vec<u16> = row.encode_utf16().collect();
                assert!(TextOutW(dc, 20, 20 + i as i32 * tall * 2, &text).as_bool());
            }
            let _ = GdiFlush();
            let img = RgbaImage::from_fn(w as u32, h as u32, |x, y| {
                let i = (y as usize * w as usize + x as usize) * 4;
                image::Rgba([all[i + 2], all[i + 1], all[i], 255])
            });
            SelectObject(dc, before.1);
            SelectObject(dc, before.0);
            let _ = (DeleteObject(font.into()), DeleteObject(map.into()), DeleteDC(dc));
            img
        }
    }

    /// 12, 15 and 18 pixels are what Windows' own text is at 100%, 125% and 150%. What Smart Redact
    /// misses stays readable, so it's tried at each.
    #[test]
    fn it_reads_small_text_and_hides_all_of_what_is_private() {
        for tall in [12, 15, 18] {
            let img = written(&["Your order is on its way", "sam@example.com", "Call (555) 010-0142 today"], tall);
            let text = crate::ocr::layout(&crate::ocr::recognize(&img, crate::ocr::For::Person).unwrap());
            println!("{tall} px: {text:?}");
            assert!(text.contains("Your order is on its way"), "{tall} px: {text:?}");

            let found = crate::ocr::find_sensitive(&img).unwrap();
            println!("{found:?}");
            assert_eq!(found.len(), 2, "{tall} px: {found:?}");
            // The address is alone on its row, so all of the ink there must be inside the box.
            let f = found.iter().find(|f| f.text.contains('@')).unwrap();
            let row = 20 + tall as u32 * 2;
            for (x, y, p) in img.enumerate_pixels().filter(|(_, y, _)| (row..row + tall as u32 * 2).contains(y)) {
                let inside = (x as f64) >= f.x - 2.0 && (x as f64) < f.x + f.w + 2.0 && (y as f64) >= f.y - 2.0 && (y as f64) < f.y + f.h + 2.0;
                assert!(inside || p[1] > 128, "{tall} px: ink at {x}, {y} is outside {f:?}");
            }
        }
    }

    #[test]
    fn an_empty_picture_has_no_text() {
        let img = RgbaImage::from_pixel(300, 200, image::Rgba([255; 4]));
        assert!(crate::ocr::recognize(&img, crate::ocr::For::Library).unwrap().is_empty());
    }
}
