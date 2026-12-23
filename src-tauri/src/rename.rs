//! GrabThat used to be called Snapmark. On the first launch after the rename, this moves the
//! old app's things to their new names so nothing is lost:
//!
//! - `~/Library/Application Support/dev.snapmark.app` (library database, thumbnails, pasted
//!   images, settings) → the new app data folder;
//! - `~/Library/WebKit/dev.snapmark.app` (the web view's saved choices) → the new identifier;
//! - `~/Pictures/Snapmark` → `~/Pictures/GrabThat`, with the library's file paths updated.
//!
//! Each folder moves only when the new one doesn't exist yet (or is empty), so it runs once and
//! never mixes two libraries. The web view's own keys are renamed in `src/lib/renamed.ts`.
//! Runs first thing at launch, before anything opens these folders.

use std::path::{Path, PathBuf};

use tauri::{AppHandle, Manager};

const OLD_ID: &str = "dev.snapmark.app";
const OLD_PICTURES: &str = "Snapmark";
pub const PICTURES: &str = "GrabThat";

pub fn migrate(app: &AppHandle) {
    let paths = app.path();
    if let Ok(data) = paths.app_data_dir()
        && let Some(parent) = data.parent()
    {
        move_dir(&parent.join(OLD_ID), &data);
    }
    if let Ok(home) = paths.home_dir() {
        let webkit = home.join("Library/WebKit");
        move_dir(&webkit.join(OLD_ID), &webkit.join(&app.config().identifier));
    }
    if let (Ok(pictures), Ok(data)) = (paths.picture_dir(), paths.app_data_dir()) {
        let (old, new) = (pictures.join(OLD_PICTURES), pictures.join(PICTURES));
        move_dir(&old, &new);
        // Also covers a launch that moved the folder but stopped before updating the paths.
        if new.is_dir() && !old.exists() {
            repoint(&data.join("library.db"), &old, &new);
        }
    }
}

/// Moves `old` to `new` when `old` exists and `new` doesn't, or is an empty folder.
fn move_dir(old: &Path, new: &Path) -> bool {
    if !old.is_dir() {
        return false;
    }
    if new.exists() {
        let empty = std::fs::read_dir(new).map(|mut d| d.next().is_none()).unwrap_or(false);
        if !empty || std::fs::remove_dir(new).is_err() {
            log::warn!("rename: kept {} because {} already has things in it", old.display(), new.display());
            return false;
        }
    }
    if let Some(parent) = new.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    match std::fs::rename(old, new) {
        Ok(()) => {
            log::info!("rename: moved {} to {}", old.display(), new.display());
            true
        }
        Err(e) => {
            log::warn!("rename: couldn't move {} to {}: {e}", old.display(), new.display());
            false
        }
    }
}

/// Points the library's captures that were in `old` at the same files in `new`.
fn repoint(db: &Path, old: &Path, new: &Path) {
    if !db.is_file() {
        return;
    }
    let prefix = |p: &Path| -> PathBuf { p.join("") };
    let (old, new) = (prefix(old).to_string_lossy().into_owned(), prefix(new).to_string_lossy().into_owned());
    let updated = rusqlite::Connection::open(db).and_then(|conn| {
        conn.execute(
            "UPDATE captures SET path = ?2 || substr(path, length(?1) + 1) WHERE substr(path, 1, length(?1)) = ?1",
            (&old, &new),
        )
    });
    match updated {
        Ok(0) => {}
        Ok(n) => log::info!("rename: {n} library paths now in {new}"),
        Err(e) => log::warn!("rename: couldn't update library paths: {e}"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn moves_once_and_repoints_paths() {
        let root = std::env::temp_dir().join(format!("grabthat-rename-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let (old, new) = (root.join("Snapmark"), root.join("GrabThat"));
        std::fs::create_dir_all(&old).unwrap();
        std::fs::write(old.join("a.png"), b"x").unwrap();
        std::fs::create_dir_all(&new).unwrap(); // an empty new folder doesn't block the move
        assert!(move_dir(&old, &new));
        assert!(new.join("a.png").is_file() && !old.exists());

        std::fs::create_dir_all(&old).unwrap();
        assert!(!move_dir(&old, &new), "a folder with things in it is never replaced");

        let db = root.join("library.db");
        let conn = rusqlite::Connection::open(&db).unwrap();
        conn.execute_batch("CREATE TABLE captures (path TEXT NOT NULL UNIQUE)").unwrap();
        let (a, b) = (old.join("a.png"), root.join("Elsewhere/b.png"));
        conn.execute("INSERT INTO captures VALUES (?1), (?2)", (a.to_str(), b.to_str())).unwrap();
        drop(conn);
        repoint(&db, &old, &new);
        let conn = rusqlite::Connection::open(&db).unwrap();
        let paths: Vec<String> = conn
            .prepare("SELECT path FROM captures ORDER BY path")
            .unwrap()
            .query_map([], |r| r.get(0))
            .unwrap()
            .map(Result::unwrap)
            .collect();
        assert_eq!(paths, vec![b.to_string_lossy().into_owned(), new.join("a.png").to_string_lossy().into_owned()]);
        let _ = std::fs::remove_dir_all(&root);
    }
}
