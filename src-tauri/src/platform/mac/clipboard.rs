//! A Mac's clipboard: pictures, files, and noticing that something was copied.

use std::path::PathBuf;

use image::RgbaImage;
use objc2::runtime::ProtocolObject;
use objc2_app_kit::{NSPasteboard, NSPasteboardItem};
use objc2_foundation::{NSArray, NSData, NSString, NSURL};

/// Puts an image on the clipboard.
pub fn write_image(img: &RgbaImage) -> Result<(), String> {
    mapped::write(&NSPasteboard::generalPasteboard(), img)
}

/// Goes up each time anything is copied, in any app.
pub fn count() -> i64 {
    NSPasteboard::generalPasteboard().changeCount() as i64
}

/// The files on the clipboard, when files were copied in Finder.
pub fn copied_files() -> Vec<PathBuf> {
    files_on(&NSPasteboard::generalPasteboard())
}

/// Puts picture files on the clipboard: each one as a file, for apps that paste several, and
/// as its picture.
pub fn copy_pictures(paths: &[PathBuf]) -> Result<(), String> {
    put_pictures(&NSPasteboard::generalPasteboard(), paths)
}

fn put_pictures(board: &NSPasteboard, paths: &[PathBuf]) -> Result<(), String> {
    let mut items = Vec::new();
    for path in paths {
        let item = NSPasteboardItem::new();
        let url = NSURL::fileURLWithPath(&NSString::from_str(&path.to_string_lossy()));
        let url = url.absoluteString().ok_or("the file has no address")?;
        item.setString_forType(&url, &NSString::from_str("public.file-url"));
        let kind = match path.extension().and_then(|e| e.to_str()) {
            Some("png") => Some("public.png"),
            Some("jpg" | "jpeg") => Some("public.jpeg"),
            _ => None,
        };
        if let Some(kind) = kind {
            let bytes = std::fs::read(path).map_err(crate::util::err)?;
            item.setData_forType(&NSData::with_bytes(&bytes), &NSString::from_str(kind));
        }
        items.push(ProtocolObject::from_retained(item));
    }
    board.clearContents();
    if board.writeObjects(&NSArray::from_retained_slice(&items)) { Ok(()) } else { Err("the clipboard didn't take them".into()) }
}

fn files_on(board: &NSPasteboard) -> Vec<PathBuf> {
    let Some(items) = board.pasteboardItems() else { return Vec::new() };
    let kind = NSString::from_str("public.file-url");
    items
        .iter()
        .filter_map(|i| i.stringForType(&kind))
        .filter_map(|s| NSURL::URLWithString(&s))
        // Finder may refer to a file by number; this gives its path.
        .filter_map(|u| u.filePathURL().and_then(|u| u.path()))
        .map(|p| p.to_string().into())
        .collect()
}

/// The image without keeping it in memory.
///
/// macOS holds on to a copy of what an app puts on the clipboard, in that app, until another app
/// copies something: over 50 MB for a scrolling capture. Given the same bytes from a file it has
/// mapped, that copy costs nothing. Other apps get exactly what they did.
mod mapped {
    use std::os::unix::fs::DirBuilderExt;
    use std::path::Path;
    use std::sync::atomic::{AtomicU64, Ordering};

    use image::RgbaImage;
    use objc2::rc::{Retained, autoreleasepool};
    use objc2_app_kit::{NSPasteboard, NSPasteboardTypeTIFF};
    use objc2_core_foundation::{CFString, CFURL};
    use objc2_core_graphics::{CGBitmapInfo, CGColorRenderingIntent, CGColorSpace, CGDataProvider, CGImage, CGImageAlphaInfo};
    use objc2_foundation::{NSData, NSDataReadingOptions, NSString};
    use objc2_image_io::CGImageDestination;

    use crate::util::err;

    pub fn write(to: &NSPasteboard, img: &RgbaImage) -> Result<(), String> {
        autoreleasepool(|_| {
            let data = tiff(img)?;
            to.clearContents();
            // SAFETY: a constant of AppKit's.
            if to.setData_forType(Some(&data), unsafe { NSPasteboardTypeTIFF }) { Ok(()) } else { Err("the clipboard refused it".into()) }
        })
    }

    /// The image as macOS itself would put it on the clipboard, in a file that has no name any
    /// more. It's written straight there: a copy made in memory first would stay counted as the
    /// app's after it's freed, over 20 MB for each full screen.
    fn tiff(img: &RgbaImage) -> Result<Retained<NSData>, String> {
        static NEXT: AtomicU64 = AtomicU64::new(0);
        // A folder only this user can look in, for the moment the file has a name.
        let dir = std::env::temp_dir().join(format!("grabthat-copy-{}-{}", std::process::id(), NEXT.fetch_add(1, Ordering::Relaxed)));
        std::fs::DirBuilder::new().mode(0o700).create(&dir).map_err(err)?;
        let file = dir.join("copy.tiff");
        let data = write_tiff(img, &file).and_then(|()| {
            NSData::dataWithContentsOfFile_options_error(&NSString::from_str(&file.to_string_lossy()), NSDataReadingOptions::MappedAlways)
                .map_err(|e| e.localizedDescription().to_string())
        });
        std::fs::remove_dir_all(&dir).map_err(err)?;
        data
    }

    fn write_tiff(img: &RgbaImage, file: &Path) -> Result<(), String> {
        let (w, h) = (img.width() as usize, img.height() as usize);
        let raw = img.as_raw();
        // SAFETY: the provider borrows `raw`, which outlives the image: that is gone, and written
        // out, before this returns.
        let provider = unsafe { CGDataProvider::with_data(std::ptr::null_mut(), raw.as_ptr().cast(), raw.len(), None) }.ok_or("no data provider")?;
        let space = CGColorSpace::new_device_rgb().ok_or("no RGB color space")?;
        let cg = unsafe {
            CGImage::new(w, h, 8, 32, w * 4, Some(&space), CGBitmapInfo(CGImageAlphaInfo::Last.0), Some(&provider), std::ptr::null(), false, CGColorRenderingIntent::RenderingIntentDefault)
        }
        .ok_or("could not create the image")?;
        let url = CFURL::from_file_path(file).ok_or("no address for the file")?;
        // SAFETY: one image is promised and one is added.
        unsafe {
            let out = CGImageDestination::with_url(&url, &CFString::from_static_str("public.tiff"), 1, None).ok_or("could not start the TIFF")?;
            out.add_image(&cg, None);
            if out.finalize() { Ok(()) } else { Err("could not write it as TIFF".into()) }
        }
    }

    #[cfg(test)]
    mod tests {
        use super::*;
        use objc2::AnyThread;
        use objc2::runtime::ProtocolObject;
        use objc2_app_kit::NSImage;
        use objc2_foundation::{NSArray, NSSize};

        #[test]
        fn the_clipboard_gets_the_same_bytes_as_from_macos() {
            let img = RgbaImage::from_fn(301, 97, |x, y| image::Rgba([x as u8, y as u8, (x * y) as u8, if x < 9 { 90 } else { 255 }]));
            // Clipboards of the test's own, not the user's.
            let (ours, theirs) = (NSPasteboard::pasteboardWithUniqueName(), NSPasteboard::pasteboardWithUniqueName());
            write(&ours, &img).unwrap();
            let raw = img.as_raw();
            let provider = unsafe { CGDataProvider::with_data(std::ptr::null_mut(), raw.as_ptr().cast(), raw.len(), None) }.unwrap();
            let cg = unsafe {
                CGImage::new(301, 97, 8, 32, 301 * 4, Some(&CGColorSpace::new_device_rgb().unwrap()), CGBitmapInfo(CGImageAlphaInfo::Last.0), Some(&provider), std::ptr::null(), false, CGColorRenderingIntent::RenderingIntentDefault)
            }
            .unwrap();
            let image = NSImage::initWithCGImage_size(NSImage::alloc(), &cg, NSSize::new(301.0, 97.0));
            theirs.clearContents();
            assert!(theirs.writeObjects(&NSArray::from_retained_slice(&[ProtocolObject::from_retained(image)])));
            let read = |p: &NSPasteboard| p.dataForType(unsafe { NSPasteboardTypeTIFF }).unwrap().to_vec();
            assert!(read(&ours) == read(&theirs));
            assert_eq!(ours.types().unwrap(), theirs.types().unwrap());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn several_pictures_go_on_the_clipboard_together() {
        let dir = std::env::temp_dir();
        let files: Vec<_> = (0..3).map(|i| dir.join(format!("grab {i} {}.png", std::process::id()))).collect();
        for (i, f) in files.iter().enumerate() {
            image::RgbaImage::new(4 + i as u32, 4).save(f).unwrap();
        }
        // A clipboard of our own, so the user's is left alone.
        let board = NSPasteboard::pasteboardWithUniqueName();
        put_pictures(&board, &files).unwrap();
        assert_eq!(files_on(&board).len(), 3);
        let widths: Vec<u32> = board
            .pasteboardItems()
            .unwrap()
            .iter()
            .map(|i| image::load_from_memory(&i.dataForType(&NSString::from_str("public.png")).unwrap().to_vec()).unwrap().width())
            .collect();
        assert_eq!(widths, [4, 5, 6]);
        for f in files {
            std::fs::remove_file(f).unwrap();
        }
    }

    #[test]
    fn reads_files_copied_in_finder() {
        let file = std::env::temp_dir().join(format!("Snap märk {}.png", std::process::id()));
        std::fs::write(&file, b"x").unwrap();
        let url = NSURL::fileURLWithPath(&NSString::from_str(&file.to_string_lossy()));
        // A clipboard of our own, so the user's is left alone.
        let board = NSPasteboard::pasteboardWithUniqueName();
        let kind = NSString::from_str("public.file-url");
        // As a path, and by number as Finder may give it.
        for u in [url.clone(), url.fileReferenceURL().unwrap()] {
            board.clearContents();
            board.setString_forType(&u.absoluteString().unwrap(), &kind);
            let got = files_on(&board);
            assert_eq!(got.len(), 1);
            // The same file; macOS may spell "ä" differently in the path.
            assert_eq!(got[0].canonicalize().unwrap(), file.canonicalize().unwrap());
        }
        board.clearContents();
        board.setString_forType(&NSString::from_str("hello"), &NSString::from_str("public.utf8-plain-text"));
        assert!(files_on(&board).is_empty());
        std::fs::remove_file(&file).unwrap();
    }
}
