//! The clipboard: see `platform/mac/clipboard.rs`.

use std::path::PathBuf;

use image::RgbaImage;

/// `clipboard::write_image` falls back to the plugin, which works here.
pub fn write_image(_img: &RgbaImage) -> Result<(), String> {
    Err(super::NOT_YET.into())
}

/// Always the same: nothing is noticed.
pub fn count() -> i64 {
    0
}

pub fn copied_files() -> Vec<PathBuf> {
    Vec::new()
}

pub fn copy_pictures(_paths: &[PathBuf]) -> Result<(), String> {
    Err("Copying several pictures isn't in this version yet".into())
}
