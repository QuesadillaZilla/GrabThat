//! The after-capture card in the screen's corner (PRD IC-7, IC-25; Card.svelte;
//! docs/MENU-AND-CARD-SPEC.md): placing it, the captures on it, and holding its countdown while
//! the pointer is over it or another capture is being taken.
//!
//! Captures taken while the card is up join it as a pile: a burst. The page draws the pile and
//! runs the countdown; which capture starts a new one is decided here, where captures arrive.

use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;

use image::RgbaImage;
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Shortcut};

use super::*;
use crate::platform::{card as drawn, desktop};
use crate::util::fit;

/// The card, and the room its window leaves around it: above for the pile that stands out of
/// it, and all round for its shadow. The page has the same numbers.
const CARD: (f64, f64) = (344.0, 138.0);
const LEFT: f64 = 24.0;
const ABOVE: f64 = 72.0;
/// Also how far the card is from the edges of the screen.
const MARGIN: f64 = 16.0;
pub const CARD_WINDOW: (f64, f64) = (LEFT + CARD.0 + MARGIN, ABOVE + CARD.1 + MARGIN);
/// Where the card is in its window: x, y, width and height.
pub const CARD_AT: (f64, f64, f64, f64) = (LEFT, ABOVE, CARD.0, CARD.1);
/// The part of the pile above the card, from the window's top left.
const PILE_AT: (f64, f64, f64, f64) = (LEFT + 14.0, 0.0, 180.0, ABOVE);
/// The whole pile, down to the front picture's tilted corner: left of the words, above the buttons.
const PILE: (f64, f64, f64, f64) = (LEFT + 8.0, 0.0, 182.0, ABOVE + 82.0);

/// How long after a capture the next one still joins it, though the card has left the screen: it comes
/// back with the pile. Choosing what to capture doesn't count.
const JOINS_FOR: Duration = Duration::from_secs(10);

/// The captures on the card, oldest first.
#[derive(Default)]
pub struct Burst {
    items: Vec<Last>,
    /// The card is up, or was until just now, and the next capture joins it.
    open: bool,
    /// When the last one came.
    added: Option<Instant>,
    /// What the card shows now; bumped each time something comes up on it.
    shown: u64,
    /// What its page was told to show, and where its window goes, until it closes.
    showing: Option<(Show, (f64, f64))>,
    /// The last `shown` its page has taken.
    taken: u64,
    /// What its page will be told once it's there: it's only made when it's needed.
    waiting: Vec<Show>,
}

impl Burst {
    pub(super) fn items_mut(&mut self) -> impl Iterator<Item = &mut Last> {
        self.items.iter_mut()
    }

    /// Adds a capture, or starts over with it. True if it joined others.
    fn add(&mut self, c: Last) -> bool {
        let joins = self.open && !self.items.is_empty();
        if !joins {
            self.items.clear();
        }
        // One in the library is read back from its file when needed, so a long burst doesn't
        // hold every screen in memory. Any other exists only here.
        let kept = if c.path.is_some() && c.id < SESSION_ID_BASE { Last { image: Arc::default(), ..c } } else { c };
        self.items.retain(|i| i.id != kept.id);
        self.items.push(kept);
        self.open = true;
        self.added = Some(Instant::now());
        joins
    }

    /// One was edited, saved or pinned: it leaves the pile. The last one stays while the card
    /// says so, but the next capture starts afresh.
    fn dealt_with(&mut self, id: u64) {
        if self.items.len() > 1 {
            self.items.retain(|i| i.id != id);
        } else {
            self.open = false;
        }
    }

    /// One was edited somewhere else, and what's here doesn't show that. True if it was here.
    fn edited(&mut self, id: u64) -> bool {
        let had = self.items.len();
        self.items.retain(|i| i.id != id);
        self.items.len() < had
    }

    /// The card's time is up. Until when the next capture still joins what was on it, or None if
    /// that's over already.
    fn ran_out(&mut self, now: Instant) -> Option<Instant> {
        let until = self.added? + JOINS_FOR;
        if !self.open || self.items.is_empty() || until <= now {
            return None;
        }
        self.showing = None;
        self.waiting.clear();
        Some(until)
    }

    fn end(&mut self) {
        self.added = None;
        self.items.clear();
        self.open = false;
        self.showing = None;
        self.waiting.clear();
    }
}

#[derive(Clone, Serialize)]
struct Show {
    #[serde(flatten)]
    done: CaptureDone,
    /// It joins the captures already on the card.
    joins: bool,
    shown: u64,
}

/// Something that takes a capture, and can be run again if it fails.
pub type Attempt = Arc<dyn Fn(&AppHandle) -> Result<(), String> + Send + Sync>;

/// What the card's Try Again does, and whether GrabThat's own window was hidden for the capture.
pub struct Again {
    what: Attempt,
    hide: bool,
}

/// Runs a capture off the main thread. If it fails, the card says so and can run it again.
pub fn attempt(app: &AppHandle, what: Attempt) {
    let app = app.clone();
    std::thread::spawn(move || {
        if let Err(e) = what(&app) {
            report_failed(&app, e, what);
        }
    });
}

/// Tells the user nothing was captured, and offers to try again.
pub(super) fn report_failed(app: &AppHandle, e: String, what: Attempt) {
    log::error!("capture failed: {e}");
    let hide = bring_back(app);
    *app.state::<CaptureState>().again.lock().unwrap() = Some(Again { what, hide });
    report(app, "failed", e);
}

/// The card's Try Again. The card leaves the screen first, so it isn't in the capture.
pub fn try_again(app: &AppHandle, shown: u64) {
    let state = app.state::<CaptureState>();
    if state.burst.lock().unwrap().shown != shown {
        return; // something newer is on the card
    }
    let Some(Again { what, hide }) = state.again.lock().unwrap().take() else { return };
    dismiss_card(app, shown);
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(350));
        if hide {
            hide_for_capture(&app);
        }
        attempt(&app, what);
    });
}

/// Tells the user that something other than a capture went wrong, on the corner card.
pub fn report_error(app: &AppHandle, e: String) {
    report(app, "error", e);
}

fn report(app: &AppHandle, kind: &'static str, e: String) {
    let done =
        CaptureDone { width: 0, height: 0, app: String::new(), total_ms: 0, kind, text: None, lines: 0, marks: vec![], id: 0, scale: 1.0, problem: Some(e) };
    if let Ok((d, _)) = display_under_cursor() {
        show_card(app, &d, &done, None);
    }
}

/// `GRABTHAT_FAKE_CAPTURES=3` puts that many made-up captures on the card, one and a half
/// seconds apart (or `GRABTHAT_FAKE_GAP` ms), without looking at the screen or touching the
/// clipboard. `GRABTHAT_FAKE_KIND` is for the card's other faces. Dev builds only.
#[cfg(debug_assertions)]
pub fn fake_captures(app: &AppHandle) {
    let Some(n) = std::env::var("GRABTHAT_FAKE_CAPTURES").ok().and_then(|n| n.parse::<u8>().ok()) else { return };
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_secs(3));
        let gap = std::env::var("GRABTHAT_FAKE_GAP").ok().and_then(|g| g.parse().ok()).unwrap_or(1500);
        for i in 0..n {
            let Ok((d, _)) = display_under_cursor() else { return };
            let note = |kind, text: Option<&str>, problem: Option<&str>| CaptureDone {
                width: 600,
                height: 372,
                app: "Safari".into(),
                total_ms: 0,
                kind,
                text: text.map(String::from),
                lines: 6,
                marks: (0..5).map(|i| [0.06, 0.08 + 0.18 * i as f64, 0.5 + 0.08 * (i % 3) as f64, 0.09]).collect(),
                id: 0,
                scale: 2.0,
                problem: problem.map(String::from),
            };
            let note = match std::env::var("GRABTHAT_FAKE_KIND").as_deref() {
                Ok("text") => Some(note("text", Some("Agree the scope\nDraft the release notes for everyone\nRecord a short demo\nTest on a clean Mac"), None)),
                Ok("none") => Some(note("text", Some(""), None)),
                Ok("failed") => Some(note("failed", None, Some("The window closed before it could be captured"))),
                Ok("error") => Some(note("error", None, Some("The capture is in your Library, but the editor didn't open: the window couldn't be made in time"))),
                _ => None,
            };
            if let Some(note) = note {
                // Grabbed text has its picture, and a failure something to try again.
                *app.state::<CaptureState>().grabbed.lock().unwrap() = Some(Arc::new(RgbaImage::from_fn(600, 372, |x, y| {
                    let ink = (0..5).any(|i| y / 4 % 2 == 0 && y > 30 + 67 * i && y < 63 + 67 * i) && x > 36 && x < 380 && x / 7 % 3 != 0;
                    image::Rgba(if ink { [40, 40, 44, 255] } else { [250, 250, 252, 255] })
                })));
                if note.kind == "failed" {
                    let what: Attempt = Arc::new(|app| {
                        report_error(app, "Tried again".into());
                        Ok(())
                    });
                    report_failed(&app, note.problem.unwrap_or_default(), what);
                    return;
                }
                show_card(&app, &d, &note, None);
                return;
            }
            let (w, h) = [(1440, 900), (390, 844), (1200, 5400), (1400, 64)][i as usize % 4];
            let image = Arc::new(RgbaImage::from_fn(w, h, |_, y| {
                if y / 24 % 3 == 0 { image::Rgba([255, 255, 255, 255]) } else { image::Rgba([40 + i * 60, 110, 200 - i * 50, 255]) }
            }));
            let state = app.state::<CaptureState>();
            let id = state.next_id();
            let rect = (0.0, 0.0, 0.0, 0.0);
            let last = Last { id, image, path: None, rect, app_name: "Test".into(), scale: 2.0, taken: chrono::Local::now(), pointer: None };
            state.remember(last.clone());
            let done =
                CaptureDone { width: w, height: h, app: "Test".into(), total_ms: 0, kind: "region", text: None, lines: 0, marks: vec![], id, scale: 2.0, problem: None };
            show_card(&app, &d, &done, Some(last));
            std::thread::sleep(Duration::from_millis(gap));
        }
    });
}

/// The part of a display that the menu bar and the Dock leave free: x, y, width and height.
pub(super) fn work_area(app: &AppHandle, display: &Display) -> (f64, f64, f64, f64) {
    // From Tauri's monitor list, matched by origin.
    for m in app.available_monitors().into_iter().flatten() {
        let s = m.scale_factor();
        let on = Display { scale: s, ..*display };
        let (mx, my) = desktop::from_pixels(&on, (m.position().x as f64, m.position().y as f64));
        if (mx - display.x).abs() < 2.0 && (my - display.y).abs() < 2.0 {
            let wa = m.work_area();
            let (x, y) = desktop::from_pixels(&on, (wa.position.x as f64, wa.position.y as f64));
            return (x, y, wa.size.width as f64 / s, wa.size.height as f64 / s);
        }
    }
    (display.x, display.y, display.w, display.h)
}

/// Places the card at the bottom-right of the display's usable area and shows it without
/// taking focus from the app the user is working in. `last` is the capture, if there is one.
pub(super) fn show_card(app: &AppHandle, display: &Display, done: &CaptureDone, last: Option<Last>) {
    bring_back(app); // Grab Text, or a capture that failed
    let (x, y, w, h) = work_area(app, display);
    let at = (x + w - CARD_WINDOW.0, y + h - CARD_WINDOW.1);
    let state = app.state::<CaptureState>();
    let (there, shown) = {
        let mut burst = state.burst.lock().unwrap();
        // Text, and a capture with a problem, have the card to themselves.
        let joins = match last {
            Some(c) if done.problem.is_none() => burst.add(c),
            last => {
                burst.end();
                burst.items.extend(last);
                false
            }
        };
        burst.shown += 1;
        // Told before the next one can be: two captures may finish at the same moment.
        let show = Show { done: done.clone(), joins, shown: burst.shown };
        if drawn::on() {
            return drawn::show(app, show.done, joins, show.shown, at);
        }
        // Joining a pile that had left the screen brings it back.
        let there = joins && burst.showing.is_some();
        burst.showing = Some((show.clone(), at));
        // In the order they came, so behind any that still wait.
        if !burst.waiting.is_empty() || !crate::windows::card_there(app) {
            burst.waiting.push(show);
            let app = app.clone();
            std::thread::spawn(move || show_waiting(&app));
            return;
        }
        let _ = app.emit_to(CARD_LABEL, "card:show", show);
        (there, burst.shown)
    };
    place(app, at, there);
    watch_card(app, shown, !matches!(done.kind, "failed" | "error"));
}

/// Makes the card's page if it isn't there, and shows what came meanwhile. Off the main thread.
fn show_waiting(app: &AppHandle) {
    if !crate::windows::need_card(app) {
        log::error!("the card isn't listening");
    }
    let state = app.state::<CaptureState>();
    let (show, at, there) = {
        let mut burst = state.burst.lock().unwrap();
        let waiting = std::mem::take(&mut burst.waiting);
        let Some(there) = waiting.first().map(|s| s.joins) else { return }; // shown by another, or closed
        for show in waiting {
            let _ = app.emit_to(CARD_LABEL, "card:show", show);
        }
        let Some((show, at)) = burst.showing.clone() else { return };
        (show, at, there)
    };
    place(app, at, there);
    watch_card(app, show.shown, !matches!(show.done.kind, "failed" | "error"));
}

/// Whether the card has nothing to show, and its window may go. From then on a capture has it made
/// again.
pub fn let_card_go(app: &AppHandle) -> bool {
    let state = app.state::<CaptureState>();
    let burst = state.burst.lock().unwrap();
    let free = burst.showing.is_none() && burst.items.is_empty();
    if free {
        crate::windows::gone(CARD_LABEL); // while `burst` is held, as `show_card` asks with it
    }
    free
}

/// Puts the card's window on screen. `there`: it's up already, so it doesn't slide in.
fn place(app: &AppHandle, at: (f64, f64), there: bool) {
    // If it's just being replaced, `replace` places the new one.
    let Some(card) = app.get_webview_window(CARD_LABEL) else { return };
    drawn::page_in(app, &card, at, there);
}

/// The card's page has what it was told to show.
pub fn card_taken(app: &AppHandle, shown: u64) {
    app.state::<CaptureState>().burst.lock().unwrap().taken = shown;
}

/// The card's page has loaded, so it shows nothing: what's up has to be sent again.
pub fn card_loaded(app: &AppHandle) {
    app.state::<CaptureState>().burst.lock().unwrap().taken = 0;
}

/// How the card's page has been doing, while it's up.
#[derive(Default)]
struct Health {
    /// Times in a row it hasn't answered.
    silent: u32,
    /// Times it was told again what to show.
    told: u32,
}

/// Makes sure the card's page is alive and shows what it should. False if the card was closed or
/// replaced, and this watch is over.
fn look_after(app: &AppHandle, shown: u64, health: &mut Health) -> bool {
    let answers = crate::alive::answers(app, CARD_LABEL, Duration::from_secs(1));
    let (taken, show) = {
        let state = app.state::<CaptureState>();
        let burst = state.burst.lock().unwrap();
        if burst.shown != shown {
            return true; // something newer has a watch of its own
        }
        let Some((show, _)) = &burst.showing else { return true }; // on its way out
        (burst.taken == shown, show.clone())
    };
    if answers {
        health.silent = 0;
        if taken {
            return true;
        }
        if health.told < 3 {
            log::warn!("the card's page missed what to show: telling it again");
            health.told += 1;
            let _ = app.emit_to(CARD_LABEL, "card:show", show);
            return true;
        }
    } else {
        health.silent += 1;
        if health.silent < 2 {
            return true;
        }
    }
    // One that never showed its capture still should. One that did has had its time.
    log::warn!("the card's page has stopped {}: replacing it", if answers { "listening" } else { "answering" });
    if taken || REPLACED.swap(shown, Ordering::Relaxed) == shown {
        dismiss_card(app, shown);
        std::thread::sleep(Duration::from_millis(300));
    }
    replace(app);
    false
}

/// What the card last showed when it was replaced for it, which is done once.
static REPLACED: AtomicU64 = AtomicU64::new(0);

/// A new card, showing what the old one should have been: that may have come meanwhile.
fn replace(app: &AppHandle) {
    let ready = crate::windows::fresh_card(app);
    let state = app.state::<CaptureState>();
    let (show, at) = {
        let burst = state.burst.lock().unwrap();
        let Some(now) = burst.showing.clone() else { return };
        now
    };
    if !ready {
        log::error!("the new card isn't listening");
    }
    let (shown, pile) = (show.shown, !matches!(show.done.kind, "failed" | "error"));
    let _ = app.emit_to(CARD_LABEL, "card:show", show);
    place(app, at, false);
    watch_card(app, shown, pile);
}

/// The newest watcher; older ones stop.
static WATCHING: AtomicU64 = AtomicU64::new(0);

/// Tells the card when the pointer is over it (`card:hover`) and where (`card:pointer`), and when another capture is being
/// taken (`card:busy`): both hold its countdown. `card:pile` is for the arrow keys. The card's own
/// mouse events only come while GrabThat is the active app, and after a capture another app
/// usually is. Clicks beside the card, in the rest of its window, go to what's behind. `pile`:
/// something stands out above it.
fn watch_card(app: &AppHandle, shown: u64, pile: bool) {
    WATCHING.fetch_max(shown, Ordering::Relaxed);
    let app = app.clone();
    std::thread::spawn(move || {
        let (mut was_over, mut was_busy, mut was_pile, mut was_at) = (None, None, None, None);
        // `show` above may still be waiting for the main thread.
        std::thread::sleep(Duration::from_millis(60));
        let (mut health, mut look) = (Health::default(), Instant::now() + Duration::from_millis(400));
        while WATCHING.load(Ordering::Relaxed) == shown {
            let Some(card) = app.get_webview_window(CARD_LABEL) else { return };
            if !card.is_visible().unwrap_or(false) {
                return;
            }
            let at = pointer_in(&app, &card);
            let over = at.is_some_and(|p| over_card(p, pile));
            let on_pile = at.is_some_and(|p| pile && over_pile(p));
            if was_pile != Some(on_pile) {
                let _ = card.emit("card:pile", on_pile);
                was_pile = Some(on_pile);
            }
            let held = crate::platform::desktop::left_button_down() == Some(true);
            if was_over != Some(over) && !(held && was_over == Some(true)) {
                let _ = card.set_ignore_cursor_events(!over);
                let _ = card.emit("card:hover", over);
                was_over = Some(over);
            }
            // For what lights up under it, and tooltips.
            let on = at.filter(|_| over);
            if was_at != on {
                let _ = card.emit_to(CARD_LABEL, "card:pointer", on);
                was_at = on;
            }
            let busy = capturing(&app);
            if was_busy != Some(busy) {
                let _ = card.emit("card:busy", busy);
                was_busy = Some(busy);
            }
            if Instant::now() >= look {
                if !look_after(&app, shown, &mut health) {
                    return;
                }
                look = Instant::now() + Duration::from_millis(if health.told > 0 || health.silent > 0 { 400 } else { 1000 });
            }
            std::thread::sleep(Duration::from_millis(50));
        }
    });
}

/// The pointer, in points from the window's top left.
fn pointer_in(app: &AppHandle, w: &tauri::WebviewWindow) -> Option<(f64, f64)> {
    let (c, p, s) = (app.cursor_position().ok()?, w.outer_position().ok()?, w.scale_factor().ok()?);
    Some(((c.x - p.x as f64) / s, (c.y - p.y as f64) / s))
}

/// Whether a point in the card's window is on the card, or on the `pile` standing out of it.
pub fn over_card(p: (f64, f64), pile: bool) -> bool {
    inside(CARD_AT, p) || (pile && inside(PILE_AT, p))
}

/// Whether it's on the pile, down to the front picture's tilted corner.
pub fn over_pile(p: (f64, f64)) -> bool {
    inside(PILE, p)
}

fn inside((x, y, w, h): (f64, f64, f64, f64), (px, py): (f64, f64)) -> bool {
    px >= x && px < x + w && py >= y && py < y + h
}

/// A selection, a countdown or a scrolling capture is under way.
pub fn capturing(app: &AppHandle) -> bool {
    let counting = app.get_webview_window(COUNTDOWN_LABEL).is_some_and(|w| w.is_visible().unwrap_or(false));
    let scrolling = app.state::<CaptureState>().scroll.lock().unwrap().is_some();
    let folding = app.state::<CaptureState>().folding.lock().unwrap().is_some();
    counting || folding || scrolling || in_progress(app, None)
}

/// The card's countdown ran out: it closes, but the next capture may still join what was on it.
pub fn card_ran_out(app: &AppHandle, shown: u64) {
    let until = {
        let state = app.state::<CaptureState>();
        let mut burst = state.burst.lock().unwrap();
        if burst.shown != shown || burst.showing.is_none() {
            return;
        }
        burst.ran_out(Instant::now())
    };
    let Some(until) = until else { return dismiss_card(app, shown) };
    card_keys(app, false);
    page_leaves(app, shown);
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(until.saturating_duration_since(Instant::now()));
        // One being taken still joins, once it's here: that's a moment after it was chosen.
        while capturing(&app) {
            while capturing(&app) {
                std::thread::sleep(Duration::from_millis(100));
            }
            std::thread::sleep(Duration::from_secs(2));
        }
        let state = app.state::<CaptureState>();
        let mut burst = state.burst.lock().unwrap();
        if burst.shown == shown && burst.showing.is_none() {
            burst.end();
            let _ = app.emit_to(CARD_LABEL, "card:gone", shown);
        }
    });
}

/// Closes the card, unless something newer than `shown` is on it: its countdown may run out
/// just as a capture arrives. The next capture starts afresh.
pub fn dismiss_card(app: &AppHandle, shown: u64) {
    {
        let state = app.state::<CaptureState>();
        let mut burst = state.burst.lock().unwrap();
        if burst.shown != shown {
            return;
        }
        burst.end();
    }
    card_keys(app, false);
    if drawn::on() {
        return drawn::dismiss(app, shown);
    }
    page_leaves(app, shown);
}

/// The page's card leaves the screen, and lets go of its captures if nothing can join them.
fn page_leaves(app: &AppHandle, shown: u64) {
    let Some(card) = app.get_webview_window(CARD_LABEL) else { return };
    // Unless a new capture brought it back while it was leaving.
    drawn::page_out(app, card, move |app| {
        let state = app.state::<CaptureState>();
        let burst = state.burst.lock().unwrap();
        let gone = burst.shown == shown;
        if gone && burst.items.is_empty() {
            // So it lets go of the pictures. While `burst` is held, or something newer may be told first.
            let _ = app.emit_to(CARD_LABEL, "card:gone", shown);
        }
        gone
    });
    crate::windows::rest_card(app);
}

/// The next capture starts a new pile, though this one is still on screen.
pub fn end_burst(app: &AppHandle) {
    app.state::<CaptureState>().burst.lock().unwrap().open = false;
}

pub fn dealt_with(app: &AppHandle, id: u64) {
    app.state::<CaptureState>().burst.lock().unwrap().dealt_with(id);
}

/// A capture was edited in the editor. The card has it as it was taken, showing anything that's
/// been hidden since, so it leaves the card.
pub fn edited(app: &AppHandle, id: u64) {
    if app.state::<CaptureState>().burst.lock().unwrap().edited(id) {
        if drawn::on() {
            return drawn::edited(app, id);
        }
        let _ = app.emit_to(CARD_LABEL, "card:edited", id);
    }
}

/// A capture on the card, with its picture.
pub fn on_card(app: &AppHandle, id: u64) -> Result<Last, String> {
    let state = app.state::<CaptureState>();
    let mut c = state.burst.lock().unwrap().items.iter().find(|i| i.id == id).cloned().ok_or("that capture isn't on the card any more")?;
    if c.image.width() == 0 {
        let loaded = state.recent.lock().unwrap().iter().find(|r| r.id == id).map(|r| r.image.clone());
        if let Some(image) = loaded {
            c.image = image;
        }
    }
    c.loaded()
}

const ARROWS: [(Code, &str); 4] =
    [(Code::ArrowUp, "ArrowUp"), (Code::ArrowDown, "ArrowDown"), (Code::ArrowLeft, "ArrowLeft"), (Code::ArrowRight, "ArrowRight")];

/// Takes the arrow keys while the pointer is over a pile on the card, and gives them back. The
/// card never has the keyboard itself, so nothing typed into another app can end up in it.
pub fn card_keys(app: &AppHandle, on: bool) {
    // The pointer may reach a card that's on its way out: nothing would give the keys back.
    if on && app.state::<CaptureState>().burst.lock().unwrap().items.len() < 2 {
        return;
    }
    for (code, name) in ARROWS {
        let key = Shortcut::new(None, code);
        let keys = app.global_shortcut();
        if on == keys.is_registered(key) {
            continue;
        }
        if let Err(e) = if on { keys.register(key) } else { keys.unregister(key) } {
            log::warn!("{name} for the card: {e}");
        }
    }
}

/// Passes on an arrow key pressed while the card has them.
pub fn card_key(app: &AppHandle, pressed: &Shortcut) -> bool {
    let Some((_, name)) = ARROWS.iter().find(|(code, _)| *pressed == Shortcut::new(None, *code)) else { return false };
    if drawn::on() {
        drawn::key(app, name);
        return true;
    }
    let _ = app.emit_to(CARD_LABEL, "card:key", name);
    true
}

/// A small PNG of the last capture, for the welcome's practice capture.
pub fn last_thumbnail(app: &AppHandle) -> Result<Vec<u8>, String> {
    let last = app.state::<CaptureState>().last.lock().unwrap().clone().ok_or("no capture yet")?.loaded()?;
    let img = last.finished();
    let (tw, th) = fit(img.width(), img.height(), 224, 132);
    encode_png_fast(&image::imageops::thumbnail(img.as_ref(), tw, th))
}

/// A capture for a pile's card, at twice the size it's drawn (pile.ts): of a very tall or very
/// wide one only the start, which is all that shows, so it's still sharp.
pub fn pile_picture(img: &RgbaImage) -> Result<Vec<u8>, String> {
    encode_png_fast(&pile_small(img))
}

/// The same, not yet a PNG.
pub fn pile_small(img: &RgbaImage) -> RgbaImage {
    let (w, h) = start_of(img.width(), img.height());
    let start = image::imageops::crop_imm(img, 0, 0, w, h);
    let (tw, th) = fit(w, h, 440, 440);
    if (tw, th) == (w, h) { start.to_image() } else { image::imageops::thumbnail(&*start, tw, th) }
}

/// How much of a capture a card can show. Its page puts a tall one's top at 55% of the card's
/// width, and a wide one's left end at 28% of its height, so this is a little more than fits.
fn start_of(w: u32, h: u32) -> (u32, u32) {
    let ratio = w as f64 / h as f64;
    if ratio < 0.25 {
        (w, h.min((w as f64 * 1.3).ceil() as u32))
    } else if ratio > 6.0 {
        (w.min((h as f64 * 7.0).ceil() as u32), h)
    } else {
        (w, h)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn capture(id: u64, saved: bool) -> Last {
        Last {
            id,
            image: Arc::new(RgbaImage::new(4, 4)),
            path: saved.then(|| PathBuf::from("x.png")),
            rect: (0.0, 0.0, 0.0, 0.0),
            app_name: String::new(),
            scale: 2.0,
            taken: chrono::Local::now(),
            pointer: None,
        }
    }

    fn ids(b: &Burst) -> Vec<u64> {
        b.items.iter().map(|i| i.id).collect()
    }

    #[test]
    fn captures_join_until_the_card_is_done() {
        let mut b = Burst::default();
        assert!(!b.add(capture(1, true)));
        assert!(b.add(capture(2, true)));
        assert!(b.add(capture(3, true)));
        b.dealt_with(2);
        assert_eq!(ids(&b), [1, 3]);
        assert!(b.add(capture(4, true)));
        b.open = false; // Copy all
        assert!(!b.add(capture(5, true)));
        assert_eq!(ids(&b), [5]);
        b.dealt_with(5); // the last one: still there to act on, but the next starts over
        assert_eq!(ids(&b), [5]);
        assert!(!b.add(capture(6, true)));
        b.end();
        assert!(!b.add(capture(7, true)));
        assert_eq!(ids(&b), [7]);
    }

    #[test]
    fn a_pile_is_joined_for_a_while_after_its_card_has_left() {
        let (mut b, now) = (Burst::default(), Instant::now());
        b.add(capture(1, true));
        let until = b.ran_out(now + Duration::from_secs(6)).unwrap();
        assert!(until >= now + JOINS_FOR && until <= Instant::now() + JOINS_FOR);
        assert!(b.add(capture(2, true)));
        assert_eq!(ids(&b), [1, 2]);
        // Held on screen by the pointer for longer than that.
        assert!(b.ran_out(Instant::now() + JOINS_FOR).is_none());
        // Saved, or all copied: the next one starts over.
        b.open = false;
        assert!(b.ran_out(Instant::now()).is_none());
    }

    #[test]
    fn a_card_thats_closed_has_nothing_left_to_be_told() {
        let mut b = Burst::default();
        let done = CaptureDone { width: 0, height: 0, app: String::new(), total_ms: 0, kind: "error", text: None, lines: 0, marks: vec![], id: 0, scale: 1.0, problem: None };
        let show = Show { done, joins: false, shown: 1 };
        b.showing = Some((show.clone(), (0.0, 0.0)));
        b.waiting.push(show);
        b.end();
        assert!(b.showing.is_none() && b.waiting.is_empty());
    }

    #[test]
    fn a_capture_edited_elsewhere_leaves_the_card() {
        let mut b = Burst::default();
        b.add(capture(1, true));
        b.add(capture(2, true));
        assert!(!b.edited(9) && b.edited(1));
        assert_eq!(ids(&b), [2]);
        assert!(b.edited(2), "the last one too: only its original is here");
        assert!(ids(&b).is_empty() && !b.add(capture(3, true)));
    }

    #[test]
    fn the_arrow_keys_are_only_for_the_pile() {
        let card = |x: f64, y: f64| inside(PILE, (LEFT + x, ABOVE + y));
        assert!(card(100.0, 30.0) && card(100.0, -45.0), "the front picture, and what stands out behind it");
        assert!(!card(140.0, 104.0), "Copy all");
        assert!(!card(60.0, 104.0), "Edit");
    }

    #[test]
    fn only_a_capture_with_no_file_keeps_its_picture() {
        let mut b = Burst::default();
        b.add(capture(1, true));
        b.add(capture(SESSION_ID_BASE + 1, false));
        assert_eq!(b.items.iter().map(|i| i.image.width()).collect::<Vec<_>>(), [0, 4]);
    }

    #[test]
    fn long_captures_give_enough_of_their_start() {
        // The card's proportions in the menu and in the corner.
        for (cw, ch) in [(174.0, 108.0), (168.0, 104.0)] {
            let (w, h) = start_of(1200, 5400);
            assert!(w == 1200 && h as f64 * (0.55 * cw / w as f64) >= ch);
            let (w, h) = start_of(1400, 64);
            assert!(h == 64 && w as f64 * (0.28 * ch / h as f64) >= cw);
        }
        assert_eq!(start_of(1440, 900), (1440, 900));
        assert_eq!(start_of(100, 500), (100, 130));
    }
}
