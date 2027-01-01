//! What the system calls things, for the words Rust says. The pages' are in `src/lib/names.ts`.

pub const REVEAL: &str = "Show in Finder";
/// Its shortcut is only written in the menu, not bound: ⌘⌫ also deletes a line while typing.
pub const MOVE_TO_TRASH: &str = "Move to Trash\t⌘⌫";
pub const TRASH: &str = "Trash";
pub const COMPUTER: &str = "Mac";

/// How a shortcut is written: the modifiers in the order Control, Alt, Shift and Super, and what goes
/// between keys.
pub const MODIFIERS: [&str; 4] = ["⌃", "⌥", "⇧", "⌘"];
pub const BETWEEN: &str = "";
pub const ENTER: &str = "↩";
pub const TAB: &str = "⇥";
pub const BACKSPACE: &str = "⌫";
pub const DELETE: &str = "⌦";
/// Why a shortcut can't be had: it has neither Control nor Super, or only Super.
pub const NEEDS_MORE: &str = "Add ⌃ or ⌘, so it doesn't get in the way of typing.";
pub const TOO_COMMON: &str = "Add ⌃, ⌥ or ⇧. Other apps use ⌘ with a single key.";

pub fn used_by_system(shortcut: &str) -> String {
    format!("macOS uses {shortcut}. You can switch it off in System Settings › Keyboard.")
}
