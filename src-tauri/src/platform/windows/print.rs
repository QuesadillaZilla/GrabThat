//! Printing: see `platform/mac/print.rs`. The interface doesn't offer it here. `print::layout` has
//! the pages.

use std::path::Path;

use tauri::WebviewWindow;

use crate::print::Thing;

const NOT_YET: &str = "Printing isn't in this version yet";

pub fn size_of(_path: &Path) -> Result<(f64, f64), String> {
    Err(NOT_YET.into())
}

pub fn show(_window: &WebviewWindow, _things: Vec<Thing>, _title: &str) -> Result<(), String> {
    Err(NOT_YET.into())
}
