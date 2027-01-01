//! The clipboard: see `platform/mac/clipboard.rs`.

#[cfg(windows)]
pub use real::{copied_files, copy_pictures, count, write_image};
#[cfg(not(windows))]
pub use missing::*;

#[cfg(not(windows))]
mod missing {
    use std::path::PathBuf;

    use image::RgbaImage;

    /// `clipboard::write_image` falls back to the plugin, which works here.
    pub fn write_image(_img: &RgbaImage) -> Result<(), String> {
        Err(super::super::NOT_YET.into())
    }

    /// Always the same: nothing is noticed.
    pub fn count() -> i64 {
        0
    }

    pub fn copied_files() -> Vec<PathBuf> {
        Vec::new()
    }

    pub fn copy_pictures(_paths: &[PathBuf]) -> Result<(), String> {
        Err("Copying several pictures isn't in this version yet".into())
    }
}

#[cfg(windows)]
mod real {
    use std::os::windows::ffi::OsStringExt;
    use std::path::PathBuf;
    use std::time::Duration;

    use image::RgbaImage;
    use windows::Win32::Foundation::{GlobalFree, HANDLE};
    use windows::Win32::System::DataExchange::{CloseClipboard, EmptyClipboard, GetClipboardData, GetClipboardSequenceNumber, OpenClipboard, RegisterClipboardFormatW, SetClipboardData};
    use windows::Win32::System::Memory::{GMEM_MOVEABLE, GlobalAlloc, GlobalLock, GlobalUnlock};
    use windows::Win32::System::Ole::{CF_DIB, CF_DIBV5, CF_HDROP};
    use windows::Win32::UI::Shell::{DragQueryFileW, HDROP};
    use windows::core::w;

    use crate::platform::dib;
    use crate::util::err;

    /// The clipboard, open for this thread until it's dropped.
    struct Open;

    impl Open {
        /// Only one app can have it open. The others are quick, so it's asked for again for a moment.
        fn new() -> Result<Open, String> {
            let mut tries = 0;
            loop {
                // SAFETY: a plain call; dropping `Open` closes it.
                match unsafe { OpenClipboard(None) } {
                    Ok(()) => return Ok(Open),
                    Err(e) if tries == 20 => return Err(format!("another app is using the clipboard: {}", e.message())),
                    Err(_) => tries += 1,
                }
                std::thread::sleep(Duration::from_millis(10));
            }
        }

        fn put(&self, kind: u32, bytes: &[u8]) -> Result<(), String> {
            // SAFETY: the memory is as long as the bytes. It's Windows' once it's on the clipboard, and
            // let go of here if it isn't taken.
            unsafe {
                let memory = GlobalAlloc(GMEM_MOVEABLE, bytes.len()).map_err(err)?;
                let to = GlobalLock(memory);
                if to.is_null() {
                    let _ = GlobalFree(Some(memory));
                    return Err("there's no memory for the copy".into());
                }
                std::ptr::copy_nonoverlapping(bytes.as_ptr(), to.cast::<u8>(), bytes.len());
                let _ = GlobalUnlock(memory);
                if let Err(e) = SetClipboardData(kind, Some(HANDLE(memory.0))) {
                    let _ = GlobalFree(Some(memory));
                    return Err(err(e));
                }
            }
            Ok(())
        }
    }

    impl Drop for Open {
        fn drop(&mut self) {
            // SAFETY: this thread opened it.
            let _ = unsafe { CloseClipboard() };
        }
    }

    /// What's put there, the best first: apps take the first they know.
    fn put(all: &[(u32, Vec<u8>)]) -> Result<(), String> {
        let open = Open::new()?;
        // SAFETY: it's open.
        unsafe { EmptyClipboard() }.map_err(err)?;
        all.iter().try_for_each(|(kind, bytes)| open.put(*kind, bytes))
    }

    /// A picture in each way apps ask for one. `png` is it already as a file.
    fn kinds(img: &RgbaImage, png: Vec<u8>) -> Vec<(u32, Vec<u8>)> {
        // SAFETY: a plain call. It's the name browsers and Office use.
        let mut out = vec![(unsafe { RegisterClipboardFormatW(w!("PNG")) }, png)];
        if dib::see_through(img) {
            out.push((CF_DIBV5.0 as u32, dib::with_alpha(img)));
        }
        out.push((CF_DIB.0 as u32, dib::plain(img)));
        out
    }

    pub fn write_image(img: &RgbaImage) -> Result<(), String> {
        // Made before the clipboard is opened, so other apps don't wait for it.
        put(&kinds(img, crate::capture::encode_png_fast(img)?))
    }

    /// Goes up each time anything is copied, in any app.
    pub fn count() -> i64 {
        // SAFETY: a plain call.
        unsafe { GetClipboardSequenceNumber() as i64 }
    }

    /// The files on the clipboard, when files were copied in File Explorer.
    pub fn copied_files() -> Vec<PathBuf> {
        let Ok(_open) = Open::new() else { return Vec::new() };
        // SAFETY: the list is the clipboard's, which stays open until it has been read.
        unsafe {
            let Ok(list) = GetClipboardData(CF_HDROP.0 as u32) else { return Vec::new() };
            let list = HDROP(list.0);
            (0..DragQueryFileW(list, u32::MAX, None))
                .map(|i| {
                    let mut path = vec![0u16; DragQueryFileW(list, i, None) as usize + 1];
                    let long = DragQueryFileW(list, i, Some(&mut path)) as usize;
                    PathBuf::from(std::ffi::OsString::from_wide(&path[..long]))
                })
                .filter(|p| !p.as_os_str().is_empty())
                .collect()
        }
    }

    /// The files, for apps that paste several, and the first one's picture for the rest.
    pub fn copy_pictures(paths: &[PathBuf]) -> Result<(), String> {
        let names: Vec<_> = paths.iter().map(|p| p.to_string_lossy()).collect();
        let mut all = vec![(CF_HDROP.0 as u32, dib::files(names.iter().map(|n| n.as_ref())))];
        if let Some(img) = paths.first().and_then(|p| image::open(p).ok()) {
            let img = img.to_rgba8();
            all.extend(kinds(&img, crate::capture::encode_png_fast(&img)?));
        }
        put(&all)
    }

    #[cfg(test)]
    mod tests {
        use super::*;
        use windows::Win32::System::Memory::GlobalSize;

        fn on_it(kind: u32) -> Option<Vec<u8>> {
            let _open = Open::new().unwrap();
            unsafe {
                let memory = windows::Win32::Foundation::HGLOBAL(GetClipboardData(kind).ok()?.0);
                let from = GlobalLock(memory).cast::<u8>();
                let bytes = std::slice::from_raw_parts(from, GlobalSize(memory)).to_vec();
                let _ = GlobalUnlock(memory);
                Some(bytes)
            }
        }

        /// There's one clipboard, so this is one test. It's the real one: GitHub's Windows has no user.
        #[test]
        fn pictures_and_files_go_there_and_back() {
            let img = RgbaImage::from_fn(31, 17, |x, y| image::Rgba([x as u8 * 8, y as u8 * 15, 90, if x < 5 { 0 } else { 255 }]));
            let png = unsafe { RegisterClipboardFormatW(w!("PNG")) };
            let before = count();
            write_image(&img).unwrap();
            assert!(count() > before, "the copy is noticed");
            assert_eq!(image::load_from_memory(&on_it(png).unwrap()).unwrap().to_rgba8(), img);
            assert!(on_it(CF_DIBV5.0 as u32).unwrap().starts_with(&dib::with_alpha(&img)));
            assert!(on_it(CF_DIB.0 as u32).unwrap().starts_with(&dib::plain(&img)));
            assert!(copied_files().is_empty());

            let dir = std::env::temp_dir();
            let files: Vec<_> = (0..3).map(|i| dir.join(format!("grab ä {i} {}.png", std::process::id()))).collect();
            for (i, f) in files.iter().enumerate() {
                RgbaImage::new(4 + i as u32, 4).save(f).unwrap();
            }
            copy_pictures(&files).unwrap();
            assert_eq!(copied_files(), files);
            assert_eq!(image::load_from_memory(&on_it(png).unwrap()).unwrap().width(), 4, "the first one's picture");
            let now = count();
            assert_eq!(count(), now, "looking isn't copying");
            for f in files {
                std::fs::remove_file(f).unwrap();
            }
        }
    }
}
