//! The page a browser window is showing: see `platform/mac/website.rs`.

use crate::website::Page;

pub fn allowed() -> bool {
    false
}

pub fn ask() -> bool {
    false
}

pub fn read(_window: u32) -> Result<(Page, &'static str), &'static str> {
    Err("not on this system")
}
