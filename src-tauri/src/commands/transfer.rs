//! Commands for moving the whole library to another Mac (transfer.rs).

use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

use crate::transfer::{self, Places, Watch};
use crate::util::err;
use crate::{library, settings, shortcuts};

/// One move at a time.
static BUSY: AtomicBool = AtomicBool::new(false);
static STOP: AtomicBool = AtomicBool::new(false);

/// The last file exported, to show in Finder.
static LAST: Mutex<Option<PathBuf>> = Mutex::new(None);

struct Busy;

impl Busy {
    fn start() -> Result<Busy, String> {
        if BUSY.swap(true, Ordering::AcqRel) {
            return Err("GrabThat is already moving a library".into());
        }
        STOP.store(false, Ordering::Relaxed);
        Ok(Busy)
    }
}

impl Drop for Busy {
    fn drop(&mut self) {
        BUSY.store(false, Ordering::Release);
    }
}

pub fn places(app: &AppHandle) -> Result<Places, String> {
    Ok(Places { pictures: app.path().picture_dir().map_err(err)?.join(crate::rename::PICTURES), data: app.path().app_data_dir().map_err(err)? })
}

/// Tells the pages how far it is, ten times a second at most.
fn teller(app: &AppHandle) -> impl Fn(usize, usize) + Sync + '_ {
    let last = Mutex::new(None::<Instant>);
    move |done, of| {
        let mut last = last.lock().unwrap();
        if done == of || last.is_none_or(|t| t.elapsed() > Duration::from_millis(100)) {
            *last = Some(Instant::now());
            let _ = app.emit("transfer:progress", (done, of));
        }
    }
}

/// Stopping isn't an error.
fn or_stopped<T>(r: Result<T, String>) -> Result<Option<T>, String> {
    match r {
        Err(e) if transfer::was_stopped(&e) => Ok(None),
        r => r.map(Some),
    }
}

/// How many captures there are, and what their files take.
#[tauri::command]
pub async fn transfer_size(app: AppHandle) -> Result<(usize, i64), String> {
    let rows = library::get(&app)?.rows()?;
    Ok((rows.len(), rows.iter().filter_map(|r| r.get("bytes")?.as_i64()).sum()))
}

/// Asks where to, and writes the library there. `None` if the user cancels or stops it.
#[tauri::command]
pub async fn transfer_export(app: AppHandle, pages: BTreeMap<String, String>) -> Result<Option<transfer::Exported>, String> {
    let _busy = Busy::start()?;
    let name = format!("GrabThat Library, {}.{}", chrono::Local::now().format("%b %-d"), transfer::EXT);
    let picked = app.dialog().file().set_title("Export Library").set_file_name(name).add_filter("GrabThat Library", &[transfer::EXT]).blocking_save_file();
    let Some(mut to) = picked.and_then(|p| p.into_path().ok()) else { return Ok(None) };
    if to.extension().is_none_or(|e| e != transfer::EXT) {
        to.as_mut_os_string().push(format!(".{}", transfer::EXT));
    }
    let _ = app.emit("transfer:progress", (0, 1));
    let t = Instant::now();
    let said = teller(&app);
    let made = transfer::export(&*library::get(&app)?, &places(&app)?, settings::setup(&app, pages)?, &to, &Watch { stop: &STOP, said: &said });
    if let Ok(m) = &made {
        *LAST.lock().unwrap() = Some(to.clone());
        log::info!("library: exported {} captures, {} bytes, in {} ms", m.captures, m.bytes, t.elapsed().as_millis());
    }
    or_stopped(made)
}

#[derive(Serialize)]
pub struct Found {
    path: PathBuf,
    #[serde(flatten)]
    look: transfer::Look,
}

/// Asks for a library file, and says what's in it. `None` if the user cancels.
#[tauri::command]
pub async fn transfer_look(app: AppHandle) -> Result<Option<Found>, String> {
    let _busy = Busy::start()?;
    let picked = app.dialog().file().set_title("Import Library").add_filter("GrabThat Library", &[transfer::EXT]).blocking_pick_file();
    let Some(path) = picked.and_then(|p| p.into_path().ok()) else { return Ok(None) };
    let look = transfer::look(&*library::get(&app)?, &places(&app)?, &path, &Watch { stop: &STOP, said: &|_, _| {} });
    Ok(or_stopped(look)?.map(|look| Found { path, look }))
}

#[derive(Serialize)]
pub struct Brought {
    #[serde(flatten)]
    imported: transfer::Imported,
    /// What the pages kept there, if the settings were wanted.
    pages: Option<BTreeMap<String, String>>,
    /// The captures are in, but the settings aren't.
    problem: Option<String>,
}

/// Adds a library file's captures, and with `setup` takes its settings too. `None` if stopped.
#[tauri::command]
pub async fn transfer_import(app: AppHandle, path: PathBuf, setup: bool) -> Result<Option<Brought>, String> {
    let _busy = Busy::start()?;
    let t = Instant::now();
    let said = teller(&app);
    let done = transfer::import(&*library::get(&app)?, &places(&app)?, &path, &Watch { stop: &STOP, said: &said });
    let Some((imported, from)) = or_stopped(done)? else { return Ok(None) };
    log::info!("library: brought in {} captures in {} ms", imported.added, t.elapsed().as_millis());
    let _ = app.emit("library:changed", 0);
    if !setup {
        return Ok(Some(Brought { imported, pages: None, problem: None }));
    }
    let problem = settings::take_setup(&app, &from).err();
    shortcuts::apply(&app);
    Ok(Some(Brought { imported, pages: problem.is_none().then_some(from.pages), problem }))
}

#[tauri::command]
pub fn transfer_stop() {
    STOP.store(true, Ordering::Relaxed);
}

#[tauri::command]
pub fn transfer_reveal(app: AppHandle) -> Result<(), String> {
    let last = LAST.lock().unwrap().clone().ok_or("Nothing was exported")?;
    app.opener().reveal_item_in_dir(last).map_err(err)
}
