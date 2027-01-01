//! The corner card, drawn with no web page. What it does is in docs/MENU-AND-CARD-SPEC.md. Since 0.5.1
//! the page's, `Card.svelte`, is used in its place, the same as on Windows. This one is here until that
//! has been tried: start GrabThat with `GRABTHAT_RUST_CARD=1` for it.
//!
//! `capture/card.rs` still decides what's on the card and when a pile begins; this draws it, runs
//! its countdown and takes the clicks. All of it lives on the main thread, which is all it can wait
//! for: there's no page to stall or to be loaded again.

mod motion;
mod paint;
mod slide;
mod view;

use std::cell::RefCell;
use std::sync::OnceLock;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering::Relaxed};
use std::time::{Duration, Instant};

use objc2::MainThreadMarker;
use objc2::rc::Retained;
use objc2_core_foundation::{CGAffineTransform, CGPoint, CGSize};
use objc2_app_kit::{NSAccessibilityButtonRole, NSAccessibilityImageRole, NSAccessibilityStaticTextRole};
use objc2_foundation::{NSArray, NSNumber, NSPoint, NSString};
use objc2_quartz_core::{CACurrentMediaTime, CAGradientLayer, CALayer, CAShapeLayer, CATransaction};
use tauri::AppHandle;

use crate::capture::{self, CaptureDone};
use crate::commands::capture as commands;
use crate::dragout;
use motion::{Browse, Ease, Pose};
use super::panel::pointer_from_top_left;
use paint::PIC;
use view::{Color, Face, Window, at_once, rect};

pub use slide::{glass, motion_off, page_in, page_out, stay_back};

/// Whether this card is used instead of the page.
pub fn on() -> bool {
    static ON: OnceLock<bool> = OnceLock::new();
    *ON.get_or_init(|| std::env::var("GRABTHAT_RUST_CARD").is_ok_and(|v| v == "1"))
}

const ONE: f64 = 5.0;
const MANY: f64 = 8.0;
const SAVED_FOR: f64 = 2.5;
const LEFT_FOR: f64 = 0.9;
/// The landing, and the shorter one for captures less than a second apart.
const LAND: f64 = 1.17;
const LAND_QUICK: f64 = 0.46;
const QUICK: f64 = 1.0;
/// The longest to wait for the picture of grabbed text before showing just the slip.
const SCAN_MOST: f64 = 2.0;
const SAY: f64 = 1.1;
const LAND_WAIT: f64 = 0.22;
/// More than this doesn't fit beside a full-size picture.
const LONG: usize = 60;

const TANGERINE: Color = (236, 94, 23, 1.0);
/// The front picture's spot in the window: at rest, and while one lands.
const REST: (f64, f64) = (52.0, 45.0);
const LANDING: (f64, f64) = (60.0, 29.0);
const SHRUNK: f64 = 0.9;
const MID: (f64, f64) = (PIC.0 / 2.0, PIC.1 / 2.0);

const CHECK: &str = "M5 12.5l5 5L19.5 7";
const EDIT: &str = "M4 20l4-1 11-11-3-3L5 16z";
const COPY: &str = "M9 9h11v11H9zM5 15H4V4h11v1";
const SAVE: &str = "M12 4v11M7 10l5 5 5-5M5 20h14";
const PIN: &str = "M9 4h6l-1 6 3 3H7l3-3zM12 13v7";
const CLOSE: &str = "M6 6l12 12M18 6L6 18";
const WARN: &str = "M12 6v7M12 17v.01";
const NO_TEXT: &str = "M5 7V5h14v2M12 5v14M4 20L20 4";
const PICTURE: &str = "M5 5h14c1.1 0 2 .9 2 2v10c0 1.1-.9 2-2 2H5c-1.1 0-2-.9-2-2V7c0-1.1 .9-2 2-2zM3 16l5-5 4 4 3-3 6 6";
const AGAIN: &str = "M19 12c0 3.87-3.13 7-7 7s0 0 0 0c-3.87 0-7-3.13-7-7c0-3.87 3.13-7 7-7c1.9 0 3.65 .77 4.9 2M19 4v4h-4";

struct Colors {
    text: Color,
    muted: Color,
    rim: Color,
    back: Color,
    button: Color,
    button_over: Color,
    main: Color,
    main_over: Color,
    problem: Color,
}

fn colors(dark: bool) -> Colors {
    if dark {
        Colors {
            text: (242, 242, 247, 1.0),
            muted: (199, 199, 204, 1.0),
            rim: (255, 255, 255, 0.28),
            back: (59, 59, 64, 1.0),
            button: (255, 255, 255, 0.11),
            button_over: (255, 255, 255, 0.18),
            main: (30, 140, 255, 0.46),
            main_over: (30, 140, 255, 0.58),
            problem: (255, 216, 160, 1.0),
        }
    } else {
        Colors {
            text: (29, 29, 31, 1.0),
            muted: (81, 81, 84, 1.0),
            rim: (0, 0, 0, 0.16),
            back: (227, 228, 233, 1.0),
            button: (0, 0, 0, 0.07),
            button_over: (0, 0, 0, 0.12),
            main: (30, 140, 255, 0.34),
            main_over: (30, 140, 255, 0.44),
            problem: (143, 74, 0, 1.0),
        }
    }
}

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Do {
    Edit,
    Save,
    Pin,
    CopyAll,
    CopyImage,
    Again,
    Dismiss,
}

impl Do {
    fn name(self) -> &'static str {
        match self {
            Do::Edit => "edit",
            Do::Save => "save",
            Do::Pin => "pin",
            _ => "copy_image",
        }
    }
    fn said(self) -> &'static str {
        match self {
            Do::Edit => "Opening",
            Do::Save => "Saved",
            _ => "Pinned",
        }
    }
    fn trying(self) -> &'static str {
        match self {
            Do::Edit => "open the editor",
            Do::Save => "save it",
            Do::Pin => "pin it",
            _ => "copy the image",
        }
    }
}

struct Button {
    what: Do,
    says: String,
    lit: Option<bool>,
    main: bool,
    at: (f64, f64, f64, f64),
    layer: Retained<CALayer>,
}

/// A picture easing from one pose to another, as a CSS transition does.
struct Move {
    from: Pose,
    to: Pose,
    start: f64,
    secs: f64,
    ease: Ease,
}

impl Move {
    fn still(at: Pose) -> Move {
        Move { from: at, to: at, start: 0.0, secs: 0.0, ease: motion::EASE }
    }
    fn at(&self, now: f64) -> Pose {
        if now >= self.start + self.secs {
            return self.to;
        }
        let t = now - self.start;
        let mut p = motion::mix(self.from, self.to, self.ease.between(0.0, self.secs, t));
        p[4] = self.from[4] + (self.to[4] - self.from[4]) * motion::EASE.between(0.0, 0.25, t);
        p
    }
}

#[derive(Clone, Copy, PartialEq)]
enum Arriving {
    No,
    Full,
    Quick,
    Note,
    /// Text being read off its picture.
    Scan,
}

/// Grab Text's picture, with the lines that were read and the light that passes over it.
struct Scan {
    start: f64,
    photo: Retained<CALayer>,
    /// Each line's mark, how wide it is, and when the light gets to it.
    marks: Vec<(Retained<CALayer>, CGSize, f64)>,
    light: Retained<CALayer>,
    trail: Retained<CALayer>,
}

struct Pic {
    id: u64,
    size: (u32, u32),
    app: String,
    layer: Retained<CALayer>,
    inside: Retained<CALayer>,
    /// The glow's ring and its soft part, and when it starts.
    glow: Option<(Retained<CALayer>, Retained<CALayer>, f64)>,
    moving: Move,
    /// When it came, and how.
    came: (f64, Arriving),
    gone: Option<f64>,
}

struct Clock {
    secs: f64,
    left: f64,
    since: Option<f64>,
}

/// A press that may become a drag.
struct Press {
    at: (f64, f64),
    button: Option<Do>,
    /// What's being dragged, once that has begun.
    ids: Vec<u64>,
    all: bool,
    asked: bool,
    moved: bool,
}

impl Press {
    /// On a picture there's something to drag, and no button.
    fn on_picture(&self) -> bool {
        self.button.is_none() && !self.ids.is_empty()
    }
}

struct Card {
    app: AppHandle,
    win: Window,
    dark: bool,
    shown: u64,
    up: bool,
    /// Newest first. One taken off stays, marked, until it has dropped away.
    pics: Vec<Pic>,
    /// Anything but a plain capture.
    note: Option<CaptureDone>,
    newest: u64,
    landed: f64,
    landing: (Arriving, f64),
    shot_from: ((f64, f64), f64),
    shot_on: bool,
    /// How many Copy all copied; the pile has squared up.
    done: usize,
    said: Option<(&'static str, Option<f64>)>,
    problem: Option<String>,
    saved_as: Option<String>,
    browse: Browse,
    clock: Clock,
    over: bool,
    on_pile: bool,
    keys: bool,
    capturing: bool,
    dragging: bool,
    busy: bool,
    pointer: Option<(f64, f64)>,
    press: Option<Press>,
    base: Retained<CALayer>,
    shot: Retained<CALayer>,
    spot: Retained<CAShapeLayer>,
    snip: Option<(Retained<CAShapeLayer>, f64)>,
    scan: Option<Scan>,
    tips: Vec<(objc2_core_foundation::CGRect, Retained<NSString>)>,
    news: String,
    words: Retained<CALayer>,
    actions: Retained<CALayer>,
    buttons: Vec<Button>,
    close: Option<Button>,
    bar: Retained<CALayer>,
    bar_back: Retained<CALayer>,
    asked: Instant,
}

thread_local! {
    static CARD: RefCell<Option<Card>> = const { RefCell::new(None) };
}

/// Runs something on the card, on the main thread. What it gives back to do runs after, when
/// the card isn't being changed: AppKit may call straight back in here.
fn with(f: impl FnOnce(&mut Card) -> Option<After>) {
    let after = CARD.with(|c| c.try_borrow_mut().ok().and_then(|mut c| c.as_mut().and_then(f)));
    if let Some(after) = after {
        after();
    }
}

type After = Box<dyn FnOnce()>;

fn later(app: &AppHandle, f: impl FnOnce(&mut Card) -> Option<After> + Send + 'static) {
    let on = app.clone();
    let _ = app.run_on_main_thread(move || {
        // Reached from inside a change to the card, by way of AppKit: after that, then. Nothing
        // may be lost, least of all a capture.
        if CARD.with(|c| c.try_borrow_mut().is_err()) {
            std::thread::spawn(move || {
                std::thread::sleep(Duration::from_millis(5));
                later(&on, f);
            });
            return;
        }
        with(f);
    });
}

static SOLID: AtomicBool = AtomicBool::new(false);

/// The Solid look, from Settings. The next card to come up has it.
pub fn solid(on: bool) {
    SOLID.store(on, Relaxed);
}

fn now() -> f64 {
    CACurrentMediaTime()
}

// ---- Called from capture/card.rs ------------------------------------------------------------

/// Makes the window, hidden. Main thread, at launch.
pub fn make(app: &AppHandle) {
    let Some(mtm) = MainThreadMarker::new() else { return };
    let started = Instant::now();
    let win = Window::new(mtm, capture::CARD_WINDOW, capture::CARD_AT);
    let none = CALayer::new();
    let card = Card {
        app: app.clone(),
        dark: win.is_dark(),
        win,
        shown: 0,
        up: false,
        pics: vec![],
        note: None,
        newest: 0,
        landed: 0.0,
        landing: (Arriving::No, 0.0),
        shot_from: (REST, 0.0),
        shot_on: false,
        done: 0,
        said: None,
        problem: None,
        saved_as: None,
        browse: Browse::default(),
        clock: Clock { secs: ONE, left: ONE, since: None },
        over: false,
        on_pile: false,
        keys: false,
        capturing: false,
        dragging: false,
        busy: false,
        pointer: None,
        press: None,
        base: none.clone(),
        shot: none.clone(),
        spot: CAShapeLayer::new(),
        snip: None,
        scan: None,
        tips: vec![],
        news: String::new(),
        words: none.clone(),
        actions: none.clone(),
        buttons: vec![],
        close: None,
        bar: none.clone(),
        bar_back: none,
        asked: Instant::now(),
    };
    CARD.set(Some(card));
    log::info!("the Rust card was made in {} µs", started.elapsed().as_micros());
}

/// Shows something, with the window's top left corner at `at`, in points from the main screen's.
pub fn show(app: &AppHandle, done: CaptureDone, joins: bool, shown: u64, at: (f64, f64)) {
    let asked = Instant::now();
    later(app, move |c| {
        c.asked = asked;
        at_once(|| c.show(done, joins, shown, at));
        None
    });
    std::thread::spawn(|| {
        // So the next capture's list of windows has the card in it, to leave out.
        std::thread::sleep(Duration::from_millis(400));
        crate::platform::capture::prefetch();
    });
    watch(app, shown);
}

/// The showing being watched, or 0 with no card up. An older one's watch stops.
static WATCHING: AtomicU64 = AtomicU64::new(0);

/// Whether the card is up, or about to be. From any thread.
pub fn up() -> bool {
    WATCHING.load(Relaxed) != 0
}

/// Ends the watch of a card that's leaving, but not that of a newer one: it may be on its way
/// already, and without a watch it would never leave or take a click.
fn stop_watching(watching: &AtomicU64, shown: u64) {
    let _ = watching.compare_exchange(shown, 0, Relaxed, Relaxed);
}

/// Looks at the pointer while the card is up: a window that lets clicks through isn't told of it.
fn watch(app: &AppHandle, shown: u64) {
    WATCHING.store(shown, Relaxed);
    let app = app.clone();
    std::thread::spawn(move || {
        while WATCHING.load(Relaxed) == shown {
            std::thread::sleep(Duration::from_millis(50));
            let capturing = capture::capturing(&app);
            later(&app, move |c| c.look(capturing));
        }
    });
}

/// The card leaves, unless something newer has come up on it.
pub fn dismiss(app: &AppHandle, shown: u64) {
    later(app, move |c| {
        if c.shown == shown && c.up {
            c.leave();
        }
        None
    });
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(270));
        later(&app, move |c| {
            if c.shown == shown && !c.up {
                c.win.panel.orderOut(None);
                crate::platform::capture::leave_out(0);
                // Nothing of the captures stays in memory.
                at_once(|| c.empty());
            }
            None
        });
    });
}

/// A capture was edited in the editor. What's here is from before that, so it goes.
pub fn edited(app: &AppHandle, id: u64) {
    later(app, move |c| {
        if c.note.as_ref().is_some_and(|n| n.id == id) || (c.live() < 2 && c.front().is_some_and(|p| p.id == id)) {
            return c.dismiss();
        }
        c.drop_off(id);
        None
    });
}

/// An arrow key, while the pointer is over a pile.
pub fn key(app: &AppHandle, name: &'static str) {
    later(app, move |c| {
        if c.keys {
            c.browse.nudge(motion::arrow(name), now());
            c.wake();
        }
        None
    });
}

// ---- Called by the view ---------------------------------------------------------------------

/// Pressed through VoiceOver.
fn pressed_by_voice(what: Do) -> bool {
    with(|c| if c.up { c.act(what) } else { None });
    true
}

fn tick() {
    with(|c| {
        at_once(|| c.draw());
        None
    });
}

fn pointed(at: (f64, f64)) {
    with(|c| {
        c.pointer = Some(at);
        c.light_up();
        None
    });
}

fn scrolled(at: (f64, f64), by: f64, fine: bool) {
    with(|c| {
        if c.note.is_some() || c.done > 0 || !capture::over_pile(at) || by == 0.0 {
            return None;
        }
        let t = now();
        c.land_now();
        if fine { c.browse.pull(by, t) } else { c.browse.nudge(by.signum(), t) }
        c.wake();
        None
    });
}

fn pressed(at: (f64, f64), control: bool) {
    with(|c| {
        if control {
            return None;
        }
        let button = c.button_at(at);
        let on_picture = button.is_none() && c.picture_at(at);
        let ids = if on_picture {
            c.drag_ids(c.done > 0)
        } else if button == Some(Do::CopyAll) {
            c.drag_ids(true)
        } else {
            vec![]
        };
        c.press = Some(Press { at, button, ids, all: button == Some(Do::CopyAll) || c.done > 0, asked: false, moved: false });
        // The picture's file is made straight away; Copy all is mostly clicked.
        if on_picture { c.start_drag() } else { None }
    });
}

fn dragged(at: (f64, f64)) {
    with(|c| {
        c.pointer = Some(at);
        let p = c.press.as_mut()?;
        if (at.0 - p.at.0).hypot(at.1 - p.at.1) >= 4.0 {
            p.moved = true;
            if !p.asked && !p.ids.is_empty() {
                return c.start_drag();
            }
        }
        None
    });
}

fn released(at: (f64, f64)) {
    with(|c| {
        let p = c.press.take()?;
        if p.asked {
            c.dragging = false;
            c.wake();
        }
        // A click on the picture opens it. The second click of two is still on its way to the editor.
        if p.on_picture() && !p.moved && c.picture_at(at) {
            let opening = c.said.is_some_and(|(s, _)| s == Do::Edit.said());
            return if opening { None } else { c.act(Do::Edit) };
        }
        let hit = c.button_at(at).filter(|b| p.button == Some(*b) && !p.asked)?;
        c.act(hit)
    });
}

// ---- The card -------------------------------------------------------------------------------

impl Card {
    fn live(&self) -> usize {
        self.pics.iter().filter(|p| p.gone.is_none()).count()
    }

    fn last(&self) -> usize {
        if self.done > 0 { 0 } else { self.live().saturating_sub(1) }
    }

    fn front(&self) -> Option<&Pic> {
        self.pics.iter().filter(|p| p.gone.is_none()).nth(self.browse.at.min(self.live().saturating_sub(1)))
    }

    fn life(&self) -> f64 {
        if self.live() > 1 { MANY } else { ONE }
    }

    fn wake(&self) {
        self.win.animate(true);
    }

    fn empty(&mut self) {
        self.pics.clear();
        self.note = None;
        self.buttons.clear();
        self.close = None;
        self.snip = None;
        self.scan = None;
        self.news.clear();
        self.win.tips(&[]);
        self.tips.clear(); // after: the view doesn't keep them
        self.win.speak(vec![], None);
        self.win.clear();
        // These hold everything drawn on them, pictures and words too.
        let none = CALayer::new();
        for l in [&mut self.base, &mut self.shot, &mut self.words, &mut self.actions, &mut self.bar, &mut self.bar_back] {
            *l = none.clone();
        }
        self.spot = CAShapeLayer::new();
        self.win.animate(false);
    }

    fn show(&mut self, d: CaptureDone, joins: bool, shown: u64, (x, y): (f64, f64)) {
        let t = now();
        let still = view::less_motion();
        self.shown = shown;
        let dark = self.win.is_dark();
        let note = d.id == 0 || d.problem.is_some();
        let joins = joins && !note && self.note.is_none() && dark == self.dark && !self.pics.is_empty();
        self.dark = dark;
        if !joins {
            (self.over, self.on_pile, self.landed) = (false, false, 0.0);
            self.empty();
            self.build(note);
        }
        (self.busy, self.dragging, self.press) = (false, false, None);
        (self.saved_as, self.problem, self.said, self.done) = (None, None, None, 0);
        if note {
            self.landing = (Arriving::No, 0.0);
            self.note = Some(d);
            self.build_note(t, still);
        } else {
            self.pics.retain(|p| p.gone.is_none());
            let soon = joins && t - self.landed < QUICK;
            self.landed = t;
            self.newest = d.id;
            let how = if still { Arriving::No } else if soon { Arriving::Quick } else { Arriving::Full };
            self.landing = (how, t);
            for p in &mut self.pics {
                p.came.1 = Arriving::No;
                if let Some((a, b, _)) = p.glow.take() {
                    a.removeFromSuperlayer();
                    b.removeFromSuperlayer();
                }
            }
            let mut pic = self.pic(d.id, (d.width, d.height), d.app.clone());
            pic.came = (t, how);
            pic.moving = Move::still(motion::pose_at(0.0));
            if !still {
                pic.glow = Some(self.glow_on(&pic.layer, t + if soon { 0.06 } else { 0.58 }));
            }
            self.pics.insert(0, pic);
            self.shot_moves(!still, t);
            if how == Arriving::Full {
                let l = view::dashes(&self.shot, rect(-22.0, 38.0, PIC.0, PIC.1), 12.0, 2.0, TANGERINE, Some((236, 94, 23, 0.16)));
                l.setZPosition(70.0);
                l.setAnchorPoint(CGPoint::new(0.0, 0.0));
                l.setPosition(CGPoint::new(-22.0, 38.0));
                l.setOpacity(0.0);
                if let Some((old, _)) = self.snip.replace((l, t + LAND_WAIT)) {
                    old.removeFromSuperlayer();
                }
            }
            self.load(d.id, d.scale);
        }
        self.browse.go(0, self.last());
        self.arrange(t);
        self.write();
        self.restart(self.life());
        self.draw();
        // Up on screen: from the bottom left of the main one, to AppKit.
        let high = objc2_app_kit::NSScreen::screens(MainThreadMarker::new().unwrap()).firstObject().map_or(0.0, |s| s.frame().size.height);
        self.win.panel.setFrameOrigin(NSPoint::new(x, high - y - capture::CARD_WINDOW.1));
        slide::slide_in(self.win.ns(), !joins);
        self.up = true;
        self.win.panel.orderFrontRegardless();
        crate::platform::capture::leave_out(slide::window_number(self.win.ns()));
        self.wake();
        log::info!("the Rust card came up {} µs after it was asked", self.asked.elapsed().as_micros());
    }

    /// Draws a capture's picture, off the main thread, and puts it on its card.
    fn load(&self, id: u64, scale: f64) {
        let app = self.app.clone();
        std::thread::spawn(move || {
            let made = capture::on_card(&app, id).map(|c| {
                let img = c.finished();
                paint::picture(&capture::pile_small(&img), img.width(), img.height(), scale, id)
            });
            match made {
                Err(e) => log::error!("no picture for the card: {e}"),
                Ok(made) => later(&app, move |c| {
                    if let Some(p) = c.pics.iter().find(|p| p.id == id) {
                        at_once(|| view::show_image(&p.inside, &made));
                    }
                    log::info!("the Rust card's picture was there {} µs after it was asked", c.asked.elapsed().as_micros());
                    None
                }),
            }
        });
    }

    // ---- Building it

    fn build(&mut self, note: bool) {
        let k = colors(self.dark);
        let root = self.win.root.clone();
        let (x, y, w, h) = capture::CARD_AT;
        let at = rect(x, y, w, h);
        view::shadow(&root, at, 16.0, 6.0, 14.0, 0.18, true);
        let solid = view::less_glass() || SOLID.load(Relaxed);
        let fill = match (self.dark, solid) {
            (true, false) => (40, 40, 42, 0.84),
            (true, true) => (40, 40, 42, 1.0),
            (false, false) => (248, 248, 250, 0.88),
            (false, true) => (246, 246, 248, 1.0),
        };
        self.base = view::block(&root, at, 16.0, Some(fill));
        let whole = rect(0.0, 0.0, w, h);
        view::rim(&self.base, whole, 16.0, 0.5, 0.5, if self.dark { (255, 255, 255, 0.14) } else { (0, 0, 0, 0.16) });
        view::rim(&self.base, whole, 16.0, 1.0, 0.0, if self.dark { (255, 255, 255, 0.04) } else { (255, 255, 255, 0.85) });
        self.words = view::block(&self.base, whole, 0.0, None);
        self.actions = view::block(&self.base, whole, 0.0, None);

        self.bar_back = view::block(&self.base, rect(14.0, h - 12.0, w - 28.0, 3.0), 2.0, Some(if self.dark { (255, 255, 255, 0.12) } else { (0, 0, 0, 0.1) }));
        self.bar_back.setCornerRadius(1.5);
        self.bar_back.setMasksToBounds(true);
        self.bar = view::block(&self.bar_back, rect(0.0, 0.0, w - 28.0, 3.0), 0.0, Some(if self.dark { (255, 255, 255, 0.45) } else { (0, 0, 0, 0.35) }));
        self.bar.setAnchorPoint(CGPoint::new(0.0, 0.0));
        self.bar.setPosition(CGPoint::new(0.0, 0.0));

        let close = view::block(&self.base, rect(w - 34.0, 10.0, 24.0, 24.0), 12.0, Some(k.button));
        view::icon(&close, CLOSE, (7.0, 7.0), 10.0, 3.0, k.muted);
        self.close = Some(Button { what: Do::Dismiss, says: "Dismiss".into(), lit: None, main: false, at: (x + w - 34.0, y + 10.0, 24.0, 24.0), layer: close });

        self.shot = CALayer::new();
        self.shot.setAnchorPoint(CGPoint::new(0.0, 0.0));
        self.shot.setBounds(rect(0.0, 0.0, PIC.0, PIC.1));
        self.shot.setAffineTransform(CGAffineTransform { a: SHRUNK, b: 0.0, c: 0.0, d: SHRUNK, tx: 0.0, ty: 0.0 });
        self.shot.setPosition(CGPoint::new(REST.0, REST.1));
        (self.shot_from, self.shot_on) = ((REST, 0.0), false);
        root.addSublayer(&self.shot);
        self.spot = view::dashes(&self.shot, rect(-22.0, 38.0, PIC.0, PIC.1), 12.0, 1.5, k.muted, None);
        self.spot.setOpacity(0.0);
        self.spot.setHidden(note);
        self.spot.setZPosition(-1.0);
    }

    /// An empty picture on the pile.
    fn pic(&self, id: u64, size: (u32, u32), app: String) -> Pic {
        let k = colors(self.dark);
        let whole = rect(0.0, 0.0, PIC.0, PIC.1);
        let layer = view::block(&self.shot, whole, 0.0, None);
        layer.setAllowsEdgeAntialiasing(true);
        view::shadow(&layer, whole, 12.0, 8.0, 18.0, if self.dark { 0.34 } else { 0.22 }, false);
        view::rim(&layer, whole, 12.0, 1.0, 1.0, k.rim);
        let inside = view::block(&layer, whole, 12.0, Some(k.back));
        inside.setMasksToBounds(true);
        inside.setAllowsEdgeAntialiasing(true);
        inside.setContentsScale(2.0);
        Pic { id, size, app, layer, inside, glow: None, moving: Move::still(motion::pose_at(0.0)), came: (0.0, Arriving::No), gone: None }
    }

    fn glow_on(&self, pic: &CALayer, start: f64) -> (Retained<CALayer>, Retained<CALayer>, f64) {
        let whole = rect(0.0, 0.0, PIC.0, PIC.1);
        let soft = view::shadow(pic, whole, 12.0, 0.0, 3.0, 0.0, false);
        soft.setShadowColor(Some(&view::color(TANGERINE)));
        soft.setZPosition(-1.0); // under the picture, over its shadow only where that ends
        let ring = view::rim(pic, whole, 12.0, 1.0, 1.0, TANGERINE);
        ring.setOpacity(0.0);
        (ring, soft, start)
    }

    fn build_note(&mut self, t: f64, still: bool) {
        let Some(mut n) = self.note.clone() else { return };
        // Nothing was read.
        n.text = n.text.filter(|t| !t.is_empty());
        self.note = Some(n.clone());
        let k = colors(self.dark);
        let wide = self.is_wide();
        let nothing = matches!(n.kind, "failed" | "error");
        let how = (t, if still { Arriving::No } else { Arriving::Note });
        if nothing || (n.kind == "text" && n.text.is_none()) {
            let at = rect(14.0, 10.0, if wide { 84.0 } else { 160.0 }, 68.0);
            let spot = view::dashes(&self.base, at, 12.0, 1.5, if nothing { TANGERINE } else { k.muted }, None);
            let (d, size) = if nothing { (WARN, 34.0) } else { (NO_TEXT, 30.0) };
            view::icon(&spot, d, ((at.size.width - size) / 2.0, (68.0 - size) / 2.0), size, 1.9, k.muted);
            return;
        }
        if wide {
            self.shot.setPosition(CGPoint::new(38.0, 85.0));
            self.shot.setAffineTransform(CGAffineTransform { a: 0.5, b: 0.0, c: 0.0, d: 0.5, tx: 0.0, ty: 0.0 });
            self.shot_from = ((38.0, 85.0), 0.0);
        }
        if n.text.is_some() && !still {
            self.landing = (Arriving::Scan, t);
            return self.load_grabbed();
        }
        let mut pic = self.pic(n.id, (n.width, n.height), n.app.clone());
        pic.came = how;
        if let Some(words) = &n.text {
            self.slip(&pic.inside, words);
        } else {
            let badge = view::block(&self.shot, rect(-16.0, -7.0, 26.0, 26.0), 13.0, Some((255, 179, 64, 1.0)));
            badge.setZPosition(80.0);
            view::icon(&badge, WARN, (4.0, 4.0), 18.0, 1.9, (42, 26, 0, 1.0));
            self.load(n.id, n.scale);
        }
        self.pics.push(pic);
    }

    /// The picture behind grabbed text, for the light to pass over.
    fn load_grabbed(&self) {
        let (app, shown) = (self.app.clone(), self.shown);
        let Some((w, h, scale)) = self.note.as_ref().map(|n| (n.width, n.height, n.scale)) else { return };
        std::thread::spawn(move || {
            let made = capture::grabbed(&app).map(|img| paint::picture(&capture::pile_small(&img), w, h, scale, 1));
            if let Err(e) = &made {
                log::error!("no picture of the text for the card: {e}");
            }
            later(&app, move |c| {
                if c.shown == shown && c.landing.0 == Arriving::Scan && c.scan.is_none() {
                    at_once(|| c.start_scan(made.ok()));
                }
                None
            });
        });
    }

    /// Starts the light, or with no picture has the slip come by itself.
    fn start_scan(&mut self, made: Option<image::RgbaImage>) {
        let Some(n) = self.note.clone() else { return };
        let t = now();
        if let Some(made) = made {
            let photo = self.pic(0, (0, 0), String::new());
            view::show_image(&photo.inside, &made);
            photo.layer.setZPosition(1.0);
            let f = motion::fit_shape(n.width as f64, n.height as f64, PIC.0, PIC.1, n.scale);
            let mut marks = vec![];
            for [x, y, w, h] in &n.marks {
                let at = rect(f.x + x * f.w - 1.5, f.y + y * f.h - 0.5, w * f.w + 3.0, h * f.h + 1.0);
                if at.origin.y >= PIC.1 || at.origin.x >= PIC.0 {
                    continue; // a long picture is cut off
                }
                let l = view::block(&photo.inside, at, 2.0, Some((236, 94, 23, 0.42)));
                l.setAnchorPoint(CGPoint::new(0.0, 0.0));
                l.setPosition(at.origin);
                l.setBounds(rect(0.0, 0.0, 0.0, at.size.height));
                marks.push((l, at.size, motion::LIGHT.0 + motion::LIGHT.1 * at.origin.y.max(0.0) / PIC.1));
            }
            let trail = view::fade(&photo.inside, rect(0.0, -28.0, PIC.0, 28.0), (236, 94, 23, 0.0), (236, 94, 23, 0.4));
            trail.setOpacity(0.0);
            // It reaches a little past the picture's sides.
            let light = view::block(&self.shot, rect(-15.0, 19.0, PIC.0 + 14.0, 3.0), 1.5, Some(TANGERINE));
            light.setShadowPath(Some(&view::rounded(rect(-2.0, -2.0, PIC.0 + 18.0, 7.0), 3.5)));
            light.setShadowColor(Some(&view::color(TANGERINE)));
            light.setShadowOffset(CGSize::new(0.0, 0.0));
            light.setShadowRadius(5.0);
            light.setShadowOpacity(0.6);
            light.setZPosition(40.0);
            light.setOpacity(0.0);
            self.scan = Some(Scan { start: t, photo: photo.layer, marks, light, trail });
        }
        let mut slip = self.pic(0, (n.width, n.height), n.app.clone());
        self.slip(&slip.inside, n.text.as_deref().unwrap_or_default());
        slip.came = (t, if self.scan.is_some() { Arriving::Scan } else { Arriving::Note });
        slip.layer.setZPosition(20.0);
        self.pics.push(slip);
        if self.scan.is_none() {
            self.landing.0 = Arriving::No;
            self.write();
        }
        self.draw();
        self.wake();
    }

    fn draw_scan(&mut self, t: f64) {
        let Some(s) = &self.scan else { return };
        let t = t - s.start;
        view::put(&s.photo, MID, motion::photo(t));
        for (l, size, at) in &s.marks {
            let k = motion::EASE.between(0.0, 0.16, t - at);
            l.setBounds(rect(0.0, 0.0, size.width * k, size.height));
        }
        let (down, opacity) = motion::light(t);
        s.light.setPosition(CGPoint::new(-15.0 + (PIC.0 + 14.0) / 2.0, 20.5 + down));
        s.light.setOpacity(opacity as f32);
        s.trail.setPosition(CGPoint::new(PIC.0 / 2.0, -14.0 + down));
        s.trail.setOpacity(opacity as f32);
        if t >= motion::SCANNED {
            s.photo.removeFromSuperlayer();
            s.light.removeFromSuperlayer();
            self.scan = None;
            self.landing.0 = Arriving::No;
            self.write();
        }
    }

    /// Copied text on a slip of paper, fading out at its right edge and its foot.
    fn slip(&self, on: &CALayer, words: &str) {
        on.setBackgroundColor(Some(&view::color(if self.dark { (244, 241, 234, 1.0) } else { (255, 255, 255, 1.0) })));
        let (w, h) = (PIC.0 - 13.0, PIC.1 - 11.0);
        let fade = |from: f64, to: f64, across: bool| {
            let g = CAGradientLayer::new();
            g.setFrame(rect(0.0, 0.0, w, h));
            let (a, b) = (view::color((0, 0, 0, 1.0)), view::color((0, 0, 0, 0.0)));
            let any = |c: &objc2_core_graphics::CGColor| -> &objc2::runtime::AnyObject { unsafe { &*(c as *const _ as *const _) } };
            unsafe { g.setColors(Some(&NSArray::from_slice(&[any(&a), any(&b)]))) };
            g.setLocations(Some(&NSArray::from_retained_slice(&[NSNumber::new_f64(from), NSNumber::new_f64(to)])));
            g.setStartPoint(CGPoint::new(0.0, 0.0));
            g.setEndPoint(if across { CGPoint::new(1.0, 0.0) } else { CGPoint::new(0.0, 1.0) });
            g
        };
        let outer = view::block(on, rect(13.0, 11.0, w, h), 0.0, None);
        unsafe { outer.setMask(Some(&fade(0.7, 0.98, false))) };
        let inner = view::block(&outer, rect(0.0, 0.0, w, h), 0.0, None);
        unsafe { inner.setMask(Some(&fade(0.84, 0.97, true))) };
        for (i, line) in words.lines().take(7).enumerate() {
            let line = line.replace('\t', "  ");
            let l = view::text(&inner, &line, (0.0, 15.0 * i as f64, w), (10.5, 15.0), Face::Mono, (38, 38, 42, 1.0), 1);
            l.setTruncationMode(unsafe { objc2_quartz_core::kCATruncationNone });
        }
    }

    // ---- Words and buttons

    fn wrong(&self) -> Option<String> {
        if self.saved_as.is_some() {
            return None;
        }
        self.problem.clone().or_else(|| self.note.as_ref().and_then(|n| n.problem.clone()))
    }

    fn is_wide(&self) -> bool {
        self.note.is_some() && self.wrong().is_some_and(|w| w.chars().count() > LONG)
    }

    fn title(&self) -> (String, bool) {
        if let Some(n) = &self.note {
            let text = n.kind == "text";
            if self.landing.0 == Arriving::Scan {
                return ("Reading".into(), false);
            }
            let t = match n.kind {
                _ if self.saved_as.is_some() => "Saved",
                "failed" => "Nothing grabbed",
                "error" => "That didn't work",
                _ if text && n.text.is_some() => "Text copied",
                _ if text => "No text",
                _ => "Grabbed",
            };
            return (t.into(), text && n.text.is_some() && self.wrong().is_none());
        }
        let (n, copied) = (self.live(), self.front().is_some_and(|p| p.id == self.newest));
        if let Some((s, _)) = self.said {
            return (s.into(), false);
        }
        match (self.done, n, self.browse.at) {
            (1.., ..) => (format!("All {} copied", self.done), true),
            (_, 0 | 1, _) => (if copied { "Copied" } else { "Grabbed" }.into(), copied),
            (_, _, 0) => (format!("{n} grabbed"), false),
            (_, _, at) => (format!("{} of {n}", at + 1), false),
        }
    }

    /// The words, the buttons and whether there's a countdown bar, as things are now.
    fn write(&mut self) {
        let k = colors(self.dark);
        unsafe { self.words.setSublayers(None) };
        let wide = self.is_wide();
        let (x, y, w) = if wide { (112.0, 9.0, 194.0) } else { (200.0, 14.0, 132.0) };
        let (title, tick) = self.title();
        let mut tx = x;
        if tick {
            view::icon(&self.words, CHECK, (x, y + 2.0), 14.0, 2.6, k.text);
            tx += 18.0;
        }
        // "Nothing grabbed" is a little too long for the room beside the close button.
        let room = if wide { w } else { 106.0 } - (tx - x);
        let size = if view::text_width(&title, 13.0, Face::Bold) > room - 3.0 { 12.0 } else { 13.0 };
        view::text(&self.words, &title, (tx, y, room), (size, 18.0), Face::Bold, k.text, 1);
        let mut row = y + 20.0;
        let mut say = |s: &str| {
            view::text(&self.words, s, (x, row, w), (12.0, 16.0), Face::Plain, k.muted, 1);
            row += 18.0;
        };
        if let Some(wrong) = self.wrong() {
            view::text(&self.words, &wrong, (x, y + 20.0, w), (11.0, 14.0), Face::Plain, k.problem, if wide { 4 } else { 3 });
        } else if let Some(file) = &self.saved_as {
            view::text(&self.words, file, (x, y + 20.0, w), (12.0, 16.0), Face::Plain, k.muted, 3);
        } else if let Some(n) = &self.note {
            if n.text.is_none() {
                say("Nothing to read here");
            } else if self.landing.0 != Arriving::Scan {
                say(&format!("{} {}", n.lines, if n.lines == 1 { "line" } else { "lines" }));
                say(&n.app);
            }
        } else if self.done > 0 {
            say("Ready to paste");
        } else if let Some(p) = self.front() {
            let copied = p.id == self.newest;
            if copied {
                say(if self.live() < 2 { "Ready to paste" } else { "Latest is copied" });
            }
            say(&format!("{} × {} px", p.size.0, p.size.1));
            if !copied {
                say(&p.app);
            }
        }

        let list: Vec<(Do, bool, &str, String)> = match &self.note {
            Some(n) if n.kind == "failed" => vec![(Do::Again, true, AGAIN, "Try Again".into()), (Do::Dismiss, false, "", "OK".into())],
            Some(n) if n.kind == "error" => vec![(Do::Dismiss, false, "", "OK".into())],
            Some(n) if n.kind == "text" => vec![(Do::CopyImage, false, PICTURE, "Copy Image Instead".into())],
            note => {
                let save = note.is_some() && self.saved_as.is_none();
                let mut b = vec![(Do::Edit, !save, EDIT, "Edit".to_string())];
                if note.is_none() && self.live() > 1 && self.done == 0 {
                    b.push((Do::CopyAll, false, COPY, format!("Copy all {}", self.live())));
                }
                b.push((Do::Save, save, SAVE, "Save".into()));
                b.push((Do::Pin, false, PIN, "Pin".into()));
                b
            }
        };
        unsafe { self.actions.setSublayers(None) };
        self.buttons.clear();
        let all = capture::CARD_AT.2 - 24.0 - 6.0 * (list.len() - 1) as f64;
        let need: Vec<f64> = list
            .iter()
            .map(|(_, main, d, label)| view::text_width(label, 13.0, if *main { Face::Bold } else { Face::Plain }) + if d.is_empty() { 0.0 } else { 20.0 })
            .collect();
        // With Copy all they're as wide as their words need, and share the rest; else all the same.
        let (four, count) = (list.iter().any(|b| b.0 == Do::CopyAll), list.len() as f64);
        let spare = (all - need.iter().sum::<f64>()) / count;
        let mut left = 12.0;
        for ((what, main, d, label), need) in list.into_iter().zip(need) {
            let w = if four { need + spare } else { all / count };
            let l = view::block(&self.actions, rect(left, 88.0, w, 32.0), 16.0, Some(if main { k.main } else { k.button }));
            let mut at = (w - need) / 2.0;
            if !d.is_empty() {
                view::icon(&l, d, (at, 9.0), 14.0, 1.9, k.text);
                at += 20.0;
            }
            view::text(&l, &label, (at, 7.0, need + 2.0), (13.0, 18.0), if main { Face::Bold } else { Face::Plain }, k.text, 1);
            self.buttons.push(Button { what, says: label, lit: None, main, at: (capture::CARD_AT.0 + left, capture::CARD_AT.1 + 88.0, w, 32.0), layer: l });
            left += w + 6.0;
        }
        self.bar_back.setHidden(self.note.as_ref().is_some_and(|n| n.problem.is_some()) && self.saved_as.is_none());
        self.light_up();
        self.describe(&title, rect(capture::CARD_AT.0 + x, capture::CARD_AT.1 + y, w, if wide { 76.0 } else { 74.0 }));
    }

    /// The tooltips, and what VoiceOver finds and says.
    fn describe(&mut self, title: &str, words: objc2_core_foundation::CGRect) {
        let (count, many) = (self.live(), self.note.is_none() && self.done == 0 && self.live() > 1);
        let whole = self.wrong().or(self.saved_as.clone());
        let detail = whole.clone().unwrap_or_else(|| match (&self.note, self.front()) {
            (Some(n), _) if self.landing.0 == Arriving::Scan || n.kind != "text" => String::new(),
            (Some(n), _) if n.text.is_none() => "Nothing to read here".into(),
            (Some(n), _) => format!("{} {}, {}", n.lines, if n.lines == 1 { "line" } else { "lines" }, n.app),
            (None, Some(p)) if self.done == 0 => {
                let first = if p.id != self.newest { &p.app } else if count < 2 { "Ready to paste" } else { "Latest is copied" };
                format!("{first}, {} by {} pixels", p.size.0, p.size.1)
            }
            _ => "Ready to paste".into(),
        });
        let news = if detail.is_empty() { title.to_string() } else { format!("{title}. {detail}") };

        // The front picture, near enough: it's tilted.
        let (px, py) = if self.is_wide() { (38.0, 85.0) } else { REST };
        let k = if self.is_wide() { 0.5 } else { SHRUNK };
        let picture = rect(px, py, PIC.0 * k, PIC.1 * k);
        let drags = !self.drag_ids(false).is_empty();
        let place = |b: &Button| rect(b.at.0, b.at.1, b.at.2, b.at.3);

        let mut tips: Vec<(_, String)> = vec![];
        if drags {
            tips.push((picture, if self.done > 0 { format!("Click to edit the front one, or drag all {} into another app or a folder", self.done) } else { "Click to edit, or drag into another app or a folder".into() }));
        }
        if let Some(all) = whole {
            tips.push((words, all)); // it may not all fit
        }
        for b in self.buttons.iter().chain(&self.close) {
            match b.what {
                Do::Dismiss if b.says == "Dismiss" => tips.push((place(b), b.says.clone())),
                Do::CopyAll => tips.push((place(b), "Click to copy them, or drag them all into another app or a folder".into())),
                _ => {}
            }
        }
        let same = |a: &(objc2_core_foundation::CGRect, Retained<NSString>), b: &(objc2_core_foundation::CGRect, String)| a.0 == b.0 && a.1.to_string() == b.1;
        if self.tips.len() != tips.len() || !self.tips.iter().zip(&tips).all(|(a, b)| same(a, b)) {
            let tips = tips.into_iter().map(|(at, s)| (at, NSString::from_str(&s))).collect::<Vec<_>>();
            self.win.tips(&tips);
            self.tips = tips;
        }

        // SAFETY: the roles are constants.
        let (button, image, says) = unsafe { (NSAccessibilityButtonRole, NSAccessibilityImageRole, NSAccessibilityStaticTextRole) };
        let mut parts = vec![view::Spoken { role: says, label: news.clone(), at: words, does: None }];
        if drags {
            parts.push(view::Spoken { role: image, label: if many { format!("Capture preview, the front one of {count}") } else { "Capture preview".into() }, at: picture, does: None });
        }
        if let Some(text) = self.note.as_ref().filter(|_| self.landing.0 != Arriving::Scan).and_then(|n| n.text.clone()) {
            parts.push(view::Spoken { role: says, label: text, at: picture, does: None });
        }
        parts.extend(self.buttons.iter().chain(&self.close).map(|b| view::Spoken { role: button, label: b.says.clone(), at: place(b), does: Some(b.what) }));
        let fresh = news != self.news;
        self.win.speak(parts, fresh.then_some(&*news));
        self.news = news;
    }

    fn button_at(&self, p: (f64, f64)) -> Option<Do> {
        self.buttons.iter().chain(&self.close).find(|b| inside(b.at, p)).map(|b| b.what)
    }

    /// The button under the pointer is a little brighter.
    fn light_up(&mut self) {
        let k = colors(self.dark);
        for b in self.buttons.iter_mut().chain(&mut self.close) {
            let over = self.over && self.pointer.is_some_and(|p| inside(b.at, p));
            if b.lit.replace(over) == Some(over) {
                continue;
            }
            let c = match (b.main, over) {
                (true, true) => k.main_over,
                (true, false) => k.main,
                (false, true) => k.button_over,
                (false, false) => k.button,
            };
            b.layer.setBackgroundColor(Some(&view::color(c)));
        }
    }

    // ---- Moving

    /// Sends every picture to where it belongs now.
    fn arrange(&mut self, t: f64) {
        let (mut i, pos, filed, gliding) = (0, self.browse.pos, self.done > 0, self.browse.gliding);
        let wait = match self.landing.0 {
            Arriving::Full => 0.72,
            Arriving::Quick => 0.1,
            _ => 0.0,
        };
        let still = view::less_motion();
        for (nth, p) in self.pics.iter_mut().enumerate() {
            let rel = if p.gone.is_some() { -1.0 } else { i as f64 - pos };
            let to = if filed && p.gone.is_none() { motion::filed_at(i) } else { motion::pose_at(rel) };
            let z = if filed { 4.0 - i as f64 } else if rel < 0.0 { 6.0 } else { 4.0 - (rel + 0.0001).floor() };
            // Of two at the same height the newer is in front.
            p.layer.setZPosition(z.max(0.0) * 10.0 - nth as f64 * 0.01 + 1.0);
            if p.gone.is_none() {
                i += 1;
            }
            if gliding || still {
                p.moving = Move::still(to);
            } else if p.moving.to != to {
                let delay = if nth > 0 { wait } else { 0.0 };
                let (secs, ease) = if filed { (0.5, Ease(0.3, 1.3, 0.4, 1.0)) } else { (0.45, Ease(0.3, 1.3, 0.4, 1.0)) };
                p.moving = Move { from: p.moving.at(t), to, start: t + delay, secs, ease };
            }
        }
    }

    /// The pile makes room for one that's landing, or comes back.
    fn shot_moves(&mut self, on: bool, t: f64) {
        if self.shot_on != on {
            self.shot_from = (self.shot_at(t), t);
            self.shot_on = on;
        }
    }

    fn shot_at(&self, t: f64) -> (f64, f64) {
        let (from, since) = self.shot_from;
        if self.note.is_some() {
            return from;
        }
        let (to, k) = if self.shot_on {
            (LANDING, Ease(0.3, 0.8, 0.3, 1.0).between(0.0, 0.2, t - since))
        } else {
            (REST, Ease(0.35, 1.25, 0.45, 1.0).between(0.0, 0.55, t - since))
        };
        (from.0 + (to.0 - from.0) * k, from.1 + (to.1 - from.1) * k)
    }

    /// It was scrolled: whatever was landing has landed.
    fn land_now(&mut self) {
        if self.landing.0 != Arriving::No {
            self.landing.0 = Arriving::No;
            for p in &mut self.pics {
                p.came.1 = Arriving::No;
            }
            if let Some((l, _)) = self.snip.take() {
                l.removeFromSuperlayer();
            }
            self.shot_moves(false, now());
        }
    }

    /// One frame.
    fn draw(&mut self) {
        let t = now();
        let still = view::less_motion();
        self.draw_scan(t);
        let (how, since) = self.landing;
        if how == Arriving::Scan {
            if self.scan.is_none() && t - since >= SCAN_MOST {
                self.start_scan(None);
            }
        } else if how != Arriving::No && t - since >= if how == Arriving::Quick { LAND_QUICK } else { LAND } {
            self.landing.0 = Arriving::No;
            self.shot_moves(false, t);
        }
        if self.browse.gliding {
            let was = self.browse.at;
            self.browse.step(t, still);
            self.arrange(t);
            if self.browse.at != was {
                self.write();
            }
        }
        let mut moving = self.browse.gliding || self.landing.0 != Arriving::No;

        let at = self.shot_at(t);
        self.shot.setPosition(CGPoint::new(at.0, at.1));
        moving |= t - self.shot_from.1 < 0.6;
        let landing = self.shot_on;
        let k = motion::EASE.between(0.0, if landing { 0.18 } else { 0.3 }, t - self.shot_from.1);
        self.spot.setOpacity(if self.shot_from.1 == 0.0 { 0.0 } else { 0.8 * if landing { k } else { 1.0 - k } } as f32);

        if let Some((l, start)) = &self.snip {
            let p = (t - start) / motion::LANDING;
            if p >= 1.0 {
                l.removeFromSuperlayer();
                self.snip = None;
            } else if p >= 0.0 {
                let (s, o) = motion::outline(p);
                l.setAffineTransform(CGAffineTransform { a: s, b: 0.0, c: 0.0, d: s, tx: 0.0, ty: 0.0 });
                l.setOpacity(o as f32);
            }
        }

        let filed_drag = self.done > 0;
        let front = self.front().map(|p| p.id);
        for p in &mut self.pics {
            let mut pose = p.moving.at(t);
            moving |= t < p.moving.start + p.moving.secs;
            let (came, how) = p.came;
            let (wait, secs) = match how {
                Arriving::Full => (LAND_WAIT, motion::LANDING),
                Arriving::Quick => (0.0, motion::DROP),
                _ => (0.0, 0.4),
            };
            if how != Arriving::No {
                let x = (t - came - wait) / if how == Arriving::Scan { motion::SCANNED } else { secs };
                if x >= 1.0 {
                    p.came.1 = Arriving::No;
                } else {
                    moving = true;
                    let x = x.max(0.0);
                    pose = match how {
                        Arriving::Full => motion::landing(x),
                        Arriving::Quick => motion::dropping(x),
                        Arriving::Scan => motion::peel(x * motion::SCANNED),
                        _ => motion::note_drop(x),
                    };
                }
            }
            if self.dragging && (filed_drag || Some(p.id) == front) {
                pose[4] *= 0.55;
            }
            view::put(&p.layer, MID, pose);
            if let Some((ring, soft, start)) = &p.glow {
                let x = (t - start) / 1.5;
                if x >= 1.0 {
                    ring.removeFromSuperlayer();
                    soft.removeFromSuperlayer();
                    p.glow = None;
                } else {
                    moving = true;
                    if x >= 0.0 {
                        let (edge, blur, spread, alpha) = motion::glow(x);
                        ring.setOpacity(edge as f32);
                        soft.setShadowPath(Some(&view::rounded(rect(-spread, -spread, PIC.0 + 2.0 * spread, PIC.1 + 2.0 * spread), 12.0 + spread)));
                        soft.setShadowRadius(blur / 2.0);
                        soft.setShadowOpacity(alpha as f32);
                    }
                }
            }
        }
        // Those that have dropped away.
        self.pics.retain(|p| {
            let keep = p.gone.is_none_or(|g| t - g < 0.5);
            if !keep {
                p.layer.removeFromSuperlayer();
            }
            moving |= p.gone.is_some();
            keep
        });
        self.win.animate(moving);
    }

    // ---- The countdown and the pointer

    fn restart(&mut self, secs: f64) {
        // `look` sets it going, once the full bar has been on screen for it to shrink from.
        self.clock = Clock { secs, left: secs, since: None };
        self.bar.removeAllAnimations();
        at_once(|| self.bar.setBounds(rect(0.0, 0.0, capture::CARD_AT.2 - 28.0, 3.0)));
    }

    fn held(&self) -> bool {
        self.over
            || self.capturing
            || self.dragging
            || self.busy
            || self.landing.0 != Arriving::No
            || (self.note.as_ref().is_some_and(|n| n.problem.is_some()) && self.saved_as.is_none())
    }

    /// Pauses the countdown or lets it run on. The bar is told once, and macOS moves it.
    fn run_clock(&mut self) {
        let (t, held, full) = (now(), self.held(), capture::CARD_AT.2 - 28.0);
        let wide = |left: f64, c: &Clock| CGSize::new(full * (left / c.secs).max(0.0), 3.0);
        let c = &mut self.clock;
        match c.since {
            Some(since) if held => {
                c.left = (c.left - (t - since)).max(0.0);
                c.since = None;
            }
            None if !held => {
                c.since = Some(t);
                at_once(|| self.bar.setBounds(rect(0.0, 0.0, wide(c.left, c).width, 3.0)));
                let left = c.left;
                CATransaction::begin();
                CATransaction::setDisableActions(false);
                CATransaction::setAnimationDuration(left);
                let even = objc2_quartz_core::CAMediaTimingFunction::functionWithControlPoints(0.0, 0.0, 1.0, 1.0);
                CATransaction::setAnimationTimingFunction(Some(&even));
                self.bar.setBounds(rect(0.0, 0.0, 0.0, 3.0));
                CATransaction::commit();
                return;
            }
            Some(_) => return,
            None => {}
        }
        self.bar.removeAllAnimations();
        at_once(|| self.bar.setBounds(rect(0.0, 0.0, wide(c.left, c).width, 3.0)));
    }

    /// Twenty times a second while it's up.
    fn look(&mut self, capturing: bool) -> Option<After> {
        if !self.up {
            return None;
        }
        let t = now();
        self.capturing = capturing;
        self.pointer = pointer_from_top_left(self.win.ns());
        let pile = !self.note.as_ref().is_some_and(|n| matches!(n.kind, "failed" | "error"));
        let over = self.pointer.is_some_and(|p| capture::over_card(p, pile));
        let held = crate::platform::desktop::left_button_down() == Some(true);
        if self.over != over && !(held && self.over) {
            self.over = over;
        }
        if self.win.panel.ignoresMouseEvents() == self.over {
            self.win.panel.setIgnoresMouseEvents(!self.over);
        }
        self.light_up();
        self.on_pile = pile && self.pointer.is_some_and(capture::over_pile);
        let keys = self.on_pile && self.live() > 1 && self.done == 0 && self.note.is_none();
        let (was, app) = (std::mem::replace(&mut self.keys, keys), self.app.clone());

        if self.said.is_some_and(|(_, until)| until.is_some_and(|u| t >= u)) {
            self.said = None;
            at_once(|| self.write());
        }
        self.run_clock();
        let over = self.clock.since.is_some_and(|s| t - s >= self.clock.left);
        let gone = if over { self.dismiss() } else { None };
        Some(Box::new(move || {
            if was != keys {
                capture::card_keys(&app, keys);
            }
            if let Some(gone) = gone {
                gone();
            }
        }))
    }

    fn dismiss(&mut self) -> Option<After> {
        let (app, shown) = (self.app.clone(), self.shown);
        Some(Box::new(move || capture::dismiss_card(&app, shown)))
    }

    fn leave(&mut self) {
        self.up = false;
        self.keys = false;
        stop_watching(&WATCHING, self.shown);
        slide::slide_out(self.win.ns());
    }

    // ---- Doing things

    fn act(&mut self, what: Do) -> Option<After> {
        if what == Do::Dismiss {
            return self.dismiss();
        }
        if self.busy {
            return None;
        }
        let (app, shown) = (self.app.clone(), self.shown);
        if what == Do::Again {
            self.busy = true; // until the card has gone
            return Some(Box::new(move || capture::try_again(&app, shown)));
        }
        if what == Do::CopyAll {
            return self.copy_all();
        }
        self.browse.rest();
        let id = self.note.as_ref().map(|n| n.id).or(self.front().map(|p| p.id))?;
        self.problem = None;
        self.busy = true;
        std::thread::spawn(move || {
            let done = tauri::async_runtime::block_on(commands::card_action(app.clone(), what.name().into(), id));
            later(&app, move |c| {
                if c.shown == shown {
                    c.busy = false;
                }
                match done {
                    Ok(None) if what == Do::Save => None, // cancelled: it's still here
                    Ok(saved) if c.note.is_some() => {
                        if c.shown != shown {
                            return None;
                        }
                        let Some(saved) = saved else { return c.dismiss() };
                        c.saved_as = std::path::Path::new(&saved).file_name().map(|n| n.to_string_lossy().into_owned());
                        at_once(|| c.write());
                        c.restart(SAVED_FOR);
                        None
                    }
                    Ok(_) => {
                        c.took(id, what.said(), if what == Do::Save { SAVED_FOR } else { LEFT_FOR });
                        None
                    }
                    Err(e) => {
                        if c.shown == shown {
                            c.failed(format!("Couldn't {}: {e}", what.trying()));
                        }
                        None
                    }
                }
            });
        });
        None
    }

    fn failed(&mut self, what: String) {
        log::error!("the card: {what}");
        self.problem = Some(what);
        at_once(|| self.write());
        self.restart(self.life());
    }

    /// A capture was edited, saved or pinned: it drops off the pile, or the card says so and goes.
    fn took(&mut self, id: u64, what: &'static str, stay: f64) {
        if !self.pics.iter().any(|p| p.id == id && p.gone.is_none()) {
            return;
        }
        if self.live() < 2 {
            self.said = Some((what, None));
            at_once(|| self.write());
            return self.restart(stay);
        }
        self.said = Some((what, Some(now() + SAY)));
        self.drop_off(id);
    }

    /// Takes one off the pile, which has others. What's in front stays there, unless it's this.
    fn drop_off(&mut self, id: u64) {
        let Some(i) = self.pics.iter().filter(|p| p.gone.is_none()).position(|p| p.id == id) else { return };
        let at = if i < self.browse.at { self.browse.at - 1 } else { self.browse.at };
        let t = now();
        if let Some(p) = self.pics.iter_mut().find(|p| p.id == id) {
            p.gone = Some(t);
        }
        self.browse.go(at, self.last());
        self.arrange(t);
        at_once(|| self.write());
        self.restart(self.life());
        self.wake();
    }

    fn copy_all(&mut self) -> Option<After> {
        if self.done > 0 || self.live() < 2 {
            return None;
        }
        self.browse.rest();
        self.problem = None;
        self.busy = true;
        let (app, shown, ids) = (self.app.clone(), self.shown, self.drag_ids(true));
        std::thread::spawn(move || {
            let n = ids.len();
            let done = tauri::async_runtime::block_on(commands::card_copy_all(app.clone(), ids));
            later(&app, move |c| {
                if c.shown != shown {
                    return None;
                }
                c.busy = false;
                match done {
                    Err(e) => c.failed(format!("Couldn't copy them: {e}")),
                    Ok(()) => {
                        (c.done, c.said) = (n, None);
                        c.browse.go(0, 0);
                        c.arrange(now());
                        at_once(|| c.write());
                        c.restart(SAVED_FOR);
                        c.wake();
                    }
                }
                None
            });
        });
        None
    }

    // ---- Dragging a picture out

    /// The captures to drag, in the order they were taken.
    fn drag_ids(&self, all: bool) -> Vec<u64> {
        if let Some(n) = &self.note {
            return if n.id > 0 && n.kind != "text" { vec![n.id] } else { vec![] };
        }
        if all { self.pics.iter().filter(|p| p.gone.is_none()).map(|p| p.id).rev().collect() } else { self.front().map(|p| p.id).into_iter().collect() }
    }

    /// Whether a point is on the front picture, as it's turned.
    fn picture_at(&self, (x, y): (f64, f64)) -> bool {
        let Some(p) = self.front() else { return false };
        let t = now();
        let (shot, pose) = (self.shot_at(t), p.moving.at(t));
        let scale = if self.is_wide() { 0.5 } else { SHRUNK };
        let (dx, dy) = ((x - shot.0) / scale - MID.0 - pose[0], (y - shot.1) / scale - MID.1 - pose[1]);
        let (s, c) = pose[2].to_radians().sin_cos();
        (dx * c + dy * s).abs() <= MID.0 * pose[3] && (dy * c - dx * s).abs() <= MID.1 * pose[3]
    }

    fn start_drag(&mut self) -> Option<After> {
        let p = self.press.as_mut()?;
        if p.ids.is_empty() {
            return None;
        }
        p.asked = true;
        let (ids, all) = (p.ids.clone(), p.all);
        self.problem = None;
        self.dragging = true;
        self.wake();
        let (app, shown) = (self.app.clone(), self.shown);
        std::thread::spawn(move || {
            let files = dragout::prepare_from_card(&app, &ids);
            // The drag begins once the files are ready and the mouse has moved.
            loop {
                let (tx, rx) = std::sync::mpsc::channel();
                later(&app, move |c| {
                    let _ = tx.send((c.shown == shown).then_some(()).and(c.press.as_ref()).map(|p| p.moved));
                    None
                });
                match rx.recv_timeout(Duration::from_secs(2)) {
                    Ok(Some(true)) => break,
                    Ok(Some(false)) => std::thread::sleep(Duration::from_millis(12)),
                    _ => return, // let go, or something newer is on the card
                }
            }
            let over = {
                let (app, count) = (app.clone(), ids.len());
                move |taken: bool| {
                    later(&app, move |c| {
                        if c.shown != shown {
                            return None;
                        }
                        (c.dragging, c.press) = (false, None);
                        c.wake();
                        if taken && (c.note.is_some() || count == c.live()) { c.dismiss() } else { None }
                    });
                }
            };
            let began = files.and_then(|files| {
                let (tx, rx) = std::sync::mpsc::channel();
                app.run_on_main_thread(move || {
                    let handle = CARD.with(|c| c.try_borrow().ok()?.as_ref().map(|c| Handle(c.win.view.clone())));
                    let Some(handle) = handle else { return };
                    let _ = tx.send(begin_drag(&handle, files, over));
                })
                .map_err(crate::util::err)?;
                rx.recv().map_err(crate::util::err)?
            });
            if let Err(e) = &began {
                log::error!("the {} couldn't be dragged: {e}", if all { "pile" } else { "picture" });
            }
            if !matches!(began, Ok(true)) {
                later(&app, move |c| {
                    if c.shown == shown {
                        c.dragging = false;
                        c.wake();
                        if let Err(e) = began {
                            c.failed(format!("Couldn't drag it out: {e}"));
                        }
                    }
                    None
                });
            }
        });
        None
    }
}

/// The view, in the form the drag library asks for.
struct Handle(Retained<view::CardView>);

impl raw_window_handle::HasWindowHandle for Handle {
    fn window_handle(&self) -> Result<raw_window_handle::WindowHandle<'_>, raw_window_handle::HandleError> {
        let ns = std::ptr::NonNull::from(&*self.0).cast();
        // SAFETY: the view lives as long as this does.
        Ok(unsafe { raw_window_handle::WindowHandle::borrow_raw(raw_window_handle::AppKitWindowHandle::new(ns).into()) })
    }
}

fn inside((x, y, w, h): (f64, f64, f64, f64), (px, py): (f64, f64)) -> bool {
    px >= x && px < x + w && py >= y && py < y + h
}

/// Starts dragging files from the card, as `dragout::begin` does from a page. Main thread; `ended` is told whether another place
/// took them.
fn begin_drag<W: raw_window_handle::HasWindowHandle>(card: &W, files: Vec<String>, ended: impl Fn(bool) + Send + 'static) -> Result<bool, String> {
    if crate::platform::desktop::left_button_down() == Some(false) {
        return Ok(false);
    }
    let paths = dragout::checked(files)?;
    let preview = dragout::preview(&paths[0], paths.len())?;
    let done = move |result, _| ended(matches!(result, drag::DragResult::Dropped));
    drag::start_drag(card, drag::DragItem::Files(paths), drag::Image::Raw(preview), done, drag::Options::default()).map(|_| true).map_err(crate::util::err)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_leaving_card_doesnt_end_a_newer_ones_watch() {
        let watching = AtomicU64::new(6);
        stop_watching(&watching, 5);
        assert_eq!(watching.load(Relaxed), 6);
        stop_watching(&watching, 6);
        assert_eq!(watching.load(Relaxed), 0);
    }
}
