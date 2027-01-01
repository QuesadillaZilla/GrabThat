//! The page a browser window is showing, read through UI Automation, which is what screen readers use on
//! Windows: see `platform/mac/website.rs`. It needs no permission. `website.rs` says what counts as one.

#[cfg(windows)]
pub use real::read;

#[cfg(not(windows))]
pub fn read(_window: u32) -> Result<(crate::website::Page, &'static str), &'static str> {
    Err("not on this system")
}

pub fn allowed() -> bool {
    cfg!(windows)
}

pub fn ask() -> bool {
    allowed()
}

/// What browsers call a private window, in its title or on a button beside the address. Only Edge's is in
/// the middle of a title.
#[cfg_attr(not(windows), allow(dead_code))]
fn marked_private(title: &str, buttons: &[String]) -> bool {
    let called = |b: &String| {
        let b = b.trim().to_lowercase();
        ["incognito", "inprivate", "private"].iter().any(|p| b == *p || ["(", "with tor"].iter().any(|then| b.strip_prefix(p).is_some_and(|rest| rest.trim_start().starts_with(then))))
    };
    crate::website::is_private(title, "") || title.to_lowercase().contains("[inprivate]") || buttons.iter().any(called)
}

#[cfg(windows)]
mod real {
    use std::collections::VecDeque;
    use std::time::{Duration, Instant};

    use windows::Win32::Foundation::{ERROR_SUCCESS, HWND};
    use windows::Win32::System::Com::{CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED, CoCreateInstance, CoInitializeEx, CoUninitialize};
    use windows::Win32::System::Registry::{HKEY, HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, KEY_READ, RRF_RT_REG_SZ, RegCloseKey, RegEnumKeyExW, RegGetValueW, RegOpenKeyExW};
    use windows::Win32::UI::Accessibility::{
        CUIAutomation8, IUIAutomation2, IUIAutomationCacheRequest, IUIAutomationElement, IUIAutomationValuePattern, TreeScope_Children, UIA_BoundingRectanglePropertyId,
        UIA_ButtonControlTypeId, UIA_ComboBoxControlTypeId, UIA_ControlTypePropertyId, UIA_DocumentControlTypeId, UIA_EditControlTypeId, UIA_HasKeyboardFocusPropertyId, UIA_NamePropertyId,
        UIA_ValuePatternId, UIA_ValueValuePropertyId,
    };
    use windows::Win32::UI::WindowsAndMessaging::GetWindowThreadProcessId;
    use windows::core::{HSTRING, PWSTR, w};

    use super::super::seen;
    use super::marked_private;
    use crate::website::{Page, page_at, page_in_bar};

    /// The longest a browser is waited for, in all and for one answer.
    const LIMIT: Duration = Duration::from_secs(3);
    const ANSWER: u32 = 700;
    /// The most parts of a window looked at. The page's own parts are never gone into.
    const PARTS: usize = 800;

    /// The page a window is showing, and where it was found.
    pub fn read(window: u32) -> Result<(Page, &'static str), &'static str> {
        let on = seen::handle(window);
        let mut pid = 0;
        // SAFETY: a window that has gone gives no process.
        unsafe { GetWindowThreadProcessId(on, Some(&mut pid)) };
        let file = seen::file_of(pid).ok_or("the window has closed")?;
        if !browsers().iter().any(|b| b.eq_ignore_ascii_case(&file)) {
            return Err("not a browser");
        }
        if marked_private(&seen::title(on), &[]) {
            return Err("a private window");
        }
        // SAFETY: undone at the end, on the same thread, once all that was asked for is let go of.
        unsafe {
            let ready = CoInitializeEx(None, COINIT_MULTITHREADED).is_ok();
            let found = ask(on);
            if ready {
                CoUninitialize();
            }
            found
        }
    }

    unsafe fn ask(on: HWND) -> Result<(Page, &'static str), &'static str> {
        const NO_ANSWER: &str = "the browser didn't answer";
        let until = Instant::now() + LIMIT;
        unsafe {
            let uia: IUIAutomation2 = CoCreateInstance(&CUIAutomation8, None, CLSCTX_INPROC_SERVER).map_err(|_| "UI Automation isn't there")?;
            let _ = (uia.SetConnectionTimeout(ANSWER), uia.SetTransactionTimeout(ANSWER));
            // All that's needed comes with each part, as every question is a trip to the browser.
            let with = uia.CreateCacheRequest().map_err(|_| NO_ANSWER)?;
            for p in [UIA_ControlTypePropertyId, UIA_NamePropertyId, UIA_HasKeyboardFocusPropertyId, UIA_BoundingRectanglePropertyId, UIA_ValueValuePropertyId] {
                with.AddProperty(p).map_err(|_| NO_ANSWER)?;
            }
            with.AddPattern(UIA_ValuePatternId).map_err(|_| NO_ANSWER)?;
            let window = uia.ElementFromHandleBuildCache(on, &with).map_err(|_| NO_ANSWER)?;
            loop {
                if let Some(found) = look(&uia, &window, &with, until)? {
                    return Ok(found);
                }
                // Browsers build this only once it's asked for.
                if Instant::now() + Duration::from_millis(300) >= until {
                    return Err("no web address found");
                }
                std::thread::sleep(Duration::from_millis(300));
            }
        }
    }

    unsafe fn look(uia: &IUIAutomation2, window: &IUIAutomationElement, with: &IUIAutomationCacheRequest, until: Instant) -> Result<Option<(Page, &'static str)>, &'static str> {
        unsafe {
            let any = uia.ControlViewCondition().map_err(|_| "the browser didn't answer")?;
            let inside = |el: &IUIAutomationElement| {
                let list = el.FindAllBuildCache(TreeScope_Children, &any, with).ok();
                list.map(|l| (0..l.Length().unwrap_or(0)).filter_map(|i| l.GetElement(i).ok()).collect::<Vec<_>>()).unwrap_or_default()
            };
            let value = |el: &IUIAutomationElement| {
                let v = el.GetCachedPatternAs::<IUIAutomationValuePattern>(UIA_ValuePatternId).and_then(|p| p.CachedValue());
                v.map(|v| v.to_string()).unwrap_or_default()
            };
            let mut queue: VecDeque<_> = inside(window).into();
            let (mut page, mut bar, mut buttons) = (None::<(i64, Page)>, None, Vec::new());
            let mut seen = 0;
            while let Some(el) = queue.pop_front() {
                seen += 1;
                // Cut short, it can't be told from a private window.
                if seen > PARTS || Instant::now() >= until {
                    return Err("the window has too much in it");
                }
                let Ok(kind) = el.CachedControlType() else { continue };
                if kind == UIA_DocumentControlTypeId {
                    // The biggest: a sidebar can be a page too.
                    let r = el.CachedBoundingRectangle().unwrap_or_default();
                    let area = (r.right - r.left) as i64 * (r.bottom - r.top) as i64;
                    if let Some(found) = page_at(&value(&el))
                        && page.as_ref().is_none_or(|(most, _)| area > *most)
                    {
                        page = Some((area, found));
                    }
                    continue;
                }
                if kind == UIA_ButtonControlTypeId {
                    buttons.push(el.CachedName().unwrap_or_default().to_string());
                }
                if kind == UIA_EditControlTypeId || kind == UIA_ComboBoxControlTypeId {
                    // Not while something is being typed in it.
                    let typing = el.CachedHasKeyboardFocus().is_ok_and(|f| f.as_bool());
                    if bar.is_none() && !typing {
                        bar = page_in_bar(&value(&el));
                    }
                }
                if kind != UIA_EditControlTypeId {
                    queue.extend(inside(&el));
                }
            }
            if marked_private("", &buttons) {
                return Err("a private window");
            }
            Ok(page.map(|(_, page)| (page, "page")).or(bar.map(|page| (page, "address bar"))))
        }
    }

    /// The files of the browsers on this PC. Each lists itself for Windows' default apps.
    pub(super) fn browsers() -> Vec<String> {
        const LISTED: &str = r"SOFTWARE\Clients\StartMenuInternet";
        let mut out = Vec::new();
        for root in [HKEY_LOCAL_MACHINE, HKEY_CURRENT_USER] {
            // SAFETY: the key is open until it's closed below, and the sizes are the buffers' own.
            unsafe {
                let mut key = HKEY::default();
                if RegOpenKeyExW(root, &HSTRING::from(LISTED), None, KEY_READ, &mut key) != ERROR_SUCCESS {
                    continue;
                }
                for i in 0.. {
                    let (mut name, mut n) = ([0u16; 256], 256u32);
                    if RegEnumKeyExW(key, i, Some(PWSTR(name.as_mut_ptr())), &mut n, None, None, None, None) != ERROR_SUCCESS {
                        break;
                    }
                    let opens = format!(r"{}\shell\open\command", String::from_utf16_lossy(&name[..n as usize]));
                    let (mut line, mut size) = ([0u16; 1024], 2048u32);
                    if RegGetValueW(key, &HSTRING::from(opens), w!(""), RRF_RT_REG_SZ, None, Some(line.as_mut_ptr().cast()), Some(&mut size)) == ERROR_SUCCESS {
                        let line = String::from_utf16_lossy(&line[..(size as usize / 2).saturating_sub(1)]);
                        // In quotes if anything follows it.
                        let file = line.trim().strip_prefix('"').and_then(|l| l.split('"').next()).unwrap_or(line.trim());
                        out.push(file.to_string());
                    }
                }
                let _ = RegCloseKey(key);
            }
        }
        out
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        /// What a window says it's made of, for a browser whose address wasn't found.
        fn describe(window: u32) {
            use windows::Win32::UI::Accessibility::{IUIAutomationLegacyIAccessiblePattern, UIA_LegacyIAccessiblePatternId};
            // SAFETY: everything asked for is let go of before the thread ends.
            unsafe {
                let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
                let uia: IUIAutomation2 = CoCreateInstance(&CUIAutomation8, None, CLSCTX_INPROC_SERVER).unwrap();
                let any = uia.ControlViewCondition().unwrap();
                let mut left = vec![(0, uia.ElementFromHandle(seen::handle(window)).unwrap())];
                for _ in 0..300 {
                    let Some((deep, el)) = left.pop() else { break };
                    let value = el.GetCurrentPatternAs::<IUIAutomationValuePattern>(UIA_ValuePatternId).and_then(|p| p.CurrentValue());
                    let old = el.GetCurrentPatternAs::<IUIAutomationLegacyIAccessiblePattern>(UIA_LegacyIAccessiblePatternId).and_then(|p| p.CurrentValue());
                    println!(
                        "{}{} {:?} id {:?} focus {} value {:?} old {:?}",
                        "  ".repeat(deep),
                        el.CurrentControlType().unwrap_or_default().0,
                        el.CurrentName().unwrap_or_default().to_string(),
                        el.CurrentAutomationId().unwrap_or_default().to_string(),
                        el.CurrentHasKeyboardFocus().is_ok_and(|f| f.as_bool()),
                        value.map(|v| v.to_string()).map_err(|e| e.code()),
                        old.map(|v| v.to_string()).map_err(|e| e.code()),
                    );
                    if let Ok(list) = el.FindAll(TreeScope_Children, &any) {
                        left.extend((0..list.Length().unwrap_or(0)).rev().filter_map(|i| Some((deep + 1, list.GetElement(i).ok()?))));
                    }
                }
            }
        }

        /// Opens every browser on this PC, in an ordinary and a private window, and reads the address. For
        /// GitHub's Windows: `cargo test --lib real_browsers -- --ignored --nocapture`
        #[test]
        #[ignore]
        fn real_browsers_say_where_they_are() {
            const PAGE: &str = "https://example.com/?grabthat=1";
            let mut worked = 0;
            let mut wrong = Vec::new();
            let mut all = browsers();
            all.sort();
            all.dedup();
            for file in all {
                let short = file.rsplit('\\').next().unwrap().to_lowercase();
                if !["msedge.exe", "chrome.exe", "firefox.exe", "brave.exe"].contains(&short.as_str()) {
                    continue;
                }
                for private in [false, true] {
                    let profile = std::env::temp_dir().join(format!("grabthat {short} {private} {}", std::process::id()));
                    std::fs::create_dir_all(&profile).unwrap();
                    let mut open = std::process::Command::new(&file);
                    match short.as_str() {
                        "firefox.exe" => {
                            // A new Firefox hides all of its window behind a welcome until that's agreed to.
                            let past_welcome = "user_pref(\"browser.preonboarding.enabled\", false);\nuser_pref(\"termsofuse.bypassNotification\", true);\nuser_pref(\"datareporting.policy.dataSubmissionPolicyBypassNotification\", true);\nuser_pref(\"browser.aboutwelcome.enabled\", false);\n";
                            std::fs::write(profile.join("user.js"), past_welcome).unwrap();
                            // Otherwise the one started here ends at once, and the browser can't be closed by it.
                            open.args(["-wait-for-browser", "-no-remote", "-profile"]).arg(&profile);
                            open.args(if private { &["-private-window", PAGE][..] } else { &["-new-window", PAGE] });
                        }
                        _ => {
                            open.arg(format!("--user-data-dir={}", profile.display())).args(["--no-first-run", "--no-default-browser-check"]);
                            if private {
                                open.arg(if short == "msedge.exe" { "--inprivate" } else { "--incognito" });
                            }
                            open.arg(PAGE);
                        }
                    }
                    let mut app = open.spawn().unwrap();
                    let started = Instant::now();
                    let (mut last, mut window) = (Err("no window"), None);
                    while started.elapsed() < Duration::from_secs(40) {
                        std::thread::sleep(Duration::from_secs(1));
                        let windows = seen::list_windows();
                        let Some(w) = windows.iter().find(|w| seen::file_of(w.pid as u32).is_some_and(|f| f.eq_ignore_ascii_case(&file))) else { continue };
                        let asked = Instant::now();
                        (last, window) = (read(w.id), Some(w.id));
                        println!("{short}, private {private}: {last:?} in {} ms, {:?}", asked.elapsed().as_millis(), w.title);
                        if last.is_ok() || last == Err("a private window") {
                            break;
                        }
                    }
                    let right = if private { last == Err("a private window") } else { last.as_ref().is_ok_and(|(p, _)| p.site == "example.com" && p.url == PAGE) };
                    if right {
                        worked += 1
                    } else {
                        wrong.push(format!("{short}, private {private}: {last:?}"));
                        let _ = std::thread::spawn(move || window.map(describe)).join();
                    }
                    let _ = std::process::Command::new("taskkill").args(["/T", "/F", "/PID", &app.id().to_string()]).output();
                    let _ = app.wait();
                    std::thread::sleep(Duration::from_secs(1));
                    let _ = std::fs::remove_dir_all(profile);
                }
            }
            assert!(wrong.is_empty() && worked > 0, "{worked} worked, and not: {wrong:#?}");
        }
    }
}

#[cfg(test)]
mod tests {
    use super::marked_private;

    #[test]
    fn private_windows_are_left_out() {
        let none: &[String] = &[];
        assert!(marked_private("Example - [InPrivate] - Microsoft Edge", none));
        assert!(marked_private("Example \u{2014} Mozilla Firefox Private Browsing", none));
        for b in ["Incognito", "Incognito (2)", "InPrivate", "Private with Tor"] {
            assert!(marked_private("Example - Google Chrome", &["Back".into(), b.into()]), "{b}");
        }
        assert!(!marked_private("What is private browsing? - Google Chrome", &["Back".into(), "Private browsing tips".into(), "You".into()]));
    }
}
