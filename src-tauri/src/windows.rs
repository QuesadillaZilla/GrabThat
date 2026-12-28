//! GrabThat's windows: the ones made hidden at launch so a capture only has to move and show
//! them, the About and Settings windows, and the Dock icon that comes and goes with them.

use std::collections::{HashMap, HashSet};
use std::sync::{Condvar, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

use crate::capture::{self, CARD_LABEL, OVERLAY_LABEL};
use crate::editor;
use crate::panel;
use crate::util::err;
#[cfg(target_os = "macos")]
use crate::{macos, scroll};

pub const SETTINGS_LABEL: &str = "settings";
pub const ABOUT_LABEL: &str = "about";
pub const UPDATE_LABEL: &str = "update";

/// Opens the editor window on its library view (PRD LB-1).
pub fn show_library(app: &AppHandle) -> Result<(), String> {
    editor::show_view(app, editor::View::Library)
}

/// GrabThat lives in the menu bar, but while its editor/library or settings window is open it
/// shows in the Dock and ⌘-Tab like a normal app. `closing` is a window on its way out.
pub fn update_dock(app: &AppHandle, closing: Option<&str>) {
    #[cfg(target_os = "macos")]
    {
        let open = [SETTINGS_LABEL, ABOUT_LABEL, UPDATE_LABEL, editor::EDITOR_LABEL].iter().any(|label| {
            Some(*label) != closing
                && app.get_webview_window(label).is_some_and(|w| w.is_visible().unwrap_or(false))
        });
        let policy = if open { tauri::ActivationPolicy::Regular } else { tauri::ActivationPolicy::Accessory };
        let handle = app.clone();
        let _ = app.run_on_main_thread(move || {
            let _ = handle.set_activation_policy(policy);
        });
    }
}

/// GrabThat's own About window (About.svelte), in place of the plain macOS panel.
pub fn show_about(app: &AppHandle) -> Result<(), String> {
    let w = match app.get_webview_window(ABOUT_LABEL) {
        Some(w) => w,
        None => {
            let w = WebviewWindowBuilder::new(app, ABOUT_LABEL, WebviewUrl::App("index.html".into()))
                .title("About GrabThat")
                .background_color(tauri::window::Color(30, 30, 32, 255))
                .inner_size(640.0, 400.0) // the splash artwork's shape
                .resizable(false)
                .maximizable(false)
                .minimizable(false)
                .center();
            #[cfg(target_os = "macos")]
            let w = w.title_bar_style(tauri::TitleBarStyle::Overlay).hidden_title(true);
            w.build().map_err(err)?
        }
    };
    let _ = w.show();
    let _ = w.set_focus();
    update_dock(app, None);
    Ok(())
}

/// What's new in the version on offer (Update.svelte).
pub fn show_update(app: &AppHandle) -> Result<(), String> {
    let w = match app.get_webview_window(UPDATE_LABEL) {
        Some(w) => w,
        None => {
            let w = WebviewWindowBuilder::new(app, UPDATE_LABEL, WebviewUrl::App("index.html".into()))
                .title("GrabThat Update")
                .background_color(tauri::window::Color(30, 30, 32, 255))
                .inner_size(460.0, 440.0)
                .min_inner_size(400.0, 320.0)
                .maximizable(false)
                .minimizable(false)
                .center();
            #[cfg(target_os = "macos")]
            let w = w.title_bar_style(tauri::TitleBarStyle::Overlay).hidden_title(true);
            w.build().map_err(err)?
        }
    };
    let _ = w.show();
    let _ = w.set_focus();
    update_dock(app, None);
    Ok(())
}

/// Opens the settings window (PRD SH-5), or brings it forward.
pub fn show_settings(app: &AppHandle) -> Result<(), String> {
    show_settings_on(app, "")
}

/// Opens the settings window on one of its pages (its name in Settings.svelte), or on the one
/// it's showing for "".
pub fn show_settings_on(app: &AppHandle, page: &str) -> Result<(), String> {
    let w = match app.get_webview_window(SETTINGS_LABEL) {
        Some(w) => {
            let _ = w.emit("settings:page", page);
            w
        }
        None => WebviewWindowBuilder::new(app, SETTINGS_LABEL, WebviewUrl::App("index.html".into()))
            .initialization_script(format!("window.__GRABTHAT_PAGE__ = {page:?};"))
            .title("GrabThat Settings")
            .title_bar_style(tauri::TitleBarStyle::Overlay)
            .hidden_title(true)
            .traffic_light_position(tauri::LogicalPosition::new(20.0, 21.0)) // as in the editor
            .background_color(tauri::window::Color(30, 30, 32, 255))
            .inner_size(780.0, 600.0)
            .min_inner_size(700.0, 480.0)
            .maximizable(false)
            .center()
            .build()
            .map_err(err)?,
    };
    let _ = w.unminimize();
    let _ = w.show();
    let _ = w.set_focus();
    update_dock(app, None);
    Ok(())
}

// ---- Made at launch -------------------------------------------------------------------------

/// Makes the capture windows every capture uses, all hidden, so it only has to move and show
/// them. The others are made when needed: see `need`.
pub fn create_hidden(app: &tauri::App) -> tauri::Result<()> {
    make_overlay(app.handle())?;

    #[cfg(target_os = "macos")]
    let page = !crate::rust_card::on();
    #[cfg(not(target_os = "macos"))]
    let page = true;
    if page {
        make_card(app.handle())?;
    } else {
        #[cfg(target_os = "macos")]
        crate::rust_card::make(app.handle());
    }

    // The panel under the menu bar icon.
    floating_panel(app.handle(), panel::LABEL, panel::SIZE, |b| b.accept_first_mouse(true))?;

    Ok(())
}

/// After-capture card: transparent so it can be a rounded glass panel. The blur of what's
/// behind it is macOS's (popover material, light or dark with the app), since a web page
/// can only blur its own content. Another app is usually active when it comes up, so its
/// buttons take the first click, which macOS would otherwise spend on waking the window.
fn make_card(app: &AppHandle) -> tauri::Result<()> {
    let card = floating_panel(app, CARD_LABEL, capture::CARD_WINDOW, |b| {
        b.accept_first_mouse(true).effects(
            tauri::window::EffectsBuilder::new()
                .effect(tauri::window::Effect::Popover)
                .state(tauri::window::EffectState::Active)
                .radius(16.0)
                .build(),
        )
    })?;
    // Only the card itself is glass; its window is bigger, for the pile that stands out of it.
    #[cfg(target_os = "macos")]
    {
        let ns = card.ns_window()? as usize;
        app.run_on_main_thread(move || macos::place_glass(ns as *mut _, capture::CARD_AT))?;
    }
    let _ = card;
    Ok(())
}

/// Swaps the card for a new one, when its page has stopped answering. Off the main thread.
pub fn fresh_card(app: &AppHandle) -> bool {
    if let Some(c) = app.get_webview_window(CARD_LABEL) {
        let _ = c.destroy();
    }
    wait_until_gone(app, &[CARD_LABEL]);
    gone(CARD_LABEL);
    if let Err(e) = make_card(app) {
        log::error!("the card couldn't be made again: {e}");
        return false;
    }
    wait_until_listening(&[CARD_LABEL])
}

/// The overlay: set up as a full-screen shield rather than a floating panel. See-through until its
/// page has drawn the frozen screen, which fills it: a plain window flashes white first.
fn make_overlay(app: &AppHandle) -> tauri::Result<()> {
    let overlay = WebviewWindowBuilder::new(app, OVERLAY_LABEL, WebviewUrl::App("index.html".into()))
        .title("GrabThat Capture")
        .decorations(false)
        .transparent(true)
        .resizable(false)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .visible(false)
        .focused(false)
        .build()?;
    #[cfg(target_os = "macos")]
    {
        let ns = overlay.ns_window()? as usize;
        app.run_on_main_thread(move || macos::make_overlay_window(ns as *mut _))?;
    }
    #[cfg(not(target_os = "macos"))]
    let _ = overlay;
    Ok(())
}

/// Held while a capture opens on the overlay, and while it's being replaced. Whether it has been
/// used since it was made.
static OVERLAY: Mutex<bool> = Mutex::new(false);

/// The overlay, for a capture that's opening. Waits if it's just being replaced, or if its page
/// isn't listening yet. Call it off the main thread.
pub fn use_overlay(app: &AppHandle) -> MutexGuard<'static, bool> {
    let mut used = OVERLAY.lock().unwrap();
    *used = true;
    // Only if replacing it failed.
    if app.get_webview_window(OVERLAY_LABEL).is_none()
        && let Err(e) = make_overlay(app)
    {
        log::error!("the overlay couldn't be made: {e}");
    }
    if !wait_until_listening(&[OVERLAY_LABEL]) {
        log::warn!("the overlay hasn't said it's listening");
    }
    used
}

/// Swaps the overlay for a new one if it has been used. It's hidden the moment a capture ends,
/// and a hidden page never finishes clearing itself: it keeps about 90 MB of its last capture.
/// Call it once things are quiet, off the main thread.
pub fn fresh_overlay(app: &AppHandle) {
    let mut used = OVERLAY.lock().unwrap();
    if !*used || capture::capturing(app) {
        return;
    }
    let started = Instant::now();
    if let Some(o) = app.get_webview_window(OVERLAY_LABEL) {
        let _ = o.destroy();
    }
    wait_until_gone(app, &[OVERLAY_LABEL]);
    gone(OVERLAY_LABEL);
    if let Err(e) = make_overlay(app) {
        return log::error!("the overlay couldn't be made again: {e}");
    }
    *used = false;
    if wait_until_listening(&[OVERLAY_LABEL]) {
        log::info!("new overlay in {} ms", started.elapsed().as_millis());
    }
}

/// A hidden, transparent, borderless window that floats above other apps without taking
/// focus (a non-activating panel on macOS). `extra` adds what's particular to one of them.
fn floating_panel<'a>(
    app: &'a AppHandle,
    label: &str,
    (w, h): (f64, f64),
    extra: impl FnOnce(WebviewWindowBuilder<'a, tauri::Wry, AppHandle>) -> WebviewWindowBuilder<'a, tauri::Wry, AppHandle>,
) -> tauri::Result<WebviewWindow> {
    let builder = WebviewWindowBuilder::new(app, label, WebviewUrl::App("index.html".into()))
        .title("GrabThat")
        .decorations(false)
        .transparent(true);
    let window = extra(builder)
        .resizable(false)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .visible(false)
        .focused(false)
        .inner_size(w, h)
        .build()?;
    #[cfg(target_os = "macos")]
    {
        let ns = window.ns_window()? as usize;
        app.run_on_main_thread(move || macos::make_floating_panel(ns as *mut _))?;
    }
    Ok(window)
}

// ---- Made when needed -----------------------------------------------------------------------
//
// The countdown, the frame and the scrolling capture's panel. Each is a web page of its own, which
// takes over 20 MB for as long as it exists, so they're made for a capture that uses them and
// closed again a while after. The capture screen asks for them as soon as a delay or scrolling is
// chosen (`prepare`), so they're there by the time an area is.

/// The countdown and its frame.
pub const TIMED: &[&str] = &[capture::COUNTDOWN_LABEL, capture::FRAME_LABEL];
/// The scrolling capture's panel and its frame.
#[cfg(target_os = "macos")]
pub const SCROLLING: &[&str] = &[scroll::SCROLL_LABEL, capture::FRAME_LABEL];

/// How long they stay after they were last needed, for the next capture like it.
const KEPT_FOR: Duration = Duration::from_secs(60);
/// The longest to wait for one to be made.
const MADE_WITHIN: Duration = Duration::from_secs(5);

/// Held while they're made or closed, never on the main thread: that's where both really happen.
/// How many captures have them now, and how often they've been needed.
static USES: Mutex<Uses> = Mutex::new(Uses { now: 0, turn: 0 });
/// The windows whose pages are listening. What's sent to one before that is lost.
static LISTENING: (Mutex<Option<HashSet<String>>>, Condvar) = (Mutex::new(None), Condvar::new());

struct Uses {
    now: u32,
    turn: u64,
}

/// Keeps the windows open until it's dropped.
#[must_use]
pub struct InUse(AppHandle);

impl Drop for InUse {
    fn drop(&mut self) {
        let mut uses = USES.lock().unwrap();
        uses.now -= 1;
        uses.turn += 1;
        let (app, turn) = (self.0.clone(), uses.turn);
        std::thread::spawn(move || close_later(&app, turn));
    }
}

/// Makes sure these windows are there and listening. Blocks: call it off the main thread.
pub fn need(app: &AppHandle, labels: &[&str]) -> Result<InUse, String> {
    let started = Instant::now();
    let mut uses = USES.lock().unwrap();
    let mut made = false;
    for label in labels {
        if app.get_webview_window(label).is_none() {
            make(app, label).map_err(err)?;
            made = true;
        }
    }
    if !wait_until_listening(labels) {
        return Err(format!("the {} window didn't open in time", labels[0]));
    }
    if made {
        log::info!("{} made in {} ms", labels.join(" and "), started.elapsed().as_millis());
    }
    uses.now += 1;
    uses.turn += 1;
    Ok(InUse(app.clone()))
}

fn wait_until_listening(labels: &[&str]) -> bool {
    let all = |on: &Option<HashSet<String>>| on.as_ref().is_some_and(|on| labels.iter().all(|l| on.contains(*l)));
    let on = LISTENING.0.lock().unwrap();
    all(&LISTENING.1.wait_timeout_while(on, MADE_WITHIN, |on| !all(on)).unwrap().0)
}

/// Until closed windows are really gone, ones of the same name can't be made.
fn wait_until_gone(app: &AppHandle, labels: &[&str]) {
    let since = Instant::now();
    while labels.iter().any(|l| app.get_webview_window(l).is_some()) && since.elapsed() < MADE_WITHIN {
        std::thread::sleep(Duration::from_millis(10));
    }
}

/// Has them ready for a capture that's about to need them.
pub fn prepare(app: &AppHandle, labels: &'static [&'static str]) {
    let app = app.clone();
    std::thread::spawn(move || {
        if let Err(e) = need(&app, labels) {
            log::warn!("not ready ahead of time: {e}"); // the capture itself tries again
        }
    });
}

/// How many times each window's page has loaded.
static LOADED: Mutex<Option<HashMap<String, u32>>> = Mutex::new(None);

/// Changes when a window's page is loaded again, which forgets what it was showing.
pub fn page_of(label: &str) -> u32 {
    LOADED.lock().unwrap().as_ref().and_then(|l| l.get(label).copied()).unwrap_or(0)
}

/// A window's page is listening for what it's told.
pub fn listening(label: &str) {
    *LOADED.lock().unwrap().get_or_insert_default().entry(label.to_string()).or_default() += 1;
    LISTENING.0.lock().unwrap().get_or_insert_default().insert(label.to_string());
    LISTENING.1.notify_all();
}

/// A window has gone, however it went.
pub fn gone(label: &str) {
    if let Some(on) = LISTENING.0.lock().unwrap().as_mut() {
        on.remove(label);
    }
}

fn make(app: &AppHandle, label: &str) -> tauri::Result<()> {
    gone(label);
    match label {
        // A small panel, shown while a countdown runs.
        capture::COUNTDOWN_LABEL => floating_panel(app, label, (capture::COUNTDOWN_SIZE, capture::COUNTDOWN_SIZE), |b| b)?,
        // Its buttons work on the first click, while another app is active.
        #[cfg(target_os = "macos")]
        scroll::SCROLL_LABEL => floating_panel(app, label, (scroll::PANEL_W, scroll::PANEL_H), |b| b.accept_first_mouse(true))?,
        // Around the chosen area: click-through.
        _ => {
            let frame = floating_panel(app, label, (100.0, 100.0), |b| b)?;
            frame.set_ignore_cursor_events(true)?;
            frame
        }
    };
    Ok(())
}

/// Closes them once they've been left alone for a while.
fn close_later(app: &AppHandle, turn: u64) {
    loop {
        std::thread::sleep(KEPT_FOR);
        let uses = USES.lock().unwrap();
        if uses.turn != turn || uses.now > 0 {
            return; // needed since: whoever did closes them
        }
        if capture::capturing(app) {
            continue; // something is being chosen, which may be for them
        }
        let labels = [capture::COUNTDOWN_LABEL, capture::FRAME_LABEL, #[cfg(target_os = "macos")] scroll::SCROLL_LABEL];
        for w in labels.iter().filter_map(|l| app.get_webview_window(l)) {
            let _ = w.destroy();
        }
        wait_until_gone(app, &labels);
        return;
    }
}
