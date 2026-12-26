//! Whether a window's page still answers. The capture screen and the corner card are web pages, and
//! only their pages know when to close them. One that has stalled, or was loaded again and has
//! forgotten what it was showing, would stay on screen for good: `region.rs` and `card.rs` ask while
//! theirs is up, and step in.

use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{mpsc, Condvar, Mutex};
use std::time::Duration;

use tauri::{AppHandle, Emitter};

static ASKED: AtomicU64 = AtomicU64::new(0);
/// The last question each window's page answered.
static ANSWERED: (Mutex<Option<HashMap<String, u64>>>, Condvar) = (Mutex::new(None), Condvar::new());

/// Asks a window's page for a sign of life. Blocks for up to `within`: call it off the main thread.
pub fn answers(app: &AppHandle, label: &str, within: Duration) -> bool {
    // Questions and answers both go through the main thread: if that's what is busy, it isn't the page.
    let (tx, rx) = mpsc::channel();
    let _ = app.run_on_main_thread(move || {
        let _ = tx.send(());
    });
    let _ = rx.recv_timeout(Duration::from_secs(10));
    let n = ASKED.fetch_add(1, Ordering::Relaxed) + 1;
    if app.emit_to(label, "page:ping", n).is_err() {
        return false;
    }
    let late = |on: &mut Option<HashMap<String, u64>>| on.as_ref().and_then(|on| on.get(label)).is_none_or(|got| *got < n);
    !ANSWERED.1.wait_timeout_while(ANSWERED.0.lock().unwrap(), within, late).unwrap().1.timed_out()
}

/// A page's answer.
pub fn answered(label: &str, n: u64) {
    let mut on = ANSWERED.0.lock().unwrap();
    let last = on.get_or_insert_default().entry(label.to_string()).or_default();
    *last = n.max(*last);
    ANSWERED.1.notify_all();
}
