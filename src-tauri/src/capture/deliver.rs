//! What happens to every capture once it's taken: onto the clipboard and into the library
//! folder, both before anything shows, and then on to the card or the editor.

use std::io::{Cursor, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering;
use std::sync::{Arc, Condvar, Mutex};
use std::time::{Duration, Instant};

use image::codecs::png::{CompressionType, FilterType, PngEncoder};
use image::{ImageEncoder, RgbaImage};
use tauri::{AppHandle, Emitter, Manager};

use super::*;
use crate::library::Library;
use crate::util::err;

/// Captures whose files are still being written. Quitting waits for these.
static SAVING: (Mutex<usize>, Condvar) = (Mutex::new(0), Condvar::new());

/// Counts as a save in progress until it's dropped, however the save ends.
struct Saving;

impl Saving {
    fn start() -> Saving {
        *SAVING.0.lock().unwrap() += 1;
        Saving
    }
}

impl Drop for Saving {
    fn drop(&mut self) {
        *SAVING.0.lock().unwrap() -= 1;
        SAVING.1.notify_all();
    }
}

/// Waits for captures being written to reach the disk. False if that took too long.
pub fn wait_for_saves(limit: Duration) -> bool {
    let left = SAVING.0.lock().unwrap();
    let (left, _) = SAVING.1.wait_timeout_while(left, limit, |n| *n > 0).unwrap();
    *left == 0
}

/// Copies the image to the clipboard and saves it to the library folder at the same time, then
/// shows the card or the editor: nothing shows until the capture is safe on disk (PRD QA-1).
/// The pointer goes on the copy, and into the library as something the editor can move.
/// Slow for a moment (tens of ms, more for tall captures): call off the main thread.
#[allow(clippy::too_many_arguments)]
pub fn deliver(
    app: &AppHandle,
    img: RgbaImage,
    started: Instant,
    kind: &'static str,
    display: Display,
    rect: (f64, f64, f64, f64),
    from: Source,
    pointer: Option<Placed>,
) -> Result<(), String> {
    let (w, h) = (img.width(), img.height());
    let img = Arc::new(img);
    let finished = pointer.as_ref().map_or_else(|| img.clone(), |p| Arc::new(p.drawn_on(&img)));
    let saving = Saving::start();
    let (copied, copied_ms, saved, saved_ms) = std::thread::scope(|sc| {
        let save = sc.spawn(|| {
            let saved = library_path(app, "png").and_then(|p| save_now(&p, &img).map(|_| p));
            (saved, started.elapsed().as_millis())
        });
        let copied = copy_to_clipboard(app, &finished, display.scale.into());
        let copied_ms = started.elapsed().as_millis();
        let (saved, saved_ms) = save.join().unwrap_or_else(|_| (Err("saving stopped unexpectedly".into()), copied_ms));
        (copied, copied_ms, saved, saved_ms)
    });
    drop(saving); // on disk (or failed): quitting needn't wait any longer
    let total_ms = started.elapsed().as_millis();
    match &copied {
        Ok(()) => log::info!("{kind} capture {w}x{h} on clipboard after {copied_ms} ms"),
        Err(e) => log::error!("{kind} capture {w}x{h} could not be copied: {e}"),
    }
    match &saved {
        Ok(_) => log::info!("{kind} capture {w}x{h} on disk after {saved_ms} ms"),
        Err(e) => log::error!("saving capture failed: {e}"),
    }

    let state = app.state::<CaptureState>();
    let taken = chrono::Local::now();
    // The capture's id is its library id. One that couldn't be saved isn't in the library: it
    // stays loaded, like an opened project, until it's saved somewhere.
    let lib = app.try_state::<Library>();
    let lib_id = match (&saved, &lib) {
        (Ok(p), Some(lib)) => lib
            .add(p, &from, taken, w, h, display.scale)
            .inspect_err(|e| log::error!("library: could not add capture: {e}"))
            .ok(),
        _ => None,
    };
    if let (Some(id), Some(lib), Some(p)) = (lib_id, &lib, &pointer)
        && let Err(e) = p.keep(app, lib, id, &finished)
    {
        log::error!("the pointer could not be added to the capture: {e}");
    }
    let id = lib_id.map(|i| i as u64).unwrap_or_else(|| state.next_id());
    let last = Last {
        id,
        // Outside the library there are no edits to keep the pointer in: it's part of the picture.
        image: if lib_id.is_some() { img.clone() } else { finished },
        path: saved.as_ref().ok().cloned(),
        rect,
        app_name: from.app.clone(),
        scale: display.scale,
        taken,
        pointer: pointer.filter(|_| lib_id.is_some()),
    };
    state.remember(last.clone());
    super::idle::rest_later(app);

    let problem = problem_with(&copied, &saved);
    let done = CaptureDone { width: w, height: h, app: from.app, total_ms, kind, text: None, lines: 0, marks: vec![], id, scale: display.scale, problem };
    use crate::settings::AfterCapture;
    // Captured while working in GrabThat's own window: the new capture opens in its editor,
    // whatever happens after a capture otherwise. From any other app, the setting decides.
    let window_open = app
        .get_webview_window(crate::editor::EDITOR_LABEL)
        .is_some_and(|w| w.is_visible().unwrap_or(false) && !w.is_minimized().unwrap_or(false));
    let was_hidden = HIDDEN_FOR_CAPTURE.swap(false, Ordering::Relaxed);
    let in_grabthat = was_hidden || (window_open && GRABTHAT_WAS_FRONT.load(Ordering::Relaxed));
    let after = if in_grabthat && done.problem.is_none() {
        AfterCapture::Editor
    } else {
        app.state::<crate::settings::SettingsState>().get().after_capture
    };
    match after {
        AfterCapture::Editor => {
            if done.problem.is_some() {
                show_card(app, &display, &done, Some(last));
            }
            let (app, kept) = (app.clone(), saved.is_ok());
            std::thread::spawn(move || {
                if let Err(e) = crate::editor::open(&app) {
                    let what = if kept { "The capture is in your Library, but the" } else { "The" };
                    report_error(&app, format!("{what} editor didn't open: {e}"));
                }
            });
        }
        AfterCapture::Copy if done.problem.is_none() => {}
        _ => show_card(app, &display, &done, Some(last)),
    }
    let _ = app.emit("capture:done", done.clone());

    if let (Some(id), Some(lib)) = (lib_id, &lib) {
        lib.saved(id, img.clone());
        crate::website::remember(app, id, from.window);
    }
    if let Ok(path) = saved {
        std::thread::spawn(move || {
            if let Err(e) = shrink(&path, &img) {
                log::warn!("capture kept at its first, larger file size: {e}");
            }
        });
    }
    Ok(())
}

/// Keeps what Grab Text read in the library, as a text file: only the words, not the picture
/// they were in.
pub fn keep_text(app: &AppHandle, from: &Source, text: &str) -> Result<(), String> {
    let lib = crate::library::get(app)?;
    let saving = Saving::start();
    let path = library_path(app, "txt")?;
    let write = || -> Result<(), String> {
        let mut f = std::fs::File::create(&path).map_err(err)?;
        f.write_all(text.as_bytes()).map_err(err)?;
        f.sync_all().map_err(err)
    };
    let id = write().and_then(|()| lib.add_text(&path, from, chrono::Local::now(), text)).inspect_err(|_| {
        let _ = std::fs::remove_file(&path);
    })?;
    drop(saving);
    let _ = app.emit("library:changed", id);
    crate::website::remember(app, id, from.window);
    Ok(())
}

/// What to tell the user if the capture couldn't be copied, saved, or both.
fn problem_with(copied: &Result<(), String>, saved: &Result<PathBuf, String>) -> Option<String> {
    match (copied, saved) {
        (Ok(()), Ok(_)) => None,
        (Err(e), Ok(_)) => Some(format!("It's in your Library, but couldn't be copied: {e}")),
        (Ok(()), Err(e)) => Some(format!("Not in your Library: {e}. Use Save to keep it.")),
        (Err(c), Err(s)) => Some(format!("It couldn't be copied ({c}) or saved to the library ({s}). Use Save to keep it.")),
    }
}

// ---- Safely onto the disk --------------------------------------------------------------------

/// A capture being written, beside the name it will have. If the app or the Mac stops before
/// it's moved there, `recover` finishes the job at the next launch.
const PART: &str = "png.part";
/// The smaller file being written by `shrink`. Its capture is already safe, so one left behind
/// is only rubbish.
const SMALLER: &str = "png.smaller";

/// Writes a capture to `path` (its empty, claimed name) and waits until it's really on the
/// disk, so it outlasts a crash or a power cut. Quick to make rather than small: see `shrink`.
fn save_now(path: &Path, img: &RgbaImage) -> Result<(), String> {
    let part = path.with_extension(PART);
    let write = || -> Result<(), String> {
        let png = encode_png_fast(img)?;
        let mut f = std::fs::File::create(&part).map_err(err)?;
        f.write_all(&png).map_err(err)?;
        f.sync_all().map_err(err)?;
        std::fs::rename(&part, path).map_err(err)
    };
    write().inspect_err(|_| {
        let _ = std::fs::remove_file(&part);
        let _ = std::fs::remove_file(path); // the empty placeholder
    })
}

/// Swaps a saved capture's file for the same picture packed smaller (about half the size),
/// which takes too long to do while the user waits. Leaves the file alone if anything has
/// changed or moved it since.
fn shrink(path: &Path, img: &RgbaImage) -> Result<(), String> {
    let was = std::fs::metadata(path).map_err(err)?;
    let png = encode_png(img)?;
    if png.len() as u64 >= was.len() {
        return Ok(());
    }
    let smaller = path.with_extension(SMALLER);
    let swap = || -> Result<(), String> {
        let mut f = std::fs::File::create(&smaller).map_err(err)?;
        f.write_all(&png).map_err(err)?;
        keep_times(&f, &was);
        f.sync_all().map_err(err)?;
        let same = std::fs::metadata(path).is_ok_and(|now| now.len() == was.len() && now.modified().ok() == was.modified().ok());
        if !same {
            return Err("it was changed or moved meanwhile".into());
        }
        std::fs::rename(&smaller, path).map_err(err)
    };
    swap().inspect_err(|_| {
        let _ = std::fs::remove_file(&smaller);
    })
}

/// Gives a file another's dates. The library finds renamed captures by their creation time.
fn keep_times(f: &std::fs::File, was: &std::fs::Metadata) {
    let mut times = std::fs::FileTimes::new();
    if let Ok(t) = was.modified() {
        times = times.set_modified(t);
    }
    if let Ok(t) = was.created() {
        times = crate::platform::files::made(times, t);
    }
    let _ = f.set_times(times);
}

/// Finishes captures that were cut off while being saved: a complete picture gets its proper
/// name, and anything unusable is cleared away. Returns how many were recovered. Files touched
/// in the last few seconds are left, in case another copy of the app is writing them (if the
/// app was opened again right after a crash, this waits for them to settle first).
pub fn recover(dir: &Path) -> usize {
    let is = |p: &Path, kind: &str| p.to_string_lossy().ends_with(&format!(".{kind}"));
    let Ok(entries) = std::fs::read_dir(dir) else { return 0 };
    let left: Vec<PathBuf> = entries
        .filter_map(|e| e.ok().map(|e| e.path()))
        .filter(|p| (is(p, PART) || is(p, SMALLER)) && crate::library::is_ours(p))
        .collect();
    if left.iter().any(|p| !settled(p)) {
        std::thread::sleep(Duration::from_secs(SETTLED_SECS));
    }
    let mut found = 0;
    for part in left.into_iter().filter(|p| settled(p)) {
        let smaller = is(&part, SMALLER);
        let path = part.with_extension(""); // "x.png.part" is "x.png"
        let taken = std::fs::metadata(&path).is_ok_and(|m| m.len() > 0);
        let whole = || std::fs::read(&part).is_ok_and(|b| image::load_from_memory_with_format(&b, image::ImageFormat::Png).is_ok());
        if !smaller && !taken && whole() {
            match std::fs::rename(&part, &path) {
                Ok(()) => found += 1,
                Err(e) => log::error!("could not recover {}: {e}", path.display()), // stays for next time
            }
        } else if let Err(e) = std::fs::remove_file(&part) {
            log::warn!("{} was not cleared away: {e}", part.display());
        }
    }
    found
}

/// Nothing has written to this file for a few seconds.
fn settled(path: &Path) -> bool {
    std::fs::metadata(path).and_then(|m| m.modified()).is_ok_and(|t| t.elapsed().is_ok_and(|age| age.as_secs() >= SETTLED_SECS))
}
const SETTLED_SECS: u64 = 3;

// ---- Encoding and paths ----------------------------------------------------------------------

/// PNG-encodes with fast settings: used for previews, where speed beats file size.
pub fn encode_png_fast(img: &RgbaImage) -> Result<Vec<u8>, String> {
    let mut out = Vec::new();
    PngEncoder::new_with_quality(Cursor::new(&mut out), CompressionType::Fast, FilterType::Sub)
        .write_image(img.as_raw(), img.width(), img.height(), image::ExtendedColorType::Rgba8)
        .map_err(err)?;
    Ok(out)
}

pub fn encode_png(img: &RgbaImage) -> Result<Vec<u8>, String> {
    let mut out = Vec::new();
    PngEncoder::new_with_quality(Cursor::new(&mut out), CompressionType::Default, FilterType::Adaptive)
        .write_image(img.as_raw(), img.width(), img.height(), image::ExtendedColorType::Rgba8)
        .map_err(err)?;
    Ok(out)
}

/// Puts an image on the clipboard, halved to 1x first if the export settings ask for it.
pub fn copy_to_clipboard(app: &AppHandle, img: &RgbaImage, size: crate::settings::Sizing) -> Result<(), String> {
    let e = crate::settings::export(app);
    let small = crate::settings::output_image(img, size, &e);
    let out = small.as_ref().unwrap_or(img);
    crate::clipboard::write_image(app, out)
}

/// Every capture is kept in the library folder, ~/Pictures/GrabThat (PRD LB-1). The name is
/// reserved by creating the file at once, so two captures in the same second can't collide
/// while the first is still being encoded.
pub fn library_path(app: &AppHandle, ext: &str) -> Result<PathBuf, String> {
    let dir = app.path().picture_dir().map_err(err)?.join(crate::rename::PICTURES);
    std::fs::create_dir_all(&dir).map_err(err)?;
    let stamp = chrono::Local::now().format("%Y-%m-%d at %H.%M.%S");
    for n in 1..1000 {
        let name = if n == 1 { format!("GrabThat {stamp}.{ext}") } else { format!("GrabThat {stamp} ({n}).{ext}") };
        let path = dir.join(name);
        match std::fs::OpenOptions::new().write(true).create_new(true).open(&path) {
            Ok(_) => return Ok(path),
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(err(e)),
        }
    }
    Err("could not find a free file name".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn quitting_waits_for_a_save_in_progress() {
        let saving = Saving::start();
        assert!(!wait_for_saves(Duration::from_millis(20)), "still saving");
        let t = std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(50));
            drop(saving);
        });
        assert!(wait_for_saves(Duration::from_secs(5)));
        t.join().unwrap();
    }

    /// An empty folder of its own for a test.
    fn folder(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("grabthat-test-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }
    fn picture(seed: u32) -> RgbaImage {
        RgbaImage::from_fn(400, 300, |x, y| image::Rgba([(x * seed) as u8, (y / 9) as u8, ((x ^ y) * seed) as u8, 255]))
    }
    /// Makes a file look like it was left behind a while ago.
    fn age(path: &Path) {
        let then = std::time::SystemTime::now() - Duration::from_secs(60);
        std::fs::File::options().write(true).open(path).unwrap().set_modified(then).unwrap();
    }
    fn names(dir: &Path) -> Vec<String> {
        let mut v: Vec<_> = std::fs::read_dir(dir).unwrap().map(|e| e.unwrap().file_name().into_string().unwrap()).collect();
        v.sort();
        v
    }
    const NAME: &str = "GrabThat 2026-12-20 at 23.01.49.png";

    #[test]
    fn a_capture_is_whole_on_disk_then_gets_smaller() {
        let dir = folder("save");
        let (path, img) = (dir.join(NAME), picture(3));
        std::fs::write(&path, []).unwrap();
        save_now(&path, &img).unwrap();
        assert_eq!(names(&dir), [NAME]);
        assert_eq!(image::open(&path).unwrap().to_rgba8(), img);
        let old = std::time::UNIX_EPOCH + std::time::Duration::from_secs(1_000_000_000);
        let dates = crate::platform::files::made(std::fs::FileTimes::new().set_modified(old), old);
        std::fs::File::options().write(true).open(&path).unwrap().set_times(dates).unwrap();
        let first = std::fs::metadata(&path).unwrap();
        shrink(&path, &img).unwrap();
        let then = std::fs::metadata(&path).unwrap();
        assert!(then.len() < first.len(), "{} < {}", then.len(), first.len());
        assert_eq!(then.modified().unwrap(), old);
        assert_eq!(crate::platform::files::when_made(&then).unwrap(), old);
        assert_eq!(names(&dir), [NAME]);
        assert_eq!(image::open(&path).unwrap().to_rgba8(), img);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn shrinking_never_brings_back_a_moved_capture() {
        let dir = folder("moved");
        let (path, img) = (dir.join(NAME), picture(3));
        save_now(&path, &img).unwrap();
        std::fs::remove_file(&path).unwrap();
        assert!(shrink(&path, &img).is_err());
        assert!(names(&dir).is_empty());
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_save_that_fails_leaves_nothing_behind() {
        let dir = folder("fails");
        let path = dir.join(NAME);
        std::fs::write(&path, []).unwrap();
        std::fs::create_dir(path.with_extension(PART)).unwrap(); // so the part can't be written
        assert!(save_now(&path, &picture(3)).is_err());
        assert!(!path.exists(), "no empty capture");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn interrupted_captures_are_recovered() {
        let dir = folder("recover");
        let png = encode_png_fast(&picture(5)).unwrap();
        let put = |name: &str, bytes: &[u8]| {
            std::fs::write(dir.join(name), bytes).unwrap();
            age(&dir.join(name));
        };
        // Written, but never given its name.
        put("GrabThat 2026-12-20 at 10.00.00.png", &[]);
        put("GrabThat 2026-12-20 at 10.00.00.png.part", &png);
        // Cut off part-way: no picture to keep.
        put("GrabThat 2026-12-20 at 11.00.00.png.part", &png[..png.len() / 2]);
        // Safe already, and cut off while getting smaller.
        put("GrabThat 2026-12-20 at 12.00.00.png", &png);
        put("GrabThat 2026-12-20 at 12.00.00.png.smaller", &png[..90]);
        // Someone else's file, and one still being written by another copy of the app.
        put("notes.png.part", &png);
        let busy = dir.join("GrabThat 2026-12-20 at 13.00.00.png.part");
        std::fs::write(&busy, &png).unwrap();
        let soon = std::time::SystemTime::now() + Duration::from_secs(SETTLED_SECS);
        std::fs::File::options().write(true).open(&busy).unwrap().set_modified(soon).unwrap();
        assert_eq!(recover(&dir), 1);
        assert_eq!(
            names(&dir),
            ["GrabThat 2026-12-20 at 10.00.00.png", "GrabThat 2026-12-20 at 12.00.00.png", "GrabThat 2026-12-20 at 13.00.00.png.part", "notes.png.part"]
        );
        assert_eq!(std::fs::read(dir.join("GrabThat 2026-12-20 at 10.00.00.png")).unwrap(), png);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn problems_say_where_the_capture_is() {
        let (ok, bad) = (Ok(PathBuf::from("x.png")), Err("disk full".to_string()));
        assert_eq!(problem_with(&Ok(()), &ok), None);
        assert!(problem_with(&Err("busy".into()), &ok).unwrap().starts_with("It's in your Library"));
        assert!(problem_with(&Ok(()), &bad).unwrap().contains("Use Save to keep it"));
        assert!(problem_with(&Err("busy".into()), &bad).unwrap().contains("copied (busy) or saved"));
    }

    /// Run by the test below in a process of its own: saves captures until it's killed, noting
    /// each one that `save_now` called safe.
    #[test]
    #[ignore = "the other half of killed_part_way_loses_nothing"]
    fn save_until_killed() {
        let Ok(dir) = std::env::var("GRABTHAT_KILL_DIR") else { return };
        let dir = PathBuf::from(dir);
        for n in 0..100_000u32 {
            let (path, img) = (dir.join(format!("GrabThat 2026-12-20 at 23.01.49 ({n}).png")), picture(n % 50 + 2));
            std::fs::write(&path, []).unwrap();
            save_now(&path, &img).unwrap();
            std::fs::write(dir.join(format!("{n}.safe")), []).unwrap();
            shrink(&path, &img).unwrap();
        }
    }

    #[test]
    fn killed_part_way_loses_nothing() {
        for round in 0..6u64 {
            let dir = folder(&format!("kill{round}"));
            let mut child = std::process::Command::new(std::env::current_exe().unwrap())
                .args(["--ignored", "--exact", "capture::deliver::tests::save_until_killed"])
                .env("GRABTHAT_KILL_DIR", &dir)
                .stdout(std::process::Stdio::null())
                .spawn()
                .unwrap();
            // A busy computer can take a while to start it.
            let started = std::time::Instant::now();
            while !dir.join("0.safe").exists() && started.elapsed() < Duration::from_secs(20) {
                std::thread::sleep(Duration::from_millis(5));
            }
            std::thread::sleep(Duration::from_millis(50 + round * 37));
            child.kill().unwrap(); // SIGKILL: no chance to tidy up
            child.wait().unwrap();
            for n in names(&dir) {
                age(&dir.join(n));
            }
            recover(&dir);
            let all = names(&dir);
            let safe: Vec<_> = all.iter().filter_map(|n| n.strip_suffix(".safe")).collect();
            assert!(!safe.is_empty(), "it saved something before it was killed");
            for n in &safe {
                let seed = n.parse::<u32>().unwrap() % 50 + 2;
                let path = dir.join(format!("GrabThat 2026-12-20 at 23.01.49 ({n}).png"));
                assert_eq!(image::open(&path).unwrap().to_rgba8(), picture(seed), "{}", path.display());
            }
            assert!(!all.iter().any(|n| n.ends_with(PART) || n.ends_with(SMALLER)), "{all:?}");
            std::fs::remove_dir_all(&dir).unwrap();
        }
    }
}
