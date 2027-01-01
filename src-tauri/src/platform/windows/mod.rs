//! The side for Windows. Nothing here is written yet: each function says so, or gives what the app
//! already copes with, such as no windows. That's enough to compile. It comes to life in 0.6, and
//! docs/WINDOWS-PORT.md says what each could use.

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
#[cfg(windows)]
mod seen;
pub mod share;
pub mod shortcuts;
pub mod system;
#[cfg(windows)]
pub mod taskbar;
pub mod text;
pub mod website;
#[cfg(target_os = "windows")]
pub mod words;

const NOT_YET: &str = "not on this system yet";

/// Say yes here as each is written. It never has to ask: Windows lets apps see and use the screen.
pub const CAN: super::Can = super::Can {
    share: false,
    print: false,
    open_at_login: false,
    read_websites: false,
    auto_scroll: cfg!(windows),
    asks_to_see: false,
    asks_to_control: false,
    side_tab: cfg!(windows),
};
