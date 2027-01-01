//! Sharing: see `platform/mac/share.rs`. Windows has one window for it, which it puts over the app's.

use std::path::PathBuf;

use tauri::WebviewWindow;

#[cfg(not(windows))]
pub fn share(_window: &WebviewWindow, _files: &[PathBuf], _beside: [f64; 4]) -> Result<(), String> {
    Err("Sharing isn't in this version yet".into())
}

/// Opens Windows' share window for files. It decides where, so `beside` isn't used. Main thread.
#[cfg(windows)]
pub fn share(window: &WebviewWindow, files: &[PathBuf], _beside: [f64; 4]) -> Result<(), String> {
    use std::cell::RefCell;

    use windows::ApplicationModel::DataTransfer::{DataRequestedEventArgs, DataTransferManager};
    use windows::Foundation::TypedEventHandler;
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::Shell::IDataTransferManagerInterop;
    use windows::core::{HSTRING, factory};

    use crate::util::err;

    thread_local! {
        /// Who answers when Windows asks what's shared. The last one goes when there's a new one.
        static ASKED: RefCell<Option<(DataTransferManager, i64)>> = const { RefCell::new(None) };
    }

    let title = match files {
        [one] => one.file_name().unwrap_or_default().to_string_lossy().into_owned(),
        many => format!("{} captures", many.len()),
    };
    let items = opened(files)?;
    let on = HWND(window.hwnd().map_err(err)?.0 as _);
    let interop = factory::<DataTransferManager, IDataTransferManagerInterop>().map_err(err)?;
    // SAFETY: the window is there, and this is its thread.
    let manager: DataTransferManager = unsafe { interop.GetForWindow(on) }.map_err(err)?;
    let answer = TypedEventHandler::<DataTransferManager, DataRequestedEventArgs>::new(move |_, asked| {
        let give = || {
            let data = asked.ok()?.Request()?.Data()?;
            // Windows shares nothing without a title.
            data.Properties()?.SetTitle(&HSTRING::from(&title))?;
            data.SetStorageItemsReadOnly(&list(&items)?)
        };
        // Its window only says to try again, so what went wrong is noted here.
        give().inspect(|()| log::info!("gave Windows {} to share", items.len())).inspect_err(|e| log::error!("sharing failed: {e}"))
    });
    ASKED.with_borrow_mut(|last| {
        if let Some((m, token)) = last.take() {
            let _ = m.RemoveDataRequested(token);
        }
        let token = manager.DataRequested(&answer).map_err(err)?;
        *last = Some((manager, token));
        Ok::<_, String>(())
    })?;
    // SAFETY: as above.
    unsafe { interop.ShowShareUIForWindow(on) }.map_err(err)
}

/// A file that any thread can use: Windows asks for them on whichever it likes.
#[cfg(windows)]
type Shared = windows::core::AgileReference<windows::Storage::StorageFile>;

/// The files as Windows' share window takes them. On a thread of its own, as the main one mustn't
/// wait for this kind of answer.
#[cfg(windows)]
fn opened(files: &[PathBuf]) -> Result<Vec<Shared>, String> {
    use windows::Storage::StorageFile;
    let paths: Vec<_> = files.iter().map(|f| windows::core::HSTRING::from(f.as_path())).collect();
    let open = move || {
        let all = paths.iter().map(|p| Shared::new(&StorageFile::GetFileFromPathAsync(p)?.join()?));
        all.collect::<windows::core::Result<Vec<_>>>().map_err(crate::util::err)
    };
    std::thread::spawn(open).join().map_err(|_| "the files couldn't be opened")?
}

#[cfg(windows)]
fn list(files: &[Shared]) -> windows::core::Result<windows_collections::IIterable<windows::Storage::IStorageItem>> {
    use windows::core::Interface;
    let items = files.iter().map(|f| f.resolve()?.cast().map(Some)).collect::<windows::core::Result<Vec<_>>>()?;
    Ok(items.into())
}

#[cfg(all(test, windows))]
mod tests {
    #[test]
    fn files_are_opened_for_sharing() {
        let dir = std::env::temp_dir();
        let files: Vec<_> = (0..2).map(|i| dir.join(format!("share ä {i} {}.txt", std::process::id()))).collect();
        files.iter().for_each(|f| std::fs::write(f, "x").unwrap());
        let items = super::opened(&files).unwrap();
        let names: Vec<_> = items.iter().map(|i| i.resolve().unwrap().Name().unwrap().to_string()).collect();
        assert_eq!(names, files.iter().map(|f| f.file_name().unwrap().to_string_lossy().into_owned()).collect::<Vec<_>>());
        assert_eq!(super::list(&items).unwrap().into_iter().count(), 2);
        files.iter().for_each(|f| std::fs::remove_file(f).unwrap());
        assert!(super::opened(&files).is_err(), "they're gone");
    }
}
