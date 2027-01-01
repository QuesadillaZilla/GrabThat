//! Opening at login: see `platform/mac/login.rs`. Windows opens what's listed under the user's `Run`
//! key, and that list is the setting. Windows' own Startup apps page, and Task Manager, don't take an
//! app out of it: they note in a second key that it's off.

#[cfg(not(windows))]
use tauri::AppHandle;

#[cfg(windows)]
pub use real::{enabled, set};

#[cfg(not(windows))]
pub fn enabled(_app: &AppHandle) -> bool {
    false
}

#[cfg(not(windows))]
pub fn set(_app: &AppHandle, _on: bool) -> Result<(), String> {
    Err("Opening at login isn't in this version yet".into())
}

#[cfg(windows)]
mod real {
    use tauri::AppHandle;
    use windows::Win32::Foundation::{ERROR_FILE_NOT_FOUND, ERROR_SUCCESS, WIN32_ERROR};
    use windows::Win32::System::Registry::{HKEY_CURRENT_USER, REG_SZ, RRF_RT_ANY, RRF_RT_REG_BINARY, RegDeleteKeyValueW, RegGetValueW, RegSetKeyValueW};
    use windows::core::HSTRING;

    use crate::login::QUIET;

    const RUN: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";
    const SWITCHED: &str = r"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run";

    /// The app's name. The uninstaller takes out the one called this.
    fn name(app: &AppHandle) -> String {
        app.package_info().name.clone()
    }

    pub fn enabled(app: &AppHandle) -> bool {
        listed(RUN, SWITCHED, &name(app))
    }

    pub fn set(app: &AppHandle, on: bool) -> Result<(), String> {
        let name = name(app);
        if !on {
            return unlist(RUN, SWITCHED, &name).map_err(|e| format!("Couldn't turn it off: {e}"));
        }
        if cfg!(debug_assertions) {
            return Err("This works in the installed app, not the development version.".into());
        }
        let exe = std::env::current_exe().map_err(|e| e.to_string())?;
        list(RUN, SWITCHED, &name, &command(&exe.to_string_lossy())).map_err(|e| format!("Couldn't turn it on: {e}"))
    }

    /// In quotes: the path may have spaces, and can't have quotes.
    fn command(exe: &str) -> String {
        format!("\"{exe}\" {QUIET}")
    }

    fn listed(run: &str, switched: &str, name: &str) -> bool {
        let (run, switched, name) = (HSTRING::from(run), HSTRING::from(switched), HSTRING::from(name));
        // SAFETY: what's pointed at outlives the calls, and the size is the buffer's.
        unsafe {
            if RegGetValueW(HKEY_CURRENT_USER, &run, &name, RRF_RT_ANY, None, None, None) != ERROR_SUCCESS {
                return false;
            }
            let (mut note, mut size) = ([0u8; 12], 12u32);
            let got = RegGetValueW(HKEY_CURRENT_USER, &switched, &name, RRF_RT_REG_BINARY, None, Some(note.as_mut_ptr().cast()), Some(&mut size));
            // An odd first byte is off. Nothing there is on.
            got != ERROR_SUCCESS || note[0] & 1 == 0
        }
    }

    fn list(run: &str, switched: &str, name: &str, command: &str) -> Result<(), String> {
        let text: Vec<u16> = command.encode_utf16().chain([0]).collect();
        // SAFETY: the text outlives the call, and the size is its own, in bytes.
        said(unsafe { RegSetKeyValueW(HKEY_CURRENT_USER, &HSTRING::from(run), &HSTRING::from(name), REG_SZ.0, Some(text.as_ptr().cast()), size_of_val(&text[..]) as u32) })?;
        // Asked for here, so it's on, whatever was chosen there before.
        remove(switched, name)
    }

    fn unlist(run: &str, switched: &str, name: &str) -> Result<(), String> {
        remove(run, name)?;
        remove(switched, name)
    }

    fn remove(key: &str, name: &str) -> Result<(), String> {
        // SAFETY: the strings outlive the call.
        match unsafe { RegDeleteKeyValueW(HKEY_CURRENT_USER, &HSTRING::from(key), &HSTRING::from(name)) } {
            ERROR_FILE_NOT_FOUND => Ok(()),
            e => said(e),
        }
    }

    fn said(e: WIN32_ERROR) -> Result<(), String> {
        e.ok().map_err(|e| e.message())
    }

    #[cfg(test)]
    mod tests {
        use super::*;
        use windows::Win32::System::Registry::{REG_BINARY, RegDeleteTreeW};

        /// In keys of its own, so what opens at login on this computer stays as it is.
        #[test]
        fn it_goes_on_and_off_and_windows_can_switch_it_off() {
            let home = format!(r"Software\GrabThat-test-{}", std::process::id());
            let (run, switched, name) = (format!(r"{home}\Run"), format!(r"{home}\Approved"), "GrabThat");
            assert!(!listed(&run, &switched, name));
            list(&run, &switched, name, &command(r"C:\Some Where\GrabThat.exe")).unwrap();
            assert!(listed(&run, &switched, name));

            let off = [3u8, 0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8];
            unsafe { RegSetKeyValueW(HKEY_CURRENT_USER, &HSTRING::from(&switched), &HSTRING::from(name), REG_BINARY.0, Some(off.as_ptr().cast()), 12) }.ok().unwrap();
            assert!(!listed(&run, &switched, name), "switched off in Windows");
            list(&run, &switched, name, "x").unwrap();
            assert!(listed(&run, &switched, name), "and on again here");

            unlist(&run, &switched, name).unwrap();
            assert!(!listed(&run, &switched, name));
            unlist(&run, &switched, name).unwrap();
            unsafe { RegDeleteTreeW(HKEY_CURRENT_USER, &HSTRING::from(&home)) }.ok().unwrap();
        }

        #[test]
        fn a_path_with_spaces_is_one_word() {
            assert_eq!(command(r"C:\A B\GrabThat.exe"), "\"C:\\A B\\GrabThat.exe\" --at-login");
        }
    }
}
