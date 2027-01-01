//! The Mac's side. `sck` is ScreenCaptureKit, which `capture` is built on.

pub mod app;
pub mod capture;
pub mod card;
pub mod clipboard;
pub mod desktop;
pub mod files;
pub mod login;
pub mod memory;
pub mod panel;
pub mod print;
mod sck;
pub mod share;
pub mod shortcuts;
pub mod system;
pub mod text;
pub mod website;
pub mod words;

pub const CAN: super::Can = super::Can {
    share: true,
    print: true,
    open_at_login: true,
    read_websites: true,
    auto_scroll: true,
    asks_to_see: true,
    asks_to_control: true,
    side_tab: false,
};
