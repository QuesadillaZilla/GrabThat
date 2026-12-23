//! Stamps the user added in the editor. Each is a picture kept with the pasted ones (pasted.rs),
//! in a folder of its own; `stamps.json` lists the ones on show, by id.

use std::path::PathBuf;

use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::DialogExt;

use crate::util::err;
use crate::{library, pasted, settings};

fn list_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_config_dir().map_err(err)?;
    std::fs::create_dir_all(&dir).map_err(err)?;
    Ok(dir.join("stamps.json"))
}

pub fn list(app: &AppHandle) -> Result<Vec<String>, String> {
    Ok(ids(&settings::read_saved(&list_path(app)?)?))
}

fn ids(saved: &serde_json::Value) -> Vec<String> {
    let all = saved.as_array().into_iter().flatten().filter_map(|v| v.as_str());
    all.filter(|id| pasted::is_stamp(id)).map(str::to_string).collect()
}

/// A list that couldn't be read was set aside: its pictures may still be wanted.
pub fn list_was_damaged(app: &AppHandle) -> Result<bool, String> {
    Ok(list_path(app)?.with_extension("damaged.json").exists())
}

pub fn set(app: &AppHandle, ids: &[String]) -> Result<(), String> {
    if !ids.iter().all(|id| pasted::is_stamp(id)) {
        return Err("not a stamp".into());
    }
    settings::write_json(&list_path(app)?, &ids)
}

/// Adds the clipboard's image, or image files the user picks. Returns the new ones, none if
/// they cancel.
pub fn add(app: &AppHandle, paste: bool) -> Result<Vec<String>, String> {
    let images = if paste {
        pasted::from_clipboard(app)?
    } else {
        let picked = app.dialog().file().set_title("Add Your Own Stamps").add_filter("Images", &library::extensions()).blocking_pick_files();
        let files: Vec<PathBuf> = picked.into_iter().flatten().filter_map(|p| p.into_path().ok()).collect();
        if files.is_empty() {
            return Ok(Vec::new());
        }
        let read = pasted::read_files(app, &files);
        if read.is_empty() {
            return Err("GrabThat couldn't read that image".into());
        }
        read
    };
    let added = images.iter().map(|img| pasted::store_stamp(app, img)).collect::<Result<Vec<_>, _>>()?;
    let mut all = list(app)?;
    all.extend(added.iter().cloned());
    set(app, &all)?;
    Ok(added)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_list_holds_only_stamps() {
        assert_eq!(ids(&serde_json::json!(["s1a", "p2", "../s", 4, "s3"])), ["s1a", "s3"]);
        assert!(ids(&serde_json::Value::Null).is_empty());
    }
}
