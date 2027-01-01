//! What the system says about itself: see `platform/mac/system.rs`.

use tauri::AppHandle;

use super::super::Permission;
use super::NOT_YET;

/// Windows has curl too, on its path.
pub const CURL: &str = "curl";

#[cfg(windows)]
pub use real::{fonts, name};

#[cfg(not(windows))]
pub fn name() -> String {
    std::env::consts::OS.to_string()
}

pub fn open_settings(_app: &AppHandle, _at: Permission) -> Result<(), String> {
    Err(NOT_YET.into())
}

#[cfg(not(windows))]
pub fn fonts() -> Result<Vec<String>, String> {
    Err(NOT_YET.into())
}

#[cfg(windows)]
mod real {
    use windows::Wdk::System::SystemServices::RtlGetVersion;
    use windows::Win32::Graphics::DirectWrite::{DWRITE_FACTORY_TYPE_SHARED, DWriteCreateFactory, IDWriteFactory, IDWriteFontFamily};
    use windows::Win32::System::SystemInformation::OSVERSIONINFOW;
    use windows::core::{BOOL, w};

    use crate::util::err;

    /// "Windows 11 (26100)". Windows still calls 11 version 10; its builds start at 22000.
    pub fn name() -> String {
        let mut v = OSVERSIONINFOW { dwOSVersionInfoSize: size_of::<OSVERSIONINFOW>() as u32, ..Default::default() };
        // SAFETY: `v` says how big it is, and outlives the call.
        if unsafe { RtlGetVersion(&mut v) }.is_err() {
            return "Windows".into();
        }
        format!("Windows {} ({})", if v.dwBuildNumber >= 22000 { 11 } else { v.dwMajorVersion }, v.dwBuildNumber)
    }

    /// The font families on this PC, by name, the user's own included.
    pub fn fonts() -> Result<Vec<String>, String> {
        // SAFETY: plain calls, whose answers are kept alive here while they're used.
        let mut names = unsafe {
            let factory: IDWriteFactory = DWriteCreateFactory(DWRITE_FACTORY_TYPE_SHARED).map_err(err)?;
            let mut all = None;
            factory.GetSystemFontCollection(&mut all, true).map_err(err)?;
            let all = all.ok_or("Windows gave no fonts")?;
            (0..all.GetFontFamilyCount()).filter_map(|i| family(&all.GetFontFamily(i).ok()?)).collect::<Vec<_>>()
        };
        names.sort_by_key(|n| n.to_lowercase());
        names.dedup();
        Ok(names)
    }

    /// Its English name if it has one, so a picture's fonts are called the same on every PC.
    unsafe fn family(f: &IDWriteFontFamily) -> Option<String> {
        unsafe {
            let names = f.GetFamilyNames().ok()?;
            let (mut at, mut there) = (0, BOOL(0));
            let _ = names.FindLocaleName(w!("en-us"), &mut at, &mut there);
            let at = if there.as_bool() { at } else { 0 };
            let mut text = vec![0u16; names.GetStringLength(at).ok()? as usize + 1];
            names.GetString(at, &mut text).ok()?;
            text.pop();
            Some(String::from_utf16_lossy(&text)).filter(|n| !n.is_empty())
        }
    }

    #[cfg(test)]
    mod tests {
        #[test]
        fn windows_lists_its_fonts_and_says_which_it_is() {
            let all = super::fonts().unwrap();
            println!("{}: {all:?}", super::name());
            for f in ["Arial", "Georgia", "Impact", "Segoe UI"] {
                assert!(all.iter().any(|n| n == f), "{f} isn't in {all:?}");
            }
            let build = super::name().split(['(', ')']).nth(1).and_then(|b| b.parse::<u32>().ok());
            assert!(build.is_some_and(|b| b > 10_000), "{}", super::name());
        }
    }
}
