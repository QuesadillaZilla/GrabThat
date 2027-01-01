//! GrabThat on the Windows taskbar: the icons by the clock and in its menu, in colors that show on a
//! light and a dark taskbar, and the menu of the taskbar button, with the newest captures and every
//! kind of capture. Windows draws that menu, and each item in it opens GrabThat again with words that
//! say which it was (`launch.rs`).

use image::RgbaImage;

/// A glyph, which is black and see-through, in the color for a light or a dark background.
pub fn tinted(mut glyph: RgbaImage, light: bool) -> RgbaImage {
    let c = if light { 0x1b } else { 0xff };
    for p in glyph.pixels_mut() {
        (p[0], p[1], p[2]) = (c, c, c);
    }
    glyph
}

/// A Windows icon file holding one picture, as a PNG. At most 256 pixels a side.
pub fn ico(picture: &RgbaImage) -> Result<Vec<u8>, String> {
    let (w, h) = picture.dimensions();
    if w == 0 || h == 0 || w > 256 || h > 256 {
        return Err(format!("an icon can't be {w} × {h}"));
    }
    let mut png = Vec::new();
    picture.write_to(&mut std::io::Cursor::new(&mut png), image::ImageFormat::Png).map_err(crate::util::err)?;
    // The file's head: an icon, with one picture in it. 256 is written as 0.
    let mut out = vec![0, 0, 1, 0, 1, 0, w as u8, h as u8, 0, 0, 1, 0, 32, 0];
    out.extend((png.len() as u32).to_le_bytes());
    out.extend(22u32.to_le_bytes());
    out.extend(png);
    Ok(out)
}

#[cfg(windows)]
pub use on_windows::watch;

#[cfg(windows)]
mod on_windows {
    use std::collections::HashSet;
    use std::path::{Path, PathBuf};
    use std::sync::mpsc::{Sender, channel};
    use std::time::Duration;

    use tauri::image::Image;
    use tauri::menu::IconMenuItem;
    use tauri::{AppHandle, Listener, Manager, Wry};

    use super::{ico, tinted};
    use crate::platform::taskbar::{self, Entry};
    use crate::shortcuts::Action;
    use crate::util::err;
    use crate::{launch, menu, recent};

    /// Every kind of capture, as in the sidebar.
    const KINDS: [Action; 6] = [Action::Region, Action::Window, Action::Full, Action::Scroll, Action::Text, Action::Repeat];
    const NEWEST: i64 = 6;

    fn picture(i: &Image) -> Option<image::RgbaImage> {
        image::RgbaImage::from_raw(i.width(), i.height(), i.rgba().to_vec())
    }

    /// Colors the icon by the clock and the ones in its menu.
    fn colors(app: &AppHandle, items: &[(IconMenuItem<Wry>, &'static str)]) {
        let in_color = |i: Image, light| {
            let p = tinted(picture(&i)?, light);
            let (w, h) = p.dimensions();
            Some(Image::new_owned(p.into_raw(), w, h))
        };
        let light = taskbar::light();
        if let Some(tray) = app.tray_by_id("main")
            && let Err(e) = tray.set_icon(crate::tray::mark().ok().and_then(|i| in_color(i, light.taskbar)))
        {
            log::warn!("the icon by the clock has no color: {e}");
        }
        for (item, name) in items {
            if let Err(e) = item.set_icon(menu::icon(name).and_then(|i| in_color(i, light.menus))) {
                log::warn!("a menu icon has no color: {e}");
            }
        }
    }

    /// Keeps the colors and the button's menu right from now on.
    pub fn watch(app: &AppHandle, items: Vec<(IconMenuItem<Wry>, &'static str)>) {
        let (tx, rx) = channel::<()>();
        for event in ["library:changed", "capture:done"] {
            let tx = tx.clone();
            app.listen_any(event, move |_| {
                let _ = tx.send(());
            });
        }
        colors(app, &items);
        watch_colors(app.clone(), items, tx);
        let app = app.clone();
        std::thread::spawn(move || {
            let mut shown = None;
            loop {
                if let Err(e) = fill(&app, &mut shown) {
                    log::warn!("the taskbar button's menu was not updated: {e}");
                }
                if rx.recv().is_err() {
                    return;
                }
                // Changes come in bursts, as in `recent.rs`.
                std::thread::sleep(Duration::from_millis(400));
                while rx.try_recv().is_ok() {}
            }
        });
    }

    fn watch_colors(app: AppHandle, items: Vec<(IconMenuItem<Wry>, &'static str)>, tx: Sender<()>) {
        std::thread::spawn(move || {
            loop {
                if let Err(e) = taskbar::wait_for_colors() {
                    log::warn!("the taskbar's color is no longer watched: {e}");
                    return;
                }
                // Windows changes the two colors one after the other.
                std::thread::sleep(Duration::from_millis(600));
                colors(&app, &items);
                let _ = tx.send(());
            }
        });
    }

    /// What the menu is made from, to leave it alone when none of it changed.
    type Shown = (Vec<(i64, String, i64)>, bool);

    fn fill(app: &AppHandle, shown: &mut Option<Shown>) -> Result<(), String> {
        let light = taskbar::light().taskbar;
        let newest = recent::newest(app, NEWEST)?;
        let now: Shown = (newest.iter().map(|n| (n.id, n.title.clone(), n.rev)).collect(), light);
        if shown.as_ref() == Some(&now) {
            return Ok(());
        }
        let folder = app.path().app_local_data_dir().map_err(err)?.join("taskbar");
        std::fs::create_dir_all(&folder).map_err(err)?;
        let removed_in = folder.join("removed.txt");
        // Windows lets people take a capture off the menu, and it mustn't be put back.
        let mut removed: HashSet<String> = std::fs::read_to_string(&removed_in).unwrap_or_default().lines().map(str::to_string).collect();

        let mut kept = HashSet::new();
        let mut captures = Vec::new();
        for n in &newest {
            let Some(icon) = keep(&folder, format!("capture-{}-{}.ico", n.id, n.rev), || image::open(&n.thumb).ok().map(|p| recent::square(&p.to_rgba8()))) else { continue };
            kept.insert(icon.clone());
            captures.push(Entry { title: n.title.clone(), words: launch::words(&recent::words(n.id)), icon });
        }
        let mut kinds = Vec::new();
        for a in KINDS {
            let name = menu::action_icon(a);
            let Some(icon) = keep(&folder, format!("{name}-{}.ico", if light { "light" } else { "dark" }), || picture(&menu::icon(name)?).map(|p| tinted(p, light))) else { continue };
            kept.insert(icon.clone());
            kinds.push(Entry { title: a.label().to_string(), words: launch::words(a.id()), icon });
        }

        let before = removed.len();
        taskbar::show(&app.config().identifier, "Newest captures", &captures, &kinds, &mut removed)?;
        if removed.len() != before {
            let mut lines: Vec<_> = removed.into_iter().collect();
            lines.sort();
            std::fs::write(&removed_in, lines.join("\n")).map_err(err)?;
        }
        tidy(&folder, &kept);
        *shown = Some(now);
        Ok(())
    }

    /// The icon file, made if it isn't there. Windows remembers an icon by its file's name, so one that
    /// looks different has another name.
    fn keep(folder: &Path, name: String, draw: impl FnOnce() -> Option<image::RgbaImage>) -> Option<PathBuf> {
        let at = folder.join(name);
        if !at.exists() {
            std::fs::write(&at, ico(&draw()?).ok()?).ok()?;
        }
        Some(at)
    }

    /// Removes the small pictures of captures the menu no longer has.
    fn tidy(folder: &Path, kept: &HashSet<PathBuf>) {
        for f in std::fs::read_dir(folder).into_iter().flatten().flatten() {
            let ours = f.file_name().to_string_lossy().starts_with("capture-");
            if ours && !kept.contains(&f.path()) {
                let _ = std::fs::remove_file(f.path());
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::Rgba;

    #[test]
    fn a_glyph_keeps_its_shape_in_either_color() {
        let glyph = RgbaImage::from_fn(4, 4, |x, _| Rgba([0, 0, 0, if x < 2 { 200 } else { 0 }]));
        for (light, c) in [(true, 0x1b), (false, 0xff)] {
            let t = tinted(glyph.clone(), light);
            assert_eq!((t.get_pixel(0, 0), t.get_pixel(3, 0)), (&Rgba([c, c, c, 200]), &Rgba([c, c, c, 0])));
        }
    }

    #[test]
    fn an_icon_file_holds_its_picture() {
        let p = RgbaImage::from_fn(32, 32, |x, y| Rgba([x as u8, y as u8, 9, 255]));
        let file = ico(&p).unwrap();
        assert_eq!(&file[..8], [0, 0, 1, 0, 1, 0, 32, 32]);
        let size = u32::from_le_bytes(file[14..18].try_into().unwrap()) as usize;
        let from = u32::from_le_bytes(file[18..22].try_into().unwrap()) as usize;
        assert_eq!(from + size, file.len());
        assert_eq!(image::load_from_memory(&file[from..]).unwrap().to_rgba8(), p);
        assert_eq!(ico(&RgbaImage::new(256, 256)).unwrap()[6], 0);
        assert!(ico(&RgbaImage::new(257, 1)).is_err());
    }
}
