//! Recent Captures in the menu bar icon's menu (PRD SH-1): the newest captures with small
//! pictures of them. Choosing one opens it in the editor, so grabbed text isn't here.

use std::sync::mpsc::channel;
use std::time::Duration;

use image::{RgbaImage, imageops};
use tauri::image::Image;
use tauri::menu::{IconMenuItem, IsMenuItem, MenuItem, Submenu};
use tauri::{AppHandle, Listener, Wry};

use crate::library::{self, Item, Query};
use crate::util::err;
use crate::{capture, editor};

const SHOWN: i64 = 10;
const ID: &str = "recent:";
/// The pictures' size in pixels. Menus show them at most 18 points tall.
const ICON: (u32, u32) = (56, 36);

pub fn submenu(app: &AppHandle) -> tauri::Result<Submenu<Wry>> {
    Submenu::with_items(app, "Recent Captures", true, &[&none_yet(app)?])
}

fn none_yet(app: &AppHandle) -> tauri::Result<MenuItem<Wry>> {
    MenuItem::with_id(app, "recent-none", "No Captures Yet", false, None::<&str>)
}

/// Fills the menu now and keeps it up to date, from a thread of its own.
pub fn watch(app: &AppHandle, menu: Submenu<Wry>) {
    let (tx, rx) = channel::<()>();
    for event in ["library:changed", "capture:done"] {
        let tx = tx.clone();
        app.listen_any(event, move |_| {
            let _ = tx.send(());
        });
    }
    let app = app.clone();
    std::thread::spawn(move || {
        let mut shown = None;
        loop {
            if let Err(e) = fill(&app, &menu, &mut shown) {
                log::warn!("recent captures menu not updated: {e}");
            }
            if rx.recv().is_err() {
                return;
            }
            // Changes come in bursts: a new capture, its thumbnail, then its text.
            std::thread::sleep(Duration::from_millis(400));
            while rx.try_recv().is_ok() {}
        }
    });
}

fn list(app: &AppHandle, limit: i64) -> Result<Vec<Item>, String> {
    library::get(app)?.list(&Query { limit: Some(limit), kind: Some("image".into()), ..Default::default() })
}

/// A capture for the taskbar button's menu.
#[cfg_attr(not(windows), allow(dead_code))]
pub struct Newest {
    pub id: i64,
    pub title: String,
    pub thumb: String,
    /// Goes up when the picture changes.
    pub rev: i64,
}

#[cfg_attr(not(windows), allow(dead_code))]
pub fn newest(app: &AppHandle, limit: i64) -> Result<Vec<Newest>, String> {
    let made = |i: Item| Newest { id: i.id, title: title(&i), rev: i.thumb_rev, thumb: i.thumb };
    Ok(list(app, limit)?.into_iter().filter(|i| !i.missing).map(made).collect())
}

/// What an item is made from, to leave the menu alone when none of it changed. In a title, a single
/// & would mark a shortcut letter, so there are two.
type Shown = Vec<(i64, String, i64)>;

fn fill(app: &AppHandle, menu: &Submenu<Wry>, shown: &mut Option<Shown>) -> Result<(), String> {
    let items = list(app, SHOWN)?;
    let now: Shown = items.iter().filter(|i| !i.missing).map(|i| (i.id, title(i).replace('&', "&&"), i.thumb_rev)).collect();
    if shown.as_ref() == Some(&now) {
        return Ok(());
    }
    let mut made: Vec<Box<dyn IsMenuItem<Wry>>> = Vec::new();
    for (id, title, _) in &now {
        let picture = items.iter().find(|i| i.id == *id).and_then(|i| image::open(&i.thumb).ok()).map(|p| icon(&p.to_rgba8()));
        made.push(Box::new(IconMenuItem::with_id(app, format!("{ID}{id}"), title, true, picture, None::<&str>).map_err(err)?));
    }
    if made.is_empty() {
        made.push(Box::new(none_yet(app).map_err(err)?));
    }
    while menu.remove_at(0).map_err(err)?.is_some() {}
    menu.append_items(&made.iter().map(|i| i.as_ref()).collect::<Vec<_>>()).map_err(err)?;
    *shown = Some(now);
    Ok(())
}

/// "Safari, Dec 22, 3:24 PM". The date is always there: the menu isn't redone at midnight.
fn title(item: &Item) -> String {
    let when = chrono::DateTime::from_timestamp_millis(item.taken)
        .map(|t| t.with_timezone(&chrono::Local).format("%b %-d, %-I:%M %p").to_string())
        .unwrap_or_default();
    let name = [&item.given, &item.app].into_iter().find(|n| !n.is_empty()).unwrap_or(&item.name);
    let mut short: String = name.chars().take(32).collect();
    if short.len() < name.len() {
        short = short.trim_end().to_string() + "…";
    }
    format!("{short}, {when}")
}

/// The thumbnail, cropped to fill the icon's shape so every item lines up.
fn icon(thumb: &RgbaImage) -> Image<'static> {
    Image::new_owned(filled(thumb, ICON).into_raw(), ICON.0, ICON.1)
}

/// The same for the taskbar button's menu, where icons are square.
#[cfg_attr(not(windows), allow(dead_code))]
pub fn square(thumb: &RgbaImage) -> RgbaImage {
    filled(thumb, (32, 32))
}

fn filled(thumb: &RgbaImage, (iw, ih): (u32, u32)) -> RgbaImage {
    let (w, h) = (thumb.width().max(1), thumb.height().max(1));
    let cw = w.min((h * iw).div_ceil(ih)).max(1);
    let ch = h.min((w * ih).div_ceil(iw)).max(1);
    // From the top: that's where a page says what it is.
    let part = imageops::crop_imm(thumb, (w - cw) / 2, 0, cw, ch).to_image();
    imageops::resize(&part, iw, ih, imageops::FilterType::Triangle)
}

/// A menu item's id for a capture, and back.
#[cfg_attr(not(windows), allow(dead_code))]
pub fn words(id: i64) -> String {
    format!("{ID}{id}")
}

pub fn id(words: &str) -> Option<i64> {
    words.strip_prefix(ID)?.parse().ok()
}

/// Opens the capture a menu item stands for. Returns false for any other item.
pub fn chose(app: &AppHandle, id: &str) -> bool {
    let Some(id) = self::id(id) else { return false };
    let app = app.clone();
    std::thread::spawn(move || {
        if let Err(e) = editor::open_library(&app, id) {
            log::error!("opening capture {id} failed: {e}");
            capture::report_error(&app, e);
        }
    });
    true
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn icons_all_have_one_shape() {
        for (w, h) in [(480, 300), (40, 300), (480, 9), (1, 1)] {
            let made = icon(&RgbaImage::from_pixel(w, h, image::Rgba([9, 9, 9, 255])));
            assert_eq!((made.width(), made.height()), ICON);
            assert_eq!(made.rgba().len(), (ICON.0 * ICON.1 * 4) as usize);
        }
    }
}
