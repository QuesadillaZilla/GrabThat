//! What GrabThat was opened to do. The menu on its taskbar button (`taskbar.rs`) can only open the app
//! again with a few words, so those say which item it was. When GrabThat is already open, the second
//! copy hands its words to the first and quits.

use tauri::AppHandle;

use crate::shortcuts::Action;
use crate::{login, recent, tray};

const DO: &str = "--do=";

/// The words for a menu item, by its id.
#[cfg_attr(not(windows), allow(dead_code))]
pub fn words(id: &str) -> String {
    format!("{DO}{id}")
}

/// The menu item asked for. Any program can open GrabThat with any words, so it's only ever one that
/// a click in its menus could do, and never quitting.
pub fn asked(words: &[String]) -> Option<String> {
    let id = words.iter().find_map(|w| w.strip_prefix(DO))?;
    (Action::from_id(id).is_some() || recent::id(id).is_some()).then(|| id.to_string())
}

/// Opened again while it was open.
#[cfg_attr(not(windows), allow(dead_code))]
pub fn again(app: &AppHandle, words: &[String]) {
    match asked(words) {
        Some(id) => tray::chosen(app, &id),
        None if words.iter().any(|w| w == login::QUIET) => {}
        None => tray::chosen(app, Action::Library.id()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn asks(w: &str) -> Option<String> {
        asked(&["GrabThat.exe".to_string(), w.to_string()])
    }

    #[test]
    fn every_item_comes_back_from_its_words() {
        for a in Action::ALL {
            assert_eq!(asks(&words(a.id())).as_deref(), Some(a.id()));
        }
        assert_eq!(asks(&words("recent:12")).as_deref(), Some("recent:12"));
    }

    #[test]
    fn nothing_else_is_done() {
        for w in ["--do=quit", "--do=side-tab", "--do=recent:x", "--do=", "region", "--at-login", "--do=page:delete"] {
            assert_eq!(asks(w), None, "{w}");
        }
    }
}
