//! The web page a browser window was showing when it was captured (PRD LB-9): the site's name
//! ("docs.google.com"), which captures can be found by, and the exact address, to go back to.
//! Addresses can hold searches, document ids and sign-in links, so this is off until switched
//! on in Settings, and an address stays in the library: never in a log, a project or an export.
//!
//! macOS gives an app another app's page through Accessibility, which the user has to allow.
//! Browsers differ in where they put it, so three places are tried: the page itself, the
//! window's document, and the address bar.

use tauri::{AppHandle, Emitter, Manager, Url};

use crate::platform::website::read;
pub use crate::platform::website::{allowed, ask};

/// The longest address kept. Pages can put whole pictures in theirs.
const ADDRESS_MAX: usize = 8000;

/// A web page, as it's kept with a capture.
#[derive(Clone, Debug, PartialEq)]
pub struct Page {
    /// "docs.google.com"
    pub site: String,
    /// The exact address, but for any password in it. Empty if it's too long to keep.
    pub url: String,
}

/// Finds the website in a window and adds it to a capture, in the background: a browser that's
/// slow to answer never holds a capture up.
pub fn remember(app: &AppHandle, capture: i64, window: Option<u32>) {
    let Some(window) = window else { return };
    if !app.state::<crate::settings::SettingsState>().get().save_websites || !allowed() {
        return;
    }
    let app = app.clone();
    std::thread::spawn(move || {
        let started = std::time::Instant::now();
        // What was found is never logged, only how it went.
        match read(window) {
            Ok((page, place)) => {
                let saved = crate::library::get(&app).and_then(|lib| lib.set_page(capture, &page));
                match saved {
                    Ok(()) => log::info!("website: found in the {place} after {} ms", started.elapsed().as_millis()),
                    Err(e) => log::warn!("website: not saved: {e}"),
                }
                let _ = app.emit("library:changed", capture);
            }
            Err(why) => log::info!("website: none ({why}, {} ms)", started.elapsed().as_millis()),
        }
    });
}

/// The page at a web address: "https://www.example.com/a?b" is on "example.com".
pub fn page_at(address: &str) -> Option<Page> {
    let address = address.trim();
    let mut url = Url::parse(address).ok()?;
    if !matches!(url.scheme(), "http" | "https") {
        return None; // browser pages, files, extensions
    }
    let host = url.host_str()?.trim_end_matches('.').to_lowercase();
    let host = host.strip_prefix("www.").filter(|h| h.contains('.')).unwrap_or(&host);
    if host.is_empty() {
        return None;
    }
    let site = host.to_string();
    // A name and password in the address itself are never kept. Otherwise it's left as it was.
    let address = if !url.username().is_empty() || url.password().is_some() {
        url.set_username("").and_then(|_| url.set_password(None)).ok()?;
        url.to_string()
    } else {
        address.to_string()
    };
    Some(Page { site, url: if address.len() > ADDRESS_MAX { String::new() } else { address } })
}

/// A kept address, if it's one a browser can be sent to.
pub fn openable(address: &str) -> Option<String> {
    page_at(address).map(|p| p.url).filter(|u| !u.is_empty())
}

/// The page in an address bar's text, which often leaves out "https://". Anything that could be
/// a search instead is left alone.
pub fn page_in_bar(text: &str) -> Option<Page> {
    let text = text.trim();
    if text.is_empty() || text.contains(char::is_whitespace) {
        return None;
    }
    if text.contains("://") {
        return page_at(text);
    }
    let mut page = page_at(&format!("https://{text}"))?;
    let site = &page.site;
    let end = site.rsplit('.').next()?;
    let named = site.contains('.') && end.len() >= 2 && end.chars().all(char::is_alphabetic) && !text.contains('@');
    let local = site == "localhost";
    if local {
        page.url = format!("http://{text}");
    }
    (named || local).then_some(page)
}

/// A private window, as far as its name or identifier says so. Its website isn't saved.
pub fn is_private(title: &str, identifier: &str) -> bool {
    let (title, id) = (title.to_lowercase(), identifier.to_lowercase());
    ["(incognito)", "(private)", "[inprivate]", "private browsing"].iter().any(|p| title.ends_with(p))
        || id.contains("issecure=true")
        || id.contains("private")
}

/// A window as Accessibility or the window list describes it, in global points.
#[derive(Clone, Debug, PartialEq)]
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
pub struct Win {
    pub title: String,
    pub frame: (f64, f64, f64, f64),
}

/// Which of an app's windows is the captured one. There's no shared id, so it's matched by
/// place, then by title between any that share it. Unsure means none: no website is better
/// than another window's.
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
pub fn matching(windows: &[Win], target: &Win) -> Option<usize> {
    let near = |a: f64, b: f64| (a - b).abs() <= 2.0;
    let placed = |w: &Win| {
        let (a, b) = (w.frame, target.frame);
        near(a.0, b.0) && near(a.1, b.1) && near(a.2, b.2) && near(a.3, b.3)
    };
    let only = |test: &dyn Fn(&Win) -> bool| {
        let mut hits = windows.iter().enumerate().filter(|(_, w)| test(w)).map(|(i, _)| i);
        hits.next().filter(|_| hits.next().is_none())
    };
    let titled = |w: &Win| !target.title.is_empty() && w.title.starts_with(&target.title);
    only(&|w| placed(w)).or_else(|| only(&|w| placed(w) && titled(w))).or_else(|| only(&titled))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn addresses_give_the_site_and_the_exact_page() {
        let site = |a: &str| page_at(a).unwrap().site;
        let url = |a: &str| page_at(a).unwrap().url;
        for exact in ["https://docs.google.com/spreadsheets/d/1/edit?usp=x#gid=0", "https://www.example.com/A%20b?q=caf\u{e9}", "https://example.com"] {
            assert_eq!(url(exact), exact);
        }
        assert_eq!(url("http://user:pass@example.org:8080/a?b"), "http://example.org:8080/a?b", "never a password");
        assert_eq!(page_at(&format!("https://example.com/{}", "a".repeat(9000))).unwrap(), Page { site: "example.com".into(), url: "".into() });
        assert_eq!(openable("javascript:alert(1)"), None);
        assert_eq!(openable("file:///etc/hosts"), None);
        assert_eq!(openable(""), None);
        assert_eq!(site("https://docs.google.com/spreadsheets/d/1secret/edit?usp=x#gid=0"), "docs.google.com");
        assert_eq!(site("https://www.Example.com/reset?token=abc"), "example.com");
        assert_eq!(site("http://user:pass@example.org:8080/"), "example.org");
        assert_eq!(site("http://localhost:1420/"), "localhost");
        assert_eq!(site("https://www.com/"), "www.com");
        for not in ["about:blank", "chrome://settings", "file:///Users/me/a.html", "brave://newtab", "", "hello"] {
            assert_eq!(page_at(not), None, "{not}");
        }
    }

    #[test]
    fn an_address_bar_holding_a_search_is_left_alone() {
        let page = |site: &str, url: &str| Some(Page { site: site.into(), url: url.into() });
        assert_eq!(page_in_bar("docs.google.com/spreadsheets/d/1"), page("docs.google.com", "https://docs.google.com/spreadsheets/d/1"));
        assert_eq!(page_in_bar("https://www.example.com"), page("example.com", "https://www.example.com"));
        assert_eq!(page_in_bar("localhost:1420"), page("localhost", "http://localhost:1420"));
        for not in ["best pizza near.me", "pizza", "", "3.14", "me@example.com", "10.5", "brave://settings"] {
            assert_eq!(page_in_bar(not), None, "{not}");
        }
    }

    #[test]
    fn private_windows_are_left_out() {
        assert!(is_private("New Tab - Google Chrome (Incognito)", ""));
        assert!(is_private("Example - Brave (Private)", ""));
        assert!(is_private("Example — Mozilla Firefox Private Browsing", ""));
        assert!(is_private("Start Page", "SafariWindow?IsSecure=true"));
        assert!(!is_private("What is private browsing? – Help", "SafariWindow?IsSecure=false"));
    }

    #[test]
    fn the_captured_window_is_told_from_the_others() {
        let win = |title: &str, x: f64| Win { title: title.into(), frame: (x, 25.0, 900.0, 700.0) };
        let target = win("Budget", 100.0);
        assert_eq!(matching(&[win("News", 0.0), win("Budget - Brave", 101.0)], &target), Some(1));
        // In the same place: the title decides.
        assert_eq!(matching(&[win("News", 100.0), win("Budget - Brave", 100.0)], &target), Some(1));
        assert_eq!(matching(&[win("Budget", 100.0), win("Budget", 100.0)], &target), None, "can't tell");
        // Moved since, but the title is one of a kind.
        assert_eq!(matching(&[win("News", 0.0), win("Budget", 400.0)], &target), Some(1));
        assert_eq!(matching(&[win("News", 0.0)], &target), None);
        assert_eq!(matching(&[win("News", 0.0)], &win("", 500.0)), None);
    }
}
