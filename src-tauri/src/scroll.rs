//! Scrolling capture (PRD IC-10): after an area is chosen, films it while the user scrolls (or
//! scrolls it for them) and joins the frames into one tall image. A small panel beside the
//! area shows the progress and has Auto-scroll, Done and Cancel.

use std::sync::atomic::{AtomicBool, AtomicU8, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::{AppHandle, Emitter, LogicalPosition, Manager};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Shortcut};

use crate::capture::{self, CaptureState, Display, FRAME_LABEL};
use crate::platform::capture as platform;
use crate::stitch::{Step, Stitcher};

pub const SCROLL_LABEL: &str = "scroll";
pub const PANEL_W: f64 = 420.0;
pub const PANEL_H: f64 = 84.0;
/// Limits on the finished picture: the editor and clipboard hold it uncompressed.
const MAX_ROWS: usize = 40_000;
const MAX_PIXELS: usize = 90_000_000;
/// Scroll bars sit within this many points of the right edge; they are left out of matching.
const SCROLL_BAR: f64 = 16.0;
/// Shortest time between frames.
const FRAME_TIME: Duration = Duration::from_millis(50);
/// Auto-scroll: no movement for this long after scrolling means the end was reached.
const END_AFTER: Duration = Duration::from_millis(1400);

const RUNNING: u8 = 0;
const DONE: u8 = 1;
const CANCELLED: u8 = 2;

const ALLOW: u8 = 1;
const LATER: u8 = 2;

/// Lets the panel and hotkeys steer the capture in progress.
#[derive(Default)]
pub struct Control {
    stop: AtomicU8,
    auto: AtomicBool,
    /// The answer to why Accessibility is needed: `ALLOW` or `LATER`.
    answer: AtomicU8,
}

#[derive(Clone, PartialEq, Serialize)]
struct Status {
    /// "ready", "moving", "still" or "lost".
    state: &'static str,
    width: u32,
    height: usize,
    auto: bool,
    note: Option<String>,
    /// Auto-scroll needs Accessibility: "why" explains it, "waiting" once macOS has asked.
    ask: Option<&'static str>,
}

/// Esc cancels while a scrolling capture runs. It is only registered during one.
pub fn cancel_key() -> Shortcut {
    Shortcut::new(None, Code::Escape)
}

/// Return, and Enter on a number pad, finish it.
const FINISH_KEYS: [Code; 2] = [Code::Enter, Code::NumpadEnter];

pub fn is_finish_key(pressed: &Shortcut) -> bool {
    FINISH_KEYS.iter().any(|&code| *pressed == Shortcut::new(None, code))
}

/// Holds the finish keys while a scrolling capture films, and lets go of them when dropped.
struct FinishKeys<'a> {
    app: &'a AppHandle,
    held: bool,
}

impl FinishKeys<'_> {
    fn hold(&mut self, on: bool) {
        if self.held == on {
            return;
        }
        self.held = on;
        for code in FINISH_KEYS {
            let (key, keys) = (Shortcut::new(None, code), self.app.global_shortcut());
            if let Err(e) = if on { keys.register(key) } else { keys.unregister(key) } {
                log::warn!("{code:?} for the scrolling capture (on: {on}): {e}");
            }
        }
    }
}

impl Drop for FinishKeys<'_> {
    fn drop(&mut self) {
        self.hold(false);
    }
}

/// The menus: starts choosing an area, or finishes the scrolling capture in progress.
pub fn start_or_finish(app: &AppHandle) -> Result<(), String> {
    if control(app, "done") { Ok(()) } else { capture::start_scroll_capture(app) }
}

/// "done", "cancel", "auto" (toggle), or "allow" or "later" when asked about Accessibility. False if no scrolling capture is running.
pub fn control(app: &AppHandle, action: &str) -> bool {
    let state = app.state::<CaptureState>();
    let guard = state.scroll.lock().unwrap();
    let Some(c) = guard.as_ref() else { return false };
    match action {
        "done" => c.stop.store(DONE, Ordering::Relaxed),
        "cancel" => c.stop.store(CANCELLED, Ordering::Relaxed),
        "auto" => {
            c.auto.fetch_xor(true, Ordering::Relaxed);
        }
        "allow" => c.answer.store(ALLOW, Ordering::Relaxed),
        "later" => c.answer.store(LATER, Ordering::Relaxed),
        _ => {}
    }
    true
}

/// Films `rect` (global points) until done, then delivers the joined image. Blocks: call it off
/// the main thread.
pub fn run(app: &AppHandle, display: Display, rect: (f64, f64, f64, f64), from: capture::Source) -> Result<(), String> {
    let ctl = Arc::new(Control::default());
    {
        let state = app.state::<CaptureState>();
        let mut slot = state.scroll.lock().unwrap();
        if slot.is_some() {
            return Err("A scrolling capture is already running.".into());
        }
        *slot = Some(ctl.clone());
    }
    if let Err(e) = app.global_shortcut().register(cancel_key()) {
        log::warn!("Esc won't cancel the scrolling capture: {e}");
    }
    let result = crate::windows::need(app, crate::windows::SCROLLING).and_then(|_windows| film(app, &ctl, &display, rect));
    let _ = app.global_shortcut().unregister(cancel_key());
    for label in [SCROLL_LABEL, FRAME_LABEL] {
        if let Some(w) = app.get_webview_window(label) {
            let _ = w.hide();
        }
    }
    *app.state::<CaptureState>().scroll.lock().unwrap() = None;

    let Some(img) = result? else {
        capture::bring_back(app); // cancelled
        return Ok(());
    };
    // A pin opens at `rect`: give it the tall picture's shape, small enough for the display.
    let (iw, ih) = (img.width() as f64 / display.scale, img.height() as f64 / display.scale);
    let k = (display.h * 0.9 / ih).min(1.0);
    let (w, h) = (iw * k, ih * k);
    let x = (rect.0 + (rect.2 - w) / 2.0).clamp(display.x, (display.x + display.w - w).max(display.x));
    let y = rect.1.min(display.y + display.h - h).max(display.y);
    capture::deliver(app, img, Instant::now(), "scroll", display, (x, y, w, h), from, None)
}

fn film(
    app: &AppHandle,
    ctl: &Control,
    display: &Display,
    rect: (f64, f64, f64, f64),
) -> Result<Option<image::RgbaImage>, String> {
    // Whole points, so every frame lands on whole pixels.
    let (x, y) = (rect.0.round(), rect.1.round());
    let (w, h) = (rect.2.round().max(1.0), rect.3.round().max(1.0));
    let (pw, ph) = ((w * display.scale).round() as u32, (h * display.scale).round() as u32);
    if h < 60.0 || w < 40.0 {
        return Err("That area is too small to scroll. Choose a taller one.".into());
    }

    let panel = app.get_webview_window(SCROLL_LABEL).ok_or("scroll panel missing")?;
    let mut status = Status { state: "ready", width: pw, height: ph as usize, auto: false, note: None, ask: None };
    let _ = panel.emit("scroll:status", status.clone());
    capture::place_frame(app, display, (x, y, w, h));
    let (px, py) = panel_place(display, (x, y, w, h));
    let _ = panel.set_position(LogicalPosition::new(px, py));
    let _ = panel.show();
    // Let the overlay leave the screen, and the panel and frame reach it: the grabber leaves
    // out the GrabThat windows it finds.
    std::thread::sleep(Duration::from_millis(200));

    let grabber = platform::AreaGrabber::new(display.id, (x - display.x, y - display.y, w, h), pw, ph)?;
    let max_rows = MAX_ROWS.min(MAX_PIXELS / pw as usize);
    let mut st = Stitcher::new(&grabber.grab()?, (SCROLL_BAR * display.scale) as u32, max_rows);

    let mut failures = 0;
    let mut frames = 0u32;
    let mut slowest = Duration::ZERO;
    let mut auto = AutoScroll::new((x + w / 2.0, y + h / 2.0), h);
    let mut was_auto = false;
    let mut finish = FinishKeys { app, held: false };
    loop {
        // Not while it asks about Accessibility: Return belongs to the password then.
        finish.hold(status.ask.is_none());
        match ctl.stop.load(Ordering::Relaxed) {
            RUNNING => {}
            CANCELLED => return Ok(None),
            _ => break,
        }
        if status.ask.is_some() {
            // Nothing is filmed meanwhile: System Settings may be over the area.
            let next = answered(&status, ctl.answer.swap(0, Ordering::Relaxed), platform::can_post_events());
            if next != status {
                if next.ask == Some("waiting") {
                    crate::website::ask();
                }
                status = next;
                let _ = panel.emit("scroll:status", status.clone());
            }
            ctl.auto.store(false, Ordering::Relaxed);
            std::thread::sleep(Duration::from_millis(100));
            continue;
        }
        let t = Instant::now();
        let step = match grabber.grab() {
            Ok(img) => {
                failures = 0;
                st.add(&img)
            }
            Err(e) => {
                failures += 1;
                log::warn!("scrolling capture: frame failed: {e}");
                if failures >= 5 {
                    break; // keep what we have
                }
                std::thread::sleep(Duration::from_millis(100));
                continue;
            }
        };
        frames += 1;
        slowest = slowest.max(t.elapsed());

        let mut next = Status { height: st.rows(), ..status.clone() };
        match step {
            Step::Still => next.state = if st.rows() == ph as usize { "ready" } else { "still" },
            Step::Moved(_) => (next.state, next.note) = ("moving", None),
            Step::Lost => next.state = "lost",
            Step::Full => {
                log::info!("scrolling capture stopped at its size limit");
                break;
            }
        }

        let on = ctl.auto.load(Ordering::Relaxed);
        if on && !was_auto {
            next.note = None;
            if platform::can_post_events() {
                auto.start();
            } else {
                ctl.auto.store(false, Ordering::Relaxed);
                ctl.answer.store(0, Ordering::Relaxed);
                next.ask = Some("why");
            }
        }
        was_auto = ctl.auto.load(Ordering::Relaxed);
        if was_auto {
            match auto.tick(step) {
                Auto::Going => {}
                Auto::End => break,
                Auto::Stuck(why) => {
                    ctl.auto.store(false, Ordering::Relaxed);
                    was_auto = false;
                    next.note = Some(why.into());
                }
            }
        }
        next.auto = was_auto;
        if next != status {
            status = next;
            let _ = panel.emit("scroll:status", status.clone());
        }
        std::thread::sleep(FRAME_TIME.saturating_sub(t.elapsed()));
    }
    log::info!("scrolling capture: {frames} frames, slowest {} ms, {} rows", slowest.as_millis(), st.rows());
    Ok(Some(st.finish()))
}

/// Below the area if there's room, else above it, else over its bottom edge (the panel is left
/// out of the picture).
fn panel_place(d: &Display, (x, y, w, h): (f64, f64, f64, f64)) -> (f64, f64) {
    const GAP: f64 = 6.0;
    // Room for the menu bar and its notch.
    let top = d.y + 38.0;
    let px = (x + (w - PANEL_W) / 2.0).clamp(d.x, (d.x + d.w - PANEL_W).max(d.x));
    let py = if y + h + GAP + PANEL_H <= d.y + d.h {
        y + h + GAP
    } else if y - GAP - PANEL_H >= top {
        y - GAP - PANEL_H
    } else {
        d.y + d.h - PANEL_H - GAP
    };
    (px, py)
}

/// What the panel shows next while it explains Accessibility.
fn answered(now: &Status, answer: u8, allowed: bool) -> Status {
    let mut next = now.clone();
    if allowed {
        (next.ask, next.note) = (None, Some("Allowed. Press Auto-scroll to go on.".into()));
    } else if answer == LATER {
        next.ask = None;
    } else if answer == ALLOW {
        next.ask = Some("waiting");
    }
    next
}

enum Auto {
    Going,
    /// The page's end: finish.
    End,
    Stuck(&'static str),
}

/// Scrolls a bit under half the area at a time, waiting for each move to settle.
struct AutoScroll {
    at: (f64, f64),
    step: i32,
    last_move: Instant,
    last_post: Instant,
    ever_moved: bool,
    settled: u32,
    lost: u32,
}

impl AutoScroll {
    fn new(at: (f64, f64), height: f64) -> Self {
        let now = Instant::now();
        let step = (height * 0.4).round().max(10.0) as i32;
        AutoScroll { at, step, last_move: now, last_post: now, ever_moved: false, settled: 0, lost: 0 }
    }

    fn start(&mut self) {
        // The scroll goes to whatever is under the pointer, which is on the panel's button now.
        platform::move_cursor(self.at.0, self.at.1);
        *self = AutoScroll { step: self.step, ..Self::new(self.at, 0.0) };
        self.post();
    }

    fn post(&mut self) {
        platform::scroll_down(self.at.0, self.at.1, self.step);
        self.last_post = Instant::now();
        self.settled = 0;
    }

    fn tick(&mut self, step: Step) -> Auto {
        match step {
            Step::Moved(_) => {
                self.ever_moved = true;
                self.last_move = Instant::now();
                (self.settled, self.lost) = (0, 0);
            }
            Step::Lost => {
                self.lost += 1;
                if self.lost >= 10 {
                    return Auto::Stuck("Lost track of the page. Scroll back up a little, then carry on.");
                }
            }
            _ => {
                self.lost = 0;
                if self.last_move.elapsed() >= END_AFTER {
                    return if self.ever_moved { Auto::End } else { Auto::Stuck("Nothing scrolled here. Try scrolling by hand.") };
                }
                self.settled += 1;
                if self.settled >= 2 && self.last_post.elapsed() >= Duration::from_millis(120) {
                    self.post();
                }
            }
        }
        Auto::Going
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Films a real area of the main display (needs Screen Recording permission):
    /// `GRABTHAT_AREA=x,y,w,h GRABTHAT_SECS=6 GRABTHAT_OUT=file.png cargo test --lib films_an_area -- --ignored --nocapture`
    /// With GRABTHAT_AUTO=1 it scrolls the area itself (needs Accessibility permission).
    #[test]
    fn accessibility_is_explained_before_macos_asks() {
        let why = Status { state: "still", width: 10, height: 20, auto: false, note: None, ask: Some("why") };
        assert!(answered(&why, 0, false) == why, "waits for an answer");
        let waiting = answered(&why, ALLOW, false);
        assert_eq!(waiting.ask, Some("waiting"));
        assert!(answered(&waiting, 0, false) == waiting);
        assert_eq!(answered(&waiting, 0, true).ask, None, "goes on by itself once allowed");
        let later = answered(&why, LATER, false);
        assert_eq!((later.ask, later.note), (None, None), "back to scrolling by hand");
    }

    #[test]
    #[ignore]
    fn films_an_area() {
        let var = |k: &str| std::env::var(k).ok();
        let a: Vec<f64> = var("GRABTHAT_AREA").expect("set GRABTHAT_AREA").split(',').map(|n| n.parse().unwrap()).collect();
        let secs: u64 = var("GRABTHAT_SECS").and_then(|s| s.parse().ok()).unwrap_or(6);
        let m = xcap::Monitor::all().unwrap().into_iter().find(|m| m.is_primary().unwrap()).unwrap();
        let scale = m.scale_factor().unwrap() as f64;
        let (pw, ph) = ((a[2] * scale) as u32, (a[3] * scale) as u32);
        let g = platform::AreaGrabber::new(m.id().unwrap(), (a[0], a[1], a[2], a[3]), pw, ph).unwrap();
        let mut st = Stitcher::new(&g.grab().unwrap(), (SCROLL_BAR * scale) as u32, MAX_ROWS);
        println!("may send scroll events: {}", platform::can_post_events());
        let mut auto = var("GRABTHAT_AUTO").map(|_| AutoScroll::new((a[0] + a[2] / 2.0, a[1] + a[3] / 2.0), a[3]));
        if let Some(a) = &mut auto {
            a.post(); // without moving the pointer
        }
        let start = Instant::now();
        let (mut n, mut lost, mut worst) = (0, 0, 0);
        while start.elapsed() < Duration::from_secs(secs) {
            let t = Instant::now();
            let step = st.add(&g.grab().unwrap());
            n += 1;
            lost += (step == Step::Lost) as u32;
            worst = worst.max(t.elapsed().as_millis());
            match auto.as_mut().map(|a| a.tick(step)) {
                Some(Auto::End) => {
                    println!("reached the end after {} ms", start.elapsed().as_millis());
                    break;
                }
                Some(Auto::Stuck(why)) => {
                    println!("stuck: {why}");
                    break;
                }
                _ => {}
            }
            std::thread::sleep(FRAME_TIME.saturating_sub(t.elapsed()));
        }
        println!("{n} frames, {lost} lost, slowest {worst} ms, {} rows", st.rows());
        if let Some(out) = var("GRABTHAT_OUT") {
            st.finish().save(out).unwrap();
        }
    }
}
