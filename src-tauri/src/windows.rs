//! GrabThat's windows: the ones made hidden at launch so a capture only has to move and show
//! them, the About and Settings windows, and the Dock icon that comes and goes with them.

use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Condvar, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

use crate::capture::{self, CARD_LABEL, OVERLAY_LABEL};
use crate::editor;
use crate::panel;
use crate::util::err;
use crate::platform::app::title_bar;
use crate::platform::{self, TitleBar, desktop};
use crate::scroll;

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
    let open = [SETTINGS_LABEL, ABOUT_LABEL, UPDATE_LABEL, editor::EDITOR_LABEL].iter().any(|label| {
        Some(*label) != closing && app.get_webview_window(label).is_some_and(|w| w.is_visible().unwrap_or(false))
    });
    platform::app::show_in_dock(app, open);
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
            title_bar(w, TitleBar::Plain).build().map_err(err)?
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
            title_bar(w, TitleBar::Plain).build().map_err(err)?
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
        None => {
            let w = WebviewWindowBuilder::new(app, SETTINGS_LABEL, WebviewUrl::App("index.html".into()))
                .initialization_script(format!("window.__GRABTHAT_PAGE__ = {page:?};"))
                .title("GrabThat Settings")
                .background_color(tauri::window::Color(30, 30, 32, 255))
                .inner_size(780.0, 600.0)
                .min_inner_size(700.0, 480.0)
                .maximizable(false)
                .center();
            title_bar(w, TitleBar::Strip).build().map_err(err)?
        }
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

    // The page's card is made when it's needed. This is the one the system draws.
    if platform::card::on() {
        platform::card::make(app.handle());
    }

    // The panel under the menu bar icon.
    floating_panel(app.handle(), panel::LABEL, panel::SIZE, |b| b.accept_first_mouse(true))?;

    Ok(())
}

/// The side tab (side.rs). A click on it leaves the keyboard where it is, and captures don't show it.
pub fn make_tab(app: &AppHandle, label: &str) -> tauri::Result<()> {
    floating_panel(app, label, crate::side::TAB, |b| b.accept_first_mouse(true).focusable(false).content_protected(unseen_by_captures())).map(|_| ())
}

/// After-capture card: transparent so it can be a rounded glass panel. The blur of what's
/// behind it is macOS's (popover material, light or dark with the app), since a web page
/// can only blur its own content. Another app is usually active when it comes up, so its
/// buttons take the first click, which macOS would otherwise spend on waking the window, and
/// that app stays in front.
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
    platform::card::stay_back(app, &card)?;
    // Only the card itself is glass; its window is bigger, for the pile that stands out of it.
    platform::card::glass(app, &card, capture::CARD_AT)
}

/// Held while the card is made or closed. Never on the main thread: that's where both really happen.
static CARD: Mutex<()> = Mutex::new(());
/// Changes when the card has been needed, so that only the last one to need it closes it.
static CARD_TURN: AtomicU64 = AtomicU64::new(0);
/// How long the card stays after it was last needed: captures often come a few at a time, and it's
/// quickly made again.
const CARD_KEPT_FOR: Duration = Duration::from_secs(15);

/// Whether the card is there and its page is listening.
pub fn card_there(app: &AppHandle) -> bool {
    LISTENING.0.lock().unwrap().as_ref().is_some_and(|on| on.contains(CARD_LABEL)) && app.get_webview_window(CARD_LABEL).is_some()
}

/// Makes sure the card is there and listening: its page takes over 20 MB for as long as it exists,
/// so it's made for a capture and closed a while after. Blocks: call it off the main thread.
pub fn need_card(app: &AppHandle) -> bool {
    let _held = CARD.lock().unwrap();
    if card_there(app) {
        return true;
    }
    let started = Instant::now();
    if app.get_webview_window(CARD_LABEL).is_none() {
        gone(CARD_LABEL);
        if let Err(e) = make_card(app) {
            log::error!("the card couldn't be made: {e}");
            return false;
        }
    }
    let ready = wait_until_listening(&[CARD_LABEL]);
    log::info!("the card was made in {} ms", started.elapsed().as_millis());
    ready
}

/// Has the card ready for a capture that's being chosen, if that's where it will go.
pub fn prepare_card(app: &AppHandle) {
    if platform::card::on() || app.state::<crate::settings::SettingsState>().get().after_capture != crate::settings::AfterCapture::Card {
        return;
    }
    let app = app.clone();
    std::thread::spawn(move || {
        need_card(&app);
        rest_card(&app); // the capture may be called off
    });
}

/// Closes the card once it has been left alone for a while.
pub fn rest_card(app: &AppHandle) {
    let turn = CARD_TURN.fetch_add(1, Ordering::Relaxed) + 1;
    let app = app.clone();
    std::thread::spawn(move || {
        loop {
            std::thread::sleep(CARD_KEPT_FOR);
            let _held = CARD.lock().unwrap();
            if CARD_TURN.load(Ordering::Relaxed) != turn {
                return; // needed since: whoever did closes it
            }
            if capture::capturing(&app) || !capture::let_card_go(&app) {
                continue;
            }
            if let Some(card) = app.get_webview_window(CARD_LABEL) {
                let _ = card.destroy();
                wait_until_gone(&app, &[CARD_LABEL]);
                log::info!("the card was let go of");
            }
            return;
        }
    });
}

/// Swaps the card for a new one, when its page has stopped answering. Off the main thread.
pub fn fresh_card(app: &AppHandle) -> bool {
    let _held = CARD.lock().unwrap();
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
    desktop::cover_screen(app, &overlay)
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

/// Yes, but for a debug build started with `GRABTHAT_SEEN`, to take pictures of these windows.
fn unseen_by_captures() -> bool {
    !(cfg!(debug_assertions) && std::env::var_os("GRABTHAT_SEEN").is_some())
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
    // So the card isn't in the next capture, nor the panel in the one it films. A Mac leaves them out
    // as it captures instead.
    #[cfg(windows)]
    let builder = builder.content_protected(unseen_by_captures());
    let window = extra(builder)
        .resizable(false)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .visible(false)
        .focused(false)
        .inner_size(w, h)
        .build()?;
    desktop::float(app, &window)?;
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
        let labels = [capture::COUNTDOWN_LABEL, capture::FRAME_LABEL, scroll::SCROLL_LABEL];
        for w in labels.iter().filter_map(|l| app.get_webview_window(l)) {
            let _ = w.destroy();
        }
        wait_until_gone(app, &labels);
        return;
    }
}
