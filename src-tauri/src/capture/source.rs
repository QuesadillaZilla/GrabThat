//! Which app and window a capture shows, so it can be found by them later (PRD LB-2).

use super::{Display, OverlayWindow};

/// Longest title kept: some web pages put whole paragraphs in theirs.
const TITLE_MAX: usize = 300;
/// Points looked at across and down a picture to see which window fills most of it.
const GRID: usize = 24;

/// Where a capture came from.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Source {
    pub app: String,
    /// The window's title; empty if it has none, or it says no more than the app's name.
    pub title: String,
    /// The window's id, to look for its website (website.rs).
    pub window: Option<u32>,
}

impl Source {
    pub fn new(app: impl Into<String>, title: &str) -> Source {
        let app = app.into();
        let title: String = title.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(TITLE_MAX).collect();
        let title = if title.eq_ignore_ascii_case(app.trim()) { String::new() } else { title };
        Source { app, title, window: None }
    }

    pub(super) fn of(w: &OverlayWindow) -> Source {
        #[cfg(target_os = "macos")]
        let name = crate::macos::app_name(w.pid);
        #[cfg(not(target_os = "macos"))]
        let name: Option<String> = None;
        let from = Source::new(name.filter(|n| !n.is_empty()).unwrap_or_else(|| w.app.clone()), &w.title);
        Source { window: Some(w.id), ..from }
    }

    /// A picture of part of a display (`rect` in global points): the window that fills most of
    /// it. When that's hardly any (the desktop, the menu bar), the app in front.
    pub(super) fn in_rect(windows: &[OverlayWindow], d: &Display, rect: (f64, f64, f64, f64), front: &str) -> Source {
        match most_visible(windows, (rect.0 - d.x, rect.1 - d.y, rect.2, rect.3)) {
            Some(w) => Source::of(w),
            None => Source::new(front, ""),
        }
    }

    /// A picture of a whole display: the app in front, and its front window there.
    pub(super) fn of_screen(windows: &[OverlayWindow], front: &str, pid: Option<i32>) -> Source {
        let window = windows.iter().find(|w| Some(w.pid) == pid);
        Source { window: window.map(|w| w.id), ..Source::new(front, window.map_or("", |w| &w.title)) }
    }
}

/// The window showing in most of `rect`, if it shows in at least a quarter of it. Windows are
/// front to back, so each spot belongs to the first one there.
fn most_visible(windows: &[OverlayWindow], (x, y, w, h): (f64, f64, f64, f64)) -> Option<&OverlayWindow> {
    let mut seen = vec![0usize; windows.len()];
    for i in 0..GRID * GRID {
        let px = x + w * ((i % GRID) as f64 + 0.5) / GRID as f64;
        let py = y + h * ((i / GRID) as f64 + 0.5) / GRID as f64;
        if let Some(n) = windows.iter().position(|v| px >= v.x && px < v.x + v.w && py >= v.y && py < v.y + v.h) {
            seen[n] += 1;
        }
    }
    let (n, most) = seen.into_iter().enumerate().max_by_key(|&(n, c)| (c, std::cmp::Reverse(n)))?;
    (most * 4 >= GRID * GRID).then(|| &windows[n])
}

#[cfg(test)]
mod tests {
    use super::*;

    fn win(id: u32, pid: i32, (x, y, w, h): (f64, f64, f64, f64), title: &str) -> OverlayWindow {
        OverlayWindow { id, pid, x, y, w, h, app: format!("App {id}"), title: title.into(), clear: true }
    }

    #[test]
    fn titles_are_tidied() {
        assert_eq!(Source::new("Mail", "  Inbox \n (3) ").title, "Inbox (3)");
        assert_eq!(Source::new("GrabThat", "grabthat").title, "", "says no more than the app");
        assert_eq!(Source::new("Safari", &"é".repeat(900)).title.chars().count(), TITLE_MAX);
    }

    #[test]
    fn the_window_filling_most_of_the_picture_wins() {
        let (front, back) = (win(1, -1, (0.0, 0.0, 400.0, 800.0), "Chat"), win(2, -2, (0.0, 0.0, 1000.0, 800.0), "Budget"));
        let both = [front, back];
        // The front window hides part of the one behind it.
        assert_eq!(most_visible(&both, (0.0, 0.0, 1000.0, 800.0)).unwrap().id, 2);
        assert_eq!(most_visible(&both, (0.0, 0.0, 500.0, 800.0)).unwrap().id, 1);
        assert_eq!(most_visible(&both, (500.0, 100.0, 200.0, 200.0)).unwrap().id, 2);
        // Bare desktop, and a sliver of a window.
        assert!(most_visible(&both, (1100.0, 0.0, 100.0, 100.0)).is_none());
        assert!(most_visible(&both, (990.0, 0.0, 200.0, 100.0)).is_none());
        assert!(most_visible(&[], (0.0, 0.0, 10.0, 10.0)).is_none());
    }

    #[test]
    fn a_region_is_measured_on_its_own_display() {
        // A second display, to the right of the first; its windows are relative to it.
        let d = Display { id: 2, x: 1440.0, y: 0.0, w: 1000.0, h: 800.0, scale: 2.0 };
        let w = [win(1, -1, (0.0, 0.0, 500.0, 800.0), "Notes")];
        assert_eq!(Source::in_rect(&w, &d, (1500.0, 10.0, 200.0, 200.0), "Finder"), Source { app: "App 1".into(), title: "Notes".into(), window: Some(1) });
        assert_eq!(Source::in_rect(&w, &d, (2100.0, 10.0, 200.0, 200.0), "Finder"), Source { app: "Finder".into(), title: "".into(), window: None });
    }

    #[test]
    fn a_whole_screen_takes_the_front_apps_window() {
        let w = [win(1, 10, (0.0, 0.0, 9.0, 9.0), "Panel"), win(2, 20, (0.0, 0.0, 99.0, 99.0), "Inbox")];
        assert_eq!(Source::of_screen(&w, "Mail", Some(20)).title, "Inbox");
        assert_eq!(Source::of_screen(&w, "Mail", Some(20)).window, Some(2));
        assert_eq!(Source::of_screen(&w, "Finder", Some(30)).title, "");
        assert_eq!(Source::of_screen(&w, "", None).title, "");
    }
}
