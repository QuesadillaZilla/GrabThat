//! Reading the text in pictures (PRD OC-1, OC-2). Nothing leaves the computer. The system does the
//! reading (`platform::text`); what to give it, and what to make of the answer, is worked out here.
//!
//! On a Mac the models take about 90 MB and are never unloaded, so it runs in a second GrabThat
//! process (`helper`) that ends a minute after it was last needed.

use std::ops::Range;

use image::RgbaImage;

use crate::platform::{Effort, text::{self, Seen}};

/// Who's waiting for the text. Each has a helper of its own, so Grab Text never waits for the
/// library to finish reading a capture.
#[derive(Clone, Copy, Debug)]
pub enum For {
    Person,
    Library,
}

/// Loads text recognition for a person who's about to need it.
pub fn prepare() {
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

/// Recognises the text in an image. Synchronous; takes ~100–600 ms depending on size, so
/// call it off the main thread.
pub fn recognize(img: &RgbaImage, who: For) -> Result<Vec<Line>, String> {
    helper::ask(who, helper::LINES, img).unwrap_or_else(|| recognize_here(img))
}

fn recognize_here(img: &RgbaImage) -> Result<Vec<Line>, String> {
    Ok(run(img, false)?.into_iter().map(|r| r.line).collect())
}

/// A recognised line with each word in a box of its own, for selecting text in the editor
/// (PRD OC-3).
#[derive(Clone, Debug, serde::Serialize, serde::Deserialize)]
pub struct Words {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
    pub words: Vec<Line>,
    pub links: Vec<Link>,
}

/// Words `from` to `to` of a line (both included) that lead somewhere.
#[derive(Clone, Debug, PartialEq, serde::Serialize, serde::Deserialize)]
pub struct Link {
    pub from: usize,
    pub to: usize,
    pub url: String,
}

/// The byte ranges of a line's words.
fn word_ranges(text: &str) -> Vec<Range<usize>> {
    text.split_whitespace()
        .map(|w| {
            let start = w.as_ptr() as usize - text.as_ptr() as usize;
            start..start + w.len()
        })
        .collect()
}

/// The words of a line that each web address, email and phone number in it takes up.
fn links_in(text: &str, words: &[Range<usize>]) -> Vec<Link> {
    crate::redact::links(text)
        .into_iter()
        .filter_map(|(r, url)| {
            let from = words.iter().position(|w| w.end > r.start)?;
            let to = words.iter().rposition(|w| w.start < r.end)?;
            Some(Link { from, to, url })
        })
        .collect()
}

/// Recognises the text, with the place of each word.
pub fn words(img: &RgbaImage) -> Result<Vec<Words>, String> {
    helper::ask(For::Person, helper::WORDS, img).unwrap_or_else(|| words_here(img))
}

fn words_here(img: &RgbaImage) -> Result<Vec<Words>, String> {
    Ok(run(img, false)?
        .into_iter()
        .map(|read| {
            let line = &read.line;
            let ranges = word_ranges(&line.text);
            let words = ranges
                .iter()
                .map(|r| {
                    let (x, y, w, h) = read.part(r);
                    Line { text: line.text[r.clone()].to_string(), x, y, w, h }
                })
                .collect();
            Words { x: line.x, y: line.y, w: line.w, h: line.h, words, links: links_in(&line.text, &ranges) }
        })
        .collect())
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

/// Recognises the text and returns each sensitive match with its own box. The system boxes
/// the exact characters where it can; if not, the box is estimated from the match's place in its line.
pub fn find_sensitive(img: &RgbaImage) -> Result<Vec<Found>, String> {
    helper::ask(For::Person, helper::SENSITIVE, img).unwrap_or_else(|| find_sensitive_here(img))
}

fn find_sensitive_here(img: &RgbaImage) -> Result<Vec<Found>, String> {
    let mut out = Vec::new();
    for read in run(img, true)? {
        for hit in crate::redact::find(&read.line.text) {
            let (x, y, w, h) = read.part(&hit.range);
            out.push(Found { kind: hit.kind, text: read.line.text[hit.range].to_string(), x, y, w, h });
        }
    }
    Ok(out)
}

/// A line as the system read it, for boxing parts of it.
struct Read {
    line: Line,
    seen: Seen,
    piece: Piece,
}

impl Read {
    /// The box of part of the line: the system's, or an estimate from its place in the line.
    fn part(&self, range: &Range<usize>) -> (f64, f64, f64, f64) {
        let line = &self.line;
        self.seen.part(range).map(|b| self.piece.place(b)).unwrap_or_else(|| {
            let n = line.text.chars().count().max(1) as f64;
            let a = line.text[..range.start].chars().count() as f64 / n;
            let b = line.text[..range.end].chars().count() as f64 / n;
            (line.x + line.w * a, line.y, line.w * (b - a), line.h)
        })
    }
}

/// Part of an image, read on its own.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Piece {
    pub x: usize,
    pub y: usize,
    pub w: usize,
    pub h: usize,
}

impl Piece {
    /// A box in the piece (parts of its width and height, from the top left) in the image's pixels.
    fn place(&self, (x, y, bw, bh): (f64, f64, f64, f64)) -> (f64, f64, f64, f64) {
        let (w, h) = (self.w as f64, self.h as f64);
        (self.x as f64 + x * w, self.y as f64 + y * h, bw * w, bh * h)
    }
}

/// A Mac shrinks what it reads, so it finds nothing in a very tall image (a scrolling
/// capture). Those are read in pieces that overlap, so no line is only ever seen cut in half.
fn pieces(w: usize, h: usize) -> Vec<Piece> {
    let size = (w * 3 / 2).max(2400);
    if h <= size * 3 / 2 {
        return vec![Piece { x: 0, y: 0, w, h }];
    }
    let mut out = Vec::new();
    let mut y = 0;
    loop {
        if y + size >= h {
            out.push(Piece { x: 0, y: h - size, w, h: size });
            return out;
        }
        out.push(Piece { x: 0, y, w, h: size });
        y += size - OVERLAP;
    }
}

const OVERLAP: usize = 240;

/// Has the system read an image, for each line and its best text.
///
/// A Mac's careful reading can give up on a wide picture with little on it, seeing nothing at all,
/// while its quick one still sees where the text is. So when nothing is read, and always when
/// nothing may be missed (`all`), what only the quick one saw is read again up close.
fn run(img: &RgbaImage, all: bool) -> Result<Vec<Read>, String> {
    let (w, h) = (img.width() as usize, img.height() as usize);
    let mut out: Vec<Read> = Vec::new();
    if w == 0 || h == 0 {
        return Ok(out);
    }
    let pieces = pieces(w, h);
    for (i, &p) in pieces.iter().enumerate() {
        // Each line counts for the piece that holds its middle, split halfway down the overlap.
        let from = if i == 0 { 0 } else { (p.y + pieces[i - 1].y + pieces[i - 1].h) / 2 };
        let to = pieces.get(i + 1).map_or(h, |n| (n.y + p.y + p.h) / 2);
        let ours = |r: &Read| {
            let mid = r.line.y + r.line.h / 2.0;
            pieces.len() == 1 || (mid >= from as f64 && mid < to as f64)
        };
        let mut lines = read_piece(img, p, Effort::Careful)?;
        if all || lines.is_empty() {
            let seen = read_piece(img, p, Effort::Quick)?;
            for q in missed(&seen, &lines, p) {
                let more = read_piece(img, q, Effort::Careful)?;
                let new: Vec<Read> = more.into_iter().filter(|r| !lines.iter().any(|l| covers(&l.line, &r.line))).collect();
                lines.extend(new);
            }
        }
        lines.retain(ours);
        out.extend(lines);
    }
    Ok(out)
}

/// One line's middle is in the other.
fn covers(a: &Line, b: &Line) -> bool {
    let (x, y) = (b.x + b.w / 2.0, b.y + b.h / 2.0);
    x >= a.x && x <= a.x + a.w && y >= a.y && y <= a.y + a.h
}

/// Where to look again: around the lines only one of two readings has, the ones near each other
/// together.
fn missed(seen: &[Read], read: &[Read], p: Piece) -> Vec<Piece> {
    let mut areas: Vec<(f64, f64, f64, f64)> = Vec::new();
    for s in seen {
        let l = &s.line;
        if l.text.chars().filter(|c| c.is_alphanumeric()).count() < 3 || read.iter().any(|r| covers(&r.line, l)) {
            continue;
        }
        let pad = l.h * 3.0;
        let mut a = (l.x - pad, l.y - pad, l.x + l.w + pad, l.y + l.h + pad);
        while let Some(k) = areas.iter().position(|b| a.0 < b.2 && b.0 < a.2 && a.1 < b.3 && b.1 < a.3) {
            let b = areas.swap_remove(k);
            a = (a.0.min(b.0), a.1.min(b.1), a.2.max(b.2), a.3.max(b.3));
        }
        areas.push(a);
    }
    let within = |v: f64, from: usize, len: usize| (v.max(from as f64) as usize).min(from + len);
    areas
        .into_iter()
        .map(|a| {
            let (x, y) = (within(a.0, p.x, p.w), within(a.1, p.y, p.h));
            Piece { x, y, w: within(a.2, p.x, p.w) - x, h: within(a.3, p.y, p.h) - y }
        })
        .filter(|q| q.w > 0 && q.h > 0)
        .collect()
}

/// Reads the text in one piece. Lines come back in whole-image pixels.
fn read_piece(img: &RgbaImage, p: Piece, effort: Effort) -> Result<Vec<Read>, String> {
    let line = |seen: Seen| {
        let (x, y, w, h) = p.place(seen.area);
        Read { line: Line { text: seen.text.clone(), x, y, w, h }, seen, piece: p }
    };
    Ok(text::read(img, p, effort)?.into_iter().filter(|s| !s.text.trim().is_empty()).map(line).collect())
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
    pub const WORDS: u8 = 2;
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
        let (mut from, mut to) = (std::io::stdin().lock(), std::io::stdout().lock());
        while answer(&mut from, &mut to).is_ok() {}
    }

    fn answer(from: &mut impl Read, to: &mut impl Write) -> std::io::Result<()> {
        let mut kind = [0];
        from.read_exact(&mut kind)?;
        let (w, h) = (number(from)?, number(from)?);
        let mut pixels = vec![0; w as usize * h as usize * 4];
        from.read_exact(&mut pixels)?;
        let img = RgbaImage::from_raw(w, h, pixels).expect("made to fit");
        let json = match kind[0] {
            SENSITIVE => serde_json::to_vec(&super::find_sensitive_here(&img)),
            WORDS => serde_json::to_vec(&super::words_here(&img)),
            _ => serde_json::to_vec(&super::recognize_here(&img)),
        }?;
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
            for kind in [LINES, SENSITIVE, WORDS] {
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
            let words: Result<Vec<crate::ocr::Words>, String> = serde_json::from_slice(&next()).unwrap();
            assert_eq!(lines.unwrap()[0].text, "HI");
            assert_eq!(words.unwrap()[0].words[0].text, "HI");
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

    #[test]
    fn a_link_knows_its_words() {
        let text = "Call  (555) 010-0142 or see café.example.com/menu.";
        let words = word_ranges(text);
        assert_eq!(words.iter().map(|r| &text[r.clone()]).collect::<Vec<_>>(), ["Call", "(555)", "010-0142", "or", "see", "café.example.com/menu."]);
        let links = links_in(text, &words);
        assert_eq!((links[0].from, links[0].to), (1, 2));
        assert_eq!((links[1].from, links[1].to), (5, 5));
    }

    fn l(text: &str, x: f64, y: f64, w: f64) -> Line {
        Line { text: text.into(), x, y, w, h: 20.0 }
    }

    #[test]
    fn pieces_cover_a_tall_image() {
        assert_eq!(pieces(2880, 1800), [Piece { x: 0, y: 0, w: 2880, h: 1800 }]);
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
mod sample_tests {
    /// Reads a real image: `GRABTHAT_OCR_SAMPLE=path cargo test --lib -- --ignored`.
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

    /// Prints each word and its box, for the same picture.
    #[test]
    #[ignore]
    fn places_words_in_sample() {
        let path = std::env::var("GRABTHAT_OCR_SAMPLE").expect("set GRABTHAT_OCR_SAMPLE");
        let img = image::open(path).unwrap().to_rgba8();
        let lines = super::words_here(&img).unwrap();
        for l in &lines {
            for w in &l.words {
                println!("{:.0}\t{:.0}\t{:.0}\t{:.0}\t{}", w.x, w.y, w.w, w.h, w.text);
            }
            println!("links {:?}", l.links);
        }
        assert!(!lines.is_empty());
    }
}

#[cfg(test)]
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
