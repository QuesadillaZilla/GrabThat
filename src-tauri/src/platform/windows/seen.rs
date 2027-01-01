//! The windows on the screen, the apps they belong to, and pictures Windows draws: icons and the pointer.

use std::collections::HashMap;
use std::ffi::c_void;
use std::path::Path;
use std::sync::Mutex;

use image::RgbaImage;
use windows::Win32::Foundation::{CloseHandle, HWND, LPARAM, RECT, SIZE};
use windows::Win32::Graphics::Dwm::{DWMWA_CLOAKED, DWMWA_EXTENDED_FRAME_BOUNDS, DwmGetWindowAttribute};
use windows::Win32::Graphics::Gdi::{
    BI_RGB, BITMAP, BITMAPINFO, BITMAPINFOHEADER, CreateCompatibleDC, CreateDIBSection, DIB_RGB_COLORS, DeleteDC, DeleteObject, GdiFlush, GetDIBits, GetObjectW, HBITMAP, SelectObject,
};
use windows::Win32::Storage::FileSystem::{GetFileVersionInfoSizeW, GetFileVersionInfoW, VerQueryValueW};
use windows::Win32::System::Threading::{OpenProcess, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION, QueryFullProcessImageNameW};
use windows::Win32::UI::Shell::{IShellItemImageFactory, SHCreateItemFromParsingName, SIIGBF_ICONONLY};
use windows::Win32::UI::WindowsAndMessaging::{
    CURSOR_SHOWING, CURSORINFO, DI_NORMAL, DrawIconEx, EnumChildWindows, EnumWindows, GWL_EXSTYLE, GWL_STYLE, GetClassNameW, GetCursorInfo, GetForegroundWindow, GetIconInfo, GetWindowLongW,
    GetWindowThreadProcessId, HICON, ICONINFO, InternalGetWindowText, IsIconic, IsWindowVisible, IsZoomed, SetForegroundWindow, WS_CAPTION, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW, WS_EX_TOPMOST, WS_EX_TRANSPARENT,
    WS_THICKFRAME,
};
use windows::core::{BOOL, HSTRING, PWSTR};

use super::super::{FrontApp, PointerNow, WindowInfo, looks, points};
use crate::capture::{self, Display};
use crate::util::err;

/// The desktop, and the taskbar on each display.
const DESKTOP: [&str; 2] = ["Progman", "WorkerW"];
const TASKBARS: [&str; 2] = ["Shell_TrayWnd", "Shell_SecondaryTrayWnd"];
/// Store apps are drawn inside a window of Windows' own.
const STORE_APP: &str = "ApplicationFrameWindow";

/// A window's id is its handle. Windows only uses the lower half, and fills the rest from its sign.
fn id(w: HWND) -> u32 {
    w.0 as usize as u32
}

pub fn handle(id: u32) -> HWND {
    HWND(id as i32 as isize as *mut c_void)
}

/// Every window, front to back.
fn all() -> Vec<HWND> {
    unsafe extern "system" fn add(w: HWND, to: LPARAM) -> BOOL {
        // SAFETY: it's the list below, and only while `EnumWindows` runs.
        unsafe { (*(to.0 as *mut Vec<HWND>)).push(w) };
        BOOL(1)
    }
    let mut out: Vec<HWND> = Vec::new();
    // SAFETY: the list outlives the call.
    if let Err(e) = unsafe { EnumWindows(Some(add), LPARAM(&raw mut out as isize)) } {
        log::warn!("the windows couldn't be listed: {e}");
    }
    out
}

fn class(w: HWND) -> String {
    let mut name = [0u16; 64];
    // SAFETY: a window that has gone gives nothing, here and below.
    let n = unsafe { GetClassNameW(w, &mut name) };
    String::from_utf16_lossy(&name[..n.max(0) as usize])
}

fn pid(w: HWND) -> u32 {
    let mut pid = 0;
    unsafe { GetWindowThreadProcessId(w, Some(&mut pid)) };
    pid
}

/// The app a window belongs to, which for a store app isn't the one that made the window.
fn owner(w: HWND, class: &str) -> u32 {
    struct Look {
        frame: u32,
        app: u32,
    }
    unsafe extern "system" fn look(w: HWND, to: LPARAM) -> BOOL {
        // SAFETY: it's the one below, and only while `EnumChildWindows` runs.
        let look = unsafe { &mut *(to.0 as *mut Look) };
        let p = pid(w);
        if p != 0 && p != look.frame {
            look.app = p;
        }
        BOOL((look.app == 0) as i32)
    }
    let mut found = Look { frame: pid(w), app: 0 };
    if class == STORE_APP {
        let _ = unsafe { EnumChildWindows(Some(w), Some(look), LPARAM(&raw mut found as isize)) };
    }
    if found.app == 0 { found.frame } else { found.app }
}

/// A window's title. Asking the usual way waits for the app, which may be waiting for this one.
pub(super) fn title(w: HWND) -> String {
    let mut text = [0u16; 512];
    let n = unsafe { InternalGetWindowText(w, &mut text) };
    String::from_utf16_lossy(&text[..n.max(0) as usize])
}

/// Where it's drawn, in pixels: Windows counts a border no one can see as part of a window.
fn edges(w: HWND) -> Option<RECT> {
    let mut r = RECT::default();
    unsafe { DwmGetWindowAttribute(w, DWMWA_EXTENDED_FRAME_BOUNDS, (&raw mut r).cast(), size_of::<RECT>() as u32) }.ok()?;
    (r.right > r.left && r.bottom > r.top).then_some(r)
}

/// On the screen, and not only as far as Windows says: store apps that are closed stay, and so do the
/// windows of other desktops.
fn there(w: HWND) -> bool {
    let mut cloaked = 0u32;
    unsafe {
        IsWindowVisible(w).as_bool()
            && !IsIconic(w).as_bool()
            && !(DwmGetWindowAttribute(w, DWMWA_CLOAKED, (&raw mut cloaked).cast(), 4).is_ok() && cloaked != 0)
    }
}

/// In points, by the display its middle is on.
fn in_points(all: &[Display], r: &RECT) -> Option<(f64, f64, f64, f64)> {
    let (x, y, w, h) = (r.left as f64, r.top as f64, (r.right - r.left) as f64, (r.bottom - r.top) as f64);
    let d = &all[points::holding_pixel(all, (x + w / 2.0, y + h / 2.0))?];
    let (px, py) = points::from_pixels(d, (x, y));
    Some((px, py, w / d.scale, h / d.scale))
}

fn windows_in(wanted: impl Fn(u32) -> bool) -> Vec<WindowInfo> {
    let displays = capture::displays();
    let mut names: HashMap<u32, String> = HashMap::new();
    let mut out = Vec::new();
    for w in all() {
        let ex = unsafe { GetWindowLongW(w, GWL_EXSTYLE) } as u32;
        // GrabThat's capture tools float over everything; its own windows don't.
        let tool = pid(w) == std::process::id() && ex & WS_EX_TOPMOST.0 != 0;
        // Clicks go through these: they're only drawn over the screen.
        if tool || ex & WS_EX_TRANSPARENT.0 != 0 || !wanted(ex) || !there(w) {
            continue;
        }
        let class = class(w);
        if DESKTOP.contains(&class.as_str()) || TASKBARS.contains(&class.as_str()) {
            continue;
        }
        let Some((x, y, width, height)) = edges(w).and_then(|r| in_points(&displays, &r)) else { continue };
        if width < 40.0 || height < 40.0 {
            continue;
        }
        let pid = owner(w, &class);
        let app = names.entry(pid).or_insert_with(|| app_name(pid as i32).unwrap_or_default()).clone();
        out.push(WindowInfo { id: id(w), pid: pid as i32, x, y, w: width, h: height, app, title: title(w) });
    }
    out
}

/// The windows of apps, front to back.
pub fn list_windows() -> Vec<WindowInfo> {
    windows_in(|ex| ex & (WS_EX_TOOLWINDOW.0 | WS_EX_NOACTIVATE.0) == 0)
}

/// The same with menus and floating panels, which can hide part of a window.
pub fn covering_windows() -> Vec<WindowInfo> {
    windows_in(|_| true)
}

/// Whether the taskbar hides part of a window, in points. It's never over one that fills the screen.
pub fn under_dock((x, y, w, h): (f64, f64, f64, f64)) -> bool {
    /// What still shows of a taskbar that hides itself.
    const SLIVER: f64 = 3.0;
    let displays = capture::displays();
    if displays.iter().any(|d| x <= d.x && y <= d.y && x + w >= d.x + d.w && y + h >= d.y + d.h) {
        return false;
    }
    let over = |a: f64, aw: f64, b: f64, bw: f64| (a + aw).min(b + bw) - a.max(b);
    all().into_iter().filter(|w| TASKBARS.contains(&class(*w).as_str()) && there(*w)).any(|bar| {
        edges(bar).and_then(|r| in_points(&displays, &r)).is_some_and(|(bx, by, bw, bh)| over(x, w, bx, bw) > SLIVER && over(y, h, by, bh) > SLIVER)
    })
}

/// How round a window's corners are, in points. Windows 11 doesn't say. They're square on a window that
/// fills the screen, or that has no frame.
pub fn corner(w: HWND) -> f64 {
    const ROUND: f64 = 8.0;
    let style = unsafe { GetWindowLongW(w, GWL_STYLE) } as u32;
    let framed = style & WS_THICKFRAME.0 != 0 || style & WS_CAPTION.0 == WS_CAPTION.0;
    if framed && !unsafe { IsZoomed(w) }.as_bool() { ROUND } else { 0.0 }
}

pub fn frontmost_app() -> Option<FrontApp> {
    let w = unsafe { GetForegroundWindow() };
    if w.is_invalid() {
        return None;
    }
    let pid = owner(w, &class(w)) as i32;
    Some(FrontApp { pid, name: app_name(pid).unwrap_or_default() })
}

/// Gives the front back to an app's frontmost window. Windows allows it only while GrabThat has it.
pub fn activate_app(app: i32) {
    if app == std::process::id() as i32 {
        return;
    }
    let first = all().into_iter().find(|w| {
        let ex = unsafe { GetWindowLongW(*w, GWL_EXSTYLE) } as u32;
        ex & (WS_EX_TOOLWINDOW.0 | WS_EX_NOACTIVATE.0) == 0 && there(*w) && owner(*w, &class(*w)) as i32 == app
    });
    if let Some(w) = first {
        // No matter if it's refused: that app or another is in front already.
        let _ = unsafe { SetForegroundWindow(w) };
    }
}

/// Where a running app's file is.
pub(super) fn file_of(pid: u32) -> Option<String> {
    let mut path = [0u16; 1024];
    let mut n = path.len() as u32;
    // SAFETY: the handle is closed here, and the length is the buffer's.
    unsafe {
        let p = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
        let got = QueryFullProcessImageNameW(p, PROCESS_NAME_WIN32, PWSTR(path.as_mut_ptr()), &mut n);
        let _ = CloseHandle(p);
        got.ok()?;
    }
    Some(String::from_utf16_lossy(&path[..n as usize]))
}

/// The names of apps by their files, which don't change while GrabThat runs.
static NAMES: Mutex<Option<HashMap<String, String>>> = Mutex::new(None);

/// What an app calls itself: "Google Chrome" for chrome.exe.
pub fn app_name(pid: i32) -> Option<String> {
    let file = file_of(pid as u32)?;
    if let Some(known) = NAMES.lock().unwrap().get_or_insert_default().get(&file) {
        return Some(known.clone());
    }
    let plain = || Path::new(&file).file_stem().map(|n| n.to_string_lossy().into_owned());
    let name = described(&file).or_else(plain)?;
    NAMES.lock().unwrap().get_or_insert_default().insert(file, name.clone());
    Some(name)
}

/// The description in a program's file.
fn described(file: &str) -> Option<String> {
    let path = HSTRING::from(file);
    // SAFETY: Windows gives places inside `all`, which outlives them, with their lengths.
    unsafe {
        let size = GetFileVersionInfoSizeW(&path, None);
        if size == 0 {
            return None;
        }
        let mut all = vec![0u8; size as usize];
        GetFileVersionInfoW(&path, None, size, all.as_mut_ptr().cast()).ok()?;
        let find = |what: &str| {
            let (mut at, mut n) = (std::ptr::null_mut::<c_void>(), 0u32);
            (VerQueryValueW(all.as_ptr().cast(), &HSTRING::from(what), &mut at, &mut n).as_bool() && !at.is_null() && n > 0).then_some((at, n as usize))
        };
        let (langs, bytes) = find("\\VarFileInfo\\Translation")?;
        std::slice::from_raw_parts(langs.cast::<[u16; 2]>(), bytes / 4).iter().find_map(|[lang, page]| {
            let (at, n) = find(&format!("\\StringFileInfo\\{lang:04x}{page:04x}\\FileDescription"))?;
            let text = String::from_utf16_lossy(std::slice::from_raw_parts(at.cast::<u16>(), n));
            let text = text.trim_end_matches('\0').trim().to_string();
            (!text.is_empty()).then_some(text)
        })
    }
}

/// The icon of an app GrabThat has seen since it opened, as a 64-pixel PNG.
pub fn app_icon(name: &str) -> Option<Vec<u8>> {
    use windows::Win32::System::Com::{COINIT_MULTITHREADED, CoInitializeEx};
    let file = NAMES.lock().unwrap().as_ref()?.iter().find(|(_, n)| *n == name)?.0.clone();
    // SAFETY: COM may be started on this thread already, which is fine, and the picture is let go here.
    let img = unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        let item: IShellItemImageFactory = SHCreateItemFromParsingName(&HSTRING::from(&file), None).ok()?;
        let bitmap = item.GetImage(SIZE { cx: 64, cy: 64 }, SIIGBF_ICONONLY).ok()?;
        let img = pixels(bitmap);
        let _ = DeleteObject(bitmap.into());
        img?
    };
    let mut png = Vec::new();
    img.write_to(&mut std::io::Cursor::new(&mut png), image::ImageFormat::Png).ok()?;
    Some(png)
}

fn header(w: i32, h: i32) -> BITMAPINFO {
    // Upside down counts from the top.
    let head = BITMAPINFOHEADER { biSize: size_of::<BITMAPINFOHEADER>() as u32, biWidth: w, biHeight: -h, biPlanes: 1, biBitCount: 32, biCompression: BI_RGB.0, ..Default::default() };
    BITMAPINFO { bmiHeader: head, ..Default::default() }
}

/// A bitmap of Windows', whose colors are already as see-through as they are.
///
/// # Safety
/// The bitmap is a real one.
unsafe fn pixels(bitmap: HBITMAP) -> Option<RgbaImage> {
    unsafe {
        let mut b = BITMAP::default();
        if GetObjectW(bitmap.into(), size_of::<BITMAP>() as i32, Some((&raw mut b).cast())) == 0 {
            return None;
        }
        let (w, h) = (b.bmWidth, b.bmHeight.abs());
        let mut raw = vec![0u8; w as usize * h as usize * 4];
        let dc = CreateCompatibleDC(None);
        let got = GetDIBits(dc, bitmap, 0, h as u32, Some(raw.as_mut_ptr().cast()), &mut header(w, h), DIB_RGB_COLORS);
        let _ = DeleteDC(dc);
        if got == 0 {
            return None;
        }
        for p in raw.chunks_exact_mut(4) {
            p.swap(0, 2);
            let a = p[3] as u32;
            if a > 0 {
                p[..3].iter_mut().for_each(|c| *c = (*c as u32 * 255 / a).min(255) as u8);
            }
        }
        RgbaImage::from_raw(w as u32, h as u32, raw)
    }
}

/// An icon or pointer drawn on one color, without what's see-through.
fn drawn_on(icon: HICON, (w, h): (i32, i32), color: u8) -> Option<RgbaImage> {
    // SAFETY: `bits` is the bitmap's own memory, read while it exists, after Windows has finished drawing.
    unsafe {
        let dc = CreateCompatibleDC(None);
        let mut bits = std::ptr::null_mut();
        let made = CreateDIBSection(Some(dc), &header(w, h), DIB_RGB_COLORS, &mut bits, None, 0);
        let Ok(bitmap) = made else {
            let _ = DeleteDC(dc);
            return None;
        };
        let size = w as usize * h as usize * 4;
        std::ptr::write_bytes(bits.cast::<u8>(), color, size);
        let before = SelectObject(dc, bitmap.into());
        let ok = DrawIconEx(dc, 0, 0, icon, w, h, 0, None, DI_NORMAL).is_ok();
        let _ = GdiFlush();
        let mut raw = std::slice::from_raw_parts(bits.cast::<u8>(), size).to_vec();
        SelectObject(dc, before);
        let _ = DeleteObject(bitmap.into());
        let _ = DeleteDC(dc);
        raw.chunks_exact_mut(4).for_each(|p| p.swap(0, 2));
        ok.then(|| RgbaImage::from_raw(w as u32, h as u32, raw))?
    }
}

/// The pointer showing right now, whichever app set it.
pub fn pointer() -> Option<PointerNow> {
    let mut now = CURSORINFO { cbSize: size_of::<CURSORINFO>() as u32, ..Default::default() };
    let mut about = ICONINFO::default();
    // SAFETY: the two bitmaps Windows makes for `about` are let go here.
    let (w, h) = unsafe {
        GetCursorInfo(&mut now).ok()?;
        if now.flags != CURSOR_SHOWING {
            return None;
        }
        GetIconInfo(now.hCursor.into(), &mut about).ok()?;
        let mut b = BITMAP::default();
        let colored = !about.hbmColor.is_invalid();
        let of = if colored { about.hbmColor } else { about.hbmMask };
        let got = GetObjectW(of.into(), size_of::<BITMAP>() as i32, Some((&raw mut b).cast()));
        for b in [about.hbmColor, about.hbmMask] {
            if !b.is_invalid() {
                let _ = DeleteObject(b.into());
            }
        }
        if got == 0 {
            return None;
        }
        // One without colors has its two halves in one picture, one under the other.
        (b.bmWidth, if colored { b.bmHeight } else { b.bmHeight / 2 })
    };
    let icon = HICON(now.hCursor.0);
    let image = looks::from_black_and_white(&drawn_on(icon, (w, h), 0)?, &drawn_on(icon, (w, h), 255)?);
    let all = capture::displays();
    let at = (now.ptScreenPos.x as f64, now.ptScreenPos.y as f64);
    let d = &all[points::holding_pixel(&all, at)?];
    let s = d.scale;
    Some(PointerNow { image, at: points::from_pixels(d, at), hot: (about.xHotspot as f64 / s, about.yHotspot as f64 / s), size: (w as f64 / s, h as f64 / s) })
}

/// One window by itself, with its round corners, and its shadow if asked for.
pub fn capture_window(window: u32, shadow: bool) -> Result<RgbaImage, String> {
    let all = xcap::Window::all().map_err(err)?;
    let found = all.iter().find(|w| w.id().is_ok_and(|i| i == window)).ok_or("that window is no longer there")?;
    let mut img = found.capture_image().map_err(err)?;
    let w = handle(window);
    let s = scale_at(w);
    looks::rounded(&mut img, corner(w) * s);
    Ok(if shadow { looks::with_shadow(&img, s) } else { img })
}

fn scale_at(w: HWND) -> f64 {
    let displays = capture::displays();
    let middle = edges(w).map(|r| ((r.left + r.right) as f64 / 2.0, (r.top + r.bottom) as f64 / 2.0));
    middle.and_then(|m| points::holding_pixel(&displays, m)).map_or(1.0, |i| displays[i].scale)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{Duration, Instant};

    /// On the real screen: GitHub's Windows has one. The old Character Map has an ordinary window.
    #[test]
    fn a_real_window_is_listed_and_captured() {
        struct Closes(std::process::Child);
        impl Drop for Closes {
            fn drop(&mut self) {
                let _ = self.0.kill();
            }
        }
        let map = Closes(std::process::Command::new("charmap.exe").spawn().unwrap());
        let mine = |w: &WindowInfo| w.pid == map.0.id() as i32;
        let started = Instant::now();
        let w = loop {
            if let Some(w) = list_windows().into_iter().find(mine) {
                break w;
            }
            assert!(started.elapsed() < Duration::from_secs(20), "it isn't in {:?}", list_windows());
            std::thread::sleep(Duration::from_millis(200));
        };
        std::thread::sleep(Duration::from_secs(1)); // drawn by then
        println!("{w:?}, front: {:?}", frontmost_app());
        assert!(!w.title.is_empty() && !w.app.is_empty());
        assert!(!w.app.ends_with(".exe"), "its own name: {}", w.app);
        assert!(covering_windows().iter().any(|c| c.id == w.id));

        let s = scale_at(handle(w.id));
        let size = ((w.w * s).round() as i64, (w.h * s).round() as i64);
        let plain = capture_window(w.id, false).unwrap();
        assert!((plain.width() as i64 - size.0).abs() <= 2 && (plain.height() as i64 - size.1).abs() <= 2, "{:?} for {size:?}", plain.dimensions());
        let colors: std::collections::HashSet<_> = plain.pixels().map(|p| [p[0], p[1], p[2]]).collect();
        assert!(colors.len() > 8, "there's nothing in the picture: {} colors", colors.len());
        let (_, _, ow, oh) = crate::util::opaque_box(&capture_window(w.id, true).unwrap()).unwrap();
        assert_eq!((ow, oh), plain.dimensions());

        let icon = image::load_from_memory(&app_icon(&w.app).unwrap()).unwrap().to_rgba8();
        assert!(icon.pixels().any(|p| p[3] > 200) && icon.pixels().any(|p| p[3] == 0), "an icon with a shape");
    }

    #[test]
    fn a_window_that_has_gone_is_an_error() {
        assert!(capture_window(4, true).is_err());
    }

    #[test]
    fn the_pointer_has_a_shape() {
        use windows::Win32::UI::WindowsAndMessaging::{IDC_ARROW, IDC_IBEAM, LoadCursorW};
        for name in [IDC_ARROW, IDC_IBEAM] {
            let icon = HICON(unsafe { LoadCursorW(None, name) }.unwrap().0);
            let p = looks::from_black_and_white(&drawn_on(icon, (32, 32), 0).unwrap(), &drawn_on(icon, (32, 32), 255).unwrap());
            let solid = p.pixels().filter(|p| p[3] > 200).count();
            assert!((10..700).contains(&solid), "{solid} of 1024 pixels");
        }
        // There may be none on a computer without a mouse.
        if let Some(p) = pointer() {
            assert!(p.size.0 > 0.0 && p.hot.0 <= p.size.0 && p.hot.1 <= p.size.1);
        }
    }
}
