//! The side tab (PRD OS-11, SideTab.svelte): a small tab at the edge of the screen, for systems with
//! no menu bar. A click on it opens the sidebar menu or the capture menu, which share the menu bar
//! panel's window (panel.rs) and its page. Both can be dragged, and snap to the nearest side. The menu
//! of the icon by the clock is there too (ClockMenu.svelte).

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::{Condvar, Mutex};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager};

use crate::capture::{self, Display};
use crate::platform::{self, desktop};
use crate::settings::SettingsState;
use crate::util::err;
use crate::{panel, windows};

/// The tabs' windows are `tab-0`, `tab-1` and so on, one for each display that has one.
const TAB_LABEL: &str = "tab-";
/// The tab when it's pointed at, with the room for its shadow. The page has the same numbers.
pub const TAB: (f64, f64) = (40.0, 72.0);
/// The sidebar at its usual size, and the capture menu beside the tab.
const SIDEBAR: (f64, f64) = (289.0, 478.0);
const LIST: (f64, f64) = (232.0, 214.0);
/// The menu of the icon by the clock with an update in it, which makes it its tallest, the list that
/// opens beside it, and how far that lies over it.
const CLOCK: (f64, f64) = (260.0, 422.0);
const TIMED: (f64, f64) = (230.0, 191.0);
const LAP: f64 = 4.0;
/// Room for the shadow: on the side away from the screen's edge, above and below.
const ROOM: f64 = 48.0;
const ABOVE: f64 = 24.0;
const BELOW: f64 = 48.0;
/// Between the screen's edge and the capture menu: the tab, which stays there.
const PAST_TAB: f64 = 42.0;
/// Kept clear at the top and the bottom of the screen, where the taskbar usually is.
const CLEAR: (f64, f64) = (8.0, 56.0);
/// How big the sidebar can be made, in percent of its usual size.
pub const SIZES: (f64, f64) = (80.0, 120.0);
/// Between two sizes: there are five, as for the editor's side menus.
const SIZE_STEP: f64 = 10.0;

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Edge {
    #[default]
    Right,
    Left,
}

/// What a click on the tab opens.
#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Opens {
    #[default]
    Sidebar,
    Capture,
    /// Not for the tab: a right click on the icon by the clock.
    #[serde(skip_deserializing)]
    Clock,
}

/// Settings › Side tab.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct SideTab {
    pub on: bool,
    pub opens: Opens,
    pub side: Edge,
    /// How far down the screen its middle is, 0 to 1.
    pub at: f64,
    /// On every display, rather than only the main one.
    pub every_display: bool,
    pub hide_in_full_screen: bool,
    /// The sidebar's pin: it stays after a click elsewhere, and comes back after a capture.
    pub keep_open: bool,
    /// How big the sidebar is, in percent.
    pub size: f64,
}

impl Default for SideTab {
    fn default() -> Self {
        SideTab { on: true, opens: Opens::Sidebar, side: Edge::Right, at: 0.5, every_display: false, hide_in_full_screen: true, keep_open: false, size: 100.0 }
    }
}

#[derive(Default)]
pub struct SideState {
    /// Something changed, so the tabs are looked at now rather than at the next look.
    nudged: (Mutex<bool>, Condvar),
    /// Where each of its windows was put last, by label.
    placed: Mutex<HashMap<String, Placed>>,
    /// The tabs that are showing.
    showing: Mutex<HashMap<String, bool>>,
    drag: Mutex<Option<Drag>>,
    /// What's open, and on which display.
    open: Mutex<Option<(Opens, Display)>>,
    /// The pinned sidebar made way for a capture on this display, and is to come back.
    again: Mutex<Option<Display>>,
    /// The sidebar is only showing its size, while that's being changed.
    previewing: AtomicBool,
    /// Goes up with every change of it, so only the last one puts the sidebar away.
    sized: AtomicU64,
    /// Captures on their way.
    starting: AtomicUsize,
}

#[derive(Clone, Copy, Debug)]
struct Placed {
    at: (f64, f64),
    on: Display,
}

#[derive(Clone)]
struct Drag {
    label: String,
    /// From the window's corner to the pointer.
    grip: (f64, f64),
}

/// Whether this system has the side tab, in place of a menu bar.
pub fn on() -> bool {
    platform::can().side_tab
}

fn saved(app: &AppHandle) -> SideTab {
    app.state::<SettingsState>().get().side_tab
}

// ---- Places ---------------------------------------------------------------------------------

/// A window, and the part of it that's drawn: how far that is from its corner, and its size.
#[derive(Clone, Copy)]
struct Shape {
    window: (f64, f64),
    inset: (f64, f64),
    drawn: (f64, f64),
    /// Between the drawn part and the screen's edge.
    gap: f64,
}

fn tab_shape() -> Shape {
    Shape { window: TAB, inset: (0.0, 0.0), drawn: TAB, gap: 0.0 }
}

/// The nearest of the sidebar's sizes.
fn a_size(size: f64) -> f64 {
    if size.is_finite() { ((size / SIZE_STEP).round() * SIZE_STEP).clamp(SIZES.0, SIZES.1) } else { 100.0 }
}

/// How much bigger or smaller than `SIDEBAR` it's drawn. Every display gives it the same share, so a
/// size looks the same whatever the resolution: the default is `ON_FULL_HD` on a 1920 × 1080 one. A
/// wide display goes by its height, and a tall one by its width.
fn scale(d: &Display, size: f64) -> f64 {
    const ON_FULL_HD: f64 = 0.9;
    let share = (d.w / 1920.0).min(d.h / 1080.0);
    (size / 100.0 * ON_FULL_HD * share).min((d.h - CLEAR.0 - CLEAR.1) / SIDEBAR.1).max(0.3)
}

/// `scale` is the sidebar's. The room for its shadow stays the same.
fn shape(what: Opens, side: Edge, scale: f64) -> Shape {
    match what {
        Opens::Sidebar => {
            let drawn = (SIDEBAR.0 * scale, SIDEBAR.1 * scale);
            Shape { window: (drawn.0 + ROOM, drawn.1 + ABOVE + BELOW), inset: (if side == Edge::Right { ROOM } else { 0.0 }, ABOVE), drawn, gap: 0.0 }
        }
        Opens::Capture => Shape { window: (LIST.0 + 2.0 * ABOVE, LIST.1 + ABOVE + BELOW), inset: (ABOVE, ABOVE), drawn: LIST, gap: PAST_TAB },
        // `side` is the one the list beside it opens on.
        Opens::Clock => {
            let beside = TIMED.0 - LAP;
            let inset = (if side == Edge::Right { ABOVE } else { ABOVE + beside }, ABOVE);
            Shape { window: (CLOCK.0 + beside + 2.0 * ABOVE, CLOCK.1 + ABOVE + BELOW), inset, drawn: CLOCK, gap: 0.0 }
        }
    }
}

/// Where the top of something this tall goes, for its middle to be at `middle`, kept on its display.
fn top(d: &Display, middle: f64, h: f64) -> f64 {
    let last = d.y + d.h - CLEAR.1 - h;
    (middle - h / 2.0).min(last).max(d.y + CLEAR.0)
}

/// A window's corner, for what's drawn in it to sit at a side of a display.
fn spot(d: &Display, s: &Shape, side: Edge, at: f64) -> (f64, f64) {
    let x = match side {
        Edge::Right => d.x + d.w - s.gap - s.drawn.0,
        Edge::Left => d.x + s.gap,
    };
    (x - s.inset.0, top(d, d.y + at * d.h, s.drawn.1) - s.inset.1)
}

/// The window's corner for the menu of the icon by the clock: over the icon, in the middle of it if
/// there's room. And the side with room for the list beside it. `icon` is x, y and width.
fn over_icon(d: &Display, icon: (f64, f64, f64)) -> ((f64, f64), Edge) {
    let x = (icon.0 + (icon.2 - CLOCK.0) / 2.0).min(d.x + d.w - CLEAR.0 - CLOCK.0).max(d.x + CLEAR.0);
    let side = if x + CLOCK.0 + TIMED.0 - LAP <= d.x + d.w - CLEAR.0 { Edge::Right } else { Edge::Left };
    // The icon may be in the little window of hidden icons, over the taskbar.
    let bottom = (icon.1 - CLEAR.0).min(d.y + d.h - CLEAR.1).max(d.y + CLEAR.0 + CLOCK.1);
    let inset = shape(Opens::Clock, side, 1.0).inset;
    ((x - inset.0, bottom - CLOCK.1 - inset.1), side)
}

/// Where a window that's being dragged goes: with the pointer, but not off its display.
fn held(d: &Display, s: &Shape, (x, y): (f64, f64)) -> (f64, f64) {
    let x = (x + s.inset.0).min(d.x + d.w - s.drawn.0).max(d.x) - s.inset.0;
    (x, top(d, y + s.inset.1 + s.drawn.1 / 2.0, s.drawn.1) - s.inset.1)
}

/// The side a window was let go nearest to, and how far down.
fn nearest(d: &Display, s: &Shape, (x, y): (f64, f64)) -> (Edge, f64) {
    let middle = (x + s.inset.0 + s.drawn.0 / 2.0, y + s.inset.1 + s.drawn.1 / 2.0);
    let side = if middle.0 < d.x + d.w / 2.0 { Edge::Left } else { Edge::Right };
    (side, ((middle.1 - d.y) / d.h).clamp(0.0, 1.0))
}

/// The line that shows where a window would snap to if it was let go here: on the edge of the screen, as
/// tall as what's drawn.
fn landing(d: &Display, s: &Shape, at: (f64, f64)) -> (f64, f64, f64, f64) {
    const WIDE: f64 = 4.0;
    let (side, down) = nearest(d, s, at);
    let x = if side == Edge::Right { d.x + d.w - WIDE } else { d.x };
    (x, top(d, d.y + down * d.h, s.drawn.1), WIDE, s.drawn.1)
}

/// The main display is the one everything else is measured from.
fn main_display(all: &[Display]) -> Option<Display> {
    all.iter().find(|d| d.x == 0.0 && d.y == 0.0).or(all.first()).copied()
}

fn put(app: &AppHandle, label: &str, at: (f64, f64), size: Option<(f64, f64)>, on: Display) {
    let Some(w) = app.get_webview_window(label) else { return };
    if let Err(e) = desktop::place(&w, at, size) {
        log::warn!("{label} couldn't be moved: {e}");
    }
    app.state::<SideState>().placed.lock().unwrap().insert(label.to_string(), Placed { at, on });
}

// ---- The tabs -------------------------------------------------------------------------------

/// Keeps the tabs where they belong, for as long as the app runs: displays come and go, other apps
/// fill the screen, and captures begin and end, and Windows doesn't tell about all of it.
pub fn watch(app: &AppHandle) {
    /// How often to look, and how often to ask for the displays again, which takes longer.
    const LOOK: Duration = Duration::from_millis(400);
    const DISPLAYS: Duration = Duration::from_secs(3);
    if !on() {
        return;
    }
    #[cfg(all(debug_assertions, target_os = "macos"))]
    watch_pointer(app);
    let app = app.clone();
    std::thread::spawn(move || {
        let (mut all, mut asked) = (capture::displays(), Instant::now());
        loop {
            if asked.elapsed() > DISPLAYS {
                (all, asked) = (capture::displays(), Instant::now());
            }
            look(&app, &all);
            let state = app.state::<SideState>();
            let mut nudged = state.nudged.1.wait_timeout_while(state.nudged.0.lock().unwrap(), LOOK, |n| !*n).unwrap().0;
            *nudged = false;
        }
    });
}

/// Looks at the tabs now.
fn nudge(app: &AppHandle) {
    let state = app.state::<SideState>();
    *state.nudged.0.lock().unwrap() = true;
    state.nudged.1.notify_all();
}

/// Makes the windows that are missing, here off the main thread, then has the main thread do the rest.
fn look(app: &AppHandle, all: &[Display]) {
    let s = saved(app);
    let wanted: Vec<Display> = match (s.on, s.every_display) {
        (false, _) => Vec::new(),
        (true, true) => all.to_vec(),
        (true, false) => main_display(all).into_iter().collect(),
    };
    for i in 0..wanted.len() {
        let label = format!("{TAB_LABEL}{i}");
        if app.get_webview_window(&label).is_none()
            && let Err(e) = windows::make_tab(app, &label)
        {
            log::error!("the side tab couldn't be made: {e}");
            return;
        }
    }
    let on = app.clone();
    let _ = app.run_on_main_thread(move || settle(&on, &s, &wanted));
}

fn settle(app: &AppHandle, s: &SideTab, wanted: &[Display]) {
    let state = app.state::<SideState>();
    if state.drag.lock().unwrap().is_some() {
        return;
    }
    let busy = state.starting.load(Ordering::SeqCst) > 0 || capture::capturing(app);
    let sidebar = state.open.lock().unwrap().filter(|o| o.0 == Opens::Sidebar).map(|o| o.1.id);
    for (i, d) in wanted.iter().enumerate() {
        let label = format!("{TAB_LABEL}{i}");
        let Some(w) = app.get_webview_window(&label) else { continue };
        let at = spot(d, &tab_shape(), s.side, s.at);
        let there = state.placed.lock().unwrap().get(&label).is_some_and(|p| p.at == at && p.on.id == d.id && p.on.scale == d.scale);
        if !there {
            put(app, &label, at, Some(TAB), *d);
        }
        // Its place is the sidebar's while that's open. Captures don't show it, but it would lie
        // over the capture screen.
        let show = !busy && sidebar != Some(d.id) && !(s.hide_in_full_screen && desktop::full_screen(d));
        if state.showing.lock().unwrap().insert(label, show) != Some(show) {
            desktop::show_quietly(&w, show);
        }
    }
    for (label, w) in app.webview_windows() {
        let extra = label.strip_prefix(TAB_LABEL).and_then(|n| n.parse().ok()).is_some_and(|n: usize| n >= wanted.len());
        if extra {
            let _ = w.destroy();
            state.placed.lock().unwrap().remove(&label);
            state.showing.lock().unwrap().remove(&label);
        }
    }
    if !busy {
        let again = state.again.lock().unwrap().take();
        if let Some(d) = again.filter(|_| s.keep_open)
            && let Err(e) = open(app, Opens::Sidebar, d, false)
        {
            log::warn!("the sidebar didn't come back: {e}");
        }
    }
}

// ---- Opening --------------------------------------------------------------------------------

/// What the page needs to know to draw itself.
#[derive(Clone, Serialize)]
struct Opened {
    what: Opens,
    side: Edge,
    /// Where the tab's middle is, from the top of what's drawn: it comes out of there.
    from: f64,
    scale: f64,
}

/// Opens the sidebar or the capture menu on a display. Without `keyboard`, what's in front keeps it.
fn open(app: &AppHandle, what: Opens, d: Display, keyboard: bool) -> Result<(), String> {
    let s = saved(app);
    let scale = scale(&d, s.size);
    let shape = shape(what, s.side, scale);
    let at = spot(&d, &shape, s.side, s.at);
    let from = d.y + s.at * d.h - at.1 - shape.inset.1;
    bring_up(app, d, at, shape.window, Opened { what, side: s.side, from, scale }, keyboard)
}

fn bring_up(app: &AppHandle, d: Display, at: (f64, f64), size: (f64, f64), how: Opened, keyboard: bool) -> Result<(), String> {
    *app.state::<SideState>().open.lock().unwrap() = Some((how.what, d));
    let opened = panel::bring_up(app, at, Some(size), how, keyboard);
    match opened {
        Ok(()) => _ = app.state::<SideState>().placed.lock().unwrap().insert(panel::LABEL.to_string(), Placed { at, on: d }),
        Err(_) => *app.state::<SideState>().open.lock().unwrap() = None,
    }
    nudge(app);
    opened
}

/// A click on a tab: opens what Settings says, or closes it.
pub fn clicked(app: &AppHandle, label: &str) -> Result<(), String> {
    if panel::close(app, true) {
        return Ok(());
    }
    let d = app.state::<SideState>().placed.lock().unwrap().get(label).map(|p| p.on);
    open(app, saved(app).opens, d.ok_or("that tab isn't anywhere")?, true)
}

/// A click on the icon by the clock: the sidebar, whether or not the tab is there.
pub fn icon_clicked(app: &AppHandle) {
    if panel::close(app, true) || panel::just_left(app) {
        return;
    }
    let opened = main_display(&capture::displays()).ok_or("no displays found".to_string()).and_then(|d| open(app, Opens::Sidebar, d, true));
    if let Err(e) = opened {
        log::error!("the sidebar did not open: {e}");
    }
}

/// A right click on the icon by the clock: its menu.
pub fn icon_menu(app: &AppHandle, icon: tauri::Rect) {
    panel::close(app, false);
    let opened = capture::display_under_cursor().and_then(|(d, _)| {
        let at = desktop::from_pixels(&d, icon.position.to_physical::<f64>(d.scale).into());
        let (at, side) = over_icon(&d, (at.0, at.1, icon.size.to_logical::<f64>(d.scale).width));
        let how = Opened { what: Opens::Clock, side, from: 0.0, scale: 1.0 };
        bring_up(app, d, at, shape(Opens::Clock, side, 1.0).window, how, true)
    });
    if let Err(e) = opened {
        log::error!("the menu by the clock did not open: {e}");
    }
}

/// The panel's window closed.
pub fn closed(app: &AppHandle) {
    if on() {
        *app.state::<SideState>().open.lock().unwrap() = None;
        app.state::<SideState>().previewing.store(false, Ordering::SeqCst);
        nudge(app);
    }
}

/// The pinned sidebar stays when another window takes over, and so does one that's showing its size.
pub fn stays(app: &AppHandle) -> bool {
    on() && (saved(app).keep_open || app.state::<SideState>().previewing.load(Ordering::SeqCst)) && app.state::<SideState>().open.lock().unwrap().is_some_and(|o| o.0 == Opens::Sidebar)
}

/// A capture is on its way, until this is dropped: the tab and the sidebar are out of its way.
pub struct Starting(AppHandle);

pub fn starting(app: &AppHandle) -> Option<Starting> {
    on().then(|| {
        let state = app.state::<SideState>();
        state.starting.fetch_add(1, Ordering::SeqCst);
        if stays(app) {
            let d = state.open.lock().unwrap().map(|o| o.1);
            *state.again.lock().unwrap() = d;
        }
        nudge(app);
        Starting(app.clone())
    })
}

impl Drop for Starting {
    fn drop(&mut self) {
        self.0.state::<SideState>().starting.fetch_sub(1, Ordering::SeqCst);
        nudge(&self.0);
    }
}

// ---- Dragging -------------------------------------------------------------------------------

/// What's drawn in one of its windows now.
fn shape_of(app: &AppHandle, label: &str) -> Shape {
    let open = *app.state::<SideState>().open.lock().unwrap();
    match open.filter(|_| label == panel::LABEL) {
        Some((what, d)) => {
            let s = saved(app);
            shape(what, s.side, scale(&d, s.size))
        }
        None => tab_shape(),
    }
}

/// The pointer has hold of a tab, or of the sidebar by its logo. `grip` is where it was pressed: by now
/// the pointer has gone on, far if it was quick.
pub fn grab(app: &AppHandle, label: &str, grip: (f64, f64)) {
    let state = app.state::<SideState>();
    if state.placed.lock().unwrap().contains_key(label) {
        *state.drag.lock().unwrap() = Some(Drag { label: label.to_string(), grip });
    }
}

/// The pointer moved with it. The pointer is asked for here: a page's own numbers go by the display
/// its window was on, and the window is on the move.
pub fn drag(app: &AppHandle, label: &str) {
    let state = app.state::<SideState>();
    let Some(drag) = state.drag.lock().unwrap().clone().filter(|d| d.label == label) else { return };
    let placed = state.placed.lock().unwrap().get(label).copied();
    if let (Some(p), Some(c)) = (placed, desktop::cursor()) {
        let shape = shape_of(app, label);
        let at = held(&p.on, &shape, (c.0 - drag.grip.0, c.1 - drag.grip.1));
        put(app, label, at, None, p.on);
        desktop::edge_line(&p.on, Some(landing(&p.on, &shape, at)));
    }
}

/// Let go: it snaps to the nearest side, and stays there from now on.
pub fn drop_here(app: &AppHandle, label: &str, glide: bool) -> Result<(), String> {
    let state = app.state::<SideState>();
    if state.drag.lock().unwrap().as_ref().is_none_or(|d| d.label != label) {
        return Ok(());
    }
    let placed = state.placed.lock().unwrap().get(label).copied();
    let moved = placed.map(|p| {
        desktop::edge_line(&p.on, None);
        let was = shape_of(app, label);
        let (side, at) = nearest(&p.on, &was, p.at);
        let saved = change(app, |s| (s.side, s.at) = (side, at));
        // The sidebar's shadow is on its other side now, so the window jumps for the sidebar not to.
        let now = shape_of(app, label);
        let from = (p.at.0 + was.inset.0 - now.inset.0, p.at.1);
        glide_to(app, label, from, spot(&p.on, &now, side, at), p.on, glide);
        saved
    });
    if moved.is_none() {
        *state.drag.lock().unwrap() = None;
    }
    moved.unwrap_or(Ok(()))
}

/// Moves a window to its place, which holds the tabs still until it's there.
fn glide_to(app: &AppHandle, label: &str, from: (f64, f64), to: (f64, f64), on: Display, glide: bool) {
    const STEPS: u32 = 14;
    let (app, label) = (app.clone(), label.to_string());
    std::thread::spawn(move || {
        for i in if glide { 0..=STEPS } else { STEPS..=STEPS } {
            let left = (1.0 - i as f64 / STEPS as f64).powi(3);
            let at = (to.0 + (from.0 - to.0) * left, to.1 + (from.1 - to.1) * left);
            let (on_main, label) = (app.clone(), label.clone());
            let _ = app.run_on_main_thread(move || put(&on_main, &label, at, None, on));
            std::thread::sleep(Duration::from_millis(14));
        }
        let end = app.clone();
        let _ = app.run_on_main_thread(move || {
            *end.state::<SideState>().drag.lock().unwrap() = None;
            nudge(&end);
        });
    });
}

/// The arrow keys: to a side, or a little up or down.
pub fn step(app: &AppHandle, x: i32, y: i32) -> Result<(), String> {
    const STEP: f64 = 40.0;
    let Some((_, d)) = *app.state::<SideState>().open.lock().unwrap() else { return Ok(()) };
    let h = shape_of(app, panel::LABEL).drawn.1;
    change(app, |s| {
        match x.signum() {
            -1 => s.side = Edge::Left,
            1 => s.side = Edge::Right,
            _ => {}
        }
        if y != 0 {
            // From where it is, which near the ends isn't where its middle was last put.
            let middle = top(&d, d.y + s.at * d.h, h) + h / 2.0 + STEP * y.signum() as f64;
            s.at = (top(&d, middle, h) + h / 2.0 - d.y) / d.h;
        }
    })?;
    let s = saved(app);
    put(app, panel::LABEL, spot(&d, &shape_of(app, panel::LABEL), s.side, s.at), None, d);
    Ok(())
}

// ---- Settings -------------------------------------------------------------------------------

/// Changes what's saved, and tells every page and the tabs.
pub fn change(app: &AppHandle, how: impl FnOnce(&mut SideTab)) -> Result<(), String> {
    app.state::<SettingsState>().update(|d| {
        how(&mut d.side_tab);
        d.side_tab.at = if d.side_tab.at.is_finite() { d.side_tab.at.clamp(0.0, 1.0) } else { 0.5 };
        d.side_tab.size = a_size(d.side_tab.size);
    })?;
    nudge(app);
    app.emit("side:changed", saved(app)).map_err(err)
}

/// The size slider. The sidebar itself shows the size: if it isn't open, it comes out for that, and
/// goes again a moment after the last change.
pub fn resize(app: &AppHandle, size: f64) -> Result<(), String> {
    const SHOWN_FOR: Duration = Duration::from_millis(1600);
    change(app, |s| s.size = size)?;
    let state = app.state::<SideState>();
    let open_now = *state.open.lock().unwrap();
    if let Some((Opens::Sidebar, d)) = open_now {
        let (s, shape) = (saved(app), shape_of(app, panel::LABEL));
        app.emit_to(panel::LABEL, "side:scale", scale(&d, s.size)).map_err(err)?;
        put(app, panel::LABEL, spot(&d, &shape, s.side, s.at), Some(shape.window), d);
    } else {
        panel::close(app, false);
        let d = main_display(&capture::displays()).ok_or("no displays found")?;
        open(app, Opens::Sidebar, d, false)?;
        state.previewing.store(true, Ordering::SeqCst);
    }
    let mine = state.sized.fetch_add(1, Ordering::SeqCst) + 1;
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(SHOWN_FOR);
        let on = app.clone();
        let _ = app.run_on_main_thread(move || {
            let state = on.state::<SideState>();
            if state.sized.load(Ordering::SeqCst) == mine && state.previewing.load(Ordering::SeqCst) {
                panel::close(&on, false);
            }
        });
    });
    Ok(())
}

/// A Mac doesn't tell a window about the pointer while another app is active, and Windows does. This
/// makes up for it when the tab is tried out on a Mac (`platform::can`).
#[cfg(all(debug_assertions, target_os = "macos"))]
fn watch_pointer(app: &AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || {
        let mut was = String::new();
        loop {
            std::thread::sleep(Duration::from_millis(40));
            let state = app.state::<SideState>();
            let over = desktop::cursor().and_then(|(x, y)| {
                let placed = state.placed.lock().unwrap();
                let hit = |p: &Placed| (p.at.0..=p.at.0 + TAB.0).contains(&x) && (p.at.1..=p.at.1 + TAB.1).contains(&y);
                placed.iter().find(|(l, p)| l.starts_with(TAB_LABEL) && hit(p)).map(|(l, _)| l.clone())
            });
            let now = over.unwrap_or_default();
            if now != was {
                let _ = app.emit("side:near", &now);
                was = now;
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    const MAIN: Display = Display { id: 1, x: 0.0, y: 0.0, w: 1920.0, h: 1080.0, scale: 1.0 };
    const LEFT: Display = Display { id: 2, x: -2560.0, y: -300.0, w: 2048.0, h: 1152.0, scale: 1.25 };

    /// Where the drawn part begins and ends.
    fn drawn(s: &Shape, at: (f64, f64)) -> (f64, f64, f64, f64) {
        let (x, y) = (at.0 + s.inset.0, at.1 + s.inset.1);
        (x, y, x + s.drawn.0, y + s.drawn.1)
    }

    #[test]
    fn everything_sits_against_its_side() {
        for d in [MAIN, LEFT] {
            for (s, gap) in [(tab_shape(), 0.0), (shape(Opens::Sidebar, Edge::Right, 1.0), 0.0), (shape(Opens::Capture, Edge::Right, 1.0), PAST_TAB)] {
                let (_, t, r, b) = drawn(&s, spot(&d, &s, Edge::Right, 0.5));
                assert_eq!(r, d.x + d.w - gap);
                assert_eq!((t + b) / 2.0, d.y + d.h / 2.0);
            }
            for (s, gap) in [(tab_shape(), 0.0), (shape(Opens::Sidebar, Edge::Left, 1.0), 0.0), (shape(Opens::Capture, Edge::Left, 1.0), PAST_TAB)] {
                assert_eq!(drawn(&s, spot(&d, &s, Edge::Left, 0.5)).0, d.x + gap);
            }
        }
    }

    #[test]
    fn it_stays_clear_of_the_top_and_the_taskbar() {
        for what in [Opens::Sidebar, Opens::Capture] {
            let s = shape(what, Edge::Right, 1.0);
            assert_eq!(drawn(&s, spot(&MAIN, &s, Edge::Right, 0.0)).1, CLEAR.0);
            assert_eq!(drawn(&s, spot(&MAIN, &s, Edge::Right, 1.0)).3, 1080.0 - CLEAR.1);
        }
        // A screen too small for it keeps its top, which has the way to close it.
        let small = Display { h: 400.0, ..MAIN };
        let s = shape(Opens::Sidebar, Edge::Right, 1.0);
        assert_eq!(drawn(&s, spot(&small, &s, Edge::Right, 1.0)).1, CLEAR.0);
    }

    #[test]
    fn a_drag_ends_at_the_nearest_side_where_it_was_let_go() {
        for side in [Edge::Right, Edge::Left] {
            for s in [tab_shape(), shape(Opens::Sidebar, side, 1.0)] {
                for (x, want) in [(200.0, Edge::Left), (1500.0, Edge::Right)] {
                    let at = held(&MAIN, &s, (x, 300.0));
                    let (near, down) = nearest(&MAIN, &s, at);
                    assert_eq!(near, want);
                    let now = if s.drawn == TAB { s } else { shape(Opens::Sidebar, near, 1.0) };
                    assert!((spot(&MAIN, &now, near, down).1 - at.1).abs() < 0.001, "it only moves across");
                }
            }
        }
    }

    #[test]
    fn the_line_shows_where_a_drag_would_end() {
        for s in [tab_shape(), shape(Opens::Sidebar, Edge::Right, 1.0)] {
            for (x, edge) in [(200.0, 0.0), (1500.0, 1916.0)] {
                let at = held(&MAIN, &s, (x, 300.0));
                let (side, down) = nearest(&MAIN, &s, at);
                let ends = spot(&MAIN, &s, side, down).1 + s.inset.1;
                assert_eq!(landing(&MAIN, &s, at), (edge, ends, 4.0, s.drawn.1));
            }
        }
    }

    #[test]
    fn a_drag_stays_on_its_display() {
        for s in [tab_shape(), shape(Opens::Sidebar, Edge::Right, 1.0), shape(Opens::Sidebar, Edge::Left, 1.0)] {
            for far in [(-9000.0, -9000.0), (9000.0, 9000.0)] {
                let (l, t, r, b) = drawn(&s, held(&LEFT, &s, far));
                assert!(l >= LEFT.x && r <= LEFT.x + LEFT.w && t >= LEFT.y && b <= LEFT.y + LEFT.h);
            }
        }
    }

    #[test]
    fn the_sidebar_is_as_big_as_asked_if_there_is_room() {
        let laptop = Display { w: 1280.0, h: 620.0, ..MAIN };
        for (d, size) in [(MAIN, 80.0), (MAIN, 120.0), (laptop, 120.0)] {
            for side in [Edge::Right, Edge::Left] {
                let s = shape(Opens::Sidebar, side, scale(&d, size));
                let (l, t, r, b) = drawn(&s, spot(&d, &s, side, 0.5));
                assert!(t >= d.y + CLEAR.0 && b <= d.y + d.h - CLEAR.1 + 0.001, "{size} on {}", d.h);
                assert_eq!(if side == Edge::Right { r - d.w } else { l }, 0.0);
            }
        }
    }

    #[test]
    fn the_sidebar_takes_the_same_share_of_every_display() {
        let on = |w: f64, h: f64, size: f64| {
            let s = shape(Opens::Sidebar, Edge::Right, scale(&Display { w, h, ..MAIN }, size)).drawn;
            (s.0 / w, s.1 / h)
        };
        let near = |a: f64, b: f64| (a - b).abs() < 1e-9;
        for size in [80.0, 90.0, 100.0, 110.0, 120.0] {
            let hd = on(1920.0, 1080.0, size);
            // 4K and 2K, and a laptop at 150% and 125%.
            for (w, h) in [(3840.0, 2160.0), (2560.0, 1440.0), (1280.0, 720.0), (1536.0, 864.0)] {
                let here = on(w, h, size);
                assert!(near(here.0, hd.0) && near(here.1, hd.1), "{size} on {w} × {h}");
            }
            // By the height of a very wide one, and the width of one on its side.
            assert!(near(on(3440.0, 1440.0, size).1, hd.1));
            assert!(near(on(1080.0, 1920.0, size).0, hd.0));
        }
        assert!(near(scale(&MAIN, 100.0), 0.9) && near(scale(&MAIN, 120.0) / scale(&MAIN, 80.0), 1.5));
    }

    #[test]
    fn it_is_one_of_five_sizes() {
        for (asked, got) in [(75.0, 80.0), (84.0, 80.0), (86.0, 90.0), (100.0, 100.0), (125.0, 120.0), (f64::NAN, 100.0)] {
            assert_eq!(a_size(asked), got, "{asked}");
        }
    }

    #[test]
    fn the_menu_by_the_clock_stays_on_its_display_over_the_taskbar() {
        for d in [MAIN, LEFT] {
            let right = d.x + d.w;
            // Well away from the corner, near it, in it, and among the hidden icons.
            for (x, y, side) in [(900.0, 40.0, Edge::Right), (220.0, 40.0, Edge::Left), (20.0, 40.0, Edge::Left), (220.0, 100.0, Edge::Left)] {
                let (at, opens) = over_icon(&d, (right - x, d.y + d.h - y, 24.0));
                let s = shape(Opens::Clock, opens, 1.0);
                let (l, t, r, b) = drawn(&s, at);
                assert!(opens == side && l >= d.x && r <= right - CLEAR.0 && t >= d.y && b <= d.y + d.h - CLEAR.1, "{x}, {y}");
                assert!(b <= d.y + d.h - y, "it isn't over the icon");
                // The list beside it has room in the window and on the display.
                let beside = if side == Edge::Right { r - LAP + TIMED.0 } else { l + LAP - TIMED.0 };
                assert!((d.x..=right).contains(&beside) && (at.0..=at.0 + s.window.0).contains(&beside));
            }
        }
    }

    #[test]
    fn a_click_on_the_tab_never_opens_the_menu_by_the_clock() {
        assert!(serde_json::from_str::<Opens>(r#""clock""#).is_err());
    }

    #[test]
    fn the_page_has_the_same_sizes() {
        let page = include_str!("../../src/lib/side.ts");
        for (name, (w, h)) in [("TAB", TAB), ("SIDEBAR", SIDEBAR), ("LIST", LIST), ("CLOCK", CLOCK), ("TIMED", TIMED)] {
            assert!(page.contains(&format!("export const {name} = [{w}, {h}]")), "side.ts has another {name}");
        }
        assert!(page.contains(&format!("export const SIZES = [{}, {}]", SIZES.0, SIZES.1)));
        assert!(page.contains(&format!("export const SIZE_STEP = {SIZE_STEP};")));
        assert!(page.contains(&format!("export const ROOM = {{ beside: {ROOM}, above: {ABOVE}, below: {BELOW} }}")));
    }

    #[test]
    fn settings_from_before_it_have_it_on() {
        let old: crate::settings::Settings = serde_json::from_str("{}").unwrap();
        assert_eq!(old.side_tab, SideTab::default());
        let some: SideTab = serde_json::from_str(r#"{"opens":"capture","side":"left"}"#).unwrap();
        assert!(some.on && some.opens == Opens::Capture && some.side == Edge::Left && some.at == 0.5 && some.size == 100.0);
    }
}
