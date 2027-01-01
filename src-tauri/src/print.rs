//! Printing captures (PRD EX-8): what goes on each page. The system has the print window and draws
//! the pages (`platform::print`).
//!
//! `layout` is worked out again whenever the paper changes. Everything is in points, and a
//! picture's own size is the size it had on screen.

use std::path::{Path, PathBuf};

use crate::platform;
use crate::util::err;

/// Half an inch, which every printer can do.
pub const MARGIN: f64 = 36.0;
/// Grabbed text is printed in 11-point type, each line this high.
pub const TYPE: f64 = 11.0;
pub const LINE: f64 = 15.0;
/// How wide a letter of it is.
const LETTER: f64 = TYPE * 0.602;
/// "Fit to Page" puts a tall capture on one page if it needn't shrink more than this for it.
const SHRINK: f64 = 0.6;

/// Something to print, starting on a page of its own.
pub enum Thing {
    Picture {
        path: PathBuf,
        /// Its size on screen.
        w: f64,
        h: f64,
        /// How much is going on in each row of its pixels, to find the gaps.
        busy: Vec<u32>,
    },
    Text(String),
}

#[derive(Debug, Clone, PartialEq)]
pub enum Part {
    /// This much of the picture (x, y, w, h), drawn at this scale.
    Picture { from: [f64; 4], scale: f64 },
    Text(Vec<String>),
}

#[derive(Debug, Clone, PartialEq)]
pub struct Page {
    pub thing: usize,
    pub part: Part,
    /// The whole thing is on it.
    pub alone: bool,
}

impl Thing {
    pub fn read(path: &Path) -> Result<Thing, String> {
        if path.extension().is_some_and(|e| e == "txt") {
            return Ok(Thing::Text(std::fs::read_to_string(path).map_err(err)?));
        }
        let img = image::open(path).map_err(err)?.to_rgb8();
        let (w, h) = platform::print::size_of(path)?;
        Ok(Thing::Picture { path: path.to_path_buf(), w: w.max(1.0), h: h.max(1.0), busy: busy(&img) })
    }
}

/// For each row of pixels, how many differ clearly from the one before. Text has many, and the
/// space between its lines has next to none.
fn busy(img: &image::RgbImage) -> Vec<u32> {
    let row = img.width() as usize * 3;
    img.as_raw()
        .chunks_exact(row.max(3))
        .map(|r| r.iter().zip(&r[3..]).filter(|(a, b)| a.abs_diff(**b) > 24).count() as u32)
        .collect()
}

/// Where to end a page that could go on to `to`: in the widest gap of its last third, or at `to`
/// if there's none. In rows of pixels.
fn cut(busy: &[u32], from: usize, to: usize) -> usize {
    let to = to.min(busy.len());
    let start = to - (to - from) / 3;
    let part = &busy[start..to];
    let Some(&least) = part.iter().min() else { return to };
    let mean = part.iter().map(|&b| b as f64).sum::<f64>() / part.len() as f64;
    if least as f64 > mean * 0.5 {
        return to; // a photo, say: anywhere is as good
    }
    let quiet = least + least / 10 + 1;
    let (mut best, mut run) = (0..0, 0);
    for (i, &b) in part.iter().enumerate() {
        run = if b <= quiet { run + 1 } else { 0 };
        if run > 0 && run >= best.len() {
            best = i + 1 - run..i + 1;
        }
    }
    // Quiet right to the end: there's nothing to cut.
    if best.end == part.len() { to } else { start + (best.start + best.end).div_ceil(2) }
}

/// Wraps text to so many letters, between words where it can. Wide letters count as two.
fn wrap(text: &str, letters: usize) -> Vec<String> {
    let wide = |c: char| if (c as u32) >= 0x1100 { 2 } else { 1 };
    let mut out = Vec::new();
    for line in text.replace('\t', "    ").lines() {
        let (mut now, mut len, mut space) = (String::new(), 0, None);
        for c in line.chars() {
            if len + wide(c) > letters && !now.is_empty() {
                // After the last space, unless this is one; a word longer than the line is split.
                let rest = match space {
                    Some(at) if c != ' ' => now.split_off(at),
                    _ => String::new(),
                };
                out.push(now.trim_end().to_string());
                now = rest;
                len = now.chars().map(wide).sum();
                space = None;
                if c == ' ' {
                    continue;
                }
            }
            now.push(c);
            len += wide(c);
            if c == ' ' && !now.trim().is_empty() {
                space = Some(now.len());
            }
        }
        out.push(now.trim_end().to_string());
    }
    out
}

/// The pages for these things on paper with this much room, at real size or made to fit.
pub fn layout(things: &[Thing], (pw, ph): (f64, f64), real: bool) -> Vec<Page> {
    let mut out = Vec::new();
    for (thing, t) in things.iter().enumerate() {
        let first = out.len();
        match t {
            Thing::Text(text) => {
                let lines = wrap(text, ((pw / LETTER) as usize).max(1));
                for some in lines.chunks(((ph / LINE) as usize).max(1)) {
                    out.push(Page { thing, part: Part::Text(some.to_vec()), alone: false });
                }
            }
            Thing::Picture { w, h, busy, .. } => {
                let mut scale = if real { 1.0 } else { (pw / w).min(1.0) };
                if !real && ph / h >= scale * SHRINK {
                    scale = scale.min(ph / h);
                }
                // A little over, from rounding, isn't worth a page.
                let (room_w, room_h) = (pw / scale + 0.5, ph / scale + 0.5);
                let rows = busy.len() as f64 / h;
                let mut y = 0.0;
                while y < *h {
                    let end = if h - y <= room_h { *h } else { cut(busy, (y * rows) as usize, ((y + room_h) * rows) as usize) as f64 / rows };
                    let end = if end > y { end } else { y + room_h };
                    let mut x = 0.0;
                    while x < *w {
                        let wide = room_w.min(w - x);
                        out.push(Page { thing, part: Part::Picture { from: [x, y, wide, end - y], scale }, alone: false });
                        x += wide;
                    }
                    y = end;
                }
            }
        }
        if out.len() == first + 1 {
            out[first].alone = true;
        }
    }
    out
}

/// Captures wider than the paper print larger on their side.
pub fn sideways(things: &[Thing], (pw, _): (f64, f64)) -> bool {
    things.iter().all(|t| matches!(t, Thing::Picture { w, h, .. } if w > h && *w > pw))
}

#[cfg(test)]
mod tests {
    use super::*;

    const PAPER: (f64, f64) = (540.0, 720.0);

    fn picture(w: f64, h: f64, busy: Vec<u32>) -> Thing {
        Thing::Picture { path: PathBuf::new(), w, h, busy }
    }

    /// Lines of text 14 points high with 6 between them, two pixels to a point.
    fn lines(h: f64) -> Vec<u32> {
        (0..(h * 2.0) as u32).map(|y| if y % 40 < 28 { 90 } else { 2 }).collect()
    }

    fn cuts(pages: &[Page]) -> Vec<[f64; 4]> {
        pages.iter().map(|p| if let Part::Picture { from, .. } = p.part { from } else { panic!() }).collect()
    }

    #[test]
    fn small_and_wide_captures_take_a_page_each() {
        let things = [picture(300.0, 200.0, lines(200.0)), picture(1080.0, 700.0, lines(700.0)), picture(400.0, 900.0, lines(900.0))];
        let pages = layout(&things, PAPER, false);
        let scales: Vec<f64> = pages.iter().map(|p| if let Part::Picture { scale, .. } = p.part { scale } else { panic!() }).collect();
        assert_eq!(scales, [1.0, 0.5, 0.8], "never enlarged, and a little too tall still fits");
        assert!(pages.iter().all(|p| p.alone));
    }

    #[test]
    fn a_tall_capture_is_cut_between_lines_and_loses_nothing() {
        let things = [picture(540.0, 3000.0, lines(3000.0))];
        let pages = cuts(&layout(&things, PAPER, false));
        assert!((5..=6).contains(&pages.len()), "{}", pages.len());
        let mut y = 0.0;
        for [_, top, _, h] in &pages {
            assert_eq!(*top, y);
            assert!(*h <= 720.5);
            y += h;
            let row = (y * 2.0) as u32 % 40;
            assert!(y == 3000.0 || (28..40).contains(&row), "cut at row {row} of a line");
        }
        assert_eq!(y, 3000.0);
    }

    #[test]
    fn with_no_gap_a_page_is_filled() {
        let pages = cuts(&layout(&[picture(540.0, 2000.0, vec![500; 4000])], PAPER, false));
        assert_eq!(pages.len(), 3);
        let blank = cuts(&layout(&[picture(540.0, 2000.0, vec![0; 4000])], PAPER, false));
        assert_eq!(blank.len(), 3);
    }

    #[test]
    fn real_size_goes_over_pages_both_ways() {
        let pages = cuts(&layout(&[picture(1000.0, 700.0, lines(700.0))], PAPER, true));
        assert_eq!(pages.len(), 2);
        assert_eq!(pages[1][0] + pages[1][2], 1000.0);
    }

    #[test]
    fn text_wraps_between_words() {
        assert_eq!(wrap("one two three\n\nfour", 8), ["one two", "three", "", "four"]);
        assert_eq!(wrap("abcdefghij", 4), ["abcd", "efgh", "ij"]);
        assert_eq!(wrap("    let x = 1;", 40), ["    let x = 1;"]);
        assert_eq!(wrap("日本語", 4), ["日本", "語"]);
        let long = layout(&[Thing::Text("line\n".repeat(100))], PAPER, false);
        assert_eq!(long.len(), 3, "48 lines to a page");
        assert_eq!(layout(&[Thing::Text(String::new())], PAPER, false).len(), 0);
    }

    #[test]
    fn wide_captures_turn_the_paper() {
        assert!(sideways(&[picture(1500.0, 900.0, vec![])], PAPER));
        assert!(!sideways(&[picture(300.0, 200.0, vec![])], PAPER));
        assert!(!sideways(&[picture(1500.0, 900.0, vec![]), Thing::Text("a".into())], PAPER));
    }
}
