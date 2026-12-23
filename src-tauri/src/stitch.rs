//! Joins frames of a scrolling area into one tall image (PRD IC-10).
//!
//! Screen pixels are reproduced exactly when content scrolls, so rows are matched by hash
//! rather than by similarity. Each frame is cut into vertical strips; every strip of every row
//! gets a hash, and rows of the new frame that appear elsewhere in the previous one vote for
//! how far the content moved. Rows that didn't move (sticky headers, sidebars) don't vote, and
//! strips keep an animation in one part of the area from spoiling the rest.

use std::collections::HashMap;

use image::RgbaImage;

const STRIPS: usize = 8;
/// Rows that repeat more often than this in a frame (table lines, say) are too ambiguous to vote.
const MAX_REPEATS: usize = 12;
/// Fewest votes that count as a match.
const MIN_VOTES: usize = 16;

/// What adding a frame did.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Step {
    /// The content hasn't moved.
    Still,
    /// It moved this many pixels (down the page is positive) and was followed.
    Moved(i64),
    /// It changed too much to tell, usually by scrolling too fast. The last good frame stays
    /// the reference, so scrolling back a little picks it up again.
    Lost,
    /// The picture has reached its size limit.
    Full,
}

/// Row hashes, `STRIPS` per row. 0 marks a strip of one flat colour, which says nothing about
/// position.
struct Rows(Vec<u64>);

pub struct Stitcher {
    w: usize,
    h: usize,
    /// The picture so far, tightly packed RGBA.
    out: Vec<u8>,
    max_rows: usize,
    last: Rows,
    /// Where the top of the last matched frame sits in the picture. Negative above the start.
    pos: i64,
    /// Rows at the top and bottom of the area that stayed put in the last move.
    header: usize,
    footer: usize,
    /// Pixels at the right left out of matching, for the scroll bar.
    skip_right: usize,
    /// The last move was upwards and came straight after a downward one, without a rest: the
    /// page bouncing at its end.
    bounced: bool,
    moving_down: bool,
}

impl Stitcher {
    pub fn new(first: &RgbaImage, skip_right: u32, max_rows: usize) -> Self {
        let (w, h) = (first.width() as usize, first.height() as usize);
        // Narrow areas keep their full width for matching.
        let skip_right = if w > skip_right as usize * 4 { skip_right as usize } else { 0 };
        let last = hash_rows(first, skip_right);
        Stitcher {
            w,
            h,
            out: first.as_raw().clone(),
            max_rows: max_rows.max(h),
            last,
            pos: 0,
            header: 0,
            footer: 0,
            skip_right,
            bounced: false,
            moving_down: false,
        }
    }

    /// Rows in the picture so far.
    pub fn rows(&self) -> usize {
        self.out.len() / (self.w * 4)
    }

    pub fn add(&mut self, frame: &RgbaImage) -> Step {
        if (frame.width() as usize, frame.height() as usize) != (self.w, self.h) {
            return Step::Lost;
        }
        let rows = hash_rows(frame, self.skip_right);
        let dy = match self.offset(&rows) {
            Some(0) => {
                if std::mem::take(&mut self.bounced) {
                    self.trim_bounce(frame);
                }
                self.moving_down = false;
                return Step::Still;
            }
            Some(dy) => dy,
            None => return Step::Lost,
        };
        (self.header, self.footer) = self.fixed_edges(&rows);
        self.last = rows;
        self.pos += dy;
        if dy > 0 {
            self.moving_down = true;
            self.bounced = false;
        } else if std::mem::take(&mut self.moving_down) {
            self.bounced = true;
        }
        let bottom = self.pos + self.h as i64;
        if bottom > self.rows() as i64 {
            if bottom as usize > self.max_rows {
                return Step::Full;
            }
            self.paste(frame);
        }
        Step::Moved(dy)
    }

    pub fn finish(self) -> RgbaImage {
        let h = self.rows() as u32;
        RgbaImage::from_raw(self.w as u32, h, self.out).expect("whole rows")
    }

    /// Puts the frame at `pos`. The join is halfway down the part both pictures show, which
    /// keeps clear of a header stuck to the top of the new frame and of a footer stuck to the
    /// bottom of the old one, even see-through ones that can't be detected.
    fn paste(&mut self, frame: &RgbaImage) {
        let Ok(pos) = usize::try_from(self.pos) else { return };
        let overlap = self.rows().saturating_sub(pos).min(self.h);
        let seam = if self.header + self.footer < overlap {
            self.header + (overlap - self.header - self.footer) / 2
        } else {
            overlap / 2
        };
        let stride = self.w * 4;
        self.out.truncate((pos + seam) * stride);
        self.out.extend_from_slice(&frame.as_raw()[seam * stride..]);
    }

    /// After a bounce at the end of the page, drops the empty space shown past the end.
    fn trim_bounce(&mut self, frame: &RgbaImage) {
        let extra = self.rows() as i64 - (self.pos + self.h as i64);
        if self.pos >= 0 && extra > 0 && extra <= self.h as i64 / 3 {
            self.paste(frame);
        }
    }

    /// How far the content moved since the last matched frame, or None if that isn't clear.
    fn offset(&self, new: &Rows) -> Option<i64> {
        let h = self.h;
        let mut votes: HashMap<i64, usize> = HashMap::new();
        // Changed rows, per strip: only these can show movement.
        let mut changed: Vec<usize> = Vec::new();
        let mut informative = 0;
        for s in 0..STRIPS {
            let mut places: HashMap<u64, Vec<usize>> = HashMap::new();
            for y in 0..h {
                let k = self.last.0[y * STRIPS + s];
                if k != 0 {
                    places.entry(k).or_default().push(y);
                }
            }
            for y in 0..h {
                let k = new.0[y * STRIPS + s];
                if k == 0 {
                    continue;
                }
                informative += 1;
                if k == self.last.0[y * STRIPS + s] {
                    continue;
                }
                changed.push(y);
                if let Some(ys) = places.get(&k).filter(|ys| ys.len() <= MAX_REPEATS) {
                    for &y0 in ys {
                        *votes.entry(y0 as i64 - y as i64).or_default() += 1;
                    }
                }
            }
        }
        // A blinking cursor or nothing at all.
        if changed.len() < MIN_VOTES {
            return Some(0);
        }
        // The most votes; on a tie (repeating content) the shortest move.
        let best = votes.into_iter().max_by_key(|&(dy, n)| (n, -dy.abs()));
        if let Some((dy, n)) = best {
            // Of the changed rows that would have been visible before, enough must agree.
            let could = changed.iter().filter(|&&y| (0..h as i64).contains(&(y as i64 + dy))).count();
            if n >= MIN_VOTES && n * 10 >= could * 4 {
                return Some(dy);
            }
        }
        // A small change that isn't movement is an animation; a big one means we lost our place.
        (changed.len() * 5 < informative).then_some(0)
    }

    /// Rows at the top and bottom that are the same in both frames: sticky headers and footers.
    fn fixed_edges(&self, new: &Rows) -> (usize, usize) {
        let same = |y: &usize| new.0[y * STRIPS..(y + 1) * STRIPS] == self.last.0[y * STRIPS..(y + 1) * STRIPS];
        let top = (0..self.h).take_while(same).count();
        let bottom = (0..self.h).rev().take_while(same).count();
        (top, bottom)
    }
}

fn hash_rows(img: &RgbaImage, skip_right: usize) -> Rows {
    let stride = img.width() as usize * 4;
    let used = img.width() as usize - skip_right;
    let mut out = Vec::with_capacity(img.height() as usize * STRIPS);
    for row in img.as_raw().chunks_exact(stride) {
        for s in 0..STRIPS {
            out.push(hash_strip(&row[used * s / STRIPS * 4..used * (s + 1) / STRIPS * 4]));
        }
    }
    Rows(out)
}

fn hash_strip(px: &[u8]) -> u64 {
    let word = |c: &[u8; 4]| u32::from_ne_bytes(*c);
    let Some(first) = px.as_chunks::<4>().0.first().map(word) else { return 0 };
    let mut flat = true;
    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    for c in px.as_chunks::<4>().0 {
        let v = word(c);
        flat &= v == first;
        h = (h ^ v as u64).wrapping_mul(0x0000_0100_0000_01b3).rotate_left(23);
    }
    if flat { 0 } else { h.max(1) }
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::Rgba;

    const W: u32 = 400;

    /// A page of "text": lines of random marks with blank gaps between them.
    fn page(h: u32) -> RgbaImage {
        let mut seed = 7u32;
        let mut img = RgbaImage::from_pixel(W, h, Rgba([255, 255, 255, 255]));
        for y in 0..h {
            if y % 30 >= 18 {
                continue;
            }
            for x in 0..W {
                seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
                if seed >> 30 == 0 {
                    img.put_pixel(x, y, Rgba([20, 20, 30, 255]));
                }
            }
        }
        img
    }

    fn view(page: &RgbaImage, y: u32, h: u32) -> RgbaImage {
        image::imageops::crop_imm(page, 0, y, W, h).to_image()
    }

    fn bar(img: &mut RgbaImage, y0: u32, y1: u32, c: [u8; 3]) {
        for y in y0..y1 {
            for x in 0..W {
                let shade = if (x / 7 + y / 5) % 2 == 0 { 0 } else { 40 };
                img.put_pixel(x, y, Rgba([c[0], c[1], c[2].saturating_sub(shade), 255]));
            }
        }
    }

    #[test]
    fn joins_a_plain_page() {
        let p = page(3000);
        let mut s = Stitcher::new(&view(&p, 0, 600), 16, 100_000);
        let mut y = 0;
        for d in [3, 40, 400, 0, 517, 1, 250, 500, 389] {
            y += d;
            let want = if d == 0 { Step::Still } else { Step::Moved(d as i64) };
            assert_eq!(s.add(&view(&p, y, 600)), want);
        }
        assert!(s.finish() == view(&p, 0, y + 600));
    }

    #[test]
    fn keeps_sticky_bars_once() {
        let p = page(2400);
        let frame = |y: u32| {
            let mut f = view(&p, y, 600);
            bar(&mut f, 0, 80, [200, 60, 60]);
            bar(&mut f, 550, 600, [60, 60, 200]);
            f
        };
        let mut s = Stitcher::new(&frame(0), 16, 100_000);
        for y in (90..=1800).step_by(90) {
            assert_eq!(s.add(&frame(y)), Step::Moved(90));
        }
        let mut want = view(&p, 0, 2400);
        bar(&mut want, 0, 80, [200, 60, 60]);
        let foot = view(&frame(1800), 550, 50);
        image::imageops::replace(&mut want, &foot, 0, 2350);
        assert!(s.finish() == want);
    }

    #[test]
    fn scrolling_back_adds_nothing() {
        let p = page(3000);
        let mut s = Stitcher::new(&view(&p, 500, 600), 16, 100_000);
        for (y, d) in [(800, 300), (600, -200), (450, -150), (900, 450)] {
            assert_eq!(s.add(&view(&p, y, 600)), Step::Moved(d));
        }
        assert!(s.finish() == view(&p, 500, 1000));
    }

    #[test]
    fn recovers_after_a_jump() {
        let p = page(4000);
        let mut s = Stitcher::new(&view(&p, 0, 600), 16, 100_000);
        assert_eq!(s.add(&view(&p, 2000, 600)), Step::Lost);
        assert_eq!(s.add(&view(&p, 300, 600)), Step::Moved(300));
        assert!(s.finish() == view(&p, 0, 900));
    }

    #[test]
    fn ignores_an_animation() {
        let p = page(2000);
        let frame = |y: u32, n: u8| {
            let mut f = view(&p, y, 600);
            for (i, (x, py)) in (300..340).flat_map(|x| (100..160).map(move |y| (x, y))).enumerate() {
                f.put_pixel(x, py, Rgba([n, i as u8, n.wrapping_mul(i as u8), 255]));
            }
            f
        };
        let mut s = Stitcher::new(&frame(0, 1), 16, 100_000);
        assert_eq!(s.add(&frame(0, 2)), Step::Still);
        assert_eq!(s.add(&frame(200, 3)), Step::Moved(200));
        assert_eq!(s.rows(), 800);
    }

    #[test]
    fn drops_the_bounce_at_the_end() {
        // The page ends at 1000; below it is the empty space a bounce shows.
        let mut p = page(1000);
        let mut tall = RgbaImage::from_pixel(W, 1200, Rgba([240, 240, 240, 255]));
        image::imageops::replace(&mut tall, &p, 0, 0);
        std::mem::swap(&mut p, &mut tall);
        let mut s = Stitcher::new(&view(&p, 0, 600), 16, 100_000);
        for y in [250, 460, 430, 400, 400] {
            s.add(&view(&p, y, 600));
        }
        assert!(s.finish() == view(&p, 0, 1000));
    }

    #[test]
    fn stops_at_the_limit() {
        let p = page(3000);
        let mut s = Stitcher::new(&view(&p, 0, 600), 16, 1000);
        assert_eq!(s.add(&view(&p, 300, 600)), Step::Moved(300));
        assert_eq!(s.add(&view(&p, 600, 600)), Step::Full);
        assert_eq!(s.finish().height(), 900);
    }
}
