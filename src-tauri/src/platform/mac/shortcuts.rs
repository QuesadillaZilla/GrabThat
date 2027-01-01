//! The shortcuts macOS keeps for itself.

use objc2::rc::Retained;
use objc2_foundation::{NSArray, NSDictionary, NSNumber, NSString};
use tauri_plugin_global_shortcut::{Code, Modifiers, Shortcut};

/// Whether macOS has this shortcut switched on for itself (screenshots, Spotlight, Spaces…).
pub fn used_by_system(s: &Shortcut) -> bool {
    let Some(code) = virtual_key(s.key) else { return false };
    let carbon = [(Modifiers::SUPER, 1 << 8), (Modifiers::SHIFT, 1 << 9), (Modifiers::ALT, 1 << 11), (Modifiers::CONTROL, 1 << 12)];
    let mods = carbon.iter().filter(|(m, _)| s.mods.contains(*m)).map(|(_, b)| b).sum::<i64>();
    system_shortcuts().contains(&(code, mods))
}

/// macOS's number for a key.
fn virtual_key(c: Code) -> Option<i64> {
    use Code::*;
    // In order from 0; Escape stands in for codes with no key we can use.
    const LOW: [Code; 52] = [
        KeyA, KeyS, KeyD, KeyF, KeyH, KeyG, KeyZ, KeyX, KeyC, KeyV, Escape, KeyB, KeyQ, KeyW, KeyE, KeyR, KeyY, KeyT, Digit1, Digit2,
        Digit3, Digit4, Digit6, Digit5, Equal, Digit9, Digit7, Minus, Digit8, Digit0, BracketRight, KeyO, KeyU, BracketLeft, KeyI, KeyP,
        Enter, KeyL, KeyJ, Quote, KeyK, Semicolon, Backslash, Comma, Slash, KeyN, KeyM, Period, Tab, Space, Backquote, Backspace,
    ];
    if c == Escape {
        return None;
    }
    LOW.iter().position(|k| *k == c).map(|i| i as i64).or(match c {
        F1 => Some(0x7a),
        F2 => Some(0x78),
        F3 => Some(0x63),
        F4 => Some(0x76),
        F5 => Some(0x60),
        F6 => Some(0x61),
        F7 => Some(0x62),
        F8 => Some(0x64),
        F9 => Some(0x65),
        F10 => Some(0x6d),
        F11 => Some(0x67),
        F12 => Some(0x6f),
        ArrowLeft => Some(0x7b),
        ArrowRight => Some(0x7c),
        ArrowDown => Some(0x7d),
        ArrowUp => Some(0x7e),
        _ => None,
    })
}

#[link(name = "Carbon", kind = "framework")]
unsafe extern "C" {
    fn CopySymbolicHotKeys(out: *mut *mut NSArray<NSDictionary<NSString, NSNumber>>) -> i32;
}

/// The shortcuts macOS has switched on for itself, as (key code, Carbon modifier flags).
pub fn system_shortcuts() -> Vec<(i64, i64)> {
    let mut raw = std::ptr::null_mut();
    // SAFETY: on success this hands over a CFArray of CFDictionaries (toll-free bridged) that we
    // own; `from_raw` takes that ownership and releases it.
    let list = unsafe {
        if CopySymbolicHotKeys(&mut raw) != 0 {
            return Vec::new();
        }
        Retained::from_raw(raw)
    };
    let Some(list) = list else { return Vec::new() };
    let num = |d: &NSDictionary<NSString, NSNumber>, k: &str| d.objectForKey(&NSString::from_str(k)).map(|n| n.as_i64());
    list.iter()
        .filter(|d| num(d, "kHISymbolicHotKeyEnabled") == Some(1))
        .filter_map(|d| Some((num(&d, "kHISymbolicHotKeyCode")?, num(&d, "kHISymbolicHotKeyModifiers")? & 0x1b00)))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn key(t: &str) -> Shortcut {
        t.parse().unwrap()
    }

    /// Depends on this Mac's keyboard settings: cargo test -- --ignored --nocapture macos_list
    #[test]
    #[ignore]
    fn macos_list_is_readable() {
        let all = system_shortcuts();
        println!("{} on; ⇧⌘3: {}, ⌘Space: {}, ⌃⇧1: {}", all.len(), used_by_system(&key("super+shift+Digit3")), used_by_system(&key("super+Space")), used_by_system(&key("control+shift+Digit1")));
        assert!(!all.is_empty());
    }

    #[test]
    fn key_numbers_match_macos() {
        for (c, n) in [(Code::KeyA, 0), (Code::KeyB, 0x0b), (Code::Digit5, 0x17), (Code::Space, 0x31), (Code::Backspace, 0x33), (Code::F12, 0x6f)] {
            assert_eq!(virtual_key(c), Some(n));
        }
    }
}
