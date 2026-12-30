//! The overlay's captures: freezing a display, then finishing a region, a window or the whole
//! screen once the user picks; plus Repeat Last Region and Grab Text.

use std::sync::Arc;
use std::time::{Duration, Instant};

use image::RgbaImage;
use serde::Serialize;
use tauri::{AppHandle, Emitter, LogicalPosition, LogicalSize, Manager};
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Shortcut};
use xcap::Monitor;

use super::*;
use crate::util::err;

/// What the overlay is told when it opens.
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct OverlayStart {
    mode: Mode,
    delay: Option<u32>,
    /// Show the bar with every kind of capture: not when the kind was already chosen in a menu.
    bar: bool,
    /// Where the pointer was (x, y, w, h in points on this display), and whether it's to show.
    pointer: Option<(f64, f64, f64, f64)>,
    show_pointer: bool,
    /// With the bar showing, a selection stays to be adjusted before it is captured.
    adjust: bool,
    /// Copies and exports are halved to 1x, so an exact size needs twice the pixels.
    one_x: bool,
    last_size: Option<(u32, u32)>,
}

/// What the overlay's bar does when it opens.
#[derive(Clone, Copy, PartialEq)]
pub(super) enum Bar {
    /// A menu already said what to capture.
    Hidden,
    Shown,
}

/// The capture screen, for the shortcut and the Capture button: ready for a region, with the
/// bar to choose anything else.
pub fn start_capture_screen(app: &AppHandle) -> Result<(), String> {
    start_region_with(app, Mode::Image, None, Bar::Shown)
}

/// Region capture from a menu: freeze the display under the cursor and
/// hand it to the overlay window. The overlay shows itself once the image is drawn.
pub fn start_region_capture(app: &AppHandle) -> Result<(), String> {
    start_region(app, Mode::Image)
}

/// Grab Text: the same region selection, but the text in it goes to the clipboard.
pub fn start_text_capture(app: &AppHandle) -> Result<(), String> {
    start_region(app, Mode::Text)
}

/// Window capture: the overlay opens with windows highlighted under the pointer.
pub fn start_window_capture(app: &AppHandle) -> Result<(), String> {
    start_region(app, Mode::Window)
}

/// Scrolling capture: the overlay opens to choose the area that scrolls.
pub fn start_scroll_capture(app: &AppHandle) -> Result<(), String> {
    start_region(app, Mode::Scroll)
}

/// Tries a failed capture again: its kind and delay are known, what to capture is chosen anew.
fn again(mode: Mode, delay: Option<u32>) -> Attempt {
    Arc::new(move |app| match (mode, delay) {
        (Mode::Screen, Some(secs)) => start_timed(app, secs, Timed::Screen),
        (Mode::Screen, None) => capture_fullscreen(app),
        _ => start_region_with(app, mode, delay, Bar::Hidden),
    })
}

/// The windows the overlay can highlight, for the capture in progress.
pub fn overlay_windows(app: &AppHandle) -> Vec<OverlayWindow> {
    app.state::<CaptureState>().frozen.lock().unwrap().as_ref().map(|f| f.windows.clone()).unwrap_or_default()
}

fn start_region(app: &AppHandle, mode: Mode) -> Result<(), String> {
    start_region_with(app, mode, None, Bar::Hidden)
}

pub(super) fn start_region_with(app: &AppHandle, mode: Mode, delay: Option<u32>, bar: Bar) -> Result<(), String> {
    let started = Instant::now();
    ensure_permission()?;
    let _overlay = crate::windows::use_overlay(app); // until it has been told what to show
    let state = app.state::<CaptureState>();
    if state.frozen.lock().unwrap().is_some() || state.folding.lock().unwrap().is_some() {
        return Ok(()); // a selection is already on screen
    }
    make_way(app);
    get_ready(app, Some(mode), delay.is_some());
    let (app_name, app_pid) = front_app();
    let (display, monitor) = display_under_cursor()?;
    let pointer = Pointer::now();
    let image = freeze(app, &display, &monitor)?;
    let windows = windows_on(&display);
    log::info!(
        "froze {}x{} px display in {} ms",
        image.width(),
        image.height(),
        started.elapsed().as_millis()
    );

    let settings = app.state::<crate::settings::SettingsState>().get();
    let start = OverlayStart {
        mode,
        delay,
        bar: bar != Bar::Hidden,
        pointer: pointer.as_ref().map(|p| (p.rect.0 - display.x, p.rect.1 - display.y, p.rect.2, p.rect.3)),
        show_pointer: settings.show_pointer,
        adjust: !settings.capture_on_release,
        one_x: settings.export.one_x,
        last_size: settings.last_size,
    };
    *app.state::<CaptureState>().frozen.lock().unwrap() =
        Some(Frozen { mode, windows, image, display, app_name, app_pid, started, pointer });

    let overlay = app.get_webview_window(OVERLAY_LABEL).ok_or("overlay window missing")?;
    // Size first, then place: macOS keeps a window's bottom edge where it is when it resizes,
    // so placing first (with the overlay still at its startup size) left the full-size overlay
    // mostly above the screen on the first capture after launch.
    overlay.set_size(LogicalSize::new(display.w, display.h)).map_err(err)?;
    overlay.set_position(LogicalPosition::new(display.x, display.y)).map_err(err)?;
    #[cfg(target_os = "macos")]
    {
        // Queued after the move and resize above, so it pins the new size.
        let ns = overlay.ns_window().map_err(err)? as usize;
        let _ = app.run_on_main_thread(move || crate::macos::lock_overlay_frame(ns as *mut _));
    }
    let page = crate::windows::page_of(OVERLAY_LABEL);
    overlay.emit("overlay:frozen", start.clone()).map_err(err)?;
    let app = app.clone();
    std::thread::spawn(move || watch_overlay(&app, started, start, page));
    Ok(())
}

/// Esc for the whole Mac, only while a countdown runs or the capture screen can't hear it itself.
fn esc() -> Shortcut {
    Shortcut::new(None, Code::Escape)
}

/// Esc was pressed during a countdown, or while the capture screen couldn't hear it.
pub fn esc_pressed(app: &AppHandle, pressed: &Shortcut) {
    if *pressed != esc() {
        return;
    }
    if counting_down(app) {
        log::info!("Esc cancelled the countdown");
        cancel_timed(app);
    } else if in_progress(app, None) {
        log::warn!("Esc closed a capture screen that didn't hear it");
        cancel_region(app);
    }
}

/// Looks after the capture screen until this capture ends. It covers everything and only its page
/// closes it, so if that stalls, is loaded again or has no keyboard, there has to be another way out.
/// `page`: which one was told (`page_of`).
fn watch_overlay(app: &AppHandle, started: Instant, start: OverlayStart, mut page: u32) {
    let going = || in_progress(app, Some(started));
    let window = || app.get_webview_window(OVERLAY_LABEL);
    let (mut silent, mut deaf, mut has_esc, mut shown_anyway) = (0, 0, false, false);
    while going() {
        std::thread::sleep(Duration::from_millis(250));
        let now = crate::windows::page_of(OVERLAY_LABEL);
        if now != page && going() {
            log::warn!("the capture screen's page was loaded again: telling it what to show");
            page = now;
            let _ = app.emit_to(OVERLAY_LABEL, "overlay:frozen", start.clone());
            continue;
        }
        if !window().is_some_and(|w| w.is_visible().unwrap_or(false)) {
            if !shown_anyway && started.elapsed() > Duration::from_millis(1000) {
                shown_anyway = true;
                show_anyway(app, started);
            }
            continue;
        }
        silent = if crate::alive::answers(app, OVERLAY_LABEL, Duration::from_secs(1)) { 0 } else { silent + 1 };
        deaf = if window().is_some_and(|w| w.is_focused().unwrap_or(false)) { 0 } else { deaf + 1 };
        if !going() {
            break;
        }
        if (2..5).contains(&deaf)
            && let Some(w) = window()
        {
            let _ = w.set_focus();
        }
        let wants_esc = silent > 0 || deaf > 1;
        if wants_esc != has_esc {
            has_esc = wants_esc;
            set_esc(app, has_esc);
        }
        if silent >= 3 {
            log::error!("the capture screen stopped answering: closing it");
            let on = app.clone();
            let _ = app.run_on_main_thread(move || {
                if in_progress(&on, Some(started)) {
                    cancel_region(&on);
                }
            });
            break;
        }
    }
    if has_esc {
        set_esc(app, false);
    }
    std::thread::sleep(Duration::from_millis(400));
    // Whatever happened, it doesn't stay up without a capture.
    let on = app.clone();
    let _ = app.run_on_main_thread(move || {
        let folding = on.state::<CaptureState>().folding.lock().unwrap().is_some();
        if !folding && !in_progress(&on, None) && on.get_webview_window(OVERLAY_LABEL).is_some_and(|w| w.is_visible().unwrap_or(false)) {
            log::warn!("the capture screen was still up with no capture: hiding it");
            hide_overlay(&on);
        }
    });
    if silent > 0 && !crate::alive::answers(app, OVERLAY_LABEL, Duration::from_secs(2)) {
        crate::windows::fresh_overlay(app);
    }
}

/// Takes Esc, or gives it back unless a countdown still needs it. Call it off the main thread,
/// which does the work.
pub(super) fn set_esc(app: &AppHandle, on: bool) {
    static ONE_AT_A_TIME: std::sync::Mutex<()> = std::sync::Mutex::new(());
    let _turn = ONE_AT_A_TIME.lock().unwrap();
    if !on && counting_down(app) {
        return;
    }
    #[cfg(target_os = "macos")]
    if app.state::<CaptureState>().scroll.lock().unwrap().is_some() {
        return; // it's the scrolling capture's now
    }
    let keys = app.global_shortcut();
    if on != keys.is_registered(esc())
        && let Err(e) = if on { keys.register(esc()) } else { keys.unregister(esc()) }
    {
        log::warn!("taking or giving back Esc: {e}");
    }
}

/// The capture screen never said it was ready: shows it rather than leaving the user with a hotkey
/// that seems to do nothing.
fn show_anyway(app: &AppHandle, started: Instant) {
    // Look and show in one go on the main thread, where captures also finish and cancel.
    // Done from here, a capture ending between the two looks left a blank overlay on screen
    // that took every click.
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        if in_progress(&handle, Some(started))
            && let Some(o) = handle.get_webview_window(OVERLAY_LABEL)
            && !o.is_visible().unwrap_or(true)
        {
            log::warn!("the capture screen didn't say it was ready; showing it anyway");
            let _ = o.show();
            let _ = o.set_focus();
        }
    });
}

/// Has the windows a scrolling or timed capture uses made, or text recognition loaded, while its
/// area is being chosen.
pub fn get_ready(app: &AppHandle, mode: Option<Mode>, timed: bool) {
    #[cfg(target_os = "macos")]
    if mode == Some(Mode::Scroll) {
        return crate::windows::prepare(app, crate::windows::SCROLLING);
    }
    if mode == Some(Mode::Text) {
        return crate::ocr::prepare();
    }
    if timed {
        crate::windows::prepare(app, crate::windows::TIMED);
    }
}

/// Whether a selection is under way: the one that started then, or any.
pub fn in_progress(app: &AppHandle, started: Option<Instant>) -> bool {
    app.state::<CaptureState>().frozen.lock().unwrap().as_ref().is_some_and(|f| started.is_none_or(|s| f.started == s))
}

/// Full-screen capture of the display under the cursor, straight to the clipboard.
pub fn capture_fullscreen(app: &AppHandle) -> Result<(), String> {
    make_way(app);
    grab_fullscreen(app)
}

/// The same, once a countdown for it is over.
pub(super) fn grab_fullscreen(app: &AppHandle) -> Result<(), String> {
    let started = Instant::now();
    ensure_permission()?;
    let (app_name, app_pid) = front_app();
    let (display, monitor) = display_under_cursor()?;
    let pointer = Pointer::wanted(app);
    let image = grab(&display, &monitor)?;
    let from = Source::of_screen(&windows_on(&display), &app_name, app_pid);
    let rect = (display.x, display.y, display.w, display.h);
    let pointer = pointer.and_then(|p| p.on(rect, image.width() as f64 / display.w, (0.0, 0.0)));
    deliver(app, image, started, "fullscreen", display, rect, from, pointer)
}

/// The frozen display as raw RGBA, prefixed with width and height (u32 little-endian).
/// Raw pixels skip encoding entirely; the overlay draws them with putImageData.
pub fn frozen_raw(app: &AppHandle) -> Result<Vec<u8>, String> {
    let state = app.state::<CaptureState>();
    let guard = state.frozen.lock().unwrap();
    let f = guard.as_ref().ok_or("no capture in progress")?;
    let raw = f.image.as_raw();
    let mut out = Vec::with_capacity(8 + raw.len());
    out.extend_from_slice(&f.image.width().to_le_bytes());
    out.extend_from_slice(&f.image.height().to_le_bytes());
    out.extend_from_slice(raw);
    Ok(out)
}

/// The pointer's picture for the overlay, as a PNG.
pub fn overlay_pointer(app: &AppHandle) -> Result<Vec<u8>, String> {
    let picture = {
        let state = app.state::<CaptureState>();
        let guard = state.frozen.lock().unwrap();
        guard.as_ref().and_then(|f| f.pointer.as_ref()).ok_or("no pointer")?.image.clone()
    };
    encode_png_fast(&picture)
}

/// Crops the frozen display to the selection (given in overlay CSS pixels) and delivers it.
/// With a delay the selection only marks the area, which is captured live after a countdown.
/// `fold`: the overlay stays for the start of that, to fold its controls into the countdown.
#[allow(clippy::too_many_arguments)]
pub fn finish_region(app: &AppHandle, x: f64, y: f64, w: f64, h: f64, mode: Option<Mode>, delay: Option<u32>, fold: bool) -> Result<(), String> {
    let frozen = app
        .state::<CaptureState>()
        .frozen
        .lock()
        .unwrap()
        .take()
        .ok_or("no capture in progress")?;
    let mode = mode.unwrap_or(frozen.mode);
    if fold && delay.is_some() && mode != Mode::Text && mode != Mode::Scroll {
        *app.state::<CaptureState>().folding.lock().unwrap() = Some(frozen.app_pid);
    } else {
        hide_overlay(app);
        restore_focus(frozen.app_pid);
    }

    let (px, py, pw, ph) = crop_px(&frozen.image, frozen.display.w, (x, y, w, h));
    let d = frozen.display;
    let scale = frozen.image.width() as f64 / d.w;
    let rect = (d.x + x, d.y + y, w, h);
    if mode != Mode::Scroll {
        *app.state::<CaptureState>().last_region.lock().unwrap() = Some(((d.id, rect.0, rect.1, w, h), mode == Mode::Text));
    }
    // This runs on the main thread (it's a command): cropping, the clipboard, resizing and the
    // library would freeze every window for a moment. The overlay is already gone.
    let app = app.clone();
    std::thread::spawn(move || {
        let cropped = image::imageops::crop_imm(&frozen.image, px, py, pw, ph).to_image();
        drop(frozen.image); // the whole screen isn't needed any more
        let from = Source::in_rect(&frozen.windows, &d, rect, &frozen.app_name);
        let pointer = frozen.pointer.filter(|_| super::pointer::show(&app)).and_then(|p| p.on(rect, scale, (0.0, 0.0)));
        if let Err(e) = finish_crop(&app, cropped, mode, d, rect, frozen.started, from, pointer, delay) {
            report_failed(&app, e, again(mode, delay));
        }
    });
    Ok(())
}

#[allow(clippy::too_many_arguments)]
fn finish_crop(
    app: &AppHandle,
    cropped: RgbaImage,
    mode: Mode,
    d: Display,
    rect: (f64, f64, f64, f64),
    started: Instant,
    from: Source,
    pointer: Option<Placed>,
    delay: Option<u32>,
) -> Result<(), String> {
    if mode == Mode::Text {
        return grab_text(app, cropped, started, d, from);
    }
    #[cfg(target_os = "macos")]
    if mode == Mode::Scroll {
        return crate::scroll::run(app, d, rect, from);
    }
    if let Some(secs) = delay {
        // Timed: the selection only marks the area. Count down, then capture it live.
        let done = countdown(app, &d, secs.clamp(1, MAX_DELAY), Timed::Region, rect);
        end_fold(app); // in case it stopped before the countdown took over
        let done = done?;
        return if done { capture_rect(app, d.id, rect, Instant::now(), &from.app, false, false) } else { Ok(()) };
    }
    deliver(app, cropped, started, "region", d, rect, from, pointer)
}

/// Repeat Last Region (⌃⇧R, PRD IC-8): captures the same rectangle again at once, without
/// the overlay. After Grab Text it reads the text there again.
pub fn repeat_last_region(app: &AppHandle) -> Result<(), String> {
    let started = Instant::now();
    ensure_permission()?;
    let ((id, x, y, w, h), text) = app
        .state::<CaptureState>()
        .last_region
        .lock()
        .unwrap()
        .ok_or("No region to repeat yet. Capture a region first.")?;
    make_way(app);
    #[cfg(target_os = "macos")]
    crate::macos::end_flash(app); // the last one's, so it isn't in the picture
    let (app_name, _) = front_app();
    capture_rect(app, id, (x, y, w, h), started, &app_name, text, true)
}

/// Grabs a display now and delivers the given rectangle (global points) of it. `front` is the
/// app to name if no window fills it. With `text` it's read, not kept as a picture. `flash`
/// shows where it was, once it's taken.
#[allow(clippy::too_many_arguments)]
fn capture_rect(
    app: &AppHandle,
    display_id: u32,
    (x, y, w, h): (f64, f64, f64, f64),
    started: Instant,
    front: &str,
    text: bool,
    flash: bool,
) -> Result<(), String> {
    let monitors = Monitor::all().map_err(err)?;
    let (display, monitor) = monitors
        .iter()
        .find_map(|m| display_of(m).ok().filter(|d| d.id == display_id).map(|d| (d, m.clone())))
        .ok_or("That display is no longer connected.")?;
    let pointer = Pointer::wanted(app);
    let image = grab(&display, &monitor)?;
    #[cfg(target_os = "macos")]
    if flash {
        crate::macos::flash(app, (x, y, w, h), (display.x, display.y, display.w, display.h));
    }
    #[cfg(not(target_os = "macos"))]
    let _ = flash;
    let from = Source::in_rect(&windows_on(&display), &display, (x, y, w, h), front);
    let (px, py, pw, ph) = crop_px(&image, display.w, (x - display.x, y - display.y, w, h));
    let cropped = image::imageops::crop_imm(&image, px, py, pw, ph).to_image();
    if text {
        return grab_text(app, cropped, started, display, from);
    }
    let pointer = pointer.and_then(|p| p.on((x, y, w, h), image.width() as f64 / display.w, (0.0, 0.0)));
    deliver(app, cropped, started, "region", display, (x, y, w, h), from, pointer)
}

/// Reads the text in a region, copies it and keeps it in the library, if there was any. The
/// picture is never saved: it's only held until the next Grab Text, for the card's scan and in
/// case it's wanted instead of the text.
fn grab_text(app: &AppHandle, img: RgbaImage, started: Instant, display: Display, from: Source) -> Result<(), String> {
    let t = Instant::now();
    let lines = crate::ocr::recognize(&img, crate::ocr::For::Person)?;
    log::info!("recognised {} lines in {} ms", lines.len(), t.elapsed().as_millis());
    let text = crate::ocr::layout(&lines);
    if !text.is_empty() {
        app.clipboard().write_text(text.clone()).map_err(err)?;
    }
    let total_ms = started.elapsed().as_millis();
    log::info!("grab text: {} chars on clipboard after {total_ms} ms", text.len());

    let (w, h) = (img.width(), img.height());
    let kept = if text.is_empty() { Ok(()) } else { super::deliver::keep_text(app, &from, &text) };
    if let Err(e) = &kept {
        log::error!("grabbed text not kept: {e}");
    }
    *app.state::<CaptureState>().grabbed.lock().unwrap() = Some(Arc::new(img));
    super::idle::rest_later(app);
    let preview: String = text.chars().take(crate::library::SLIP).collect();
    let done = CaptureDone {
        width: w,
        height: h,
        app: from.app,
        total_ms,
        kind: "text",
        text: Some(preview),
        lines: lines.len(),
        marks: lines.iter().map(|l| [l.x / w as f64, l.y / h as f64, l.w / w as f64, l.h / h as f64]).collect(),
        id: 0,
        scale: display.scale,
        problem: kept.err().map(|e| format!("Not in your Library: {e}")),
    };
    show_card(app, &display, &done, None);
    Ok(())
}

/// The region behind the last Grab Text, small, for the card to scan.
pub fn grabbed_picture(app: &AppHandle) -> Result<Vec<u8>, String> {
    pile_picture(&*grabbed(app)?)
}

/// The region behind the last Grab Text.
pub fn grabbed(app: &AppHandle) -> Result<Arc<RgbaImage>, String> {
    app.state::<CaptureState>().grabbed.lock().unwrap().clone().ok_or_else(|| "nothing grabbed".into())
}

/// The card's "Copy image instead" after Grab Text.
pub fn copy_grabbed_image(app: &AppHandle) -> Result<(), String> {
    let img = app.state::<CaptureState>().grabbed.lock().unwrap().clone().ok_or("nothing grabbed")?;
    crate::clipboard::write_image(app, &img)
}

/// Screen mode: the whole frozen display, or the live one after a countdown.
pub fn finish_screen(app: &AppHandle, delay: Option<u32>) -> Result<(), String> {
    let frozen = app.state::<CaptureState>().frozen.lock().unwrap().take().ok_or("no capture in progress")?;
    hide_overlay(app);
    restore_focus(frozen.app_pid);
    let d = frozen.display;
    if let Some(secs) = delay {
        let app = app.clone();
        std::thread::spawn(move || {
            let rect = (d.x, d.y, d.w, d.h);
            let result = countdown(&app, &d, secs.clamp(1, MAX_DELAY), Timed::Screen, rect)
                .and_then(|done| if done { capture_rect(&app, d.id, rect, Instant::now(), &frozen.app_name, false, false) } else { Ok(()) });
            if let Err(e) = result {
                report_failed(&app, e, again(Mode::Screen, delay));
            }
        });
        return Ok(());
    }
    // Off the main thread, as in `finish_region`.
    let app = app.clone();
    std::thread::spawn(move || {
        let from = Source::of_screen(&frozen.windows, &frozen.app_name, frozen.app_pid);
        let rect = (d.x, d.y, d.w, d.h);
        let scale = frozen.image.width() as f64 / d.w;
        let pointer = frozen.pointer.filter(|_| super::pointer::show(&app)).and_then(|p| p.on(rect, scale, (0.0, 0.0)));
        if let Err(e) = deliver(&app, frozen.image, frozen.started, "fullscreen", d, rect, from, pointer) {
            report_failed(&app, e, again(Mode::Screen, delay));
        }
    });
    Ok(())
}

/// Window mode: captures one window on its own, on a transparent background, with its
/// shadow unless that's switched off (PRD IC-4). Falls back to cutting it out of the frozen screen.
pub fn finish_window(app: &AppHandle, id: u32, delay: Option<u32>) -> Result<(), String> {
    let frozen = app.state::<CaptureState>().frozen.lock().unwrap().take().ok_or("no capture in progress")?;
    hide_overlay(app);
    restore_focus(frozen.app_pid);
    let win = frozen.windows.iter().find(|w| w.id == id).cloned().ok_or("that window is not on this screen")?;
    let d = frozen.display;
    let rect = (d.x + win.x, d.y + win.y, win.w, win.h);
    #[cfg(target_os = "macos")]
    let clear = win.clear && !crate::macos::under_dock(rect);
    let app = app.clone();
    // ScreenCaptureKit blocks while it works: keep it off the main thread.
    std::thread::spawn(move || {
        if let Some(secs) = delay {
            // Timed: count down first, then capture the window as it is then.
            match countdown(&app, &d, secs.clamp(1, MAX_DELAY), Timed::Window, rect) {
                Ok(true) => {}
                Ok(false) => return,
                Err(e) => {
                    report_failed(&app, e, again(Mode::Window, delay));
                    return;
                }
            }
        }
        // As it was when the screen froze, or as it is now after a countdown.
        let pointer = if delay.is_some() { Pointer::wanted(&app) } else { frozen.pointer.filter(|_| super::pointer::show(&app)) };
        #[cfg(target_os = "macos")]
        let live = {
            let shadow = !app.state::<crate::settings::SettingsState>().get().window_shadow_off;
            crate::sck::capture_window(id, shadow)
        };
        #[cfg(not(target_os = "macos"))]
        let live: Result<RgbaImage, String> = Err("not supported".into());
        let alone = live.is_ok();
        // Without a countdown it's the window as it was when the screen froze: that has what shows
        // of it, and the live picture its shape and shadow. If something was over it, it's live.
        #[cfg(target_os = "macos")]
        let live = live.map(|mut img| {
            if delay.is_none() && clear {
                let s = frozen.image.width() as f64 / d.w;
                let whole = crate::macos::list_windows().iter().find(|w| w.id == id).map(|w| (w.x - d.x, w.y - d.y, w.w, w.h));
                let done = whole.is_some_and(|at| as_frozen(&mut img, &frozen.image, at, s));
                log::info!("the window is {}", if done { "as it was when the screen froze" } else { "live: its frozen picture doesn't match" });
            }
            img
        });
        let img = live.unwrap_or_else(|e| {
            log::warn!("window capture failed ({e}); cutting it out of the frozen screen");
            let s = frozen.image.width() as f64 / d.w;
            let (px, py) = ((win.x * s).round() as u32, (win.y * s).round() as u32);
            let pw = ((win.w * s).round() as u32).clamp(1, frozen.image.width() - px);
            let ph = ((win.h * s).round() as u32).clamp(1, frozen.image.height() - py);
            image::imageops::crop_imm(&frozen.image, px, py, pw, ph).to_image()
        });
        let pointer = pointer.and_then(|p| {
            if alone { on_window(&p, id, rect, &img, d.scale) } else { p.on(rect, img.width() as f64 / win.w, (0.0, 0.0)) }
        });
        let mut from = Source::of(&win);
        if from.app.is_empty() {
            from.app = frozen.app_name;
        }
        let started = if delay.is_some() { Instant::now() } else { frozen.started };
        if let Err(e) = deliver(&app, img, started, "window", d, rect, from, pointer) {
            report_failed(&app, e, again(Mode::Window, delay));
        }
    });
    Ok(())
}

/// Puts what the frozen display shows of a window into a live picture of it and its shadow, which
/// keeps its round, see-through edges. `at` is the window on the display in points, `s` pixels a
/// point. False, with the picture as it was, if the window isn't all on the display or has changed size.
fn as_frozen(img: &mut RgbaImage, screen: &RgbaImage, at: (f64, f64, f64, f64), s: f64) -> bool {
    let (x, y, w, h) = ((at.0 * s).round(), (at.1 * s).round(), (at.2 * s).round(), (at.3 * s).round());
    if x < 0.0 || y < 0.0 || x + w > screen.width() as f64 || y + h > screen.height() as f64 {
        return false;
    }
    let Some((ox, oy, ow, oh)) = crate::sck::opaque_box(img) else { return false };
    if (ow as f64 - w).abs() > 2.0 || (oh as f64 - h).abs() > 2.0 {
        return false;
    }
    for dy in 0..oh.min(h as u32) {
        for dx in 0..ow.min(w as u32) {
            let p = img.get_pixel_mut(ox + dx, oy + dy);
            if p[3] == 255 {
                *p = *screen.get_pixel(x as u32 + dx, y as u32 + dy);
            }
        }
    }
    true
}

/// The pointer on a window captured alone. The window sits inside the picture with its shadow
/// around it, and may hang off the display or have moved since it was picked (`rect`).
fn on_window(p: &Pointer, id: u32, rect: (f64, f64, f64, f64), img: &RgbaImage, scale: f64) -> Option<Placed> {
    #[cfg(target_os = "macos")]
    let area = crate::macos::list_windows().iter().find(|w| w.id == id).map_or(rect, |w| (w.x, w.y, w.w, w.h));
    #[cfg(not(target_os = "macos"))]
    let area = {
        let _ = id;
        rect
    };
    p.on(area, scale, window_origin(img, area.2 * scale, area.3 * scale))
}

/// Where a `w`×`h` px window starts within a picture of it and its shadow: the solid part of
/// the picture, or the middle if the window is too see-through to tell.
fn window_origin(img: &RgbaImage, w: f64, h: f64) -> (f64, f64) {
    #[cfg(target_os = "macos")]
    if let Some((x, y, ow, oh)) = crate::sck::opaque_box(img)
        && (ow as f64 - w).abs() <= 4.0
        && (oh as f64 - h).abs() <= 4.0
    {
        return (x as f64, y as f64);
    }
    ((img.width() as f64 - w) / 2.0, (img.height() as f64 - h) / 2.0)
}

pub fn cancel_region(app: &AppHandle) {
    let frozen = app.state::<CaptureState>().frozen.lock().unwrap().take();
    hide_overlay(app);
    super::idle::rest_later(app);
    if bring_back(app) {
        return;
    }
    if let Some(f) = frozen {
        restore_focus(f.app_pid);
    }
}

pub(super) fn hide_overlay(app: &AppHandle) {
    if let Some(o) = app.get_webview_window(OVERLAY_LABEL) {
        let _ = o.hide();
        #[cfg(target_os = "macos")]
        let _ = app.run_on_main_thread(crate::macos::take_down_still);
        // It can let go of the frozen screen now.
        let _ = o.emit("overlay:hidden", ());
        super::idle::swap_later(app);
    }
}

/// A rectangle in points (relative to the display's top-left corner) as a pixel crop of that
/// display's image: rounded, kept inside the image, and at least one pixel each way.
fn crop_px(image: &RgbaImage, display_w: f64, (x, y, w, h): (f64, f64, f64, f64)) -> (u32, u32, u32, u32) {
    let scale = image.width() as f64 / display_w;
    let (iw, ih) = (image.width(), image.height());
    let px = ((x * scale).round().max(0.0) as u32).min(iw.saturating_sub(1));
    let py = ((y * scale).round().max(0.0) as u32).min(ih.saturating_sub(1));
    let pw = ((w * scale).round() as u32).clamp(1, iw - px);
    let ph = ((h * scale).round() as u32).clamp(1, ih - py);
    (px, py, pw, ph)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_window_is_found_inside_its_shadow() {
        let window = |x0, y0, w, h, alpha| {
            RgbaImage::from_fn(120, 100, |x, y| image::Rgba([0, 0, 0, if x >= x0 && y >= y0 && x < x0 + w && y < y0 + h { alpha } else { 40 }]))
        };
        assert_eq!(window_origin(&window(10, 6, 100, 80, 255), 100.0, 80.0), (10.0, 6.0));
        assert_eq!(window_origin(&window(10, 6, 100, 80, 200), 100.0, 80.0), (10.0, 10.0), "see-through: centered");
    }

    #[test]
    fn a_window_is_taken_from_the_frozen_screen() {
        let screen = RgbaImage::from_fn(200, 160, |x, y| image::Rgba([x as u8, y as u8, 7, 255]));
        // A 100×80 px window with a shadow around it and a see-through corner.
        let live = RgbaImage::from_fn(120, 100, |x, y| {
            let on = (10..110).contains(&x) && (6..86).contains(&y);
            image::Rgba([200, 200, 200, if !on { 40 } else if x == 10 && y == 6 { 90 } else { 255 }])
        });
        let mut img = live.clone();
        assert!(as_frozen(&mut img, &screen, (20.0, 15.0, 50.0, 40.0), 2.0));
        assert_eq!(img.get_pixel(11, 6).0, [41, 30, 7, 255]);
        assert_eq!(img.get_pixel(109, 85).0, [139, 109, 7, 255]);
        assert_eq!((img.get_pixel(10, 6), img.get_pixel(0, 0)), (live.get_pixel(10, 6), live.get_pixel(0, 0)), "its edge and shadow stay");
        for at in [(80.0, 15.0, 50.0, 40.0), (-5.0, 15.0, 50.0, 40.0), (20.0, 15.0, 40.0, 40.0)] {
            let mut img = live.clone();
            assert!(!as_frozen(&mut img, &screen, at, 2.0) && img == live);
        }
    }

    /// Needs Screen Recording: cargo test -- --ignored --nocapture real_windows
    #[test]
    #[ignore]
    #[cfg(target_os = "macos")]
    fn real_windows_line_up_with_the_frozen_screen() {
        let (d, m) = display_under_cursor().unwrap();
        let screen = grab(&d, &m).unwrap();
        let s = screen.width() as f64 / d.w;
        let all = crate::macos::list_windows();
        for w in windows_on(&d).iter().take(8) {
            let at = all.iter().find(|a| a.id == w.id).map(|a| (a.x - d.x, a.y - d.y, a.w, a.h)).unwrap();
            for shadow in [true, false] {
                let Ok(live) = crate::sck::capture_window(w.id, shadow) else { continue };
                // How much differs in place, and a pixel off each way, which should be worse.
                let differs = |dx: f64, dy: f64| {
                    let mut img = live.clone();
                    if !as_frozen(&mut img, &screen, (at.0 + dx / s, at.1 + dy / s, at.2, at.3), s) {
                        return None;
                    }
                    let solid = || live.pixels().zip(img.pixels()).filter(|(a, _)| a[3] == 255);
                    let off = solid().filter(|(a, b)| (0..3).any(|i| a[i].abs_diff(b[i]) > 24)).count();
                    Some((off as f64 * 1000.0 / solid().count().max(1) as f64).round() / 10.0)
                };
                println!("window {}, clear {}, shadow {shadow}: {:?}% differs; a pixel off: {:?}", w.id, w.clear, differs(0.0, 0.0), [(1.0, 0.0), (-1.0, 0.0), (0.0, 1.0), (0.0, -1.0)].map(|(x, y)| differs(x, y)));
            }
        }
    }

    #[test]
    fn crop_scales_points_to_pixels_and_stays_inside() {
        let img = RgbaImage::new(200, 100); // a 100×50 pt display at 2×
        assert_eq!(crop_px(&img, 100.0, (10.0, 5.0, 20.0, 10.0)), (20, 10, 40, 20));
        // Hanging off the top-left: starts at the edge.
        assert_eq!(crop_px(&img, 100.0, (-3.0, -3.0, 10.0, 10.0)), (0, 0, 20, 20));
        // Hanging off the bottom-right: cut at the edge.
        assert_eq!(crop_px(&img, 100.0, (90.0, 40.0, 50.0, 50.0)), (180, 80, 20, 20));
        // Never empty, even past the edge or with no size.
        assert_eq!(crop_px(&img, 100.0, (150.0, 80.0, 0.0, 0.0)), (199, 99, 1, 1));
    }
}
