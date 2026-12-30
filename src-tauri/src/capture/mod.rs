//! Screen capture: freeze a display, let the overlay pick a region, crop, copy, then show
//! the after-capture card (PRD IC-7, §9.1).
//!
//! - `source`: which app and window a capture shows
//! - `screen`: displays, grabbing pixels, and which app was in front
//! - `region`: the overlay's region, window and screen captures, and Grab Text
//! - `timed`: timed captures' countdown and frame
//! - `deliver`: clipboard, library file and the capture:done event for every capture
//! - `card`: the after-capture card and its actions
//! - `idle`: letting go of pictures nobody has needed for a while
//! - `pointer`: the mouse pointer, kept apart from the picture
//! - `pin`: captures pinned on screen

mod card;
mod deliver;
mod idle;
mod pin;
mod pointer;
mod region;
mod screen;
mod source;
mod timed;

pub use card::*;
pub use deliver::*;
pub use idle::rest_later;
pub use pin::*;
pub use pointer::{Placed, Pointer};
pub use region::*;
pub use screen::*;
pub use source::*;
pub use timed::*;

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::Instant;

use image::RgbaImage;
use serde::Serialize;

pub const OVERLAY_LABEL: &str = "overlay";
pub const CARD_LABEL: &str = "card";
pub const COUNTDOWN_LABEL: &str = "countdown";
pub const COUNTDOWN_SIZE: f64 = 200.0;
/// A click-through frame around the chosen area while a timed capture counts down.
pub const FRAME_LABEL: &str = "frame";

/// A display, in global top-left-origin points.
#[derive(Clone, Copy, Debug)]
pub struct Display {
    pub id: u32,
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
    pub scale: f64,
}

/// The overlay's capture modes (PRD IC-15). The overlay can switch between them; this is the
/// one it opens in. `Image` is a region; `Text` is Grab Text (PRD OC-2).
#[derive(Clone, Copy, Debug, PartialEq, Serialize, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Mode {
    Image,
    Window,
    Screen,
    Text,
    /// Scrolling capture (PRD IC-10): the region is filmed while it scrolls.
    Scroll,
}

/// A window the overlay can highlight, in points relative to the frozen display.
#[derive(Clone, Debug, Serialize)]
pub struct OverlayWindow {
    pub id: u32,
    #[serde(skip)]
    pub pid: i32,
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
    pub app: String,
    pub title: String,
    /// Nothing was in front of it.
    #[serde(skip)]
    pub clear: bool,
}

/// A display frozen at the moment the capture hotkey was pressed.
pub struct Frozen {
    pub mode: Mode,
    /// Windows on the frozen display, front to back, for window capture (PRD IC-4).
    pub windows: Vec<OverlayWindow>,
    pub image: RgbaImage,
    pub display: Display,
    pub app_name: String,
    pub app_pid: Option<i32>,
    pub started: Instant,
    /// The pointer as it was then, whether or not it ends up in the capture: the overlay can
    /// switch it on or off (PRD IC-13).
    pub pointer: Option<Pointer>,
}

/// A capture: the latest one drives the card's Edit / Save / Pin, and the session's recent
/// ones fill the editor's tray.
#[derive(Clone)]
pub struct Last {
    /// Unique within this run of the app.
    pub id: u64,
    pub image: Arc<RgbaImage>,
    pub path: Option<PathBuf>,
    /// Where the capture was on screen, in points, so a pin can sit exactly there.
    pub rect: (f64, f64, f64, f64),
    pub app_name: String,
    /// Image pixels per point on the display it came from (2.0 on Retina).
    pub scale: f64,
    pub taken: chrono::DateTime<chrono::Local>,
    /// The mouse pointer, if the capture shows it. It isn't in `image`: see `finished`.
    pub pointer: Option<Placed>,
}

impl Last {
    /// What its files are named after, with the name it has been given since.
    pub fn called(&self, app: &tauri::AppHandle) -> crate::settings::Called {
        let given = if self.id < SESSION_ID_BASE {
            crate::library::get(app).and_then(|l| l.get(self.id as i64)).ok().map(|i| i.given)
        } else {
            None
        };
        crate::settings::Called { given: given.unwrap_or_default(), app: self.app_name.clone(), taken: self.taken }
    }

    /// The capture as it's shown and given out: with the pointer, if it has one.
    pub fn finished(&self) -> Arc<RgbaImage> {
        match &self.pointer {
            Some(p) => Arc::new(p.drawn_on(&self.image)),
            None => self.image.clone(),
        }
    }

    /// With its picture, read back from its file if that was let go of (see `idle`).
    pub fn loaded(mut self) -> Result<Last, String> {
        if self.image.width() == 0 {
            let path = self.path.as_ref().ok_or("its picture is gone")?;
            self.image = Arc::new(image::open(path).map_err(crate::util::err)?.to_rgba8());
        }
        Ok(self)
    }

    /// Whether its file has the same picture, so this one needn't stay in memory. Anything that
    /// couldn't be saved, and opened projects, exist only here.
    fn is_on_disk(&self) -> bool {
        self.id < SESSION_ID_BASE && self.path.as_ref().is_some_and(|p| p.exists())
    }
}

/// A selected region: its display's id and the rectangle (x, y, w, h) in global points.
pub type LastRegion = (u32, f64, f64, f64, f64);

#[derive(Default)]
pub struct CaptureState {
    pub frozen: Mutex<Option<Frozen>>,
    pub last: Mutex<Option<Last>>,
    pub pins: Mutex<HashMap<String, Arc<RgbaImage>>>,
    pub pin_seq: Mutex<u32>,
    /// Captures kept loaded for the editor, newest first: the last few saved ones (older ones
    /// are read back from their files) and any that exist only here. See `trim`.
    pub recent: Mutex<Vec<Last>>,
    pub capture_seq: Mutex<u64>,
    /// The last region selected, for "Repeat Last Region" (PRD IC-8), and whether it was for its text.
    pub last_region: Mutex<Option<(LastRegion, bool)>>,
    /// Bumped to start or cancel a timed capture; a countdown stops when it changes.
    pub timer_gen: Mutex<u64>,
    /// The timed capture that's counting down (its `timer_gen`), or 0.
    pub counting: std::sync::atomic::AtomicU64,
    /// The capture screen is still up, folding its controls into the countdown: the app to give
    /// focus back to when it goes. See `timed::end_fold`.
    pub folding: Mutex<Option<Option<i32>>>,
    /// How many of the countdown's two windows (it and the frame) have drawn themselves.
    pub countdown_drawn: std::sync::atomic::AtomicU32,
    /// The capture that failed, for the card's Try Again.
    pub again: Mutex<Option<Again>>,
    /// The captures on the corner card.
    pub burst: Mutex<Burst>,
    /// The region behind the last Grab Text, for the card's "Copy image instead".
    pub grabbed: Mutex<Option<Arc<RgbaImage>>>,
    /// The scrolling capture in progress, if any.
    #[cfg(target_os = "macos")]
    pub scroll: Mutex<Option<Arc<crate::scroll::Control>>>,
}

/// Most captures kept in `recent`, whatever their size.
const RECENT_MAX: usize = 40;
/// How much of the saved captures' pixels to keep loaded: about one full screen, or several small
/// captures. Reading a full screen back from its file takes well under a tenth of a second.
const LOADED_BYTES: usize = 24 << 20;
/// Ids at or above this belong to captures that aren't in the library.
pub const SESSION_ID_BASE: u64 = 1 << 40;

impl CaptureState {
    /// An id for a capture that isn't in the library (an opened project). Library captures
    /// use their database id; these start far above any of those.
    pub fn next_id(&self) -> u64 {
        let mut seq = self.capture_seq.lock().unwrap();
        *seq += 1;
        SESSION_ID_BASE + *seq
    }

    /// Makes `last` the latest capture and adds it to the recent list.
    pub fn remember(&self, last: Last) {
        self.keep(last.clone());
        *self.last.lock().unwrap() = Some(last);
    }

    /// Keeps a capture in memory (for the editor) without making it the latest one.
    pub fn keep(&self, item: Last) {
        let mut recent = self.recent.lock().unwrap();
        recent.retain(|r| r.id != item.id);
        recent.insert(0, item);
        trim(&mut recent);
    }
}

/// A library capture's file was renamed: whatever still holds it looks in the new place.
pub fn file_moved(app: &tauri::AppHandle, id: u64, path: &std::path::Path) {
    use tauri::Manager;
    let state = app.state::<CaptureState>();
    let set = |l: &mut Last| {
        if l.id == id {
            l.path = Some(path.to_owned());
        }
    };
    state.recent.lock().unwrap().iter_mut().for_each(set);
    state.last.lock().unwrap().iter_mut().for_each(set);
    state.burst.lock().unwrap().items_mut().for_each(set);
    app.state::<crate::editor::EditorState>().current.lock().unwrap().iter_mut().for_each(set);
}

/// Drops the oldest captures the library can load again, once the ones kept pass
/// `LOADED_BYTES`. The newest entry always stays, and so do captures whose only copy is this
/// one: those that couldn't be saved, and opened projects, whose file may have been moved since.
fn trim(recent: &mut Vec<Last>) {
    let mut used = 0;
    let mut newest = true;
    recent.retain(|r| {
        let first = std::mem::take(&mut newest);
        if r.path.is_none() || r.id >= SESSION_ID_BASE {
            return true;
        }
        used += r.image.as_raw().len();
        first || used <= LOADED_BYTES
    });
    recent.truncate(RECENT_MAX);
}

#[derive(Clone, Serialize)]
pub struct CaptureDone {
    pub width: u32,
    pub height: u32,
    pub app: String,
    /// Hotkey press → image on the clipboard, including the time the user spent selecting.
    pub total_ms: u128,
    pub kind: &'static str,
    /// Grab Text: the copied text (shortened for the card) and its line count.
    pub text: Option<String>,
    pub lines: usize,
    /// Grab Text: where those lines are in the picture (x, y, w, h), as fractions of its size.
    pub marks: Vec<[f64; 4]>,
    /// The capture's id, for the card's buttons; 0 if there's no picture.
    pub id: u64,
    /// Its pixels per point.
    pub scale: f64,
    /// What went wrong, if anything. There's no capture at all if the kind is "failed" (the card
    /// offers to try again) or "error" (something else didn't work).
    pub problem: Option<String>,
}

#[cfg(test)]
mod loaded_tests {
    use super::*;

    fn item(id: u64, mb: u32, saved: bool) -> Last {
        Last {
            id,
            image: Arc::new(RgbaImage::new(1024, mb * 256)),
            path: saved.then(|| PathBuf::from("x.png")),
            rect: (0.0, 0.0, 0.0, 0.0),
            app_name: String::new(),
            scale: 2.0,
            taken: chrono::Local::now(),
            pointer: None,
        }
    }

    fn ids(s: &CaptureState) -> Vec<u64> {
        s.recent.lock().unwrap().iter().map(|r| r.id).collect()
    }

    #[test]
    fn only_the_newest_saved_captures_stay_loaded() {
        let s = CaptureState::default();
        for id in 1..=6 {
            s.keep(item(id, 10, true));
        }
        assert_eq!(ids(&s), [6, 5]);
        // One bigger than the limit still stays while it's the newest.
        s.keep(item(7, 120, true));
        assert_eq!(ids(&s), [7]);
    }

    #[test]
    fn captures_with_no_other_copy_are_kept() {
        let s = CaptureState::default();
        s.keep(item(1, 60, false));
        s.keep(item(SESSION_ID_BASE + 1, 60, false));
        for id in 2..=5 {
            s.keep(item(id, 60, true));
        }
        assert_eq!(ids(&s), [5, SESSION_ID_BASE + 1, 1]);
    }
}
