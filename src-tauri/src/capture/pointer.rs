//! The mouse pointer in captures (PRD IC-13). Screens are grabbed without it and it's kept as
//! a picture of its own: copies, the card and pins show it in place, and in the editor it's an
//! object that can be moved, resized or deleted. The file in the library stays as grabbed.

use std::sync::Arc;

use image::{imageops, Rgba, RgbaImage};
use tauri::{AppHandle, Manager};

use crate::util::err;

/// The pointer as it was at one moment, in global points.
#[derive(Clone)]
pub struct Pointer {
    pub image: Arc<RgbaImage>,
    /// The spot it points with (an arrow's tip).
    pub tip: (f64, f64),
    /// Its picture's top-left corner and size.
    pub rect: (f64, f64, f64, f64),
}

/// The pointer on a capture: where its picture goes, in the capture's pixels.
#[derive(Clone)]
pub struct Placed {
    pub image: Arc<RgbaImage>,
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

impl Pointer {
    /// The pointer right now. None if macOS doesn't say.
    pub fn now() -> Option<Pointer> {
        #[cfg(target_os = "macos")]
        let (image, (x, y), (hx, hy), (w, h)) = crate::macos::pointer()?;
        #[cfg(target_os = "macos")]
        return Some(Pointer { image: Arc::new(image), tip: (x, y), rect: (x - hx, y - hy, w, h) });
        #[cfg(not(target_os = "macos"))]
        None
    }

    /// The pointer right now, if the user wants it in captures.
    pub fn wanted(app: &AppHandle) -> Option<Pointer> {
        if show(app) { Pointer::now() } else { None }
    }

    /// Where it goes on a capture of `area` (global points) at `scale` pixels per point, whose
    /// top-left corner is at `origin` in the image. None if it points somewhere else.
    pub fn on(&self, area: (f64, f64, f64, f64), scale: f64, origin: (f64, f64)) -> Option<Placed> {
        let (ax, ay, aw, ah) = area;
        let (tx, ty) = self.tip;
        if tx < ax || ty < ay || tx >= ax + aw || ty >= ay + ah {
            return None;
        }
        let (x, y, w, h) = self.rect;
        Some(Placed {
            image: self.image.clone(),
            x: ((x - ax) * scale + origin.0).round(),
            y: ((y - ay) * scale + origin.1).round(),
            w: (w * scale).round().max(1.0),
            h: (h * scale).round().max(1.0),
        })
    }
}

/// Whether captures show the pointer.
pub fn show(app: &AppHandle) -> bool {
    app.state::<crate::settings::SettingsState>().get().show_pointer
}

impl Placed {
    /// A copy of `under` with the pointer on it.
    pub fn drawn_on(&self, under: &RgbaImage) -> RgbaImage {
        let mut out = under.clone();
        // Colours are weighed by how solid they are, or the clear black around the pointer
        // would darken its edge as it's resized.
        let mut weighed = (*self.image).clone();
        for p in weighed.pixels_mut() {
            let a = p[3] as u32;
            for c in &mut p.0[..3] {
                *c = ((*c as u32 * a + 127) / 255) as u8;
            }
        }
        let small = imageops::resize(&weighed, self.w as u32, self.h as u32, imageops::FilterType::Triangle);
        for (sx, sy, s) in small.enumerate_pixels() {
            let (x, y) = (self.x as i64 + sx as i64, self.y as i64 + sy as i64);
            if s[3] == 0 || x < 0 || y < 0 || x >= out.width() as i64 || y >= out.height() as i64 {
                continue;
            }
            let d = out.get_pixel_mut(x as u32, y as u32);
            *d = over(*s, *d);
        }
        out
    }

    /// The editor document that has just the pointer in it: a pasted picture. It's marked as
    /// cropped, so one that hangs over the edge doesn't make the page bigger.
    pub fn document(&self, picture: &str) -> serde_json::Value {
        serde_json::json!({
            "anns": [{
                "id": "pointer", "type": "picture", "picture": picture,
                "x": self.x, "y": self.y, "w": self.w, "h": self.h,
                "iw": self.image.width(), "ih": self.image.height(),
                "opacity": 1, "shadow": false,
            }],
            "cropped": ["pointer"],
        })
    }

    /// Adds it to a capture in the library, with a preview that shows it. `finished` is the
    /// capture with the pointer drawn on.
    pub fn keep(&self, app: &AppHandle, lib: &crate::library::Library, id: i64, finished: &RgbaImage) -> Result<(), String> {
        let picture = crate::pasted::store(app, &self.image)?;
        let (w, h) = crate::util::fit(finished.width(), finished.height(), crate::library::THUMB_W, crate::library::THUMB_H);
        let preview = super::encode_png_fast(&imageops::thumbnail(finished, w, h))?;
        std::fs::write(lib.edited_thumb_path(id), preview).map_err(err)?;
        lib.set_doc(id, Some(&self.document(&picture).to_string()))
    }
}

/// A pixel already weighed by its opacity, over one that isn't.
fn over(s: Rgba<u8>, d: Rgba<u8>) -> Rgba<u8> {
    let (sa, da) = (s[3] as f64 / 255.0, d[3] as f64 / 255.0);
    let a = sa + da * (1.0 - sa);
    if a <= 0.0 {
        return d;
    }
    let mix = |i: usize| ((s[i] as f64 + d[i] as f64 * da * (1.0 - sa)) / a).round().min(255.0) as u8;
    Rgba([mix(0), mix(1), mix(2), (a * 255.0).round() as u8])
}

#[cfg(test)]
mod tests {
    use super::*;

    const RED: Rgba<u8> = Rgba([255, 0, 0, 255]);

    fn pointer(image: RgbaImage) -> Pointer {
        // An 8 pt picture that points with the spot 2 pt in from its corner, at (110, 60).
        Pointer { image: Arc::new(image), tip: (110.0, 60.0), rect: (108.0, 58.0, 8.0, 8.0) }
    }

    #[test]
    fn it_lands_on_the_same_spot_of_the_capture() {
        let p = pointer(RgbaImage::from_pixel(32, 32, RED));
        let on = p.on((100.0, 50.0, 40.0, 40.0), 2.0, (0.0, 0.0)).unwrap();
        assert_eq!((on.x, on.y, on.w, on.h), (16.0, 16.0, 16.0, 16.0));
        // A window's shadow puts the window further in.
        let on = p.on((100.0, 50.0, 40.0, 40.0), 2.0, (30.0, 20.0)).unwrap();
        assert_eq!((on.x, on.y), (46.0, 36.0));
        // Overlapping isn't enough: it has to point at the area.
        assert!(p.on((111.0, 50.0, 40.0, 40.0), 2.0, (0.0, 0.0)).is_none());
        assert!(p.on((0.0, 0.0, 110.0, 200.0), 2.0, (0.0, 0.0)).is_none());
    }

    #[test]
    fn it_is_drawn_in_place_without_a_dark_edge_and_cut_at_the_side() {
        // White on the left half, clear (black) on the right.
        let half = RgbaImage::from_fn(32, 32, |x, _| if x < 16 { Rgba([255, 255, 255, 255]) } else { Rgba([0, 0, 0, 0]) });
        let on = pointer(half).on((100.0, 50.0, 40.0, 40.0), 2.0, (0.0, 0.0)).unwrap();
        let white = RgbaImage::from_pixel(80, 80, Rgba([255, 255, 255, 255]));
        assert!(on.drawn_on(&white).pixels().all(|p| *p == Rgba([255, 255, 255, 255])), "no darker edge");

        let solid = pointer(RgbaImage::from_pixel(32, 32, RED));
        let out = solid.on((100.0, 50.0, 12.0, 12.0), 2.0, (0.0, 0.0)).unwrap().drawn_on(&RgbaImage::new(24, 24));
        assert_eq!((*out.get_pixel(15, 15), *out.get_pixel(16, 16), *out.get_pixel(23, 23)), (Rgba([0; 4]), RED, RED));
    }

    /// The real pointer, drawn on a gray picture: set GRABTHAT_OUT to a folder to see it.
    /// `cargo test --lib real_pointer -- --ignored --nocapture`
    #[test]
    #[ignore]
    #[cfg(target_os = "macos")]
    fn real_pointer() {
        let t = std::time::Instant::now();
        let p = Pointer::now().expect("macOS gave no pointer");
        println!("{:?} at {:?}, picture {:?}, {} ms", p.rect, p.tip, p.image.dimensions(), t.elapsed().as_millis());
        let (x, y) = p.tip;
        let on = p.on((x - 50.0, y - 50.0, 100.0, 100.0), 2.0, (0.0, 0.0)).unwrap();
        let out = on.drawn_on(&RgbaImage::from_pixel(200, 200, Rgba([120, 140, 160, 255])));
        if let Ok(dir) = std::env::var("GRABTHAT_OUT") {
            out.save(std::path::Path::new(&dir).join("pointer.png")).unwrap();
        }
    }

    #[test]
    fn its_document_keeps_the_picture_and_the_page_size() {
        let on = pointer(RgbaImage::new(32, 32)).on((100.0, 50.0, 40.0, 40.0), 2.0, (0.0, 0.0)).unwrap();
        let doc = on.document("p1");
        assert_eq!(crate::pasted::used_by(&doc), ["p1"]);
        assert_eq!(doc["cropped"][0], doc["anns"][0]["id"]);
    }
}
