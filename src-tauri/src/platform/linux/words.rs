//! What the system calls things, for the words Rust says. The pages' are in `src/lib/names.ts`.

pub const REVEAL: &str = "Show in Folder";
pub const MOVE_TO_TRASH: &str = "Move to Trash\tDelete";
pub const TRASH: &str = "Trash";
pub const COMPUTER: &str = "computer";

/// See `platform/mac/words.rs`.
pub const MODIFIERS: [&str; 4] = ["Ctrl", "Alt", "Shift", "Super"];
pub const BETWEEN: &str = "+";
pub const ENTER: &str = "Enter";
pub const TAB: &str = "Tab";
pub const BACKSPACE: &str = "Backspace";
pub const DELETE: &str = "Delete";
pub const NEEDS_MORE: &str = "Add Ctrl or the Super key, so it doesn't get in the way of typing.";
pub const TOO_COMMON: &str = "Add Ctrl, Alt or Shift. Your desktop uses Super with many single keys.";

pub fn used_by_system(shortcut: &str) -> String {
    format!("Your desktop or another app uses {shortcut}.")
}
