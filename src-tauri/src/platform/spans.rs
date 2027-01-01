//! Lines of text made from words and their boxes, which is all Windows gives: nothing about single
//! letters. Boxes are parts of the picture's width and height, from the top left.
//!
//! It's only used there, but it's plain arithmetic, so it's tested everywhere.

use std::ops::Range;

pub type Area = (f64, f64, f64, f64);

/// A line, and where each of its words is.
#[derive(Debug)]
pub struct Line {
    pub text: String,
    pub area: Area,
    words: Vec<(Range<usize>, Area)>,
}

/// Chinese and Japanese, which have no spaces between words. Windows gives each letter as a word.
fn unspaced(c: char) -> bool {
    matches!(c, '\u{3000}'..='\u{30ff}' | '\u{3400}'..='\u{4dbf}' | '\u{4e00}'..='\u{9fff}' | '\u{f900}'..='\u{faff}' | '\u{ff00}'..='\u{ff9f}')
}

/// The smallest box around both.
fn around(a: Area, b: Area) -> Area {
    let (x, y) = (a.0.min(b.0), a.1.min(b.1));
    (x, y, (a.0 + a.2).max(b.0 + b.2) - x, (a.1 + a.3).max(b.1 + b.3) - y)
}

/// Puts a line's words together. Ones far apart are columns, so they become lines of their own, as
/// `ocr::layout` expects. `shape` is the picture's width over its height.
pub fn lines(words: impl IntoIterator<Item = (String, Area)>, shape: f64) -> Vec<Line> {
    let mut out: Vec<Line> = Vec::new();
    for (word, area) in words {
        if word.trim().is_empty() {
            continue;
        }
        let joins = out.last().is_some_and(|l| (area.0 - (l.area.0 + l.area.2)) * shape <= l.area.3.max(area.3) * 1.5);
        if !joins {
            out.push(Line { text: String::new(), area, words: Vec::new() });
        }
        let line = out.last_mut().expect("just added");
        let close = line.text.chars().next_back().is_some_and(unspaced) && word.chars().next().is_some_and(unspaced);
        if !line.text.is_empty() && !close {
            line.text.push(' ');
        }
        let start = line.text.len();
        line.text.push_str(&word);
        line.area = around(line.area, area);
        line.words.push((start..line.text.len(), area));
    }
    out
}

impl Line {
    /// The same line with each box put somewhere else.
    pub fn moved(self, to: impl Fn(Area) -> Area) -> Line {
        let words: Vec<_> = self.words.into_iter().map(|(r, a)| (r, to(a))).collect();
        let area = words.iter().map(|(_, a)| *a).reduce(around).unwrap_or(self.area);
        Line { text: self.text, area, words }
    }

    /// The box of every word a part of the text touches. Whole words, so nothing that should be
    /// hidden is left showing at an end.
    pub fn part(&self, range: &Range<usize>) -> Option<Area> {
        self.words.iter().filter(|(r, _)| r.start < range.end && range.start < r.end).map(|(_, a)| *a).reduce(around)
    }
}

/// Windows straightens a tilted picture before it reads it, and gives boxes on the straight one. This
/// is the box around where that is on the picture itself. `degrees` is clockwise, and everything is in
/// pixels.
pub fn tilted((x, y, w, h): Area, degrees: f64, (pw, ph): (f64, f64)) -> Area {
    if degrees == 0.0 {
        return (x, y, w, h);
    }
    let (sin, cos) = degrees.to_radians().sin_cos();
    let (cx, cy) = (pw / 2.0, ph / 2.0);
    [(x, y), (x + w, y), (x, y + h), (x + w, y + h)]
        .map(|(px, py)| {
            let (dx, dy) = (px - cx, py - cy);
            (cx + dx * cos - dy * sin, cy + dx * sin + dy * cos, 0.0, 0.0)
        })
        .into_iter()
        .reduce(around)
        .expect("four corners")
}

/// How much bigger to make a picture before it's read. Letters at 100% scaling are too small for
/// Windows to read well. `most` is the longest side it takes.
pub fn enlarge(w: usize, h: usize, most: usize) -> f64 {
    /// Up to this long, a picture is read at twice its size. Larger ones come from sharper screens.
    const SMALL: usize = 2600;
    let long = w.max(h).max(1);
    let wanted: f64 = if long <= SMALL { 2.0 } else { 1.0 };
    wanted.min(most as f64 / long as f64)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn word(t: &str, x: f64, w: f64) -> (String, Area) {
        (t.to_string(), (x, 0.5, w, 0.02))
    }

    #[test]
    fn words_make_a_line_and_know_their_place() {
        let all = lines([word("Mail", 0.1, 0.04), word("sam@example.com", 0.15, 0.1), word("now", 0.26, 0.03)], 1.0);
        assert_eq!(all.len(), 1);
        let l = &all[0];
        assert_eq!(l.text, "Mail sam@example.com now");
        assert!((l.area.0 - 0.1).abs() < 1e-9 && (l.area.2 - 0.19).abs() < 1e-9, "{:?}", l.area);
        assert_eq!(l.part(&(5..20)), Some((0.15, 0.5, 0.1, 0.02)));
        // Only part of a word still hides all of it.
        assert_eq!(l.part(&(8..10)), Some((0.15, 0.5, 0.1, 0.02)));
        let two = l.part(&(18..22)).unwrap();
        assert!((two.0 - 0.15).abs() < 1e-9 && (two.2 - 0.14).abs() < 1e-9, "{two:?}");
        assert_eq!(l.part(&(4..5)), None, "the space between");
    }

    #[test]
    fn columns_are_apart() {
        let row = || [word("Total", 0.1, 0.05), word("$4.00", 0.5, 0.05)];
        assert_eq!(lines(row(), 1.0).iter().map(|l| l.text.as_str()).collect::<Vec<_>>(), ["Total", "$4.00"]);
        // In a tall, narrow picture the same gap is small beside the letters.
        assert_eq!(lines(row(), 0.05).len(), 1);
    }

    #[test]
    fn japanese_has_no_spaces_and_english_beside_it_does() {
        let l = lines([word("設", 0.1, 0.02), word("定", 0.12, 0.02), word("Open", 0.15, 0.04)], 1.0);
        assert_eq!(l[0].text, "設定 Open");
        assert_eq!(l[0].part(&(3..6)), Some((0.12, 0.5, 0.02, 0.02)));
    }

    #[test]
    fn a_tilted_box_goes_back_where_it_was() {
        let size = (200.0, 100.0);
        assert_eq!(tilted((10.0, 10.0, 20.0, 5.0), 0.0, size), (10.0, 10.0, 20.0, 5.0));
        // A quarter turn clockwise: what was right of the middle is below it.
        let (x, y, w, h) = tilted((140.0, 45.0, 20.0, 10.0), 90.0, size);
        assert!((x - 95.0).abs() < 1e-6 && (y - 90.0).abs() < 1e-6 && (w - 10.0).abs() < 1e-6 && (h - 20.0).abs() < 1e-6, "{x} {y} {w} {h}");
    }

    #[test]
    fn small_pictures_are_read_bigger_and_all_of_them_fit() {
        assert_eq!(enlarge(1920, 1080, 10_000), 2.0);
        assert_eq!(enlarge(3840, 2160, 10_000), 1.0);
        assert_eq!(enlarge(2000, 1000, 2600), 1.3);
        assert_eq!(enlarge(5200, 100, 2600), 0.5);
    }
}
