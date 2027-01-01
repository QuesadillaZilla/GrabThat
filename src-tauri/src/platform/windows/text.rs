//! Reading text: see `platform/mac/text.rs`. `Windows.Media.Ocr` reads on the PC itself, and gives
//! words and not letters, so `part` should answer with every word the range touches.

use std::ops::Range;

use image::RgbaImage;

use super::super::Effort;
use crate::ocr::Piece;

pub struct Seen {
    pub text: String,
    pub area: (f64, f64, f64, f64),
}

impl Seen {
    pub fn part(&self, _range: &Range<usize>) -> Option<(f64, f64, f64, f64)> {
        None
    }
}

pub fn read(_img: &RgbaImage, _piece: Piece, _effort: Effort) -> Result<Vec<Seen>, String> {
    Err("Reading text isn't in this version yet".into())
}
