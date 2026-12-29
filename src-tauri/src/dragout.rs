//! Dragging finished images into another app, from the corner card, the editor (PRD ED-12) or
//! the library.
//!
//! The file is written when the mouse goes down, and the drag begins once it has moved. Each
//! drag has a folder of its own: apps may still be reading an earlier one's file (a Slack
//! upload, say), so old ones are only cleared at the next start, after a day.

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};
use std::time::Duration;

use image::{RgbaImage, imageops};
use tauri::{AppHandle, Emitter, WebviewWindow};

use crate::capture;
use crate::settings::{self, Sizing};
use crate::util::err;

const PREVIEW: &str = ".preview.png";
/// Folder names for untouched captures, which the library already has.
const CAPTURE: &str = "capture-";
const EDITED: &str = "edited-";

fn root() -> PathBuf {
    std::env::temp_dir().join("GrabThat-drag")
}

fn new_folder(kind: &str) -> Result<PathBuf, String> {
    static SEQ: AtomicU32 = AtomicU32::new(0);
    let name = format!("{kind}{}-{}-{}", chrono::Local::now().timestamp_millis(), std::process::id(), SEQ.fetch_add(1, Ordering::Relaxed));
    let dir = root().join(name);
    std::fs::create_dir_all(&dir).map_err(err)?;
    Ok(dir)
}

/// How files are written to print: every pixel, whatever the export settings say.
pub fn to_print(app: &AppHandle) -> settings::Export {
    settings::Export { format: settings::Format::Png, one_x: false, ..settings::export(app) }
}

/// Writes the image, following these export settings (format, name and 1x), and a small preview
/// to show under the pointer. Returns the file's path, for `begin`.
fn prepare(img: &RgbaImage, size: Sizing, called: &settings::Called, kind: &str, e: settings::Export) -> Result<String, String> {
    let small = settings::output_image(img, size, &e);
    let out = small.as_ref().unwrap_or(img);
    let bytes = match e.format {
        settings::Format::Png => settings::png_with_ppi(capture::encode_png_fast(out)?, size.ppi(&e)),
        f => settings::encode(out, f, &e, size.ppi(&e))?,
    };
    let dir = new_folder(kind)?;
    let stem = called.stem(&e.name_template, out.width(), out.height());
    let path = dir.join(format!("{stem}.{}", e.format.ext()));
    std::fs::write(&path, bytes).map_err(err)?;
    let (pw, ph) = crate::util::fit(img.width(), img.height(), 180, 180);
    let preview = imageops::thumbnail(img, pw, ph);
    std::fs::write(dir.join(PREVIEW), capture::encode_png_fast(&preview)?).map_err(err)?;
    Ok(path.to_string_lossy().into_owned())
}

pub fn prepare_edited(img: &RgbaImage, size: Sizing, called: &settings::Called, e: settings::Export) -> Result<String, String> {
    prepare(img, size, called, EDITED, e)
}

/// Captures on the corner card, in the order given.
pub fn prepare_from_card(app: &AppHandle, ids: &[u64]) -> Result<Vec<String>, String> {
    let one = |id: &u64| {
        let c = capture::on_card(app, *id)?;
        prepare_capture(&c.finished(), c.scale, &c.called(app), settings::export(app))
    };
    ids.iter().map(one).collect()
}

/// Puts files made here on the clipboard, each as a file and as a picture: apps that take
/// several files paste them all, and the rest get the first one's picture.
#[cfg(target_os = "macos")]
pub fn copy_files(files: Vec<String>) -> Result<(), String> {
    crate::macos::copy_pictures(&checked(files)?)
}

/// A capture as it was taken.
pub fn prepare_capture(img: &RgbaImage, scale: f64, called: &settings::Called, e: settings::Export) -> Result<String, String> {
    prepare(img, scale.into(), called, CAPTURE, e)
}

/// Grabbed text, as a text file. Under the pointer it's a small sheet with a line for each of its.
pub fn prepare_text(app: &AppHandle, text: &str, called: &settings::Called) -> Result<String, String> {
    let dir = new_folder(CAPTURE)?;
    let stem = called.stem(&settings::export(app).name_template, 0, 0);
    let path = dir.join(format!("{stem}.txt"));
    std::fs::write(&path, text).map_err(err)?;
    std::fs::write(dir.join(PREVIEW), capture::encode_png_fast(&sheet(text))?).map_err(err)?;
    Ok(path.to_string_lossy().into_owned())
}

fn sheet(text: &str) -> RgbaImage {
    let long: Vec<u32> = text.lines().take(7).map(|l| (l.chars().count() as u32 * 4).min(136)).collect();
    RgbaImage::from_fn(160, 100, |x, y| {
        let edge = x == 0 || y == 0 || x == 159 || y == 99;
        let ink = y >= 12 && (y - 12) % 11 < 4 && x >= 12 && long.get((y as usize - 12) / 11).is_some_and(|w| x < 12 + w);
        image::Rgba(if edge { [190, 188, 182, 255] } else if ink { [120, 118, 114, 255] } else { [250, 248, 243, 255] })
    })
}

/// Files dropped into one folder can't share a name: gives repeats a number, like Finder.
fn distinct(names: &[String]) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for name in names {
        let (stem, ext) = name.rsplit_once('.').unwrap_or((name, ""));
        let mut pick = name.clone();
        let mut n = 2;
        // Finder treats upper and lower case as the same name.
        while out.iter().any(|o| o.to_lowercase() == pick.to_lowercase()) || (n > 2 && names.contains(&pick)) {
            pick = format!("{stem} {n}.{ext}");
            n += 1;
        }
        out.push(pick);
    }
    out
}

/// The picture under the pointer: the first image, on a pile of blank sheets if there are more.
fn preview(first: &Path, count: usize) -> Result<Vec<u8>, String> {
    let bytes = std::fs::read(first.with_file_name(PREVIEW)).map_err(err)?;
    if count < 2 {
        return Ok(bytes);
    }
    const STEP: u32 = 7;
    let top = image::load_from_memory(&bytes).map_err(err)?.to_rgba8();
    let (w, h) = top.dimensions();
    let sheets = (count as u32 - 1).min(2);
    let mut pile = RgbaImage::new(w + STEP * sheets, h + STEP * sheets);
    for s in (1..=sheets).rev() {
        let sheet = RgbaImage::from_fn(w, h, |x, y| {
            let edge = x == 0 || y == 0 || x == w - 1 || y == h - 1;
            image::Rgba(if edge { [110, 110, 116, 255] } else { [226, 226, 230, 255] })
        });
        imageops::replace(&mut pile, &sheet, (STEP * s) as i64, (STEP * s) as i64);
    }
    imageops::overlay(&mut pile, &top, 0, 0);
    capture::encode_png_fast(&pile)
}

/// Whether a file is one of ours, one folder down.
fn ours(path: &Path) -> bool {
    path.parent().and_then(Path::parent) == Some(root().as_path()) && path.components().all(|c| c != std::path::Component::ParentDir)
}

/// A capture dragged from the card, for the library to recognise if it's dropped there.
pub fn is_capture(path: &Path) -> bool {
    let folder = path.parent().and_then(Path::file_name).map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    ours(path) && folder.starts_with(CAPTURE)
}

/// Prepared files to hand to another app: only ones made here, each with a name of its own.
fn checked(files: Vec<String>) -> Result<Vec<PathBuf>, String> {
    let mut paths: Vec<PathBuf> = files.into_iter().map(PathBuf::from).collect();
    if paths.is_empty() || paths.iter().any(|p| !ours(p) || !p.is_file()) {
        return Err("the file is missing".into());
    }
    let names: Vec<String> = paths.iter().map(|p| p.file_name().unwrap_or_default().to_string_lossy().into_owned()).collect();
    for (path, (was, name)) in paths.iter_mut().zip(names.iter().zip(distinct(&names))) {
        if *was != name {
            let to = path.with_file_name(name);
            std::fs::rename(&*path, &to).map_err(err)?;
            *path = to;
        }
    }
    Ok(paths)
}

/// Opens the Mac's share menu for prepared files, beside `at` (x, y, width, height in points
/// from the page's top left).
#[cfg(target_os = "macos")]
pub fn share(window: &WebviewWindow, files: Vec<String>, at: [f64; 4]) -> Result<(), String> {
    let paths = checked(files)?;
    let on = window.clone();
    let (tx, rx) = std::sync::mpsc::channel();
    window
        .run_on_main_thread(move || {
            let _ = tx.send(on.ns_window().map_err(err).and_then(|w| crate::macos::share(w, &paths, at)));
        })
        .map_err(err)?;
    rx.recv().map_err(err)?
}

/// Opens the Mac's print window for prepared files, in this order.
#[cfg(target_os = "macos")]
pub fn print(window: &WebviewWindow, files: Vec<String>) -> Result<(), String> {
    let paths = checked(files)?;
    let title = match &paths[..] {
        [one] => one.file_stem().unwrap_or_default().to_string_lossy().into_owned(),
        many => format!("{} captures", many.len()),
    };
    // Read here, as finding the gaps in large pictures takes a moment.
    let things = paths.iter().map(|p| crate::print::Thing::read(p)).collect::<Result<Vec<_>, _>>()?;
    let on = window.clone();
    let (tx, rx) = std::sync::mpsc::channel();
    window
        .run_on_main_thread(move || {
            let _ = tx.send(on.ns_window().map_err(err).and_then(|w| crate::print::show(w, things, &title)));
        })
        .map_err(err)?;
    rx.recv().map_err(err)?
}

/// Starts dragging prepared files out of `window`. Returns false, doing nothing, if the mouse
/// button is already up: a drag begun then would stick to the pointer. When it's over, the
/// window gets "drag:ended" with whether another place took the files.
pub fn begin(app: &AppHandle, window: WebviewWindow, files: Vec<String>) -> Result<bool, String> {
    let paths = checked(files)?;
    let preview = preview(&paths[0], paths.len())?;
    let (tx, rx) = std::sync::mpsc::channel();
    app.run_on_main_thread(move || {
        #[cfg(target_os = "macos")]
        if !crate::macos::left_button_down() {
            let _ = tx.send(Ok(false));
            return;
        }
        let from = window.clone();
        let started = drag::start_drag(
            &window,
            drag::DragItem::Files(paths),
            drag::Image::Raw(preview),
            move |result, at| {
                // Let go over the window it came from: nothing was dropped anywhere.
                let taken = matches!(result, drag::DragResult::Dropped) && !over(&from, at.x as f64, at.y as f64);
                let _ = from.emit_to(from.label(), "drag:ended", taken);
            },
            drag::Options::default(),
        );
        let _ = tx.send(started.map(|_| true).map_err(err));
    })
    .map_err(err)?;
    rx.recv().map_err(err)?
}

/// The same from the Rust card (rust_card/). Main thread; `ended` is told whether another place
/// took them.
#[cfg(target_os = "macos")]
pub fn begin_from_card<W: raw_window_handle::HasWindowHandle>(card: &W, files: Vec<String>, ended: impl Fn(bool) + Send + 'static) -> Result<bool, String> {
    if !crate::macos::left_button_down() {
        return Ok(false);
    }
    let paths = checked(files)?;
    let preview = preview(&paths[0], paths.len())?;
    let done = move |result, _| ended(matches!(result, drag::DragResult::Dropped));
    drag::start_drag(card, drag::DragItem::Files(paths), drag::Image::Raw(preview), done, drag::Options::default()).map(|_| true).map_err(err)
}

/// Whether a point on screen (points, from the top left) is over the window.
fn over(window: &WebviewWindow, x: f64, y: f64) -> bool {
    let (Ok(scale), Ok(pos), Ok(size)) = (window.scale_factor(), window.outer_position(), window.outer_size()) else { return false };
    let (pos, size) = (pos.to_logical::<f64>(scale), size.to_logical::<f64>(scale));
    x >= pos.x && y >= pos.y && x < pos.x + size.width && y < pos.y + size.height
}

/// Clears files from drags over a day ago.
pub fn clean_up() {
    for entry in std::fs::read_dir(root()).into_iter().flatten().flatten() {
        let age = entry.metadata().and_then(|m| m.modified()).ok().and_then(|t| t.elapsed().ok());
        if entry.path().is_dir() && age.is_some_and(|a| a > Duration::from_secs(86_400)) {
            let _ = std::fs::remove_dir_all(entry.path());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_drags_its_own_files() {
        let card = root().join("capture-1-2-3").join("Safari.png");
        assert!(ours(&card) && is_capture(&card));
        let edited = root().join("edited-1-2-3").join("Safari.png");
        assert!(ours(&edited) && !is_capture(&edited));
        assert!(!ours(Path::new("/etc/passwd")));
        assert!(!ours(&root().join("..").join("secret.png")));
        assert!(!ours(&root().join("a").join("b").join("c.png")));
    }

    #[test]
    fn dragged_files_never_share_a_name() {
        let names = |l: &[&str]| l.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        assert_eq!(distinct(&names(&["a.png", "b.png"])), names(&["a.png", "b.png"]));
        assert_eq!(distinct(&names(&["a.png", "A.png", "a.png"])), names(&["a.png", "A 2.png", "a 3.png"]));
        assert_eq!(distinct(&names(&["a.png", "a.png", "a 2.png"])), names(&["a.png", "a 3.png", "a 2.png"]));
        assert_eq!(distinct(&names(&["v1.2 x.jpg", "v1.2 x.jpg"])), names(&["v1.2 x.jpg", "v1.2 x 2.jpg"]));
    }

    #[test]
    fn several_files_show_as_a_pile() {
        let dir = new_folder(CAPTURE).unwrap();
        let img = RgbaImage::from_pixel(40, 30, image::Rgba([255, 0, 0, 255]));
        std::fs::write(dir.join(PREVIEW), capture::encode_png_fast(&img).unwrap()).unwrap();
        let size = |n| image::load_from_memory(&preview(&dir.join("a.png"), n).unwrap()).unwrap().to_rgba8();
        assert_eq!(size(1).dimensions(), (40, 30));
        assert_eq!(size(2).dimensions(), (47, 37));
        let many = size(9);
        assert_eq!(many.dimensions(), (54, 44));
        assert_eq!(many.get_pixel(5, 5).0, [255, 0, 0, 255]);
        assert_eq!(many.get_pixel(53, 0).0[3], 0);
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_dragged_text_shows_its_lines() {
        let s = sheet("Order 4471\n\nTotal");
        let ink = |x, y| s.get_pixel(x, y).0[0] < 150;
        assert!(ink(13, 13) && !ink(60, 13), "as long as the line");
        assert!(!ink(13, 24) && ink(13, 35), "a blank line stays blank");
        assert!((0..100).all(|y| !ink(100, y)));
    }

    #[test]
    fn each_drag_has_its_own_folder() {
        let (a, b) = (new_folder(CAPTURE).unwrap(), new_folder(CAPTURE).unwrap());
        assert_ne!(a, b);
        assert!(a.is_dir() && b.is_dir());
        std::fs::remove_dir(a).unwrap();
        std::fs::remove_dir(b).unwrap();
    }
}
