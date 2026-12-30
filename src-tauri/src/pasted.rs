//! Images pasted into the editor. Each is a PNG in the app's `pasted/` folder, and a capture's
//! annotations refer to it by id. Projects carry copies of the ones they use. The user's own
//! stamps (stamps.rs) are kept the same way in `stamps/`, with ids that start with an `s`, and the
//! painted parts of pictures (painted.ts) in `painted/`, with an `f`. Those have a folder of their
//! own as versions before 0.5 would tidy them away.

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use image::{DynamicImage, ImageDecoder, ImageReader, RgbaImage};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_clipboard_manager::ClipboardExt;

use crate::library::{self, Library};
use crate::util::err;

/// Longest side of a stamp, in pixels: sharp at any size one is likely to be drawn.
const STAMP_MAX: u32 = 1024;

const NONE: &str = "There's no image on the clipboard";

#[derive(Serialize)]
pub struct Pasted {
    id: String,
    width: u32,
    height: u32,
}

fn dir(app: &AppHandle) -> Result<PathBuf, String> {
    folder(app, "pasted")
}

fn folder(app: &AppHandle, name: &str) -> Result<PathBuf, String> {
    let d = app.path().app_data_dir().map_err(err)?.join(name);
    std::fs::create_dir_all(&d).map_err(err)?;
    Ok(d)
}

/// Ids also come from project files, so only plain ones may become file names.
pub fn valid(id: &str) -> bool {
    !id.is_empty() && id.len() <= 64 && id.bytes().all(|b| b.is_ascii_alphanumeric())
}

pub fn is_stamp(id: &str) -> bool {
    valid(id) && id.starts_with('s')
}

/// The folder an id's picture is in.
pub fn folder_of(id: &str) -> &'static str {
    match id.as_bytes().first() {
        Some(b's') => "stamps",
        Some(b'f') => "painted",
        _ => "pasted",
    }
}

pub fn path(app: &AppHandle, id: &str) -> Result<PathBuf, String> {
    if !valid(id) {
        return Err("not a pasted image".into());
    }
    Ok(folder(app, folder_of(id))?.join(format!("{id}.png")))
}

fn new_id() -> String {
    static SEQ: AtomicU32 = AtomicU32::new(0);
    let t = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
    format!("p{t:x}n{:x}", SEQ.fetch_add(1, Ordering::Relaxed))
}

/// An image file the right way up; photos note their rotation instead of being stored turned.
fn open(path: &Path) -> Result<RgbaImage, String> {
    let mut decoder = ImageReader::open(path).map_err(err)?.with_guessed_format().map_err(err)?.into_decoder().map_err(err)?;
    let turn = decoder.orientation().map_err(err)?;
    let mut img = DynamicImage::from_decoder(decoder).map_err(err)?;
    img.apply_orientation(turn);
    Ok(img.to_rgba8())
}

/// Like `open`, also for the formats `sips` converts (HEIC, TIFF, GIF…).
fn open_any(app: &AppHandle, path: &Path) -> Result<RgbaImage, String> {
    if !library::needs_converting(path) {
        return open(path);
    }
    let tmp = dir(app)?.join(format!("{}.tmp.png", new_id()));
    let done = library::convert(path, &tmp);
    let img = if done { open(&tmp) } else { Err("it couldn't be converted".into()) };
    let _ = std::fs::remove_file(&tmp);
    img
}

/// Image files copied in Finder. Without this, pasting one would give its icon.
fn copied_files() -> Vec<PathBuf> {
    #[cfg(target_os = "macos")]
    return crate::macos::copied_files();
    #[cfg(not(target_os = "macos"))]
    Vec::new()
}

fn clipboard_image(app: &AppHandle) -> Result<RgbaImage, String> {
    let img = app.clipboard().read_image().map_err(|_| NONE.to_string())?;
    RgbaImage::from_raw(img.width(), img.height(), img.rgba().to_vec()).ok_or_else(|| NONE.into())
}

/// The images among these files that can be read.
pub fn read_files(app: &AppHandle, files: &[PathBuf]) -> Vec<RgbaImage> {
    files
        .iter()
        .filter(|f| library::readable(f))
        .filter_map(|f| open_any(app, f).inspect_err(|e| log::warn!("could not read {}: {e}", f.display())).ok())
        .collect()
}

/// What's on the clipboard: one image or several copied files.
pub fn from_clipboard(app: &AppHandle) -> Result<Vec<RgbaImage>, String> {
    let files = copied_files();
    if files.is_empty() {
        return Ok(vec![clipboard_image(app)?]);
    }
    let read = read_files(app, &files);
    if read.is_empty() {
        return Err("The copied file isn't an image GrabThat can read".into());
    }
    Ok(read)
}

/// Keeps an image as a stamp, made smaller if it's large. Returns its id.
pub fn store_stamp(app: &AppHandle, img: &RgbaImage) -> Result<String, String> {
    let id = new_id().replacen('p', "s", 1);
    let small = stamp_size(img.dimensions()).map(|(w, h)| image::imageops::resize(img, w, h, image::imageops::FilterType::Lanczos3));
    std::fs::write(path(app, &id)?, crate::capture::encode_png_fast(small.as_ref().unwrap_or(img))?).map_err(err)?;
    Ok(id)
}

/// The size to shrink a stamp to, if it's larger than they need to be.
fn stamp_size((w, h): (u32, u32)) -> Option<(u32, u32)> {
    let long = w.max(h);
    let fit = |n: u32| ((n as f64 * STAMP_MAX as f64 / long as f64).round() as u32).max(1);
    (long > STAMP_MAX).then(|| (fit(w), fit(h)))
}

/// Stores what's on the clipboard, one image or several copied files, for the editor to place.
pub fn paste(app: &AppHandle) -> Result<Vec<Pasted>, String> {
    from_clipboard(app)?
        .iter()
        .map(|img| Ok(Pasted { id: store(app, img)?, width: img.width(), height: img.height() }))
        .collect()
}

/// Keeps an image for a document to use. Returns its id.
pub fn store(app: &AppHandle, img: &RgbaImage) -> Result<String, String> {
    let id = new_id();
    std::fs::write(path(app, &id)?, crate::capture::encode_png_fast(img)?).map_err(err)?;
    Ok(id)
}

/// Keeps pixels the editor made, under the id it gave them.
pub fn keep(app: &AppHandle, id: &str, img: &RgbaImage) -> Result<(), String> {
    let to = path(app, id)?;
    if is_stamp(id) || to.exists() {
        return Err("that id is taken".into());
    }
    let tmp = to.with_extension("tmp");
    std::fs::write(&tmp, crate::capture::encode_png_fast(img)?).and_then(|_| std::fs::rename(&tmp, &to)).map_err(err)
}

/// Adds what's on the clipboard to the library as captures of its own.
pub fn paste_new(app: &AppHandle) -> Result<library::Imported, String> {
    let files = copied_files();
    if !files.is_empty() {
        return library::import(app, &files);
    }
    let img = clipboard_image(app)?;
    let folder = dir(app)?.join(new_id());
    std::fs::create_dir_all(&folder).map_err(err)?;
    let file = folder.join(format!("Pasted {}.png", chrono::Local::now().format("%Y-%m-%d at %H.%M.%S")));
    let done = crate::capture::encode_png_fast(&img)
        .and_then(|png| std::fs::write(&file, png).map_err(err))
        .and_then(|_| library::import(app, &[file]));
    let _ = std::fs::remove_dir_all(&folder);
    done
}

/// Longest side, and most pixels, of a new picture. Matches `size.ts`.
const NEW_SIDE: u32 = 20_000;
const NEW_PIXELS: u64 = 90_000_000;

/// A picture in one color ("#RRGGBB"), or see-through.
fn blank(w: u32, h: u32, color: Option<&str>) -> Result<RgbaImage, String> {
    if w == 0 || h == 0 || w.max(h) > NEW_SIDE || w as u64 * h as u64 > NEW_PIXELS {
        return Err("That size is too big".into());
    }
    let fill = match color {
        None => [0; 4],
        Some(c) => {
            let hex = c.strip_prefix('#').filter(|h| h.len() == 6).ok_or("not a color")?;
            let [_, r, g, b] = u32::from_str_radix(hex, 16).map_err(err)?.to_be_bytes();
            [r, g, b, 255]
        }
    };
    Ok(RgbaImage::from_pixel(w, h, image::Rgba(fill)))
}

/// A blank picture in the library (PRD ED-34). Returns its id.
pub fn new_blank(app: &AppHandle, w: u32, h: u32, color: Option<&str>) -> Result<i64, String> {
    let id = add_made(app, blank(w, h, color)?)?;
    let _ = app.emit("library:changed", 0);
    Ok(id)
}

/// What's on the clipboard, as new pictures in the library. Returns the id of the first.
pub fn new_from_clipboard(app: &AppHandle) -> Result<i64, String> {
    let mut first = None;
    for img in from_clipboard(app)? {
        let id = add_made(app, img)?;
        first.get_or_insert(id);
    }
    let _ = app.emit("library:changed", 0);
    first.ok_or_else(|| NONE.into())
}

/// Adds a picture made in GrabThat to the library, like a capture of its own.
fn add_made(app: &AppHandle, img: RgbaImage) -> Result<i64, String> {
    let lib = library::get(app)?;
    let path = crate::capture::library_path(app, "png")?;
    let from = crate::capture::Source { app: "GrabThat".into(), ..Default::default() };
    let added = crate::capture::encode_png_fast(&img)
        .and_then(|png| std::fs::write(&path, png).map_err(err))
        .and_then(|_| lib.add(&path, &from, chrono::Local::now(), img.width(), img.height(), 1.0));
    match added {
        Ok(id) => {
            lib.saved(id, std::sync::Arc::new(img));
            Ok(id)
        }
        Err(e) => {
            let _ = std::fs::remove_file(&path);
            Err(e)
        }
    }
}

pub fn image(app: &AppHandle, id: &str) -> Result<RgbaImage, String> {
    open(&path(app, id)?)
}

/// The ids of the pasted images, own stamps and painted parts a document uses, with those of the
/// items that were flattened.
pub fn used_by(doc: &serde_json::Value) -> Vec<String> {
    let patches = || doc["patches"].as_array().into_iter().flatten();
    let items = patches().flat_map(|p| p["items"].as_array().into_iter().flatten());
    let mut ids: Vec<String> = doc["anns"]
        .as_array()
        .into_iter()
        .flatten()
        .chain(items)
        .filter_map(|a| match a["type"].as_str()? {
            "picture" => a["picture"].as_str(),
            "stamp" => a["value"].as_str()?.strip_prefix("own:").filter(|id| is_stamp(id)),
            _ => None,
        })
        .chain(patches().filter_map(|p| p["painted"].as_str()))
        .filter(|id| valid(id))
        .map(str::to_string)
        .collect();
    ids.sort();
    ids.dedup();
    ids
}

/// Deletes pasted images, and stamps taken off the list, that nothing uses any more. A week's grace covers projects left open and
/// edits that haven't been saved yet.
pub fn clean_up(app: &AppHandle) -> Result<(), String> {
    let library = app.try_state::<Library>().ok_or("no library")?;
    let mut docs = library.docs_with("\"picture\"")?;
    docs.extend(library.docs_with("\"own:")?);
    docs.extend(library.docs_with("\"painted\"")?);
    let mut used: std::collections::HashSet<String> =
        docs.iter().filter_map(|d| serde_json::from_str(d).ok()).flat_map(|d| used_by(&d)).collect();
    used.extend(crate::stamps::list(app)?);
    let mut entries: Vec<_> = std::fs::read_dir(dir(app)?).map_err(err)?.flatten().collect();
    entries.extend(std::fs::read_dir(folder(app, "painted")?).map_err(err)?.flatten());
    if !crate::stamps::list_was_damaged(app)? {
        entries.extend(std::fs::read_dir(folder(app, "stamps")?).map_err(err)?.flatten());
    }
    for entry in entries {
        let old = entry.metadata().and_then(|m| m.modified()).ok().and_then(|t| t.elapsed().ok());
        let id = entry.path().file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
        if entry.path().is_file() && !used.contains(&id) && old.is_some_and(|t| t > Duration::from_secs(7 * 86_400)) {
            let _ = std::fs::remove_file(entry.path());
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ids_from_projects_cant_leave_the_folder() {
        for bad in ["", "../x", "a/b", "a.png", "a b"] {
            assert!(!valid(bad), "{bad}");
        }
        assert!(valid(&new_id()));
        assert_ne!(new_id(), new_id());
    }

    #[test]
    fn a_blank_picture_has_its_color_or_none() {
        let blue = blank(12, 8, Some("#0A84FF")).unwrap();
        assert_eq!((blue.dimensions(), blue.get_pixel(11, 7).0), ((12, 8), [10, 132, 255, 255]));
        assert_eq!(blank(3, 3, None).unwrap().get_pixel(1, 1).0, [0; 4]);
        for (w, h, c) in [(0, 5, None), (30_000, 5, None), (19_000, 19_000, None), (5, 5, Some("red")), (5, 5, Some("#12345é"))] {
            assert!(blank(w, h, c).is_err(), "{w} x {h} {c:?}");
        }
    }

    #[test]
    fn large_stamps_are_made_smaller_in_proportion() {
        assert_eq!(stamp_size((4096, 1024)), Some((1024, 256)));
        assert_eq!(stamp_size((9000, 1)), Some((1024, 1)));
        assert_eq!(stamp_size((1024, 300)), None);
    }

    #[test]
    fn finds_the_pictures_a_document_uses() {
        let doc = serde_json::json!({ "anns": [
            { "type": "picture", "picture": "b1" }, { "type": "picture", "picture": "a1" }, { "type": "picture", "picture": "b1" },
            { "type": "picture", "picture": "../evil" }, { "type": "text", "picture": "c1" },
            { "type": "stamp", "value": "own:s9" }, { "type": "stamp", "value": "own:../s" }, { "type": "stamp", "value": "icon:check" }
        ]});
        assert_eq!(used_by(&doc), ["a1", "b1", "s9"]);
        let flat = serde_json::json!({ "anns": [], "patches": [
            { "fill": "auto" }, { "painted": "f2" }, { "painted": "f1", "items": [{ "type": "picture", "picture": "p7" }, { "type": "stamp", "value": "own:s3" }] }
        ]});
        assert_eq!(used_by(&flat), ["f1", "f2", "p7", "s3"]);
        assert_eq!(["f1", "p7", "s3", "b1"].map(folder_of), ["painted", "pasted", "stamps", "pasted"]);
        assert!(used_by(&serde_json::json!({})).is_empty());
    }
}
