//! The taskbar button's menu, which Windows calls a jump list, and the taskbar's color.

use std::collections::HashSet;
use std::path::PathBuf;

use windows::Win32::Foundation::ERROR_SUCCESS;
use windows::Win32::Storage::EnhancedStorage::PKEY_Title;
use windows::Win32::System::Com::StructuredStorage::PROPVARIANT;
use windows::Win32::System::Com::{CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED, CoCreateInstance, CoInitializeEx};
use windows::Win32::System::Registry::{HKEY, HKEY_CURRENT_USER, KEY_NOTIFY, REG_NOTIFY_CHANGE_LAST_SET, RRF_RT_REG_DWORD, RegCloseKey, RegGetValueW, RegNotifyChangeKeyValue, RegOpenKeyExW};
use windows::Win32::UI::Shell::Common::{IObjectArray, IObjectCollection};
use windows::Win32::UI::Shell::PropertiesSystem::IPropertyStore;
use windows::Win32::UI::Shell::{DestinationList, EnumerableObjectCollection, ICustomDestinationList, IShellLinkW, SetCurrentProcessExplicitAppUserModelID, ShellLink};
use windows::core::{HSTRING, Interface, PCWSTR, w};

use crate::util::err;

/// One item: its words open GrabThat again.
pub struct Entry {
    pub title: String,
    pub words: String,
    pub icon: PathBuf,
}

/// What's light: the taskbar with its own menus, and the menus of apps. Windows has a color for each.
pub struct Light {
    pub taskbar: bool,
    pub menus: bool,
}

const COLORS: PCWSTR = w!("Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize");

pub fn light() -> Light {
    let read = |name: PCWSTR| {
        let (mut value, mut size) = (1u32, 4u32);
        // SAFETY: both outlive the call, and the size is the value's.
        let got = unsafe { RegGetValueW(HKEY_CURRENT_USER, COLORS, name, RRF_RT_REG_DWORD, None, Some((&raw mut value).cast()), Some(&mut size)) };
        got == ERROR_SUCCESS && value != 0
    };
    Light { taskbar: read(w!("SystemUsesLightTheme")), menus: read(w!("AppsUseLightTheme")) }
}

/// Comes back when the user has changed Windows' colors.
pub fn wait_for_colors() -> Result<(), String> {
    let mut key = HKEY::default();
    // SAFETY: the key is open until it's closed below.
    unsafe {
        RegOpenKeyExW(HKEY_CURRENT_USER, COLORS, None, KEY_NOTIFY, &mut key).ok().map_err(err)?;
        let changed = RegNotifyChangeKeyValue(key, false, REG_NOTIFY_CHANGE_LAST_SET, None, false).ok().map_err(err);
        let _ = RegCloseKey(key);
        changed
    }
}

/// Tells Windows which app this is, by the name the installer gives its shortcut, so the button and
/// its menu belong together. Before any window.
pub fn name_app(id: &str) {
    // SAFETY: the string outlives the call.
    if let Err(e) = unsafe { SetCurrentProcessExplicitAppUserModelID(&HSTRING::from(id)) } {
        log::warn!("the taskbar doesn't know the app: {e}");
    }
}

/// Puts the menu together. `removed` has the words of captures the user took off it, and gets any
/// taken off since. Always from the same thread.
pub fn show(id: &str, heading: &str, captures: &[Entry], kinds: &[Entry], removed: &mut HashSet<String>) -> Result<(), String> {
    let exe = HSTRING::from(std::env::current_exe().map_err(err)?.as_path());
    // SAFETY: COM is started on this thread, and everything made here is used only on it.
    unsafe {
        // Already started is fine.
        let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
        let list: ICustomDestinationList = CoCreateInstance(&DestinationList, None, CLSCTX_INPROC_SERVER).map_err(err)?;
        list.SetAppID(&HSTRING::from(id)).map_err(err)?;
        let mut room = 0;
        let gone: IObjectArray = list.BeginList(&mut room).map_err(err)?;
        for i in 0..gone.GetCount().map_err(err)? {
            let Ok(link) = gone.GetAt::<IShellLinkW>(i) else { continue };
            let mut words = [0u16; 260];
            if link.GetArguments(&mut words).is_ok() {
                let end = words.iter().position(|c| *c == 0).unwrap_or(words.len());
                removed.insert(String::from_utf16_lossy(&words[..end]));
            }
        }
        let captures: Vec<&Entry> = captures.iter().filter(|e| !removed.contains(&e.words)).take(room as usize).collect();
        if !captures.is_empty() {
            // Refused when Windows is set not to show recent items. The rest still goes in.
            if let Err(e) = list.AppendCategory(&HSTRING::from(heading), &links(&exe, captures)?) {
                log::info!("the taskbar button's menu is without captures: {e}");
            }
        }
        list.AddUserTasks(&links(&exe, kinds)?).map_err(err)?;
        list.CommitList().map_err(err)
    }
}

/// # Safety
/// COM is started on this thread.
unsafe fn links<'a>(exe: &HSTRING, entries: impl IntoIterator<Item = &'a Entry>) -> Result<IObjectArray, String> {
    unsafe {
        let all: IObjectCollection = CoCreateInstance(&EnumerableObjectCollection, None, CLSCTX_INPROC_SERVER).map_err(err)?;
        for e in entries {
            let link: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER).map_err(err)?;
            link.SetPath(exe).map_err(err)?;
            link.SetArguments(&HSTRING::from(&e.words)).map_err(err)?;
            link.SetIconLocation(&HSTRING::from(e.icon.as_path()), 0).map_err(err)?;
            let about: IPropertyStore = link.cast().map_err(err)?;
            about.SetValue(&PKEY_Title, &PROPVARIANT::from(e.title.as_str())).map_err(err)?;
            about.Commit().map_err(err)?;
            all.AddObject(&link).map_err(err)?;
        }
        all.cast().map_err(err)
    }
}
