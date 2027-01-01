//! What's on the screen: see `platform/mac/desktop.rs` for what each does.

use tauri::{AppHandle, WebviewWindow};

#[cfg(not(windows))]
use super::super::{FrontApp, WindowInfo};
#[cfg(windows)]
use super::super::points;
use crate::capture::Display;

/// Puts a window somewhere, in global points, and makes it this size if one is given. Tauri's own
/// points go by the display the window is on now, which is wrong as it moves to one with other scaling.
#[cfg(windows)]
pub fn place(window: &WebviewWindow, (x, y): (f64, f64), size: Option<(f64, f64)>) -> tauri::Result<()> {
    let all = crate::capture::displays();
    let (w, h) = match size {
        Some(s) => s,
        None => window.outer_size()?.to_logical::<f64>(window.scale_factor()?).into(),
    };
    // By its middle: a corner may hang off the display it belongs to.
    let Some(d) = points::holding_point(&all, (x + w / 2.0, y + h / 2.0)).map(|i| all[i]) else {
        return window.set_position(tauri::LogicalPosition::new(x, y));
    };
    let (px, py) = points::to_pixels(&d, (x, y));
    let at = tauri::PhysicalPosition::new(px, py);
    // First to the display, where Windows resizes it for the scaling there, and only then its size.
    window.set_position(at)?;
    if size.is_some() {
        window.set_size(tauri::PhysicalSize::new((w * d.scale).round() as u32, (h * d.scale).round() as u32))?;
        window.set_position(at)?;
    }
    Ok(())
}

#[cfg(not(windows))]
pub fn place(window: &WebviewWindow, (x, y): (f64, f64), size: Option<(f64, f64)>) -> tauri::Result<()> {
    if let Some((w, h)) = size {
        window.set_size(tauri::LogicalSize::new(w, h))?;
    }
    window.set_position(tauri::LogicalPosition::new(x, y))
}

/// For a window that was made in its place: the builder takes that for the main display's points.
pub fn put_right(window: &WebviewWindow, at: (f64, f64), size: (f64, f64)) -> tauri::Result<()> {
    place(window, at, Some(size))
}

/// What Tauri gives as pixels on a display, in global points.
pub fn from_pixels(d: &Display, at: (f64, f64)) -> (f64, f64) {
    #[cfg(windows)]
    return points::from_pixels(d, at);
    #[cfg(not(windows))]
    (at.0 / d.scale, at.1 / d.scale)
}

pub fn cover_screen(_app: &AppHandle, _window: &WebviewWindow) -> tauri::Result<()> {
    Ok(())
}

pub fn hold_still(_app: &AppHandle, _window: &WebviewWindow) -> tauri::Result<()> {
    Ok(())
}

pub fn float(_app: &AppHandle, _window: &WebviewWindow) -> tauri::Result<()> {
    Ok(())
}

/// Without the keyboard leaving what has it. Tauri's own takes it, and only knows what it did itself,
/// so a window shown with this is hidden with this.
#[cfg(windows)]
pub fn show_quietly(window: &WebviewWindow, on: bool) {
    use windows_sys::Win32::UI::WindowsAndMessaging::{SW_HIDE, SW_SHOWNOACTIVATE, ShowWindow};
    if let Ok(hwnd) = window.hwnd() {
        // SAFETY: the window is there for as long as `window` is, and this is its own thread.
        unsafe { ShowWindow(hwnd.0, if on { SW_SHOWNOACTIVATE } else { SW_HIDE }) };
    }
}

#[cfg(not(windows))]
pub fn show_quietly(window: &WebviewWindow, on: bool) {
    let _ = if on { window.show() } else { window.hide() };
}

/// Tauri's own way, as it's hidden that way, and then the front goes back.
pub fn show_behind(window: &WebviewWindow) -> tauri::Result<()> {
    #[cfg(windows)]
    let front = unsafe { windows_sys::Win32::UI::WindowsAndMessaging::GetForegroundWindow() };
    window.show()?;
    #[cfg(windows)]
    if !front.is_null() {
        // SAFETY: a window that has gone since is refused.
        unsafe { windows_sys::Win32::UI::WindowsAndMessaging::SetForegroundWindow(front) };
    }
    Ok(())
}

#[cfg(windows)]
pub fn cursor() -> Option<(f64, f64)> {
    let mut at = windows_sys::Win32::Foundation::POINT { x: 0, y: 0 };
    // SAFETY: `at` outlives the call.
    if unsafe { windows_sys::Win32::UI::WindowsAndMessaging::GetCursorPos(&mut at) } == 0 {
        return None;
    }
    let all = crate::capture::displays();
    let at = (at.x as f64, at.y as f64);
    Some(points::from_pixels(&all[points::holding_pixel(&all, at)?], at))
}

#[cfg(not(windows))]
pub fn cursor() -> Option<(f64, f64)> {
    None
}

/// Whether the app in front fills a display, as a video, a game or a presentation does. GrabThat
/// doesn't, however big its window is.
#[cfg(windows)]
pub fn full_screen(d: &Display) -> bool {
    use windows_sys::Win32::Foundation::RECT;
    use windows_sys::Win32::UI::WindowsAndMessaging::{GWL_STYLE, GetClassNameW, GetForegroundWindow, GetWindowLongW, GetWindowRect, GetWindowThreadProcessId, WS_CAPTION, WS_MAXIMIZE};
    let mut r = RECT { left: 0, top: 0, right: 0, bottom: 0 };
    let mut name = [0u16; 32];
    // SAFETY: `r` and `name` outlive the calls, which refuse a window that has gone.
    let (style, named) = unsafe {
        let front = GetForegroundWindow();
        let mut owner = 0;
        GetWindowThreadProcessId(front, &mut owner);
        if front.is_null() || owner == std::process::id() || GetWindowRect(front, &mut r) == 0 {
            return false;
        }
        (GetWindowLongW(front, GWL_STYLE) as u32, GetClassNameW(front, name.as_mut_ptr(), name.len() as i32))
    };
    // The desktop itself is a window as big as the screen.
    let name = String::from_utf16_lossy(&name[..named.max(0) as usize]);
    if ["Progman", "WorkerW"].contains(&name.as_str()) {
        return false;
    }
    points::fills(d, (r.left, r.top, r.right, r.bottom), style & (WS_CAPTION | WS_MAXIMIZE) == WS_CAPTION | WS_MAXIMIZE)
}

#[cfg(not(windows))]
pub fn full_screen(_d: &Display) -> bool {
    false
}

/// A blue line on a display (x, y, width and height in points), or none. It's a bare window of Windows' own,
/// as a page would only be there once the drag it's for is over. Main thread.
#[cfg(windows)]
pub fn edge_line(d: &Display, at: Option<(f64, f64, f64, f64)>) {
    use std::cell::Cell;
    use windows::Win32::Foundation::{COLORREF, HWND, LPARAM, LRESULT, WPARAM};
    use windows::Win32::Graphics::Gdi::CreateSolidBrush;
    use windows::Win32::UI::WindowsAndMessaging::{
        CreateWindowExW, DefWindowProcW, HWND_TOPMOST, LWA_ALPHA, RegisterClassW, SW_HIDE, SWP_NOACTIVATE, SWP_SHOWWINDOW, SetLayeredWindowAttributes, SetWindowPos, ShowWindow, WNDCLASSW,
        WS_EX_LAYERED, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW, WS_EX_TOPMOST, WS_EX_TRANSPARENT, WS_POPUP,
    };
    use windows::core::w;

    /// Blue, green, red: `--azure` in app.html.
    const AZURE: COLORREF = COLORREF(0xff8c1e);
    thread_local!(static LINE: Cell<Option<HWND>> = const { Cell::new(None) });
    unsafe extern "system" fn plain(w: HWND, m: u32, a: WPARAM, b: LPARAM) -> LRESULT {
        // SAFETY: Windows' own answers to what it asks.
        unsafe { DefWindowProcW(w, m, a, b) }
    }
    // SAFETY: the window belongs to this thread, and stays for as long as the app runs.
    unsafe {
        let Some((x, y, w, h)) = at else {
            if let Some(line) = LINE.get() {
                let _ = ShowWindow(line, SW_HIDE);
            }
            return;
        };
        if LINE.get().is_none() {
            let class = WNDCLASSW { lpfnWndProc: Some(plain), lpszClassName: w!("GrabThatLine"), hbrBackground: CreateSolidBrush(AZURE), ..Default::default() };
            RegisterClassW(&class);
            // Clicks go through it, and it has no button in the taskbar.
            let how = WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_TRANSPARENT | WS_EX_NOACTIVATE | WS_EX_LAYERED;
            match CreateWindowExW(how, class.lpszClassName, w!(""), WS_POPUP, 0, 0, 0, 0, None, None, None, None) {
                Ok(line) => {
                    let _ = SetLayeredWindowAttributes(line, COLORREF(0), 255, LWA_ALPHA);
                    LINE.set(Some(line));
                }
                Err(e) => return log::warn!("the line couldn't be made: {e}"),
            }
        }
        let (from, to) = (points::to_pixels(d, (x, y)), points::to_pixels(d, (x + w, y + h)));
        let _ = SetWindowPos(LINE.get().unwrap_or_default(), Some(HWND_TOPMOST), from.0, from.1, to.0 - from.0, to.1 - from.1, SWP_NOACTIVATE | SWP_SHOWWINDOW);
    }
}

#[cfg(not(windows))]
pub fn edge_line(_d: &Display, _at: Option<(f64, f64, f64, f64)>) {}

pub fn unseen(_window: &WebviewWindow, _on: bool) {}

pub fn still_done(_app: &AppHandle) {}

pub fn take_down_still(_app: &AppHandle) {}

pub fn flash(_app: &AppHandle, _area: (f64, f64, f64, f64), _on: (f64, f64, f64, f64)) {}

pub fn end_flash(_app: &AppHandle) {}

#[cfg(windows)]
pub use super::seen::{activate_app, app_icon, app_name, covering_windows, frontmost_app, list_windows, under_dock};
#[cfg(not(windows))]
pub use unlisted::*;

#[cfg(not(windows))]
mod unlisted {
    use super::{FrontApp, WindowInfo};

    pub fn list_windows() -> Vec<WindowInfo> {
        Vec::new()
    }

    pub fn covering_windows() -> Vec<WindowInfo> {
        Vec::new()
    }

    /// Whether the taskbar hides part of a window.
    pub fn under_dock(_area: (f64, f64, f64, f64)) -> bool {
        false
    }

    pub fn frontmost_app() -> Option<FrontApp> {
        None
    }

    pub fn app_name(_pid: i32) -> Option<String> {
        None
    }

    pub fn activate_app(_pid: i32) {}

    pub fn app_icon(_name: &str) -> Option<Vec<u8>> {
        None
    }
}

/// Whether the button people click with is down, wherever the pointer is. It's the right one for those
/// who have swapped them.
#[cfg(windows)]
pub fn left_button_down() -> Option<bool> {
    use windows::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_LBUTTON, VK_RBUTTON};
    use windows::Win32::UI::WindowsAndMessaging::{GetSystemMetrics, SM_SWAPBUTTON};
    // SAFETY: plain calls.
    unsafe {
        let button = if GetSystemMetrics(SM_SWAPBUTTON) != 0 { VK_RBUTTON } else { VK_LBUTTON };
        // The top bit is now; the lowest is since it was last asked.
        Some(GetAsyncKeyState(button.0 as i32) < 0)
    }
}

#[cfg(not(windows))]
pub fn left_button_down() -> Option<bool> {
    None
}
