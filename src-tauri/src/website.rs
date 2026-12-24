//! The web page a browser window was showing when it was captured (PRD LB-9): the site's name
//! ("docs.google.com"), which captures can be found by, and the exact address, to go back to.
//! Addresses can hold searches, document ids and sign-in links, so this is off until switched
//! on in Settings, and an address stays in the library: never in a log, a project or an export.
//!
//! macOS gives an app another app's page through Accessibility, which the user has to allow.
//! Browsers differ in where they put it, so three places are tried: the page itself, the
//! window's document, and the address bar.

use tauri::{AppHandle, Emitter, Manager, Url};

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
fn page_at(address: &str) -> Option<Page> {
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
fn page_in_bar(text: &str) -> Option<Page> {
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
fn is_private(title: &str, identifier: &str) -> bool {
    let (title, id) = (title.to_lowercase(), identifier.to_lowercase());
    ["(incognito)", "(private)", "[inprivate]", "private browsing"].iter().any(|p| title.ends_with(p))
        || id.contains("issecure=true")
        || id.contains("private")
}

/// A window as Accessibility or the window list describes it, in global points.
#[derive(Clone, Debug, PartialEq)]
struct Win {
    title: String,
    frame: (f64, f64, f64, f64),
}

/// Which of an app's windows is the captured one. There's no shared id, so it's matched by
/// place, then by title between any that share it. Unsure means none: no website is better
/// than another window's.
fn matching(windows: &[Win], target: &Win) -> Option<usize> {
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

#[cfg(not(target_os = "macos"))]
pub fn allowed() -> bool {
    false
}

#[cfg(not(target_os = "macos"))]
pub fn ask() -> bool {
    false
}

#[cfg(not(target_os = "macos"))]
fn read(_window: u32) -> Result<(Page, &'static str), &'static str> {
    Err("not on this system")
}

#[cfg(target_os = "macos")]
pub use mac::{allowed, ask};
#[cfg(target_os = "macos")]
use mac::read;

#[cfg(target_os = "macos")]
mod mac {
    use std::collections::VecDeque;
    use std::ptr::NonNull;
    use std::time::{Duration, Instant};

    use objc2_application_services::{AXError, AXIsProcessTrusted, AXIsProcessTrustedWithOptions, AXUIElement, AXValue, AXValueType};
    use objc2_core_foundation::{CFArray, CFBoolean, CFDictionary, CFNumber, CFRetained, CFString, CFType, CGPoint, CGSize, CFURL};

    use super::{is_private, matching, page_at, page_in_bar, Page, Win};

    /// The longest a browser is waited for, in all and for one answer.
    const LIMIT: Duration = Duration::from_secs(2);
    const ANSWER: f32 = 0.5;
    /// The most parts of a window looked at. The page's own parts are never gone into.
    const PARTS: usize = 600;
    const ENHANCED: &str = "AXEnhancedUserInterface";

    /// Whether GrabThat may read other apps' windows (the Accessibility permission).
    pub fn allowed() -> bool {
        unsafe { AXIsProcessTrusted() }
    }

    /// Asks for it: macOS shows its own prompt, with a button to System Settings.
    pub fn ask() -> bool {
        let key = CFString::from_static_str("AXTrustedCheckOptionPrompt");
        let options = CFDictionary::from_slices(&[&*key], &[CFBoolean::new(true)]);
        unsafe { AXIsProcessTrustedWithOptions(Some(options.as_opaque())) }
    }

    fn get(el: &AXUIElement, name: &'static str) -> Option<CFRetained<CFType>> {
        let mut out: *const CFType = std::ptr::null();
        // SAFETY: `out` is valid for the call, which hands over one reference on success.
        let result = unsafe { el.copy_attribute_value(&CFString::from_static_str(name), NonNull::from(&mut out)) };
        if result != AXError::Success {
            return None;
        }
        NonNull::new(out.cast_mut()).map(|p| unsafe { CFRetained::from_raw(p) })
    }

    fn text(el: &AXUIElement, name: &'static str) -> String {
        get(el, name).and_then(|v| v.downcast::<CFString>().ok()).map(|s| s.to_string()).unwrap_or_default()
    }

    fn elements(el: &AXUIElement, name: &'static str) -> Vec<CFRetained<AXUIElement>> {
        let Some(list) = get(el, name).and_then(|v| v.downcast::<CFArray>().ok()) else { return Vec::new() };
        // SAFETY: Accessibility's lists hold CF objects; each is checked to be an element.
        let list = unsafe { CFRetained::cast_unchecked::<CFArray<CFType>>(list) };
        list.iter().filter_map(|v| v.downcast::<AXUIElement>().ok()).collect()
    }

    fn frame(el: &AXUIElement) -> Option<(f64, f64, f64, f64)> {
        let (at, size) = (get(el, "AXPosition")?.downcast::<AXValue>().ok()?, get(el, "AXSize")?.downcast::<AXValue>().ok()?);
        let (mut p, mut s) = (CGPoint::new(0.0, 0.0), CGSize::new(0.0, 0.0));
        // SAFETY: each is written only if the value is of the type asked for.
        let ok = unsafe {
            at.value(AXValueType::CGPoint, NonNull::from(&mut p).cast()) && size.value(AXValueType::CGSize, NonNull::from(&mut s).cast())
        };
        ok.then_some((p.x, p.y, s.width, s.height))
    }

    /// The page a window is showing, and where it was found.
    pub fn read(window: u32) -> Result<(Page, &'static str), &'static str> {
        let until = Instant::now() + LIMIT;
        let target = crate::macos::list_windows().into_iter().find(|w| w.id == window).ok_or("the window has closed")?;
        if !crate::macos::opens_websites(target.pid) {
            return Err("not a browser");
        }
        // SAFETY: plain calls; an app that has quit just gives errors below.
        let app = unsafe { AXUIElement::new_application(target.pid) };
        unsafe { app.set_messaging_timeout(ANSWER) };
        let windows = elements(&app, "AXWindows");
        if windows.is_empty() {
            return Err("the browser didn't answer");
        }
        let seen: Vec<Win> = windows
            .iter()
            .map(|w| Win { title: text(w, "AXTitle"), frame: frame(w).unwrap_or_default() })
            .collect();
        let target = Win { title: target.title, frame: (target.x, target.y, target.w, target.h) };
        let i = matching(&seen, &target).ok_or("couldn't tell which window")?;
        if is_private(&seen[i].title, &text(&windows[i], "AXIdentifier")) || is_private(&target.title, "") {
            return Err("a private window");
        }
        if let Some(found) = look(&windows[i], until) {
            return Ok(found);
        }
        // Firefox and browsers made from it show nothing inside their windows until asked to.
        let _asked = Asked::ask(&app);
        loop {
            if let Some(found) = look(&windows[i], until) {
                return Ok(found);
            }
            if Instant::now() + Duration::from_millis(300) >= until {
                return Err("no web address found");
            }
            std::thread::sleep(Duration::from_millis(300));
        }
    }

    /// While this lives, a browser is asked to show Accessibility all it has. Put back after,
    /// as that's extra work for the browser. One already asked (by VoiceOver) is left alone.
    struct Asked<'a>(Option<&'a AXUIElement>);

    impl<'a> Asked<'a> {
        fn ask(app: &'a AXUIElement) -> Asked<'a> {
            let on = get(app, ENHANCED).is_some_and(|v| match v.downcast::<CFBoolean>() {
                Ok(b) => b.as_bool(),
                Err(v) => v.downcast::<CFNumber>().ok().and_then(|n| n.as_i32()).is_some_and(|n| n != 0),
            });
            if !on {
                set(app, true);
            }
            Asked((!on).then_some(app))
        }
    }

    impl Drop for Asked<'_> {
        fn drop(&mut self) {
            if let Some(app) = self.0 {
                set(app, false);
            }
        }
    }

    /// The answer isn't used: Firefox does as asked but reports an error.
    fn set(app: &AXUIElement, on: bool) {
        // SAFETY: a plain call with a boolean, which is what this attribute holds.
        unsafe { app.set_attribute_value(&CFString::from_static_str(ENHANCED), CFBoolean::new(on)) };
    }

    fn look(window: &AXUIElement, until: Instant) -> Option<(Page, &'static str)> {
        if let Some(page) = page_at(&text(window, "AXDocument")) {
            return Some((page, "window"));
        }
        let mut queue: VecDeque<_> = elements(window, "AXChildren").into();
        let (mut page, mut bar) = (None::<(f64, Page)>, None);
        for _ in 0..PARTS {
            let Some(el) = queue.pop_front().filter(|_| Instant::now() < until) else { break };
            match text(&el, "AXRole").as_str() {
                "AXWebArea" => {
                    let address = get(&el, "AXURL").and_then(|v| v.downcast::<CFURL>().ok()).map(|u| u.string().to_string());
                    // The biggest: a sidebar can be a page too.
                    let area = frame(&el).map_or(0.0, |f| f.2 * f.3);
                    if let Some(found) = address.as_deref().and_then(page_at)
                        && page.as_ref().is_none_or(|(most, _)| area > *most)
                    {
                        page = Some((area, found));
                    }
                }
                "AXTextField" | "AXComboBox" => {
                    // Not while something is being typed in it.
                    let typing = get(&el, "AXFocused").and_then(|v| v.downcast::<CFBoolean>().ok()).is_some_and(|b| b.as_bool());
                    if bar.is_none() && !typing {
                        bar = page_in_bar(&text(&el, "AXValue"));
                    }
                }
                _ => queue.extend(elements(&el, "AXChildren")),
            }
        }
        page.map(|(_, page)| (page, "page")).or(bar.map(|page| (page, "address bar")))
    }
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
