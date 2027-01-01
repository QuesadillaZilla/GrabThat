//! What the user can change (PRD SH-5), stored as `settings.json` in the app's config folder:
//! the after-capture action (IC-7), shortcuts (see shortcuts.rs), and export settings (EX-1,
//! EX-2, IC-6): file format, JPEG quality, default folder, file name template, Retina scale.
//!
//! The library itself always keeps full-size PNGs in `~/Pictures/GrabThat` under fixed names
//! (its import reads the time back from them). These settings shape what leaves the app: Save,
//! Export, drag out and copies.

use std::collections::BTreeMap;
use std::io::Cursor;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use image::codecs::jpeg::JpegEncoder;
use image::{imageops, ImageEncoder, RgbImage, RgbaImage};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

use crate::util::err;

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Format {
    Png,
    Jpeg,
    Webp,
    Pdf,
}

impl Format {
    pub fn ext(self) -> &'static str {
        match self {
            Format::Png => "png",
            Format::Jpeg => "jpg",
            Format::Webp => "webp",
            Format::Pdf => "pdf",
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            Format::Png => "PNG image",
            Format::Jpeg => "JPEG image",
            Format::Webp => "WebP image",
            Format::Pdf => "PDF document",
        }
    }

    pub const ALL: [Format; 4] = [Format::Png, Format::Jpeg, Format::Webp, Format::Pdf];

    pub fn from_ext(ext: &str) -> Option<Format> {
        match ext.to_ascii_lowercase().as_str() {
            "png" => Some(Format::Png),
            "jpg" | "jpeg" => Some(Format::Jpeg),
            "webp" => Some(Format::Webp),
            "pdf" => Some(Format::Pdf),
            _ => None,
        }
    }
}

pub const DEFAULT_TEMPLATE: &str = "{app} {date} at {time}";

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Export {
    pub format: Format,
    /// 1–100.
    pub jpeg_quality: u8,
    /// Where Save dialogs start. None: ~/Pictures/GrabThat.
    pub folder: Option<String>,
    /// Tokens: {app} {date} {time} {year} {month} {day} {w} {h}.
    pub name_template: String,
    /// Halve Retina captures (pixels ÷ display scale) when saving, exporting and copying.
    pub one_x: bool,
}

impl Default for Export {
    fn default() -> Self {
        Export { format: Format::Png, jpeg_quality: 90, folder: None, name_template: DEFAULT_TEMPLATE.into(), one_x: false }
    }
}

/// What happens once a capture is on the clipboard and in the library.
#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AfterCapture {
    /// Show the corner card.
    #[default]
    Card,
    /// Open it in the editor.
    Editor,
    /// Nothing more.
    Copy,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    pub export: Export,
    pub after_capture: AfterCapture,
    /// Shortcuts the user changed, by action id; an empty one is switched off.
    pub shortcuts: BTreeMap<String, String>,
    /// The welcome, with its practice capture, has been finished or skipped.
    pub welcomed: bool,
    /// Don't look for new versions by itself (update.rs). Off by default, so it does.
    pub update_check_off: bool,
    /// The new version the user chose to hear no more about.
    pub skipped_version: Option<String>,
    /// Keep the page's address with captures of a browser (website.rs). Needs Accessibility.
    pub save_websites: bool,
    /// Leave the shadow out of window captures. Off by default, so it's in.
    pub window_shadow_off: bool,
    /// Captures show the mouse pointer (PRD IC-13).
    pub show_pointer: bool,
    /// Letting go of a drag on the capture screen captures it straight away. Off by default, so
    /// the selection stays to be adjusted first (PRD IC-3).
    pub capture_on_release: bool,
    /// The last exact size used for a region, in pixels (PRD IC-12), offered again next time.
    pub last_size: Option<(u32, u32)>,
    /// What the menu bar panel's capture button takes: an `Action` id. None: a region.
    pub menu_kind: Option<String>,
    /// Its delay in seconds; 0 for none.
    pub menu_delay: u32,
    /// The panel has been opened before: its dots have shown what they are.
    pub menu_seen: bool,
    /// The side tab, on Windows (side.rs).
    pub side_tab: crate::side::SideTab,
}

/// Written beside the file, then swapped in, so a failed save can't lose the old one.
pub fn write_json(path: &Path, what: &impl Serialize) -> Result<(), String> {
    let tmp = path.with_extension("json-tmp");
    std::fs::write(&tmp, serde_json::to_vec_pretty(what).map_err(err)?).map_err(err)?;
    std::fs::rename(&tmp, path).map_err(err)
}

fn quick_styles_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_config_dir().map_err(err)?;
    std::fs::create_dir_all(&dir).map_err(err)?;
    Ok(dir.join("quick-styles.json"))
}

/// The Quick Styles saved in the editor (`quick-styles.json`), or null if there are none.
pub fn quick_styles(app: &AppHandle) -> Result<serde_json::Value, String> {
    read_saved(&quick_styles_path(app)?)
}

/// The settings, looks, colors and stamps, for a library file (transfer.rs). `pages` is what the
/// pages keep for themselves.
pub fn setup(app: &AppHandle, pages: BTreeMap<String, String>) -> Result<crate::transfer::Setup, String> {
    Ok(crate::transfer::Setup {
        settings: serde_json::to_value(app.state::<SettingsState>().get()).map_err(err)?,
        quick_styles: quick_styles(app)?,
        colors: colors(app)?,
        stamps: crate::stamps::list(app)?,
        pages,
    })
}

/// Makes the settings from another Mac this one's. What's about that Mac alone is left out, and
/// this Mac's own stamps stay, after the ones that came.
pub fn take_setup(app: &AppHandle, from: &crate::transfer::Setup) -> Result<(), String> {
    let mut new: Settings = serde_json::from_value(from.settings.clone()).map_err(|_| "Its settings couldn't be read")?;
    new.export.folder = new.export.folder.filter(|f| Path::new(f).is_dir());
    new.export.jpeg_quality = new.export.jpeg_quality.clamp(1, 100);
    app.state::<SettingsState>().update(|s| {
        new.welcomed = s.welcomed;
        new.skipped_version = s.skipped_version.take();
        *s = new;
    })?;
    if let Some(m) = from.quick_styles.as_object() {
        set_quick_styles(app, m)?;
    }
    if let Some(m) = from.colors.as_object() {
        set_colors(app, m)?;
    }
    let mut stamps = from.stamps.clone();
    stamps.retain(|id| crate::pasted::path(app, id).is_ok_and(|p| crate::pasted::is_stamp(id) && p.exists()));
    for id in crate::stamps::list(app)? {
        if !stamps.contains(&id) {
            stamps.push(id);
        }
    }
    crate::stamps::set(app, &stamps)
}

/// What `write_json` wrote, or null if there's no file yet.
pub fn read_saved(path: &Path) -> Result<serde_json::Value, String> {
    let bytes = match std::fs::read(path) {
        Ok(b) => b,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(serde_json::Value::Null),
        Err(e) => return Err(err(e)),
    };
    serde_json::from_slice(&bytes).or_else(|e| {
        // Damaged: kept to look into, out of the way of new ones.
        log::warn!("{} unreadable, set aside: {e}", path.display());
        std::fs::rename(path, path.with_extension("damaged.json")).map_err(err)?;
        Ok(serde_json::Value::Null)
    })
}

pub fn set_quick_styles(app: &AppHandle, styles: &serde_json::Map<String, serde_json::Value>) -> Result<(), String> {
    write_json(&quick_styles_path(app)?, styles)
}

fn colors_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(quick_styles_path(app)?.with_file_name("colors.json"))
}

/// The color picker's recent and saved colors (`colors.json`), or null if there are none.
pub fn colors(app: &AppHandle) -> Result<serde_json::Value, String> {
    read_saved(&colors_path(app)?)
}

pub fn set_colors(app: &AppHandle, colors: &serde_json::Map<String, serde_json::Value>) -> Result<(), String> {
    write_json(&colors_path(app)?, colors)
}

pub struct SettingsState {
    path: PathBuf,
    data: Mutex<Settings>,
}

impl SettingsState {
    pub fn load(app: &AppHandle) -> SettingsState {
        let path = app
            .path()
            .app_config_dir()
            .unwrap_or_else(|_| std::env::temp_dir())
            .join("settings.json");
        let data = std::fs::read(&path)
            .ok()
            .and_then(|b| serde_json::from_slice(&b).inspect_err(|e| log::warn!("settings.json unreadable: {e}")).ok())
            .unwrap_or_default();
        SettingsState { path, data: Mutex::new(data) }
    }

    pub fn get(&self) -> Settings {
        self.data.lock().unwrap().clone()
    }

    pub fn export(&self) -> Export {
        self.data.lock().unwrap().export.clone()
    }

    /// Changes the settings and saves them. If saving fails nothing changes.
    pub fn update(&self, change: impl FnOnce(&mut Settings)) -> Result<(), String> {
        let mut data = self.data.lock().unwrap();
        let mut next = data.clone();
        change(&mut next);
        if let Some(dir) = self.path.parent() {
            std::fs::create_dir_all(dir).map_err(err)?;
        }
        write_json(&self.path, &next)?;
        *data = next;
        Ok(())
    }

    pub fn set_export(&self, mut e: Export) -> Result<Export, String> {
        e.jpeg_quality = e.jpeg_quality.clamp(1, 100);
        if e.name_template.trim().is_empty() {
            e.name_template = DEFAULT_TEMPLATE.into();
        }
        e.folder = e.folder.filter(|f| !f.trim().is_empty());
        self.update(|d| d.export = e.clone())?;
        Ok(e)
    }
}

pub fn export(app: &AppHandle) -> Export {
    app.try_state::<SettingsState>().map(|s| s.export()).unwrap_or_default()
}

/// The folder Save dialogs open in.
pub fn folder(app: &AppHandle, e: &Export) -> Option<PathBuf> {
    e.folder
        .as_ref()
        .map(PathBuf::from)
        .filter(|p| p.is_dir())
        .or_else(|| app.path().picture_dir().ok().map(|p| p.join(crate::rename::PICTURES)))
}

/// Fills in the name template. The extension is added by the caller.
pub fn file_stem(template: &str, app_name: &str, when: chrono::DateTime<chrono::Local>, w: u32, h: u32) -> String {
    let app_name = app_name.trim();
    let app_name = if app_name.is_empty() { "GrabThat" } else { app_name };
    let filled = template
        .replace("{date}", &when.format("%Y-%m-%d").to_string())
        .replace("{time}", &when.format("%H.%M.%S").to_string())
        .replace("{year}", &when.format("%Y").to_string())
        .replace("{month}", &when.format("%m").to_string())
        .replace("{day}", &when.format("%d").to_string())
        .replace("{w}", &w.to_string())
        .replace("{h}", &h.to_string())
        .replace("{app}", app_name); // last: a name with "{w}" in it keeps that
    // No folder separators or characters Finder shows oddly; no leading dots (hidden files).
    let clean: String = filled.chars().map(|c| if "/:\\\n\r\t".contains(c) { '-' } else { c }).collect();
    let clean = clean.split_whitespace().collect::<Vec<_>>().join(" ");
    let clean = crate::platform::files::allowed_name(clean.trim_start_matches('.').trim().to_string());
    if clean.is_empty() { "GrabThat".into() } else { clean }
}

/// What a capture's files are named after.
pub struct Called {
    /// The name given in the Library; empty if none was.
    pub given: String,
    pub app: String,
    pub taken: chrono::DateTime<chrono::Local>,
}

impl Called {
    /// A file's name for the capture. One it was given takes the app's place in the template, and
    /// always comes with the date and time, which are added if the template has none.
    pub fn stem(&self, template: &str, w: u32, h: u32) -> String {
        if self.given.is_empty() {
            return file_stem(template, &self.app, self.taken, w, h);
        }
        let has = |t: &str| template.contains(t);
        let mut t = if has("{app}") { template.to_string() } else { format!("{{app}} {template}") };
        if !has("{date}") && !(has("{year}") && has("{month}") && has("{day}")) {
            t += " {date}";
        }
        if !has("{time}") {
            t += " at {time}";
        }
        file_stem(&t, &crate::library::file_name(&self.given), self.taken, w, h)
    }
}

/// How big a picture is meant to be, beyond its pixels (PRD ED-33).
#[derive(Clone, Copy, Debug)]
pub struct Sizing {
    /// The capture's scale: 2 for Retina.
    pub scale: f64,
    /// Pixels per inch, if the user picked it. Then it's never halved, so it prints at the size
    /// the panel says.
    pub ppi: Option<f64>,
    /// The user typed its size in pixels, so it's never halved.
    pub exact: bool,
}

impl From<f64> for Sizing {
    fn from(scale: f64) -> Self {
        Self { scale, ppi: None, exact: false }
    }
}

impl Sizing {
    fn halves(&self, e: &Export) -> bool {
        e.one_x && !self.exact && self.ppi.is_none()
    }

    /// The pixels per inch for the file. A capture shows at the size it had on screen, unless
    /// the user picked something else.
    pub fn ppi(&self, e: &Export) -> f64 {
        self.ppi.unwrap_or(if self.halves(e) { 72.0 } else { 72.0 * self.scale.max(1.0) })
    }
}

/// The image as it should leave the app: halved to 1x when asked and it came from Retina.
pub fn output_image(img: &RgbaImage, size: Sizing, e: &Export) -> Option<RgbaImage> {
    let scale = size.scale;
    if !size.halves(e) || scale <= 1.01 {
        return None;
    }
    let w = ((img.width() as f64 / scale).round() as u32).max(1);
    let h = ((img.height() as f64 / scale).round() as u32).max(1);
    Some(imageops::resize(img, w, h, imageops::FilterType::Lanczos3))
}

/// Encodes in the given format, with its pixels per inch (a WebP has no place for them).
pub fn encode(img: &RgbaImage, format: Format, e: &Export, ppi: f64) -> Result<Vec<u8>, String> {
    match format {
        Format::Png => Ok(png_with_ppi(crate::capture::encode_png(img)?, ppi)),
        Format::Jpeg => encode_jpeg(img, e.jpeg_quality, ppi),
        Format::Webp => {
            let mut out = Vec::new();
            image::codecs::webp::WebPEncoder::new_lossless(Cursor::new(&mut out))
                .write_image(img.as_raw(), img.width(), img.height(), image::ExtendedColorType::Rgba8)
                .map_err(err)?;
            Ok(out)
        }
        Format::Pdf => {
            let jpeg = encode_jpeg(img, e.jpeg_quality.max(85), ppi)?;
            let k = ppi / 72.0;
            Ok(pdf_with_jpeg(&jpeg, img.width(), img.height(), img.width() as f64 / k, img.height() as f64 / k))
        }
    }
}

/// Notes the pixels per inch in a PNG, in a `pHYs` chunk right after its header.
pub fn png_with_ppi(png: Vec<u8>, ppi: f64) -> Vec<u8> {
    /// The signature, then the header chunk: both always this long.
    const HEADER: usize = 8 + 25;
    if png.len() < HEADER {
        return png;
    }
    let per_metre = ((ppi / 0.0254).round() as u32).to_be_bytes();
    let mut chunk = b"pHYs".to_vec();
    chunk.extend_from_slice(&per_metre);
    chunk.extend_from_slice(&per_metre);
    chunk.push(1); // the unit: metres
    let mut out = Vec::with_capacity(png.len() + 21);
    out.extend_from_slice(&png[..HEADER]);
    out.extend_from_slice(&9u32.to_be_bytes());
    out.extend_from_slice(&chunk);
    out.extend_from_slice(&crc32(&chunk).to_be_bytes());
    out.extend_from_slice(&png[HEADER..]);
    out
}

/// The checksum PNG chunks end with.
fn crc32(bytes: &[u8]) -> u32 {
    !bytes.iter().fold(!0u32, |crc, b| (0..8).fold(crc ^ *b as u32, |c, _| if c & 1 == 1 { (c >> 1) ^ 0xEDB8_8320 } else { c >> 1 }))
}

/// JPEG has no alpha: composite onto white first.
pub fn encode_jpeg(img: &RgbaImage, quality: u8, ppi: f64) -> Result<Vec<u8>, String> {
    let rgb = RgbImage::from_fn(img.width(), img.height(), |x, y| {
        let p = img.get_pixel(x, y).0;
        let a = p[3] as u32;
        let mix = |c: u8| ((c as u32 * a + 255 * (255 - a)) / 255) as u8;
        image::Rgb([mix(p[0]), mix(p[1]), mix(p[2])])
    });
    let mut out = Vec::new();
    let mut encoder = JpegEncoder::new_with_quality(Cursor::new(&mut out), quality.clamp(1, 100));
    encoder.set_pixel_density(image::codecs::jpeg::PixelDensity::dpi(ppi.round().clamp(1.0, 65535.0) as u16));
    encoder
        .write_image(rgb.as_raw(), rgb.width(), rgb.height(), image::ExtendedColorType::Rgb8)
        .map_err(err)?;
    Ok(out)
}

/// A one-page PDF showing a JPEG at `page_w` × `page_h` points.
fn pdf_with_jpeg(jpeg: &[u8], px_w: u32, px_h: u32, page_w: f64, page_h: f64) -> Vec<u8> {
    let content = format!("q {page_w:.2} 0 0 {page_h:.2} 0 0 cm /Im0 Do Q");
    let objects: Vec<Vec<u8>> = vec![
        b"<< /Type /Catalog /Pages 2 0 R >>".to_vec(),
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>".to_vec(),
        format!(
            "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {page_w:.2} {page_h:.2}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>"
        )
        .into_bytes(),
        [
            format!(
                "<< /Type /XObject /Subtype /Image /Width {px_w} /Height {px_h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length {} >>\nstream\n",
                jpeg.len()
            )
            .into_bytes(),
            jpeg.to_vec(),
            b"\nendstream".to_vec(),
        ]
        .concat(),
        format!("<< /Length {} >>\nstream\n{content}\nendstream", content.len()).into_bytes(),
    ];
    let mut out = b"%PDF-1.4\n%\xE2\xE3\xCF\xD3\n".to_vec();
    let mut offsets = Vec::new();
    for (i, body) in objects.iter().enumerate() {
        offsets.push(out.len());
        out.extend_from_slice(format!("{} 0 obj\n", i + 1).as_bytes());
        out.extend_from_slice(body);
        out.extend_from_slice(b"\nendobj\n");
    }
    let xref = out.len();
    out.extend_from_slice(format!("xref\n0 {}\n0000000000 65535 f \n", objects.len() + 1).as_bytes());
    for o in offsets {
        out.extend_from_slice(format!("{o:010} 00000 n \n").as_bytes());
    }
    out.extend_from_slice(
        format!("trailer\n<< /Size {} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n", objects.len() + 1).as_bytes(),
    );
    out
}

/// Save dialog for an image: starts in the export folder, named by the template, with the
/// default format first. Writes in whichever format the chosen extension names.
pub fn save_dialog(
    app: &AppHandle,
    title: &str,
    img: &RgbaImage,
    size: Sizing,
    called: &Called,
) -> Result<Option<String>, String> {
    use tauri_plugin_dialog::DialogExt;
    let e = export(app);
    let resized = output_image(img, size, &e);
    let out = resized.as_ref().unwrap_or(img);
    let stem = called.stem(&e.name_template, out.width(), out.height());
    let mut dialog = app.dialog().file().set_title(title).set_file_name(format!("{stem}.{}", e.format.ext()));
    if let Some(dir) = folder(app, &e) {
        dialog = dialog.set_directory(dir);
    }
    // The default format's filter first, so the dialog opens on it.
    let mut order = vec![e.format];
    order.extend(Format::ALL.iter().copied().filter(|f| *f != e.format));
    for f in order {
        let exts: &[&str] = if f == Format::Jpeg { &["jpg", "jpeg"] } else { &[f.ext()] };
        dialog = dialog.add_filter(f.label(), exts);
    }
    let Some(path) = dialog.blocking_save_file().and_then(|p| p.into_path().ok()) else { return Ok(None) };
    let format = path.extension().and_then(|x| x.to_str()).and_then(Format::from_ext).unwrap_or(e.format);
    std::fs::write(&path, encode(out, format, &e, size.ppi(&e))?).map_err(err)?;
    Ok(Some(path.to_string_lossy().into_owned()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::TimeZone;

    #[test]
    fn older_settings_files_still_load_and_changes_are_kept() {
        let old: Settings = serde_json::from_str(r#"{"export":{"format":"jpeg"}}"#).unwrap();
        assert!(!old.window_shadow_off, "window captures keep their shadow");
        assert!(!old.capture_on_release, "a selection can be adjusted first");
        assert!(!old.show_pointer, "the pointer stays out until it's asked for");
        assert_eq!((old.export.format, old.after_capture, old.shortcuts.len()), (Format::Jpeg, AfterCapture::Card, 0));

        let path = std::env::temp_dir().join(format!("grabthat-settings-{}.json", std::process::id()));
        let state = SettingsState { path: path.clone(), data: Mutex::new(old) };
        state.update(|d| d.after_capture = AfterCapture::Editor).unwrap();
        state.update(|d| _ = d.shortcuts.insert("region".into(), String::new())).unwrap();
        let back: Settings = serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
        std::fs::remove_file(&path).unwrap();
        assert_eq!((back.export.format, back.after_capture), (Format::Jpeg, AfterCapture::Editor));
        assert_eq!(back.shortcuts["region"], "");
    }

    #[test]
    fn names_from_template() {
        let t = chrono::Local.with_ymd_and_hms(2026, 12, 21, 9, 5, 7).unwrap();
        assert_eq!(file_stem(DEFAULT_TEMPLATE, "Safari", t, 10, 20), "Safari 2026-12-21 at 09.05.07");
        assert_eq!(file_stem("{date}_{time}_{app}", "", t, 1, 1), "2026-12-21_09.05.07_GrabThat");
        assert_eq!(file_stem("{app}/{w}x{h}", "A:B", t, 640, 480), "A-B-640x480");
        assert_eq!(file_stem("  ..  ", "X", t, 1, 1), "GrabThat");
    }

    #[test]
    fn a_given_name_takes_the_apps_place_and_keeps_the_time() {
        let taken = chrono::Local.with_ymd_and_hms(2026, 12, 21, 9, 5, 7).unwrap();
        let called = |given: &str| Called { given: given.into(), app: "Safari".into(), taken };
        let bug = called("Card: declined, bug 41");
        assert_eq!(bug.stem(DEFAULT_TEMPLATE, 1, 1), "Card- declined, bug 41 2026-12-21 at 09.05.07");
        assert_eq!(bug.stem("{date}_{time}_{app}", 1, 1), "2026-12-21_09.05.07_Card- declined, bug 41");
        assert_eq!(bug.stem("Shot {w}x{h}", 4, 3), "Card- declined, bug 41 Shot 4x3 2026-12-21 at 09.05.07");
        assert_eq!(bug.stem("{app} {day}.{month}.{year}", 1, 1), "Card- declined, bug 41 21.12.2026 at 09.05.07");
        assert_eq!(called("{w} wide").stem("{app} {date} {time}", 9, 1), "{w} wide 2026-12-21 09.05.07");
        assert_eq!(called("").stem("{app}", 1, 1), "Safari", "one without a name follows the setting alone");
        assert!(called(&"é".repeat(200)).stem(DEFAULT_TEMPLATE, 1, 1).len() < 220);
    }

    #[test]
    fn halves_retina_only_when_asked() {
        let img = RgbaImage::new(200, 100);
        let mut e = Export::default();
        assert!(output_image(&img, 2.0.into(), &e).is_none());
        assert_eq!(Sizing::from(2.0).ppi(&e), 144.0);
        e.one_x = true;
        assert_eq!(Sizing::from(2.0).ppi(&e), 72.0);
        let typed = Sizing { scale: 2.0, ppi: Some(300.0), exact: true };
        assert!(output_image(&img, typed, &e).is_none(), "a typed size is kept");
        assert_eq!(typed.ppi(&e), 300.0);
        let dense = Sizing { scale: 2.0, ppi: Some(144.0), exact: false };
        assert!(output_image(&img, dense, &e).is_none(), "it prints at the size the panel says");
        assert_eq!(dense.ppi(&e), 144.0);
        assert_eq!(output_image(&img, 2.0.into(), &e).map(|i| i.dimensions()), Some((100, 50)));
        assert!(output_image(&img, 1.0.into(), &e).is_none());
    }

    #[test]
    fn quick_styles_are_kept_and_a_damaged_file_is_set_aside() {
        let dir = std::env::temp_dir().join(format!("grabthat-test-styles-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("quick-styles.json");
        assert!(read_saved(&path).unwrap().is_null());
        let styles = serde_json::json!({ "arrow": [{ "color": "#0A84FF", "width": 7 }] });
        write_json(&path, &styles).unwrap();
        assert_eq!(read_saved(&path).unwrap(), styles);
        std::fs::write(&path, b"{ half").unwrap();
        assert!(read_saved(&path).unwrap().is_null());
        assert!(!path.exists() && dir.join("quick-styles.damaged.json").exists());
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn encodes_every_format() {
        let img = RgbaImage::from_pixel(40, 30, image::Rgba([200, 30, 30, 255]));
        let e = Export::default();
        for f in Format::ALL {
            let bytes = encode(&img, f, &e, 144.0).unwrap();
            // Set GRABTHAT_OUT to a folder to keep the files (e.g. to open them in Preview).
            if let Ok(dir) = std::env::var("GRABTHAT_OUT") {
                std::fs::write(std::path::Path::new(&dir).join(format!("sample.{}", f.ext())), &bytes).unwrap();
            }
            match f {
                Format::Pdf => {
                    assert!(bytes.starts_with(b"%PDF-1.4") && bytes.ends_with(b"%%EOF\n"));
                    let text = String::from_utf8_lossy(&bytes);
                    assert!(text.contains("/MediaBox [0 0 20.00 15.00]"), "page is the on-screen size");
                    // Each xref offset points at its object.
                    let xref = text.rfind("xref\n").unwrap();
                    for (i, line) in text[xref..].lines().skip(3).take(5).enumerate() {
                        let off: usize = line[..10].parse().unwrap();
                        assert!(bytes[off..].starts_with(format!("{} 0 obj", i + 1).as_bytes()));
                    }
                }
                _ => {
                    let ppi: &[u8] = match f {
                        Format::Png => b"pHYs\0\0\x16\x25\0\0\x16\x25\x01", // 5669 per metre
                        Format::Jpeg => b"JFIF\0\x01\x02\x01\0\x90\0\x90",
                        _ => b"",
                    };
                    assert!(ppi.is_empty() || bytes.windows(ppi.len()).any(|w| w == ppi), "{} says 144 per inch", f.ext());
                    let back = image::load_from_memory(&bytes).unwrap();
                    assert_eq!((back.width(), back.height()), (40, 30));
                }
            }
        }
    }
}
