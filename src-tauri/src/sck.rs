//! Display capture through ScreenCaptureKit (`SCScreenshotManager`, macOS 14+).
//!
//! Replaces `CGWindowListCreateImage`, which Apple has deprecated. The API is
//! asynchronous; we block the calling (non-main) thread on a channel.

use std::sync::mpsc::sync_channel;
use std::sync::Mutex;
use std::sync::atomic::{AtomicU32, Ordering};
use std::time::{Duration, Instant};

use block2::RcBlock;
use image::RgbaImage;
use objc2::rc::Retained;
use objc2::AllocAnyThread;
use objc2_core_graphics::{kCGColorSpaceSRGB, CGDataProvider, CGImage, CGImageAlphaInfo};
use objc2_foundation::{NSArray, NSError, NSPoint, NSRect, NSSize};
use objc2_screen_capture_kit::{
    SCCaptureResolutionType, SCContentFilter, SCScreenshotManager, SCShareableContent, SCStreamConfiguration,
};

const TIMEOUT: Duration = Duration::from_secs(5);

fn message(error: *mut NSError) -> String {
    unsafe { &*error }.localizedDescription().to_string()
}

/// The display list is slow to fetch, so it is cached, fetched at launch and refreshed in the
/// background after each capture. A stale entry only costs a retry.
struct Cached(Retained<SCShareableContent>);
// SAFETY: SCShareableContent is an immutable snapshot; Apple documents it as safe to use
// from any thread.
unsafe impl Send for Cached {}

/// A window of GrabThat's to leave out of captures of the screen: the corner card, while it's
/// up, so taking several captures in a row doesn't put it in the next one. 0 for none.
static LEAVE_OUT: AtomicU32 = AtomicU32::new(0);

pub fn leave_out(window_id: u32) {
    LEAVE_OUT.store(window_id, Ordering::Relaxed);
}

static CONTENT: Mutex<Option<Cached>> = Mutex::new(None);

/// Fetches the display list now and stores it for the next capture.
pub fn prefetch() {
    let t = Instant::now();
    match fetch_shareable_content() {
        Ok(c) => {
            *CONTENT.lock().unwrap() = Some(Cached(c));
            log::info!("ScreenCaptureKit display list cached in {} ms", t.elapsed().as_millis());
        }
        Err(e) => log::warn!("could not prefetch ScreenCaptureKit displays: {e}"),
    }
}

fn cached_content(refresh: bool) -> Result<Retained<SCShareableContent>, String> {
    if !refresh
        && let Some(c) = CONTENT.lock().unwrap().as_ref()
    {
        return Ok(c.0.clone());
    }
    let c = fetch_shareable_content()?;
    *CONTENT.lock().unwrap() = Some(Cached(c.clone()));
    Ok(c)
}

fn fetch_shareable_content() -> Result<Retained<SCShareableContent>, String> {
    let (tx, rx) = sync_channel(1);
    let handler = RcBlock::new(move |content: *mut SCShareableContent, error: *mut NSError| {
        let result = if !error.is_null() {
            Err(message(error))
        } else {
            unsafe { Retained::retain(content) }.ok_or_else(|| "no shareable content".to_string())
        };
        let _ = tx.send(result);
    });
    unsafe {
        SCShareableContent::getShareableContentExcludingDesktopWindows_onScreenWindowsOnly_completionHandler(
            true, true, &handler,
        )
    };
    rx.recv_timeout(TIMEOUT)
        .map_err(|_| "ScreenCaptureKit did not list displays in time".to_string())?
}

/// Captures one display at native pixel size, without the cursor.
/// `seen` gets the picture the moment it's there, before its pixels are read, which takes a while.
pub fn capture_display(display_id: u32, width_px: u32, height_px: u32, seen: Option<Seen>) -> Result<RgbaImage, String> {
    let t = Instant::now();
    let result = capture_with(cached_content(false)?, display_id, width_px, height_px, t, seen.clone())
        .or_else(|e| {
            // The cached list may predate a display change: refresh once and retry.
            log::info!("retrying with a fresh display list ({e})");
            capture_with(cached_content(true)?, display_id, width_px, height_px, Instant::now(), seen)
        });
    // Keep the cache warm for the next capture without making this one wait.
    std::thread::spawn(prefetch);
    result
}

fn capture_with(
    mut content: Retained<SCShareableContent>,
    display_id: u32,
    width_px: u32,
    height_px: u32,
    t: Instant,
    seen: Option<Seen>,
) -> Result<RgbaImage, String> {
    let out = LEAVE_OUT.load(Ordering::Relaxed);
    let find = |c: &SCShareableContent| unsafe { c.windows() }.iter().filter(|w| out != 0 && unsafe { w.windowID() } == out).collect::<Vec<_>>();
    let mut left_out = find(&content);
    if out != 0 && left_out.is_empty() {
        // It came up after the list was made.
        content = cached_content(true)?;
        left_out = find(&content);
    }
    let display = unsafe { content.displays() }
        .iter()
        .find(|d| unsafe { d.displayID() } == display_id)
        .ok_or("display not available to ScreenCaptureKit")?;
    let t_list = t.elapsed().as_millis();

    let (img, t_shot) = unsafe {
        let filter = SCContentFilter::initWithDisplay_excludingWindows(
            SCContentFilter::alloc(),
            &display,
            &NSArray::from_retained_slice(&left_out),
        );
        let config = config();
        config.setWidth(width_px as _);
        config.setHeight(height_px as _);
        config.setShowsCursor(false);
        screenshot(&filter, &config, false, t, seen)?
    };
    log::info!(
        "SCK timing: display list {t_list} ms, screenshot {} ms, pixel convert {} ms",
        t_shot - t_list,
        t.elapsed().as_millis() - t_shot
    );
    Ok(img)
}

/// Captures the same area of a display again and again, leaving out GrabThat's own windows
/// that were on screen when it was made. For scrolling capture (PRD IC-10).
pub struct AreaGrabber {
    filter: Retained<SCContentFilter>,
    config: Retained<SCStreamConfiguration>,
}

impl AreaGrabber {
    /// `area` is in points from the display's top-left corner.
    pub fn new(display_id: u32, area: (f64, f64, f64, f64), width_px: u32, height_px: u32) -> Result<Self, String> {
        let content = cached_content(true)?;
        let me = std::process::id() as i32;
        unsafe {
            let display = content
                .displays()
                .iter()
                .find(|d| d.displayID() == display_id)
                .ok_or("display not available to ScreenCaptureKit")?;
            let own: Vec<_> = content
                .windows()
                .iter()
                .filter(|w| w.owningApplication().is_some_and(|a| a.processID() == me))
                .collect();
            let filter = SCContentFilter::initWithDisplay_excludingWindows(
                SCContentFilter::alloc(),
                &display,
                &NSArray::from_retained_slice(&own),
            );
            let config = config();
            config.setSourceRect(NSRect::new(NSPoint::new(area.0, area.1), NSSize::new(area.2, area.3)));
            config.setWidth(width_px as _);
            config.setHeight(height_px as _);
            config.setShowsCursor(false);
            Ok(AreaGrabber { filter, config })
        }
    }

    pub fn grab(&self) -> Result<RgbaImage, String> {
        screenshot(&self.filter, &self.config, false, Instant::now(), None).map(|(img, _)| img)
    }
}

/// What every screenshot starts from. In sRGB, as everything that shows or saves the pictures
/// takes them to be: left alone they come in the display's own colors, a little washed out, and
/// the frozen screen didn't match the live one.
fn config() -> Retained<SCStreamConfiguration> {
    unsafe {
        let config = SCStreamConfiguration::new();
        config.setColorSpaceName(kCGColorSpaceSRGB);
        config
    }
}

/// A screenshot as macOS made it.
pub struct Shot(pub Retained<CGImage>);
// SAFETY: a CGImage doesn't change once made, and can be used from any thread.
unsafe impl Send for Shot {}
/// What to do with a screenshot as soon as it's there. Called from another thread.
pub type Seen = std::sync::Arc<dyn Fn(Shot) + Send + Sync>;

/// Runs one screenshot and waits for it. Returns the image and when it arrived (ms after `t`).
fn screenshot(
    filter: &SCContentFilter,
    config: &SCStreamConfiguration,
    keep_alpha: bool,
    t: Instant,
    seen: Option<Seen>,
) -> Result<(RgbaImage, u128), String> {
    let (tx, rx) = sync_channel(1);
    let handler = RcBlock::new(move |image: *mut CGImage, error: *mut NSError| {
        let result = if !error.is_null() {
            Err(message(error))
        } else {
            let t_shot = t.elapsed().as_millis();
            unsafe { Retained::retain(image) }
                .ok_or_else(|| "ScreenCaptureKit returned no image".to_string())
                .inspect(|img| {
                    if let Some(seen) = &seen {
                        seen(Shot(img.clone()));
                    }
                })
                .and_then(|img| to_rgba(&img, keep_alpha))
                .map(|img| (img, t_shot))
        };
        let _ = tx.send(result);
    });
    unsafe {
        SCScreenshotManager::captureImageWithFilter_configuration_completionHandler(filter, config, Some(&handler));
    }
    rx.recv_timeout(TIMEOUT)
        .map_err(|_| "ScreenCaptureKit did not return a screenshot in time".to_string())?
}

/// Captures one window by its window number, on its own: nothing in front of it shows,
/// the background is transparent, and with `shadow` its drop shadow is included (PRD IC-4).
pub fn capture_window(window_id: u32, shadow: bool) -> Result<RgbaImage, String> {
    let t = Instant::now();
    // Windows come and go, so use a fresh list rather than the cached one.
    let content = cached_content(true)?;
    let window = unsafe { content.windows() }
        .iter()
        .find(|w| unsafe { w.windowID() } == window_id)
        .ok_or("that window is no longer available")?;
    let filter = unsafe { SCContentFilter::initWithDesktopIndependentWindow(SCContentFilter::alloc(), &window) };
    let (w, h) = unsafe {
        let info = SCShareableContent::infoForFilter(&filter);
        let rect = info.contentRect();
        let scale = info.pointPixelScale() as f64;
        (rect.size.width * scale, rect.size.height * scale)
    };
    let shoot = |w: f64, h: f64| unsafe {
        let config = config();
        config.setWidth(w.round() as _);
        config.setHeight(h.round() as _);
        config.setShowsCursor(false);
        config.setCaptureResolution(SCCaptureResolutionType::Best);
        config.setIgnoreShadowsSingleWindow(!shadow);
        config.setShouldBeOpaque(false);
        screenshot(&filter, &config, true, t, None).map(|(img, _)| img)
    };
    let mut img = shoot(w, h)?;
    if shadow {
        // The content size covers the window only, so the shadow gets squeezed in by
        // shrinking the window. Measure how much, and shoot again big enough for both.
        if let Some((_, _, ow, oh)) = opaque_box(&img) {
            let (kx, ky) = (w / ow as f64, h / oh as f64);
            // A shadow only adds a margin. Much more than that means the window is mostly
            // see-through (a HUD, a translucent terminal), so the opaque box says nothing about
            // the shadow; scaling by it could ask for a huge picture. Keep the first shot then.
            const MAX_GROWTH: f64 = 1.6;
            if kx > MAX_GROWTH || ky > MAX_GROWTH {
                log::info!("window {window_id}: mostly translucent ({kx:.2}x, {ky:.2}x), shadow not re-measured");
            } else if kx > 1.01 || ky > 1.01 {
                img = shoot(w * kx, h * ky)?;
            }
        }
    }
    log::info!("window {window_id} captured {}x{} in {} ms", img.width(), img.height(), t.elapsed().as_millis());
    Ok(img)
}

/// How round a window's corners are, in points: top left, top right, bottom right, bottom left.
/// macOS doesn't say, and they differ from window to window, so they're measured on a small
/// picture of the window by how much of each corner is see-through.
pub fn window_corners(window_id: u32) -> Result<[f64; 4], String> {
    let t = Instant::now();
    let find = |c: &SCShareableContent| unsafe { c.windows() }.iter().find(|w| unsafe { w.windowID() } == window_id);
    let window = match find(&*cached_content(false)?) {
        Some(w) => w,
        None => find(&*cached_content(true)?).ok_or("that window is no longer available")?,
    };
    let img = unsafe {
        let filter = SCContentFilter::initWithDesktopIndependentWindow(SCContentFilter::alloc(), &window);
        let size = SCShareableContent::infoForFilter(&filter).contentRect().size;
        let config = config();
        // A pixel a point is enough: half-covered pixels count as half.
        config.setWidth(size.width.round() as _);
        config.setHeight(size.height.round() as _);
        config.setShowsCursor(false);
        config.setIgnoreShadowsSingleWindow(true);
        config.setShouldBeOpaque(false);
        screenshot(&filter, &config, true, t, None)?.0
    };
    let corners = corners_of(&img);
    log::info!("window {window_id} has corners of {corners:?} pt, measured in {} ms", t.elapsed().as_millis());
    Ok(corners)
}

/// The radius of each corner of a picture of a window: a round corner leaves out
/// `(1 - pi / 4) * r * r` of its square.
fn corners_of(img: &RgbaImage) -> [f64; 4] {
    let (w, h) = img.dimensions();
    let side = 40.min(w / 2).min(h / 2);
    if side == 0 {
        return [0.0; 4];
    }
    [(false, false), (true, false), (true, true), (false, true)].map(|(right, bottom)| {
        let alpha = |x: u32, y: u32| img.get_pixel(if right { w - 1 - x } else { x }, if bottom { h - 1 - y } else { y })[3] as f64;
        // Some windows are see-through all over.
        let full = alpha(side - 1, side - 1);
        if full < 8.0 {
            return 0.0;
        }
        // How much of a row is see-through, from the side in to where the window starts: there can
        // be see-through parts inside. Some windows also have a clear strip along a side or the
        // top, which isn't part of the corner.
        let clear = |at: &dyn Fn(u32) -> f64| (0..side).map(|i| 1.0 - (at(i) / full).min(1.0)).take_while(|g| *g > 0.1).sum::<f64>();
        let strip = clear(&|x| alpha(x, side - 1));
        let above = clear(&|y| alpha(side - 1, y)).round() as u32;
        let gone: f64 = (above..side).map(|y| clear(&|x| alpha(x, y))).filter(|g| *g > strip + 0.1).sum();
        let r = (gone / (1.0 - std::f64::consts::FRAC_PI_4)).sqrt();
        // Less is a stray pixel, not a corner.
        if r < 2.0 { 0.0 } else { (r * 2.0).round() / 2.0 }.min(side as f64)
    })
}

/// The box (x, y, width, height) around the fully opaque pixels (the window without its
/// shadow), or None if there are none.
pub fn opaque_box(img: &RgbaImage) -> Option<(u32, u32, u32, u32)> {
    let (mut x0, mut y0, mut x1, mut y1) = (u32::MAX, u32::MAX, 0, 0);
    for (x, y, p) in img.enumerate_pixels() {
        if p[3] == 255 {
            x0 = x0.min(x);
            y0 = y0.min(y);
            x1 = x1.max(x);
            y1 = y1.max(y);
        }
    }
    (x0 <= x1).then(|| (x0, y0, x1 - x0 + 1, y1 - y0 + 1))
}

/// Copies an 8-bit CGImage into a tightly packed RGBA buffer. With `keep_alpha` the
/// transparency is kept (window shadows); otherwise the image is made opaque.
fn to_rgba(image: &CGImage, keep_alpha: bool) -> Result<RgbaImage, String> {
    let width = CGImage::width(Some(image));
    let height = CGImage::height(Some(image));
    let stride = CGImage::bytes_per_row(Some(image));
    if CGImage::bits_per_component(Some(image)) != 8 || CGImage::bits_per_pixel(Some(image)) != 32 {
        return Err("unexpected screenshot pixel format".into());
    }
    let data = CGDataProvider::data(CGImage::data_provider(Some(image)).as_deref())
        .ok_or("could not read screenshot pixels")?
        .to_vec();

    // ScreenCaptureKit hands back 32-bit little-endian BGRA (alpha first in big-endian terms).
    let alpha = CGImage::alpha_info(Some(image));
    let bgra = !matches!(
        alpha,
        CGImageAlphaInfo::PremultipliedLast | CGImageAlphaInfo::Last | CGImageAlphaInfo::NoneSkipLast
    );

    let mut out = Vec::with_capacity(width * height * 4);
    for row in data.chunks_exact(stride).take(height) {
        out.extend_from_slice(&row[..width * 4]);
    }
    let premultiplied = matches!(
        alpha,
        CGImageAlphaInfo::PremultipliedFirst | CGImageAlphaInfo::PremultipliedLast
    );
    for px in out.as_chunks_mut::<4>().0 {
        if bgra {
            px.swap(0, 2);
        }
        if !keep_alpha {
            px[3] = 255;
        } else if premultiplied && px[3] > 0 && px[3] < 255 {
            // PNG and the clipboard expect straight alpha.
            let a = px[3] as u32;
            for c in &mut px[..3] {
                *c = ((*c as u32 * 255 + a / 2) / a).min(255) as u8;
            }
        }
    }
    RgbaImage::from_raw(width as u32, height as u32, out).ok_or_else(|| "bad screenshot buffer".into())
}

#[cfg(test)]
mod tests {
    #[test]
    fn measures_round_corners() {
        // A window with corners of 26, 10, 0 and 16 points, half see-through.
        let (w, h, r) = (300u32, 200u32, [26.0f64, 10.0, 0.0, 16.0]);
        let img = image::RgbaImage::from_fn(w, h, |x, y| {
            let mut inside = 0;
            for s in 0..64 {
                let (px, py) = (x as f64 + ((s % 8) as f64 + 0.5) / 8.0, y as f64 + ((s / 8) as f64 + 0.5) / 8.0);
                let (right, bottom) = (px > w as f64 / 2.0, py > h as f64 / 2.0);
                let r = r[match (right, bottom) { (false, false) => 0, (true, false) => 1, (true, true) => 2, (false, true) => 3 }];
                let dx = r - if right { w as f64 - px } else { px };
                let dy = r - if bottom { h as f64 - py } else { py };
                inside += (dx <= 0.0 || dy <= 0.0 || dx.hypot(dy) <= r) as u32;
            }
            image::Rgba([0, 0, 0, (inside * 2) as u8])
        });
        for (got, want) in super::corners_of(&img).iter().zip(r) {
            assert!((got - want).abs() <= 0.5, "{got} is not {want}");
        }
        assert_eq!(super::corners_of(&image::RgbaImage::new(0, 0)), [0.0; 4]);
    }

    /// Measures the windows on screen. Needs Screen Recording permission, as below.
    #[test]
    #[ignore]
    fn measures_windows() {
        for w in crate::macos::list_windows().iter().take(8) {
            let t = std::time::Instant::now();
            println!("{:>5.0}x{:<5.0} {:<20} {:?} {} ms", w.w, w.h, w.app, super::window_corners(w.id), t.elapsed().as_millis());
        }
    }

    /// Captures the frontmost window on screen, with and without its shadow. Needs Screen
    /// Recording permission for whatever runs it:
    /// `cargo test --lib captures_front_window -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn captures_front_window() {
        // Set GRABTHAT_OUT to a folder to also save the images.
        let out = std::env::var("GRABTHAT_OUT").ok().map(std::path::PathBuf::from);
        let wins = crate::macos::list_windows();
        for w in wins.iter().take(6) {
            println!("{:>6} {:>5.0},{:>5.0} {:>5.0}x{:<5.0} {} — {}", w.id, w.x, w.y, w.w, w.h, w.app, w.title);
        }
        let front = wins.first().expect("no windows on screen");
        for shadow in [true, false] {
            let img = super::capture_window(front.id, shadow).unwrap();
            let clear = img.pixels().filter(|p| p[3] == 0).count();
            let (_, _, ow, oh) = super::opaque_box(&img).unwrap();
            println!(
                "shadow={shadow}: {}x{} px, window itself {ow}x{oh} px, for a {}x{} pt window, {clear} clear pixels",
                img.width(), img.height(), front.w, front.h
            );
            if let Some(out) = &out {
                img.save(out.join(format!("window-shadow-{shadow}.png"))).unwrap();
            }
        }
    }
}
