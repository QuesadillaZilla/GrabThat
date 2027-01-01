//! The page a browser window is showing, read through Accessibility. `website.rs` says what counts as one.

use std::collections::VecDeque;
use std::ptr::NonNull;
use std::time::{Duration, Instant};

use objc2_application_services::{AXError, AXIsProcessTrusted, AXIsProcessTrustedWithOptions, AXUIElement, AXValue, AXValueType};
use objc2_core_foundation::{CFArray, CFBoolean, CFDictionary, CFNumber, CFRetained, CFString, CFType, CGPoint, CGSize, CFURL};

use crate::website::{is_private, matching, page_at, page_in_bar, Page, Win};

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

/// Whether an app opens web addresses: a browser, or near enough.
fn opens_websites(pid: i32) -> bool {
    let app = objc2_app_kit::NSRunningApplication::runningApplicationWithProcessIdentifier(pid);
    let web = objc2_foundation::NSURL::URLWithString(&objc2_foundation::NSString::from_str("https://example.com"));
    let (Some(home), Some(web)) = (app.and_then(|a| a.bundleURL()).and_then(|u| u.path()), web) else { return false };
    let browsers = objc2_app_kit::NSWorkspace::sharedWorkspace().URLsForApplicationsToOpenURL(&web);
    browsers.iter().any(|b| b.path().is_some_and(|p| p == home))
}

/// The page a window is showing, and where it was found.
pub fn read(window: u32) -> Result<(Page, &'static str), &'static str> {
    let until = Instant::now() + LIMIT;
    let target = crate::platform::desktop::list_windows().into_iter().find(|w| w.id == window).ok_or("the window has closed")?;
    if !opens_websites(target.pid) {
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
