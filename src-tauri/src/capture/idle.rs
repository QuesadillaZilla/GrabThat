//! Letting go of pictures nobody has needed for a while. A full screen takes over 20 MB of memory,
//! and GrabThat is open all day: captures are read back from their files if they're wanted again.

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::Duration;

use tauri::{AppHandle, Manager};

use super::*;

/// How long after the last capture was taken, called off or opened.
const IDLE: Duration = Duration::from_secs(3 * 60);

/// How long after the capture screen closed its page is replaced: long enough not to get in the way
/// of several captures in a row.
const SWAP: Duration = Duration::from_secs(10);

/// Bumped each time, so only the newest wait counts.
static TURN: AtomicU64 = AtomicU64::new(0);

/// Call when a capture was taken, called off or read back.
pub fn rest_later(app: &AppHandle) {
    let turn = TURN.fetch_add(1, Ordering::SeqCst) + 1;
    let app = app.clone();
    std::thread::spawn(move || {
        loop {
            std::thread::sleep(IDLE);
            if TURN.load(Ordering::SeqCst) != turn {
                return;
            }
            // The card may still want what's on it.
            let card = card_up(&app);
            if !card && !capturing(&app) {
                break;
            }
        }
        app.state::<CaptureState>().rest();
        // The open capture stays loaded while its window is there.
        if app.get_webview_window(crate::editor::EDITOR_LABEL).is_none() {
            crate::editor::rest(&app);
        }
    });
}

/// Call when the capture screen has closed. Until its page is replaced it keeps some 50 to 95 MB and
/// wakes the Mac 20 times a second (tools/measure/BASELINE.md).
pub fn swap_later(app: &AppHandle) {
    static TURN: AtomicU64 = AtomicU64::new(0);
    let turn = TURN.fetch_add(1, Ordering::SeqCst) + 1;
    let app = app.clone();
    std::thread::spawn(move || {
        loop {
            std::thread::sleep(SWAP);
            if TURN.load(Ordering::SeqCst) != turn {
                return;
            }
            // A countdown or a scrolling capture goes on after the screen has closed.
            if !capturing(&app) {
                break;
            }
        }
        crate::windows::fresh_overlay(&app);
    });
}

fn card_up(app: &AppHandle) -> bool {
    #[cfg(target_os = "macos")]
    if crate::rust_card::on() {
        return crate::rust_card::up();
    }
    app.get_webview_window(CARD_LABEL).is_some_and(|w| w.is_visible().unwrap_or(false))
}

impl CaptureState {
    /// Lets go of every picture that can be had again from its file, and of the last Grab Text's,
    /// which only the card uses.
    fn rest(&self) {
        self.recent.lock().unwrap().retain(|r| !r.is_on_disk());
        if let Some(last) = self.last.lock().unwrap().as_mut() {
            last.rest();
        }
        *self.grabbed.lock().unwrap() = None;
    }
}

impl Last {
    pub fn rest(&mut self) {
        if self.is_on_disk() {
            self.image = Arc::default();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_pictures_with_a_file_are_let_go_and_come_back_the_same() {
        let file = std::env::temp_dir().join(format!("grabthat-test-idle-{}.png", std::process::id()));
        let image = RgbaImage::from_fn(40, 30, |x, y| image::Rgba([x as u8, y as u8, 7, 255]));
        image.save(&file).unwrap();
        let item = |id, path: Option<PathBuf>| Last {
            id,
            image: Arc::new(image.clone()),
            path,
            rect: (0.0, 0.0, 0.0, 0.0),
            app_name: String::new(),
            scale: 2.0,
            taken: chrono::Local::now(),
            pointer: None,
        };
        let s = CaptureState::default();
        s.keep(item(1, None)); // couldn't be saved
        s.keep(item(2, Some("/nowhere/x.png".into()))); // its file has gone
        s.keep(item(SESSION_ID_BASE + 1, Some(file.clone()))); // an opened project
        s.remember(item(3, Some(file.clone())));
        s.rest();
        let ids: Vec<u64> = s.recent.lock().unwrap().iter().map(|r| r.id).collect();
        assert_eq!(ids, [SESSION_ID_BASE + 1, 2, 1]);
        assert!(s.recent.lock().unwrap().iter().all(|r| r.image.width() == 40));
        let last = s.last.lock().unwrap().clone().unwrap();
        assert_eq!(last.image.width(), 0);
        assert_eq!(*last.loaded().unwrap().image, image);
        std::fs::remove_file(&file).unwrap();
    }
}
