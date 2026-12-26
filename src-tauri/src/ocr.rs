//! On-device text recognition with Apple Vision (PRD OC-1, OC-2). Nothing leaves the Mac.
//!
//! Vision's models take about 90 MB and are never unloaded, so it runs in a second GrabThat
//! process (`helper`) that ends a minute after it was last needed.

use image::RgbaImage;
#[cfg(target_os = "macos")]
use objc2::{AnyThread, runtime::AnyObject};
#[cfg(target_os = "macos")]
use objc2_core_graphics::{
    CGBitmapInfo, CGColorRenderingIntent, CGColorSpace, CGDataProvider, CGImage, CGImageAlphaInfo,
};
#[cfg(target_os = "macos")]
use objc2_foundation::{NSArray, NSDictionary};
#[cfg(target_os = "macos")]
use objc2_vision::{
    VNImageOption, VNImageRequestHandler, VNRecognizeTextRequest, VNRequest, VNRequestTextRecognitionLevel,
};

/// Who's waiting for the text. Each has a helper of its own, so Grab Text never waits for the
/// library to finish reading a capture.
#[derive(Clone, Copy, Debug)]
pub enum For {
    Person,
    Library,
}

/// Loads text recognition for a person who's about to need it.
pub fn prepare() {
    #[cfg(target_os = "macos")]
    std::thread::spawn(helper::warm);
}

/// One recognised line, with its box in image pixels (top-left origin).
#[derive(Clone, Debug, serde::Serialize, serde::Deserialize)]
pub struct Line {
    pub text: String,
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

/// Text recognition isn't wired up on other platforms yet (Windows has Windows.Media.Ocr).
#[cfg(not(target_os = "macos"))]
pub fn recognize(_img: &RgbaImage, _who: For) -> Result<Vec<Line>, String> {
    Err("Grab Text is only available on macOS so far".into())
}

/// Recognises the text in an image. Synchronous; takes ~100–600 ms depending on size, so
/// call it off the main thread.
#[cfg(target_os = "macos")]
pub fn recognize(img: &RgbaImage, who: For) -> Result<Vec<Line>, String> {
    helper::ask(who, helper::LINES, img).unwrap_or_else(|| recognize_here(img))
}

#[cfg(target_os = "macos")]
fn recognize_here(img: &RgbaImage) -> Result<Vec<Line>, String> {
    let mut lines = Vec::new();
    run(img, |line, _, _| lines.push(line))?;
    Ok(lines)
}

/// A piece of sensitive text found in an image (smart redact, PRD ED-17), boxed in image
/// pixels with a top-left origin.
#[derive(Clone, Debug, serde::Serialize, serde::Deserialize)]
pub struct Found {
    pub kind: crate::redact::Kind,
    pub text: String,
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

#[cfg(not(target_os = "macos"))]
pub fn find_sensitive(_img: &RgbaImage) -> Result<Vec<Found>, String> {
    Err("Smart redact is only available on macOS so far".into())
}

/// Recognises the text and returns each sensitive match with its own box. Vision boxes the
/// exact characters (`boundingBoxForRange:`); if it can't, the box is estimated from the
/// match's place in its line.
#[cfg(target_os = "macos")]
pub fn find_sensitive(img: &RgbaImage) -> Result<Vec<Found>, String> {
    helper::ask(For::Person, helper::SENSITIVE, img).unwrap_or_else(|| find_sensitive_here(img))
}

#[cfg(target_os = "macos")]
fn find_sensitive_here(img: &RgbaImage) -> Result<Vec<Found>, String> {
    let mut out = Vec::new();
    run(img, |line, text, piece| {
        for hit in crate::redact::find(&line.text) {
            let (x, y, w, h) = range_box(text, &line.text, &hit.range, img.width() as f64, piece)
                .unwrap_or_else(|| {
                    let n = line.text.chars().count().max(1) as f64;
                    let a = line.text[..hit.range.start].chars().count() as f64 / n;
                    let b = line.text[..hit.range.end].chars().count() as f64 / n;
                    (line.x + line.w * a, line.y, line.w * (b - a), line.h)
                });
            out.push(Found { kind: hit.kind, text: line.text[hit.range.clone()].to_string(), x, y, w, h });
        }
    })?;
    Ok(out)
}

/// Vision's box for a byte range of a recognised string, in image pixels (top-left origin).
#[cfg(target_os = "macos")]
fn range_box(
    text: &objc2_vision::VNRecognizedText,
    s: &str,
    range: &std::ops::Range<usize>,
    w: f64,
    piece: Piece,
) -> Option<(f64, f64, f64, f64)> {
    use objc2::msg_send;
    use objc2::rc::Retained;
    use objc2_foundation::{NSError, NSRange};
    use objc2_vision::VNRectangleObservation;
    // NSString ranges count UTF-16 units.
    let start = s[..range.start].encode_utf16().count();
    let len = s[range.clone()].encode_utf16().count();
    let r: Result<Retained<VNRectangleObservation>, Retained<NSError>> =
        unsafe { msg_send![text, boundingBoxForRange: NSRange::new(start, len), error: _] };
    let b = unsafe { r.ok()?.boundingBox() };
    let h = piece.h as f64;
    let y = piece.y as f64 + (1.0 - b.origin.y - b.size.height) * h;
    Some((b.origin.x * w, y, b.size.width * w, b.size.height * h))
}

/// A band of rows of an image, read on its own.
#[derive(Clone, Copy, Debug, PartialEq)]
struct Piece {
    y: usize,
    h: usize,
}

/// Vision shrinks what it reads, so it finds nothing in a very tall image (a scrolling
/// capture). Those are read in pieces that overlap, so no line is only ever seen cut in half.
fn pieces(w: usize, h: usize) -> Vec<Piece> {
    let size = (w * 3 / 2).max(2400);
    if h <= size * 3 / 2 {
        return vec![Piece { y: 0, h }];
    }
    let mut out = Vec::new();
    let mut y = 0;
    loop {
        if y + size >= h {
            out.push(Piece { y: h - size, h: size });
            return out;
        }
        out.push(Piece { y, h: size });
        y += size - OVERLAP;
    }
}

const OVERLAP: usize = 240;

/// Runs Vision over an image and calls `visit` with each recognised line, its best text
/// candidate and the piece it was read from (for boxing parts of the line).
#[cfg(target_os = "macos")]
fn run(img: &RgbaImage, mut visit: impl FnMut(Line, &objc2_vision::VNRecognizedText, Piece)) -> Result<(), String> {
    let (w, h) = (img.width() as usize, img.height() as usize);
    if w == 0 || h == 0 {
        return Ok(());
    }
    let all = pieces(w, h);
    for (i, &p) in all.iter().enumerate() {
        // Each line counts for the piece that holds its middle, split halfway down the overlap.
        let from = if i == 0 { 0 } else { (p.y + all[i - 1].y + all[i - 1].h) / 2 };
        let to = all.get(i + 1).map_or(h, |n| (n.y + p.y + p.h) / 2);
        run_piece(&img.as_raw()[p.y * w * 4..(p.y + p.h) * w * 4], w, p, &mut |line, text| {
            let mid = line.y + line.h / 2.0;
            if all.len() == 1 || (mid >= from as f64 && mid < to as f64) {
                visit(line, text, p);
            }
        })?;
    }
    Ok(())
}

/// Runs Vision over one piece, given its pixels. Lines come back in whole-image pixels.
///
/// Inside its own autorelease pool: this runs on long-lived worker threads (the library's
/// lives as long as the app), where nothing else would ever drain what Vision autoreleases.
/// Draining before returning also means nothing that might still point at `raw` outlives it.
#[cfg(target_os = "macos")]
fn run_piece(
    raw: &[u8],
    w: usize,
    piece: Piece,
    visit: &mut dyn FnMut(Line, &objc2_vision::VNRecognizedText),
) -> Result<(), String> {
    objc2::rc::autoreleasepool(|_| run_piece_in_pool(raw, w, piece, visit))
}

#[cfg(target_os = "macos")]
fn run_piece_in_pool(
    raw: &[u8],
    w: usize,
    piece: Piece,
    visit: &mut dyn FnMut(Line, &objc2_vision::VNRecognizedText),
) -> Result<(), String> {
    let h = piece.h;
    // SAFETY: the provider borrows `raw` without a release callback; `raw` outlives the
    // image and the request handler, which are dropped (and the request finished) before
    // this function returns.
    let provider = unsafe { CGDataProvider::with_data(std::ptr::null_mut(), raw.as_ptr().cast(), raw.len(), None) }
        .ok_or("could not wrap image data")?;
    let space = CGColorSpace::new_device_rgb().ok_or("no RGB color space")?;
    let cg = unsafe {
        CGImage::new(
            w,
            h,
            8,
            32,
            w * 4,
            Some(&space),
            CGBitmapInfo(CGImageAlphaInfo::NoneSkipLast.0),
            Some(&provider),
            std::ptr::null(),
            false,
            CGColorRenderingIntent::RenderingIntentDefault,
        )
    }
    .ok_or("could not create image")?;

    let request = VNRecognizeTextRequest::new();
    request.setRecognitionLevel(VNRequestTextRecognitionLevel::Accurate);
    request.setUsesLanguageCorrection(true);
    request.setAutomaticallyDetectsLanguage(true);

    let options = NSDictionary::<VNImageOption, AnyObject>::new();
    let handler = unsafe { VNImageRequestHandler::initWithCGImage_options(VNImageRequestHandler::alloc(), &cg, &options) };
    let as_request: &VNRequest = &request;
    handler
        .performRequests_error(&NSArray::from_slice(&[as_request]))
        .map_err(|e| e.localizedDescription().to_string())?;

    if let Some(results) = request.results() {
        for obs in results.iter() {
            let Some(best) = obs.topCandidates(1).firstObject() else { continue };
            let text = best.string().to_string();
            if text.trim().is_empty() {
                continue;
            }
            // Vision boxes are normalised with a bottom-left origin.
            let b = unsafe { obs.boundingBox() };
            let line = Line {
                text,
                x: b.origin.x * w as f64,
                y: piece.y as f64 + (1.0 - b.origin.y - b.size.height) * h as f64,
                w: b.size.width * w as f64,
                h: b.size.height * h as f64,
            };
            visit(line, &best);
        }
    }
    Ok(())
}

/// The second process, and talking to it. It gets a kind of question, a size and the pixels, and
/// answers with JSON, one after another until GrabThat hangs up.
pub mod helper {
    use std::io::{BufReader, Read, Write};
    use std::process::{Child, ChildStdin, ChildStdout, Command, Stdio};
    use std::sync::Mutex;
    use std::time::Duration;

    use image::RgbaImage;
    use serde::de::DeserializeOwned;

    use super::For;

    /// The argument that starts GrabThat as the helper.
    pub const ARG: &str = "--read-text";
    pub const LINES: u8 = 0;
    pub const SENSITIVE: u8 = 1;
    /// How long one stays after its last answer. Nobody waits for the library's, which reads new
    /// captures in the background; it only has to last through a few taken in a row.
    const fn kept_for(who: For) -> Duration {
        Duration::from_secs(match who {
            For::Person => 60,
            For::Library => 10,
        })
    }

    struct Helper {
        child: Child,
        to: Option<ChildStdin>,
        from: BufReader<ChildStdout>,
    }

    /// Hangs up, which ends it, and clears it away.
    impl Drop for Helper {
        fn drop(&mut self) {
            self.to = None;
            let _ = self.child.wait();
        }
    }

    struct Slot {
        helper: Option<Helper>,
        /// Questions so far, so only the newest wait ends it.
        turn: u64,
    }

    static SLOTS: [Mutex<Slot>; 2] = [const { Mutex::new(Slot { helper: None, turn: 0 }) }; 2];

    impl Helper {
        fn start() -> std::io::Result<Helper> {
            let mut child = Command::new(std::env::current_exe()?).arg(ARG).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null()).spawn()?;
            let (to, from) = (child.stdin.take(), child.stdout.take().expect("piped"));
            Ok(Helper { child, to, from: BufReader::new(from) })
        }

        fn ask(&mut self, kind: u8, img: &RgbaImage) -> std::io::Result<Vec<u8>> {
            let to = self.to.as_mut().expect("open until it's dropped");
            to.write_all(&[kind])?;
            to.write_all(&img.width().to_le_bytes())?;
            to.write_all(&img.height().to_le_bytes())?;
            to.write_all(img.as_raw())?;
            to.flush()?;
            let mut answer = vec![0; number(&mut self.from)? as usize];
            self.from.read_exact(&mut answer)?;
            Ok(answer)
        }
    }

    fn number(from: &mut impl Read) -> std::io::Result<u32> {
        let mut n = [0; 4];
        from.read_exact(&mut n)?;
        Ok(u32::from_le_bytes(n))
    }

    /// Its answer, or nothing if there's no helper to be had: then it's done in this process.
    pub fn ask<T: DeserializeOwned>(who: For, kind: u8, img: &RgbaImage) -> Option<Result<T, String>> {
        if cfg!(test) {
            return None; // the tests' program isn't GrabThat
        }
        let mut slot = SLOTS[who as usize].lock().unwrap();
        let answer = (|| {
            if slot.helper.is_none() {
                slot.helper = Some(Helper::start()?);
            }
            let answer = slot.helper.as_mut().expect("just started").ask(kind, img)?;
            Ok::<_, std::io::Error>(serde_json::from_slice(&answer)?)
        })();
        slot.turn += 1;
        let turn = slot.turn;
        match answer {
            Ok(answer) => {
                std::thread::spawn(move || {
                    std::thread::sleep(kept_for(who));
                    let mut slot = SLOTS[who as usize].lock().unwrap();
                    if slot.turn == turn {
                        slot.helper = None;
                    }
                });
                Some(answer)
            }
            Err(e) => {
                log::warn!("reading text without the helper: {e}");
                slot.helper = None;
                None
            }
        }
    }

    /// Has the models loaded.
    pub fn warm() {
        let _ = ask::<Vec<super::Line>>(For::Person, LINES, &sample());
    }

    /// A small picture with marks on it: an empty one doesn't get as far as reading.
    fn sample() -> RgbaImage {
        const HI: [&str; 7] = ["X...X.XXX", "X...X..X.", "X...X..X.", "XXXXX..X.", "X...X..X.", "X...X..X.", "X...X.XXX"];
        RgbaImage::from_fn(260, 120, |x, y| {
            let on = x >= 40 && y >= 25 && HI.get((y as usize - 25) / 10).is_some_and(|r| r.as_bytes().get((x as usize - 40) / 10) == Some(&b'X'));
            image::Rgba(if on { [0, 0, 0, 255] } else { [255; 4] })
        })
    }

    /// The helper's side: answers until GrabThat hangs up.
    pub fn serve() {
        #[cfg(target_os = "macos")]
        {
            let (mut from, mut to) = (std::io::stdin().lock(), std::io::stdout().lock());
            while answer(&mut from, &mut to).is_ok() {}
        }
    }

    #[cfg(target_os = "macos")]
    fn answer(from: &mut impl Read, to: &mut impl Write) -> std::io::Result<()> {
        let mut kind = [0];
        from.read_exact(&mut kind)?;
        let (w, h) = (number(from)?, number(from)?);
        let mut pixels = vec![0; w as usize * h as usize * 4];
        from.read_exact(&mut pixels)?;
        let img = RgbaImage::from_raw(w, h, pixels).expect("made to fit");
        let json = if kind[0] == SENSITIVE { serde_json::to_vec(&super::find_sensitive_here(&img)) } else { serde_json::to_vec(&super::recognize_here(&img)) }?;
        to.write_all(&(json.len() as u32).to_le_bytes())?;
        to.write_all(&json)?;
        to.flush()
    }

    #[cfg(all(test, target_os = "macos"))]
    mod tests {
        use super::*;

        #[test]
        fn the_helper_answers_each_question_and_ends_when_hung_up_on() {
            let img = sample();
            let mut asked = Vec::new();
            for kind in [LINES, SENSITIVE] {
                asked.push(kind);
                asked.extend(img.width().to_le_bytes());
                asked.extend(img.height().to_le_bytes());
                asked.extend(img.as_raw());
            }
            let (mut from, mut said) = (&asked[..], Vec::new());
            while answer(&mut from, &mut said).is_ok() {}
            let mut said = &said[..];
            let mut next = || {
                let mut b = vec![0; number(&mut said).unwrap() as usize];
                said.read_exact(&mut b).unwrap();
                b
            };
            let lines: Result<Vec<crate::ocr::Line>, String> = serde_json::from_slice(&next()).unwrap();
            let found: Result<Vec<crate::ocr::Found>, String> = serde_json::from_slice(&next()).unwrap();
            assert_eq!(lines.unwrap()[0].text, "HI");
            assert!(found.unwrap().is_empty());
        }
    }
}

/// Joins lines into text that reads like the screen: lines side by side on one row are
/// joined (with a tab across wide gaps, so tables paste into spreadsheets), and a larger
/// vertical gap becomes a blank line between paragraphs.
pub fn layout(lines: &[Line]) -> String {
    let mut sorted: Vec<&Line> = lines.iter().collect();
    sorted.sort_by(|a, b| a.y.total_cmp(&b.y));

    // Group into rows: a line belongs to a row when its vertical centre falls inside it.
    let mut rows: Vec<Vec<&Line>> = Vec::new();
    for line in sorted {
        let centre = line.y + line.h / 2.0;
        match rows.last_mut() {
            Some(row) if row.iter().any(|l| centre > l.y && centre < l.y + l.h) => row.push(line),
            _ => rows.push(vec![line]),
        }
    }

    let mut out = String::new();
    let mut prev_bottom: Option<(f64, f64)> = None; // (bottom, line height)
    for row in rows.iter_mut() {
        row.sort_by(|a, b| a.x.total_cmp(&b.x));
        let top = row.iter().map(|l| l.y).fold(f64::MAX, f64::min);
        let bottom = row.iter().map(|l| l.y + l.h).fold(0.0, f64::max);
        let height = row.iter().map(|l| l.h).fold(0.0, f64::max);
        if let Some((pb, ph)) = prev_bottom {
            out.push('\n');
            if top - pb > ph.max(height) * 0.9 {
                out.push('\n');
            }
        }
        let mut right: Option<f64> = None;
        for l in row.iter() {
            if let Some(r) = right {
                out.push(if l.x - r > l.h * 1.5 { '\t' } else { ' ' });
            }
            out.push_str(l.text.trim());
            right = Some(l.x + l.w);
        }
        prev_bottom = Some((bottom, height));
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn l(text: &str, x: f64, y: f64, w: f64) -> Line {
        Line { text: text.into(), x, y, w, h: 20.0 }
    }

    #[test]
    fn pieces_cover_a_tall_image() {
        assert_eq!(pieces(2880, 1800), [Piece { y: 0, h: 1800 }]);
        let p = pieces(1600, 16000);
        assert_eq!((p[0].y, p.last().unwrap().y + p.last().unwrap().h), (0, 16000));
        assert!(p.windows(2).all(|w| w[0].y + w[0].h >= w[1].y + OVERLAP));
    }

    #[test]
    fn rows_columns_and_paragraphs() {
        let lines = [
            l("Second", 0.0, 30.0, 60.0),
            l("Title", 0.0, 0.0, 50.0),
            l("$4.00", 300.0, 31.0, 50.0),
            l("New paragraph", 0.0, 90.0, 120.0),
        ];
        assert_eq!(layout(&lines), "Title\nSecond\t$4.00\n\nNew paragraph");
    }
}

#[cfg(test)]
mod vision_tests {
    /// Reads a real image with Vision: `GRABTHAT_OCR_SAMPLE=path cargo test --lib -- --ignored`.
    #[test]
    #[ignore]
    fn reads_sample() {
        let path = std::env::var("GRABTHAT_OCR_SAMPLE").expect("set GRABTHAT_OCR_SAMPLE");
        let img = image::open(path).unwrap().to_rgba8();
        let t = std::time::Instant::now();
        let lines = super::recognize_here(&img).unwrap();
        println!("{} ms\n{}", t.elapsed().as_millis(), super::layout(&lines));
        assert!(!lines.is_empty());
    }
}

#[cfg(all(test, target_os = "macos"))]
mod redact_tests {
    /// Reads an image with made-up sensitive text and prints what smart redact finds:
    /// `GRABTHAT_REDACT_SAMPLE=path cargo test --lib finds_sensitive_sample -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn finds_sensitive_sample() {
        let path = std::env::var("GRABTHAT_REDACT_SAMPLE").expect("set GRABTHAT_REDACT_SAMPLE");
        let img = image::open(path).unwrap().to_rgba8();
        let t = std::time::Instant::now();
        let found = super::find_sensitive_here(&img).unwrap();
        println!("{} matches in {} ms", found.len(), t.elapsed().as_millis());
        for f in &found {
            println!("{:?}\t{:>5.0},{:>5.0} {:>4.0}x{:<3.0}\t{}", f.kind, f.x, f.y, f.w, f.h, f.text);
        }
        assert!(!found.is_empty());
    }
}
