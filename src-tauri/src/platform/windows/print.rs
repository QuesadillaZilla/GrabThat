//! Printing: see `platform/mac/print.rs`. Windows' own print window asks what to print on, and the pages
//! that `print::layout` works out are drawn here. That window has no preview, and no place for the
//! Mac's choice of "Real Size", so captures are made to fit.

use std::path::Path;

#[cfg(not(windows))]
use tauri::WebviewWindow;

#[cfg(not(windows))]
use crate::print::Thing;
use crate::util::err;

/// The size a picture had on screen, in points, by what its file says.
pub fn size_of(path: &Path) -> Result<(f64, f64), String> {
    let file = std::fs::read(path).map_err(err)?;
    let (w, h) = image::image_dimensions(path).map_err(err)?;
    let (x, y) = super::super::density::of(&file).unwrap_or((72.0, 72.0));
    Ok((w as f64 * 72.0 / x, h as f64 * 72.0 / y))
}

#[cfg(windows)]
pub use real::show;

#[cfg(not(windows))]
pub fn show(_window: &WebviewWindow, _things: Vec<Thing>, _title: &str) -> Result<(), String> {
    Err("Printing isn't in this version yet".into())
}

#[cfg(windows)]
mod real {
    use std::path::Path;
    use std::sync::atomic::{AtomicBool, Ordering};

    use image::imageops::{FilterType, crop_imm, resize};
    use image::{Rgba, RgbaImage};
    use tauri::WebviewWindow;
    use tauri_plugin_dialog::{DialogExt, MessageDialogKind};
    use windows::Win32::Foundation::{ERROR_CANCELLED, GetLastError, GlobalFree, HGLOBAL, HWND};
    use windows::Win32::Graphics::Gdi::{
        BI_RGB, BITMAPINFO, BITMAPINFOHEADER, CLEARTYPE_QUALITY, CLIP_DEFAULT_PRECIS, CreateFontW, DEFAULT_CHARSET, DEVMODEW, DIB_RGB_COLORS, DM_ORIENTATION, DeleteDC, DeleteObject,
        FF_MODERN, FIXED_PITCH, GetDeviceCaps, HDC, LOGPIXELSX, LOGPIXELSY, OUT_DEFAULT_PRECIS, PHYSICALHEIGHT, PHYSICALOFFSETX, PHYSICALOFFSETY, PHYSICALWIDTH, SRCCOPY, SelectObject,
        SetBkMode, SetTextColor, StretchDIBits, TRANSPARENT, TextOutW,
    };
    use windows::Win32::Storage::Xps::{AbortDoc, DOCINFOW, EndDoc, EndPage, StartDocW, StartPage};
    use windows::Win32::System::Com::{COINIT_APARTMENTTHREADED, CoInitializeEx, CoUninitialize};
    use windows::Win32::System::Memory::{GlobalLock, GlobalUnlock};
    use windows::Win32::UI::Controls::Dialogs::{
        PD_ALLPAGES, PD_HIDEPRINTTOFILE, PD_NOCURRENTPAGE, PD_NOSELECTION, PD_PAGENUMS, PD_RESULT_PRINT, PD_RETURNDC, PD_RETURNDEFAULT, PD_USEDEVMODECOPIESANDCOLLATE, PRINTDLGEXW,
        PRINTPAGERANGE, PrintDlgExW, START_PAGE_GENERAL,
    };
    use windows::core::{HSTRING, PCWSTR, w};

    use crate::print::{LINE, MARGIN, Page, Part, TYPE, Thing, layout, sideways};
    use crate::util::err;

    /// More dots to an inch than this can't be seen in a picture, and make a job very large.
    const SHARP: f64 = 300.0;

    /// A printer, or a picture in the tests: how big its paper is and where it can print, in dots.
    struct Paper {
        dc: HDC,
        /// Dots to a point, across and down.
        dots: (f64, f64),
        /// The paper, in points.
        size: (f64, f64),
        /// Where the printer starts, in dots from the paper's corner.
        start: (f64, f64),
    }

    impl Paper {
        unsafe fn of(dc: HDC) -> Paper {
            let ask = |what| unsafe { GetDeviceCaps(Some(dc), what) } as f64;
            let dots = (ask(LOGPIXELSX).max(1.0) / 72.0, ask(LOGPIXELSY).max(1.0) / 72.0);
            Paper { dc, dots, size: (ask(PHYSICALWIDTH) / dots.0, ask(PHYSICALHEIGHT) / dots.1), start: (ask(PHYSICALOFFSETX), ask(PHYSICALOFFSETY)) }
        }

        /// The room inside the margins.
        fn room(&self) -> (f64, f64) {
            ((self.size.0 - 2.0 * MARGIN).max(72.0), (self.size.1 - 2.0 * MARGIN).max(72.0))
        }

        /// A place inside the margins, in the printer's dots.
        fn at(&self, x: f64, y: f64) -> (i32, i32) {
            (((MARGIN + x) * self.dots.0 - self.start.0).round() as i32, ((MARGIN + y) * self.dots.1 - self.start.1).round() as i32)
        }

        fn draw(&self, things: &[Thing], page: &Page, held: &mut Option<(usize, RgbaImage)>) -> Result<(), String> {
            match &page.part {
                Part::Text(lines) => self.text(lines),
                Part::Picture { from: [x, y, w, h], scale } => {
                    let Thing::Picture { path, w: whole_w, h: whole_h, .. } = &things[page.thing] else { return Ok(()) };
                    // Kept, as one often takes several pages.
                    if held.as_ref().is_none_or(|(of, _)| *of != page.thing) {
                        *held = Some((page.thing, image::open(path).map_err(err)?.to_rgba8()));
                    }
                    let Some((_, img)) = held else { return Ok(()) };
                    let (px, py) = (img.width() as f64 / whole_w, img.height() as f64 / whole_h);
                    let edge = |v: f64, by: f64, most: u32| ((v * by).round() as u32).min(most);
                    let (left, top) = (edge(*x, px, img.width()), edge(*y, py, img.height()));
                    let (right, bottom) = (edge(x + w, px, img.width()), edge(y + h, py, img.height()));
                    if right <= left || bottom <= top {
                        return Ok(());
                    }
                    let (pw, ph) = self.room();
                    let size = (w * scale, h * scale);
                    // One on its own is in the middle; one over several pages starts at the corner.
                    let (over, down) = if page.alone { ((pw - size.0) / 2.0, (ph - size.1) / 2.0) } else { (0.0, 0.0) };
                    let (over, down) = (over.max(0.0), down.max(0.0));
                    let (a, b) = (self.at(over, down), self.at(over + size.0, down + size.1));
                    let part = crop_imm(img, left, top, right - left, bottom - top);
                    // Sized here, as printers don't smooth what they enlarge.
                    let dots = |long: f64, dots: f64| ((long * dots.min(SHARP / 72.0)).round() as u32).max(1);
                    let part = resize(&*part, dots(size.0, self.dots.0), dots(size.1, self.dots.1), FilterType::CatmullRom);
                    self.picture(&part, a, (b.0 - a.0, b.1 - a.1))
                }
            }
        }

        fn text(&self, lines: &[String]) -> Result<(), String> {
            // SAFETY: the font is let go of once the printer no longer has it.
            unsafe {
                let tall = -(TYPE * self.dots.1).round() as i32;
                let font = CreateFontW(tall, 0, 0, 0, 400, 0, 0, 0, DEFAULT_CHARSET, OUT_DEFAULT_PRECIS, CLIP_DEFAULT_PRECIS, CLEARTYPE_QUALITY, (FIXED_PITCH.0 | FF_MODERN.0) as u32, w!("Consolas"));
                let before = SelectObject(self.dc, font.into());
                SetBkMode(self.dc, TRANSPARENT);
                SetTextColor(self.dc, windows::Win32::Foundation::COLORREF(0));
                let mut ok = true;
                for (i, line) in lines.iter().enumerate().filter(|(_, l)| !l.is_empty()) {
                    let (x, y) = self.at(0.0, i as f64 * LINE);
                    let letters: Vec<u16> = line.encode_utf16().collect();
                    ok &= TextOutW(self.dc, x, y, &letters).as_bool();
                }
                SelectObject(self.dc, before);
                let _ = DeleteObject(font.into());
                if ok { Ok(()) } else { Err("the printer didn't take the text".into()) }
            }
        }

        fn picture(&self, img: &RgbaImage, (x, y): (i32, i32), (w, h): (i32, i32)) -> Result<(), String> {
            let (iw, ih) = (img.width() as i32, img.height() as i32);
            // Blue first, and what's see-through on white paper.
            let on_white = |c: u8, a: u8| ((c as u32 * a as u32 + 255 * (255 - a as u32) + 127) / 255) as u8;
            let bytes: Vec<u8> = img.pixels().flat_map(|&Rgba([r, g, b, a])| [on_white(b, a), on_white(g, a), on_white(r, a), 0]).collect();
            let head = BITMAPINFOHEADER { biSize: size_of::<BITMAPINFOHEADER>() as u32, biWidth: iw, biHeight: -ih, biPlanes: 1, biBitCount: 32, biCompression: BI_RGB.0, ..Default::default() };
            let info = BITMAPINFO { bmiHeader: head, ..Default::default() };
            // SAFETY: the bytes are the size that `info` says, and outlive the call.
            let rows = unsafe { StretchDIBits(self.dc, x, y, w, h, 0, 0, iw, ih, Some(bytes.as_ptr().cast()), &info, DIB_RGB_COLORS, SRCCOPY) };
            if rows != 0 { Ok(()) } else { Err("the printer didn't take the picture".into()) }
        }
    }

    /// Prints the pages that are wanted, or all if none are named. `to` is a file, for a printer that
    /// makes one; without it that printer asks.
    fn print(dc: HDC, things: &[Thing], title: &str, wanted: &[PRINTPAGERANGE], to: Option<&Path>) -> Result<(), String> {
        // SAFETY: the strings outlive the job, and the printer is there until the caller lets it go.
        unsafe {
            let paper = Paper::of(dc);
            let pages = layout(things, paper.room(), false);
            let (name, file) = (HSTRING::from(title), to.map(HSTRING::from));
            let about = DOCINFOW { cbSize: size_of::<DOCINFOW>() as i32, lpszDocName: PCWSTR(name.as_ptr()), lpszOutput: file.as_ref().map_or(PCWSTR::null(), |f| PCWSTR(f.as_ptr())), ..Default::default() };
            if StartDocW(dc, &about) <= 0 {
                // Asked for a file's name, and called off there.
                return if GetLastError() == ERROR_CANCELLED { Ok(()) } else { Err("the printer didn't start".into()) };
            }
            let mut held = None;
            for (i, page) in pages.iter().enumerate() {
                let number = i as u32 + 1;
                if !wanted.is_empty() && !wanted.iter().any(|r| (r.nFromPage..=r.nToPage).contains(&number)) {
                    continue;
                }
                let done = if StartPage(dc) > 0 { paper.draw(things, page, &mut held) } else { Err("the printer stopped".into()) };
                if let Err(e) = done.and_then(|()| if EndPage(dc) > 0 { Ok(()) } else { Err("the printer stopped".into()) }) {
                    AbortDoc(dc);
                    return Err(e);
                }
            }
            if EndDoc(dc) > 0 { Ok(()) } else { Err("the printer didn't finish".into()) }
        }
    }

    /// What the print window starts with and answers. Let go of when it's dropped.
    struct Asked(PRINTDLGEXW);

    impl Drop for Asked {
        fn drop(&mut self) {
            // SAFETY: Windows made these, and they're the caller's to let go of.
            unsafe {
                if !self.0.hDC.is_invalid() {
                    let _ = DeleteDC(self.0.hDC);
                }
                for memory in [self.0.hDevMode, self.0.hDevNames] {
                    if !memory.is_invalid() {
                        let _ = GlobalFree(Some(memory));
                    }
                }
            }
        }
    }

    impl Asked {
        fn new(on: HWND) -> Asked {
            Asked(PRINTDLGEXW { lStructSize: size_of::<PRINTDLGEXW>() as u32, hwndOwner: on, nStartPage: START_PAGE_GENERAL, ..Default::default() })
        }

        /// The usual printer, turned on its side if that suits the captures. There may be no printer.
        unsafe fn usual(on: HWND, things: &[Thing]) -> Option<Asked> {
            unsafe {
                let mut asked = Asked::new(on);
                asked.0.Flags = PD_RETURNDEFAULT | PD_RETURNDC;
                PrintDlgExW(&mut asked.0).ok()?;
                if asked.0.hDC.is_invalid() {
                    return None;
                }
                let wide = sideways(things, Paper::of(asked.0.hDC).room());
                let _ = DeleteDC(std::mem::take(&mut asked.0.hDC));
                if wide {
                    turn(asked.0.hDevMode);
                }
                Some(asked)
            }
        }
    }

    unsafe fn turn(settings: HGLOBAL) {
        const LANDSCAPE: i16 = 2;
        unsafe {
            let mode = GlobalLock(settings).cast::<DEVMODEW>();
            if !mode.is_null() {
                (*mode).dmFields |= DM_ORIENTATION;
                (*mode).Anonymous1.Anonymous1.dmOrientation = LANDSCAPE;
                let _ = GlobalUnlock(settings);
            }
        }
    }

    /// Asks, and prints. Comes back when it's printed or called off.
    fn ask_and_print(on: HWND, things: &[Thing], title: &str) -> Result<(), String> {
        // SAFETY: what Windows is given to fill in outlives the call.
        unsafe {
            let mut asked = Asked::usual(on, things).unwrap_or_else(|| Asked::new(on));
            let mut ranges = [PRINTPAGERANGE::default(); 16];
            let p = &mut asked.0;
            p.Flags = PD_ALLPAGES | PD_RETURNDC | PD_USEDEVMODECOPIESANDCOLLATE | PD_NOSELECTION | PD_NOCURRENTPAGE | PD_HIDEPRINTTOFILE;
            p.nMaxPageRanges = ranges.len() as u32;
            p.lpPageRanges = ranges.as_mut_ptr();
            p.nMinPage = 1;
            p.nMaxPage = 9999; // how many there are depends on the paper
            p.nCopies = 1;
            PrintDlgExW(p).map_err(|e| e.message())?;
            if p.dwResultAction != PD_RESULT_PRINT {
                return Ok(());
            }
            let wanted = if p.Flags.contains(PD_PAGENUMS) { &ranges[..(p.nPageRanges as usize).min(ranges.len())] } else { &[] };
            print(p.hDC, things, title, wanted, None)
        }
    }

    /// Opens the print window over `window`, on a thread of its own, so the rest of the app keeps going
    /// while it's open.
    pub fn show(window: &WebviewWindow, things: Vec<Thing>, title: &str) -> Result<(), String> {
        static OPEN: AtomicBool = AtomicBool::new(false);
        let on = window.hwnd().map_err(err)?.0 as isize;
        if OPEN.swap(true, Ordering::SeqCst) {
            return Ok(()); // it's open already
        }
        let (app, window, title) = (tauri::Manager::app_handle(window).clone(), window.clone(), title.to_string());
        std::thread::spawn(move || {
            // SAFETY: undone at the end, on the same thread.
            let ready = unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED) }.is_ok();
            let done = ask_and_print(HWND(on as _), &things, &title);
            if ready {
                unsafe { CoUninitialize() };
            }
            OPEN.store(false, Ordering::SeqCst);
            if let Err(e) = done {
                log::error!("printing failed: {e}");
                app.dialog().message(format!("It couldn't be printed: {e}")).title("GrabThat").kind(MessageDialogKind::Error).parent(&window).show(|_| {});
            }
        });
        Ok(())
    }

    #[cfg(test)]
    mod tests {
        use super::*;
        use std::path::PathBuf;
        use windows::Win32::Graphics::Gdi::{CreateCompatibleDC, CreateDCW, CreateDIBSection, GdiFlush};

        fn things(name: &str) -> (Vec<Thing>, PathBuf) {
            let file = std::env::temp_dir().join(format!("print {name} {}.png", std::process::id()));
            // Blue, with a see-through half.
            RgbaImage::from_fn(200, 100, |x, _| Rgba([0, 0, 255, if x < 100 { 255 } else { 0 }])).save(&file).unwrap();
            (vec![Thing::read(&file).unwrap(), Thing::Text("Grabbed text\nand more".into())], file)
        }

        /// Draws on a picture as if it were Letter paper at 144 dots to an inch, with a printer that starts
        /// 10 dots in.
        #[test]
        fn pages_are_drawn_where_they_should_be() {
            let (things, file) = things("drawn");
            let (w, h) = (1224, 1584);
            unsafe {
                let dc = CreateCompatibleDC(None);
                let head = BITMAPINFOHEADER { biSize: size_of::<BITMAPINFOHEADER>() as u32, biWidth: w, biHeight: -h, biPlanes: 1, biBitCount: 32, ..Default::default() };
                let mut bits = std::ptr::null_mut();
                let map = CreateDIBSection(Some(dc), &BITMAPINFO { bmiHeader: head, ..Default::default() }, DIB_RGB_COLORS, &mut bits, None, 0).unwrap();
                SelectObject(dc, map.into());
                let all = std::slice::from_raw_parts_mut(bits.cast::<[u8; 4]>(), (w * h) as usize);
                let paper = Paper { dc, dots: (2.0, 2.0), size: (612.0, 792.0), start: (10.0, 10.0) };
                let pages = layout(&things, paper.room(), false);
                assert_eq!(pages.len(), 2);

                all.fill([255; 4]);
                paper.draw(&things, &pages[0], &mut None).unwrap();
                let _ = GdiFlush();
                let at = |x: i32, y: i32| { let p = all[(y * w + x) as usize]; [p[2], p[1], p[0]] };
                // 200 by 100 points, in the middle of the paper: from 206, 346 points, less the 10 dots.
                assert_eq!(at(412 - 10 + 4, 692 - 10 + 4), [0, 0, 255]);
                assert_eq!(at(412 - 10 - 4, 692 - 10 + 4), [255; 3]);
                assert_eq!(at(412 - 10 + 300, 692 - 10 + 50), [255; 3], "see-through is paper, not black");

                all.fill([255; 4]);
                paper.draw(&things, &pages[1], &mut None).unwrap();
                let _ = GdiFlush();
                let ink: Vec<_> = (0..w * h).filter(|&i| all[i as usize][1] < 100).map(|i| (i % w, i / w)).collect();
                assert!(ink.len() > 200, "{} dots of ink", ink.len());
                let (left, top) = (ink.iter().map(|p| p.0).min().unwrap(), ink.iter().map(|p| p.1).min().unwrap());
                assert!((62..72).contains(&left) && (62..80).contains(&top), "it starts at {left}, {top}");
                let _ = (DeleteDC(dc), DeleteObject(map.into()));
            }
            std::fs::remove_file(file).unwrap();
        }

        /// Windows' own PDF printer, if it's there, makes a real file without asking.
        #[test]
        fn a_printer_takes_the_pages() {
            let (things, file) = things("printed");
            let dc = unsafe { CreateDCW(w!("WINSPOOL"), w!("Microsoft Print to PDF"), PCWSTR::null(), None) };
            if dc.is_invalid() {
                println!("there's no PDF printer here, so it wasn't tried");
                return;
            }
            let pdf = std::env::temp_dir().join(format!("grabthat {}.pdf", std::process::id()));
            print(dc, &things, "Test", &[], Some(&pdf)).unwrap();
            let _ = unsafe { DeleteDC(dc) };
            let started = std::time::Instant::now();
            let made = loop {
                let bytes = std::fs::read(&pdf).unwrap_or_default();
                if bytes.ends_with(b"%%EOF") || bytes.ends_with(b"%%EOF\n") || bytes.ends_with(b"%%EOF\r\n") || started.elapsed().as_secs() > 30 {
                    break bytes;
                }
                std::thread::sleep(std::time::Duration::from_millis(200));
            };
            println!("the PDF is {} bytes", made.len());
            assert!(made.starts_with(b"%PDF"), "{} bytes", made.len());
            let _ = (std::fs::remove_file(pdf), std::fs::remove_file(file));
        }
    }
}
