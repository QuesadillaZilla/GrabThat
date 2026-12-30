//! The capture library (PRD LB-1–4/6/7, OC-1): every capture saved to `~/Pictures/GrabThat`
//! is listed in a SQLite database with a thumbnail, its tags and the text Vision read from it,
//! so it can be found by the words in it. Existing images can be imported (copied in).
//!
//! - Images stay where they are (`~/Pictures/GrabThat`). `library.db` and `thumbs/` live in
//!   the app data folder (`~/Library/Application Support/dev.grabthat.app`).
//! - A capture's row is added as soon as its file is on disk (its id is the capture's id), then
//!   a background worker makes the thumbnail and reads the text.
//! - At launch the folder is rescanned: images added by hand are imported, and captures whose
//!   file was renamed are matched to it again. A capture whose file is gone keeps its row (and
//!   so its annotations, tags and favourite) and shows as missing until the file is back.

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicI64, AtomicU64, Ordering};
use std::sync::mpsc::{channel, Sender};
use std::sync::{Arc, Mutex};

use image::RgbaImage;
use rusqlite::types::Value;
use rusqlite::{params, params_from_iter, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager};

use crate::capture::Source;
use crate::util::err;

/// Sharp on a Retina screen at the Library's largest cards.
pub const THUMB_W: u32 = 960;
pub const THUMB_H: u32 = 600;
const SCHEMA_VERSION: i64 = 10;
/// `captures.ocr` is 0 until a capture's text is read, then 1, or 2 if that failed. This one was
/// read and came back empty, and will be read once more.
const READ_AGAIN: i64 = 3;

fn to_read(ocr: i64) -> bool {
    ocr == 0 || ocr == READ_AGAIN
}
/// How much of a grabbed text its slip can show, in characters.
pub const SLIP: usize = 400;
/// Images the library lists. Other formats are converted to PNG when imported.
const LISTED: [&str; 4] = ["png", "jpg", "jpeg", "webp"];
/// Formats `sips` converts on import (iPhone photos, GIFs, TIFFs, BMPs).
const CONVERTED: [&str; 6] = ["heic", "heif", "tif", "tiff", "gif", "bmp"];

/// A job for the background worker: make the thumbnail and read the text. Fresh captures
/// pass their pixels so the worker doesn't reload the file.
struct Job {
    id: i64,
    image: Option<Arc<RgbaImage>>,
}

pub struct Library {
    conn: Mutex<Connection>,
    thumbs: PathBuf,
    jobs: Sender<Job>,
    /// The highest id given out. SQLite would reuse the newest capture's id once it's trashed,
    /// and a new capture would then pick up the old one's edits in an open editor.
    top: AtomicI64,
    /// Where trashed captures' files are kept for a moment, for Undo.
    undo: PathBuf,
    last_trash: Mutex<Option<Trashed>>,
    trash_seq: AtomicU64,
}

/// How long the last move to the Trash can be undone. The message offering it goes sooner.
const UNDO_FOR: std::time::Duration = std::time::Duration::from_secs(30);

/// The last captures moved to the Trash, kept so Undo can put them back.
struct Trashed {
    token: u64,
    captures: Vec<Kept>,
}

struct Kept {
    id: i64,
    path: PathBuf,
    /// The library row, every column by name.
    row: Vec<(String, Value)>,
    /// Another link to (or copy of) the image. `None` if its file was already missing.
    file: Option<PathBuf>,
}

#[derive(Clone, Serialize)]
pub struct Item {
    pub id: i64,
    pub path: String,
    /// The preview to show: the edited one if the capture has annotations, else the plain one.
    pub thumb: String,
    /// The preview file's modified time (ms), to refresh cached images when it changes.
    pub thumb_rev: i64,
    pub name: String,
    pub app: String,
    /// The title of the window it shows, if it had one.
    pub title: String,
    /// The name the user gave it; empty if none.
    pub given: String,
    /// The file's size, for sorting; 0 until it's known.
    pub bytes: i64,
    /// The website it shows, by name ("docs.google.com"), if it was saved.
    pub site: String,
    /// Unix time in milliseconds.
    pub taken: i64,
    /// When its annotations last changed (Unix ms); the capture time if never edited.
    pub modified: i64,
    pub width: u32,
    pub height: u32,
    pub scale: f64,
    pub favourite: bool,
    /// Has annotations, which aren't in the file at `path` (the untouched capture).
    pub edited: bool,
    /// The file at `path` isn't there any more.
    pub missing: bool,
    /// 0 waiting for text recognition, 1 done, 2 failed, 3 to be read once more (`READ_AGAIN`).
    pub ocr: i64,
    pub tags: Vec<String>,
    /// The start of the text, if this is grabbed text. It's shown as a slip and has no picture.
    pub slip: Option<String>,
    /// For searches: the matching text, with the match between \u{1} and \u{2}.
    pub snippet: Option<String>,
    /// For searches: the window title, with any match marked the same way.
    pub title_hit: Option<String>,
    pub site_hit: Option<String>,
    pub given_hit: Option<String>,
}

/// A capture with what its Info panel adds.
#[derive(Serialize)]
pub struct Info {
    #[serde(flatten)]
    pub item: Item,
    /// The exact address of the page it shows, if that was saved.
    pub url: String,
    /// The text read from it.
    pub text: String,
    /// The file's size as it is now; none if it's missing.
    pub file_bytes: Option<u64>,
    /// What its file would be called to match the name it was given, if it isn't yet.
    pub rename_to: Option<String>,
}

impl Item {
    pub fn called(&self) -> crate::settings::Called {
        crate::settings::Called { given: self.given.clone(), app: self.app.clone(), taken: crate::editor::local_time(self.taken) }
    }

    /// The name its file should have, without the ending: none if it has no name of its own or
    /// the file is already called that (or "that 2", as another file has the name).
    fn file_stem_wanted(&self, template: &str) -> Option<String> {
        if self.given.is_empty() || self.missing {
            return None;
        }
        let want = self.called().stem(template, self.width, self.height);
        let is = stem(Path::new(&self.path));
        let same = is == want || is.strip_prefix(&want).and_then(|r| r.strip_prefix(' ')).is_some_and(|n| n.parse::<u32>().is_ok_and(|n| n < 100));
        (!same).then_some(want)
    }
}

/// What an import did.
#[derive(Serialize, Default)]
pub struct Imported {
    pub added: usize,
    /// Already in the library (the same file under the same name).
    pub duplicates: usize,
    /// Not an image the library can read.
    pub skipped: usize,
    /// The new captures, newest first.
    pub ids: Vec<i64>,
    /// The captures that duplicates turned out to be.
    pub same: Vec<i64>,
}

#[derive(Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Query {
    pub text: Option<String>,
    pub app: Option<String>,
    pub tag: Option<String>,
    /// "image", "text" (from Grab Text), or "stack" for images with a tolerance stack: only those.
    pub kind: Option<String>,
    pub favourites: bool,
    pub limit: Option<i64>,
    pub offset: Option<i64>,
    /// "modified", "name", "pixels" or "bytes"; otherwise by when they were taken.
    pub sort: Option<String>,
    /// Oldest, smallest or A first, rather than last.
    #[serde(default)]
    pub up: bool,
}

#[derive(Serialize)]
pub struct Facets {
    pub total: i64,
    pub favourites: i64,
    /// How many are grabbed text; the rest are images.
    pub texts: i64,
    /// How many of the images have a tolerance stack.
    pub stacks: i64,
    pub apps: Vec<(String, i64)>,
    /// Every tag in use with how many captures have it, A–Z.
    pub tags: Vec<(String, i64)>,
    /// Captures per local day ("2026-12-21"), newest first, for the sidebar timeline.
    pub days: Vec<(String, i64)>,
    /// Captures still waiting for text recognition.
    pub pending: i64,
}

/// The library, or an error if its database couldn't be opened at launch. Use this instead of
/// `app.state::<Library>()`, which panics (and with `panic = "abort"`, kills the app) then.
pub fn get(app: &AppHandle) -> Result<tauri::State<'_, Library>, String> {
    app.try_state::<Library>().ok_or_else(|| "the library isn't available".to_string())
}

impl Library {
    /// Opens (or creates) the database and starts the background worker.
    pub fn open(app: &AppHandle) -> Result<Library, String> {
        let dir = app.path().app_data_dir().map_err(err)?;
        let thumbs = dir.join("thumbs");
        std::fs::create_dir_all(&thumbs).map_err(err)?;
        let conn = Connection::open(dir.join("library.db")).map_err(err)?;
        migrate(&conn)?;
        // Finds them without reading every capture's annotations.
        conn.execute_batch(&format!("CREATE INDEX IF NOT EXISTS captures_stacks ON captures (taken) WHERE {HAS_STACK};")).map_err(err)?;
        backfill_modified(&conn, &thumbs);
        let top: i64 = conn.query_row("SELECT coalesce(max(id), 0) FROM captures", [], |r| r.get(0)).map_err(err)?;
        // Left over from last time: past undoing.
        let undo = dir.join("undo");
        let _ = std::fs::remove_dir_all(&undo);
        let (jobs, rx) = channel::<Job>();
        let worker_app = app.clone();
        std::thread::Builder::new()
            .name("library-worker".into())
            .spawn(move || {
                for job in rx {
                    if let Err(e) = process(&worker_app, &job) {
                        log::warn!("library: capture {} not processed: {e}", job.id);
                    }
                }
            })
            .map_err(err)?;
        Ok(Library {
            conn: Mutex::new(conn),
            thumbs,
            jobs,
            top: AtomicI64::new(top),
            undo,
            last_trash: Mutex::new(None),
            trash_seq: AtomicU64::new(0),
        })
    }

    pub fn thumb_path(&self, id: i64) -> PathBuf {
        self.thumbs.join(format!("{id}.jpg"))
    }

    /// The preview with the capture's annotations drawn in, made by the editor.
    pub fn edited_thumb_path(&self, id: i64) -> PathBuf {
        self.thumbs.join(format!("{id}-edited.png"))
    }

    /// The preview to show and its modified time: the edited one when there is one.
    pub fn preview(&self, id: i64) -> (PathBuf, i64) {
        let edited = self.edited_thumb_path(id);
        let path = if edited.exists() { edited } else { self.thumb_path(id) };
        let rev = std::fs::metadata(&path)
            .and_then(|m| m.modified())
            .ok()
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as i64)
            .unwrap_or(0);
        (path, rev)
    }

    /// Adds a capture whose file is on disk. Returns its id.
    pub fn add(&self, path: &Path, from: &Source, taken: chrono::DateTime<chrono::Local>, w: u32, h: u32, scale: f64) -> Result<i64, String> {
        let conn = self.conn.lock().unwrap();
        let id = self.top.fetch_add(1, Ordering::Relaxed) + 1;
        conn.execute(
            "INSERT INTO captures (id, path, name, app, title, taken, width, height, scale, bytes) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
            params![id, path.to_string_lossy(), stem(path), from.app, from.title, taken.timestamp_millis(), w, h, scale, file_bytes(path)],
        )
        .map_err(err)?;
        Ok(id)
    }

    /// Adds grabbed text whose file is on disk. Returns its id.
    pub fn add_text(&self, path: &Path, from: &Source, taken: chrono::DateTime<chrono::Local>, text: &str) -> Result<i64, String> {
        let id = self.add(path, from, taken, 0, 0, 1.0)?;
        let conn = self.conn.lock().unwrap();
        conn.execute("UPDATE captures SET kind = 'text', text = ?2, ocr = 1 WHERE id = ?1", params![id, text])
            .inspect_err(|_| {
                let _ = conn.execute("DELETE FROM captures WHERE id = ?1", [id]);
            })
            .map_err(err)?;
        Ok(id)
    }

    /// Makes a fresh capture's thumbnail and reads its text, in the background.
    pub fn saved(&self, id: i64, image: Arc<RgbaImage>) {
        let _ = self.jobs.send(Job { id, image: Some(image) });
    }

    fn set_bytes(&self, id: i64, bytes: i64) -> Result<(), String> {
        self.conn.lock().unwrap().execute("UPDATE captures SET bytes = ?2 WHERE id = ?1", params![id, bytes]).map(|_| ()).map_err(err)
    }

    /// Keeps the web page a capture shows.
    pub fn set_page(&self, id: i64, page: &crate::website::Page) -> Result<(), String> {
        let conn = self.conn.lock().unwrap();
        conn.execute("UPDATE captures SET site = ?2, url = ?3 WHERE id = ?1", params![id, page.site, page.url]).map_err(err)?;
        Ok(())
    }

    /// Everything known about a capture, for its Info panel.
    pub fn info(&self, id: i64, template: &str) -> Result<Info, String> {
        let item = self.get(id)?;
        let rename_to = item.file_stem_wanted(template).map(|s| match Path::new(&item.path).extension() {
            Some(e) => format!("{s}.{}", e.to_string_lossy()),
            None => s,
        });
        let (url, text) = self
            .conn
            .lock()
            .unwrap()
            .query_row("SELECT url, text FROM captures WHERE id = ?1", [id], |r| Ok((r.get(0)?, r.get(1)?)))
            .map_err(err)?;
        let bytes = std::fs::metadata(&item.path).ok().map(|m| m.len());
        Ok(Info { item, url, text, file_bytes: bytes, rename_to })
    }

    /// Drops a row that never got a picture.
    pub fn forget(&self, id: i64) {
        let _ = self.conn.lock().unwrap().execute("DELETE FROM captures WHERE id = ?1", [id]);
    }

    pub fn get(&self, id: i64) -> Result<Item, String> {
        let conn = self.conn.lock().unwrap();
        conn.query_row(&format!("SELECT {COLUMNS}, NULL, NULL, NULL, NULL FROM captures c WHERE c.id = ?1"), [id], |r| self.row(r))
            .optional()
            .map_err(err)?
            .ok_or_else(|| "That capture is no longer in your Library".into())
    }

    pub fn list(&self, q: &Query) -> Result<Vec<Item>, String> {
        let mut filters = Vec::new();
        let mut args: Vec<rusqlite::types::Value> = Vec::new();
        let text = q.text.as_deref().map(fts_query).filter(|t| !t.is_empty());
        if let Some(t) = &text {
            filters.push("captures_fts MATCH ?".to_string());
            args.push(t.clone().into());
        }
        if let Some(a) = &q.app {
            filters.push("c.app = ?".into());
            args.push(a.clone().into());
        }
        if let Some(t) = &q.tag {
            filters.push("instr(char(10) || lower(c.tags) || char(10), char(10) || lower(?) || char(10)) > 0".into());
            args.push(t.clone().into());
        }
        if let Some(k) = &q.kind {
            if k == "stack" {
                filters.push(HAS_STACK.into());
            } else {
                filters.push("c.kind = ?".into());
                args.push(k.clone().into());
            }
        }
        if q.favourites {
            filters.push("c.favourite = 1".into());
        }
        let wh = if filters.is_empty() { String::new() } else { format!("WHERE {}", filters.join(" AND ")) };
        let (from, snippet) = if text.is_some() {
            (
                "captures_fts JOIN captures c ON c.id = captures_fts.rowid",
                "snippet(captures_fts, 0, char(1), char(2), '…', 12), highlight(captures_fts, 4, char(1), char(2)), highlight(captures_fts, 5, char(1), char(2)), highlight(captures_fts, 6, char(1), char(2))",
            )
        } else {
            ("captures c", "NULL, NULL, NULL, NULL")
        };
        let order = match q.sort.as_deref() {
            Some("modified") => "coalesce(c.modified, c.taken)",
            // The Library puts numbers in names in order (2 before 10); this decides which it gets.
            Some("name") => "lower(coalesce(nullif(c.given, ''), nullif(c.title, ''), nullif(c.app, ''), c.name))",
            Some("pixels") => "c.width * c.height",
            Some("bytes") => "c.bytes",
            _ => "c.taken",
        };
        let way = if q.up { "ASC" } else { "DESC" };
        args.push(q.limit.unwrap_or(500).into());
        args.push(q.offset.unwrap_or(0).into());
        let sql = format!("SELECT {COLUMNS}, {snippet} FROM {from} {wh} ORDER BY {order} {way}, c.taken DESC LIMIT ? OFFSET ?");
        let conn = self.conn.lock().unwrap();
        let mut stmt = conn.prepare(&sql).map_err(err)?;
        let rows = stmt.query_map(params_from_iter(args), |r| self.row(r)).map_err(err)?;
        rows.collect::<Result<_, _>>().map_err(err)
    }

    pub fn facets(&self) -> Result<Facets, String> {
        let conn = self.conn.lock().unwrap();
        let (total, favourites, pending, texts) = conn
            .query_row(
                "SELECT count(*), coalesce(sum(favourite), 0), coalesce(sum(ocr = 0), 0), coalesce(sum(kind = 'text'), 0) FROM captures",
                [],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
            )
            .map_err(err)?;
        let stacks = conn.query_row(&format!("SELECT count(*) FROM captures WHERE {HAS_STACK}"), [], |r| r.get(0)).map_err(err)?;
        let mut stmt = conn
            .prepare("SELECT app, count(*) FROM captures WHERE app != '' GROUP BY app ORDER BY count(*) DESC, app")
            .map_err(err)?;
        let apps = stmt
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))
            .map_err(err)?
            .collect::<Result<_, _>>()
            .map_err(err)?;
        let mut stmt = conn
            .prepare(
                "SELECT strftime('%Y-%m-%d', taken / 1000, 'unixepoch', 'localtime') AS d, count(*)
                 FROM captures GROUP BY d ORDER BY d DESC",
            )
            .map_err(err)?;
        let days = stmt
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))
            .map_err(err)?
            .collect::<Result<_, _>>()
            .map_err(err)?;
        let mut stmt = conn.prepare("SELECT tags FROM captures WHERE tags != ''").map_err(err)?;
        let all: Vec<String> = stmt.query_map([], |r| r.get(0)).map_err(err)?.collect::<Result<_, _>>().map_err(err)?;
        Ok(Facets { total, favourites, texts, stacks, apps, tags: count_tags(&all), days, pending })
    }

    /// Adds and removes tags on captures. A tag already used elsewhere keeps its spelling.
    pub fn set_tags(&self, ids: &[i64], add: &[String], remove: &[String]) -> Result<(), String> {
        let known: Vec<String> = self.facets()?.tags.into_iter().map(|(t, _)| t).collect();
        let add: Vec<String> = add
            .iter()
            .filter_map(|t| clean_tag(t))
            .map(|t| known.iter().find(|k| k.to_lowercase() == t.to_lowercase()).cloned().unwrap_or(t))
            .collect();
        let remove: Vec<String> = remove.iter().filter_map(|t| clean_tag(t)).map(|t| t.to_lowercase()).collect();
        let mut conn = self.conn.lock().unwrap();
        let tx = conn.transaction().map_err(err)?;
        for &id in ids {
            let cur: String = tx.query_row("SELECT tags FROM captures WHERE id = ?1", [id], |r| r.get(0)).map_err(err)?;
            let mut tags = split_tags(&cur);
            tags.retain(|t| !remove.contains(&t.to_lowercase()));
            for t in &add {
                if !tags.iter().any(|x| x.to_lowercase() == t.to_lowercase()) {
                    tags.push(t.clone());
                }
            }
            tx.execute("UPDATE captures SET tags = ?2 WHERE id = ?1", params![id, tags.join("\n")]).map_err(err)?;
        }
        tx.commit().map_err(err)
    }

    /// Renames a tag on every capture that has it; an empty name removes it everywhere.
    pub fn rename_tag(&self, from: &str, to: &str) -> Result<(), String> {
        let from = from.trim().to_lowercase();
        let to = clean_tag(to);
        let mut conn = self.conn.lock().unwrap();
        let tx = conn.transaction().map_err(err)?;
        let rows: Vec<(i64, String)> = {
            let mut stmt = tx.prepare("SELECT id, tags FROM captures WHERE tags != ''").map_err(err)?;
            let rows = stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?))).map_err(err)?;
            rows.collect::<Result<_, _>>().map_err(err)?
        };
        for (id, cur) in rows {
            let tags = split_tags(&cur);
            if !tags.iter().any(|t| t.to_lowercase() == from) {
                continue;
            }
            let mut next: Vec<String> = Vec::new();
            for t in tags {
                let t = if t.to_lowercase() == from { match &to { Some(n) => n.clone(), None => continue } } else { t };
                if !next.iter().any(|x| x.to_lowercase() == t.to_lowercase()) {
                    next.push(t);
                }
            }
            tx.execute("UPDATE captures SET tags = ?2 WHERE id = ?1", params![id, next.join("\n")]).map_err(err)?;
        }
        tx.commit().map_err(err)
    }

    /// The capture's saved annotations, if it has any.
    pub fn doc(&self, id: i64) -> Result<Option<String>, String> {
        self.conn
            .lock()
            .unwrap()
            .query_row("SELECT doc FROM captures WHERE id = ?1", [id], |r| r.get(0))
            .optional()
            .map(Option::flatten)
            .map_err(err)
    }

    /// Every capture's annotations that contain `text`.
    pub fn docs_with(&self, text: &str) -> Result<Vec<String>, String> {
        let conn = self.conn.lock().unwrap();
        let mut stmt = conn.prepare("SELECT doc FROM captures WHERE instr(doc, ?1) > 0").map_err(err)?;
        let rows = stmt.query_map([text], |r| r.get(0)).map_err(err)?;
        rows.collect::<Result<_, _>>().map_err(err)
    }

    /// Saves (or with `None`, clears) the capture's annotations.
    pub fn set_doc(&self, id: i64, doc: Option<&str>) -> Result<(), String> {
        self.conn
            .lock()
            .unwrap()
            // Only a real change counts as modifying it: re-saving the same document (as switching
            // captures does) leaves the time alone.
            .execute(SET_DOC, params![id, doc, chrono::Local::now().timestamp_millis()])
            .map_err(err)
            .and_then(|n| if n == 0 { Err("This capture is no longer in your Library".into()) } else { Ok(()) })
    }

    /// Names a capture; an empty name goes back to the one it came with.
    pub fn rename(&self, id: i64, given: &str) -> Result<(), String> {
        let n = self.conn.lock().unwrap().execute("UPDATE captures SET given = ?2 WHERE id = ?1", params![id, clean_name(given)]).map_err(err)?;
        if n == 0 { Err("That capture is no longer in your Library".into()) } else { Ok(()) }
    }

    /// Names a capture's file after the name it was given, with the date and time. Returns where
    /// the file is now.
    pub fn rename_file(&self, id: i64, template: &str) -> Result<PathBuf, String> {
        let item = self.get(id)?;
        let old = PathBuf::from(&item.path);
        if item.missing {
            return Err("The original file is missing, so it can't be renamed".into());
        }
        let Some(want) = item.file_stem_wanted(template) else { return Ok(old) };
        let is = stem(&old);
        let dir = old.parent().ok_or("The file has no folder")?;
        let ext = old.extension().map(|e| e.to_string_lossy().into_owned()).unwrap_or_default();
        // A change of capitals only: the "other" file there is this one.
        let new = if is.to_lowercase() == want.to_lowercase() { dir.join(format!("{want}.{ext}")) } else { free_name(dir, &want, &ext) };
        std::fs::rename(&old, &new).map_err(|e| format!("The file couldn't be renamed: {e}"))?;
        if let Err(e) = relink(&self.conn.lock().unwrap(), id, &new) {
            let _ = std::fs::rename(&new, &old);
            return Err(e);
        }
        Ok(new)
    }

    pub fn set_favourite(&self, id: i64, on: bool) -> Result<(), String> {
        self.conn
            .lock()
            .unwrap()
            .execute("UPDATE captures SET favourite = ?2 WHERE id = ?1", params![id, on])
            .map(|_| ())
            .map_err(err)
    }

    /// Moves the captures' files to the Trash (so they can be put back) and drops them.
    /// All the files go in one request, so Finder plays its trash sound once, not per file.
    /// Returns a token for `untrash`, or `None` if it can't be undone.
    pub fn trash(&self, ids: &[i64]) -> Result<Option<u64>, String> {
        // One already gone (trashed in another window, say) mustn't stop the rest.
        let items: Vec<(i64, String)> = ids.iter().filter_map(|&id| self.get(id).ok().map(|it| (id, it.path))).collect();
        let paths: Vec<&String> = items.iter().map(|(_, p)| p).filter(|p| Path::new(p).exists()).collect();
        let token = self.trash_seq.fetch_add(1, Ordering::Relaxed) + 1;
        self.drop_kept(None);
        let mut kept: Vec<Kept> = items
            .iter()
            .filter_map(|(id, path)| self.keep(token, *id, Path::new(path)).inspect_err(|e| log::warn!("library: capture {id} can't be kept for Undo: {e}")).ok())
            .collect();
        let result = if paths.is_empty() { Ok(()) } else { trash::delete_all(&paths).map_err(err) };
        // If the Trash stopped part-way, the ones it did take are still forgotten, so they
        // don't linger as "missing"; the rest stay.
        for (id, path) in &items {
            if result.is_ok() || !Path::new(path).exists() {
                self.forget(*id);
                let _ = std::fs::remove_file(self.thumb_path(*id));
                let _ = std::fs::remove_file(self.edited_thumb_path(*id));
            } else {
                kept.retain(|k| k.id != *id);
            }
        }
        // Undo is all or nothing.
        let whole = result.is_ok() && !items.is_empty() && kept.len() == items.len();
        if whole {
            *self.last_trash.lock().unwrap() = Some(Trashed { token, captures: kept });
        } else {
            let _ = std::fs::remove_dir_all(self.undo.join(token.to_string()));
        }
        result.map(|()| whole.then_some(token))
    }

    /// Keeps what's needed to bring a capture back: its row, its previews and its image. The
    /// image is a second link to the same file, so it takes no time or room; a copy only if the
    /// pictures are on another disk.
    fn keep(&self, token: u64, id: i64, path: &Path) -> Result<Kept, String> {
        let row = take_row(&self.conn.lock().unwrap(), id)?;
        let dir = self.undo.join(token.to_string());
        std::fs::create_dir_all(&dir).map_err(err)?;
        for p in [self.thumb_path(id), self.edited_thumb_path(id)] {
            if let Some(name) = p.file_name() {
                let _ = std::fs::copy(&p, dir.join(name)); // may not have been made yet
            }
        }
        let file = path.exists().then(|| dir.join(format!("{id}-image")));
        if let Some(f) = &file {
            std::fs::hard_link(path, f).or_else(|_| std::fs::copy(path, f).map(|_| ())).map_err(err)?;
        }
        Ok(Kept { id, path: path.to_owned(), row, file })
    }

    /// Lets go of what Undo would need: for this token, or whatever there is.
    fn drop_kept(&self, token: Option<u64>) {
        let mut last = self.last_trash.lock().unwrap();
        if let Some(t) = last.take_if(|t| token.is_none_or(|k| k == t.token)) {
            let _ = std::fs::remove_dir_all(self.undo.join(t.token.to_string()));
        }
    }

    /// Undoes a move to the Trash: files, annotations, tags and all. (The Trash keeps its own
    /// copy, which macOS doesn't let apps take out again.)
    pub fn untrash(&self, token: u64) -> Result<(), String> {
        let t = self.last_trash.lock().unwrap().take_if(|t| t.token == token).ok_or("it's too late to undo. Look in the Trash")?;
        let dir = self.undo.join(token.to_string());
        for k in &t.captures {
            if let Err(e) = self.put_back(k, &dir) {
                // What's left can still be put back by trying again.
                *self.last_trash.lock().unwrap() = Some(t);
                return Err(e);
            }
        }
        let _ = std::fs::remove_dir_all(&dir);
        Ok(())
    }

    fn put_back(&self, k: &Kept, dir: &Path) -> Result<(), String> {
        // Already there if it was put back in Finder, or by an earlier try.
        if let Some(f) = &k.file
            && !k.path.exists()
        {
            if let Some(parent) = k.path.parent() {
                std::fs::create_dir_all(parent).map_err(err)?;
            }
            std::fs::rename(f, &k.path).or_else(|_| std::fs::copy(f, &k.path).map(|_| ())).map_err(err)?;
        }
        for p in [self.thumb_path(k.id), self.edited_thumb_path(k.id)] {
            if let Some(name) = p.file_name() {
                let _ = std::fs::copy(dir.join(name), &p);
            }
        }
        put_row(&self.conn.lock().unwrap(), &k.row)?;
        // Trashed before its preview or text was ready: carry on with those.
        let _ = self.jobs.send(Job { id: k.id, image: None });
        Ok(())
    }

    /// Every capture's row, every column, oldest first: what a library file holds (transfer.rs).
    pub fn rows(&self) -> Result<Vec<Row>, String> {
        let conn = self.conn.lock().unwrap();
        let mut stmt = conn.prepare("SELECT * FROM captures ORDER BY id").map_err(err)?;
        let names: Vec<String> = stmt.column_names().into_iter().map(String::from).collect();
        let rows = stmt
            .query_map([], |r| {
                names
                    .iter()
                    .enumerate()
                    .map(|(i, n)| {
                        let v = match r.get(i)? {
                            Value::Integer(n) => n.into(),
                            Value::Real(n) => n.into(),
                            Value::Text(t) => t.into(),
                            _ => serde_json::Value::Null,
                        };
                        Ok((n.clone(), v))
                    })
                    .collect()
            })
            .map_err(err)?;
        rows.collect::<Result<_, _>>().map_err(err)
    }

    pub fn has_path(&self, path: &Path) -> Result<bool, String> {
        let conn = self.conn.lock().unwrap();
        conn.query_row("SELECT EXISTS (SELECT 1 FROM captures WHERE path = ?1)", [path.to_string_lossy()], |r| r.get(0)).map_err(err)
    }

    /// Lists captures brought from another library, whose files are in place, and points `found`
    /// ones at theirs: all of it or nothing. They keep their ids when all are free and newer than
    /// any here, as in an empty library. `each` puts a capture's preview in place, given its
    /// position and id, before anything shows it.
    pub fn take_in(&self, rows: Vec<(Row, PathBuf)>, found: &[(i64, PathBuf)], each: impl Fn(usize, i64) -> Result<(), String>) -> Result<(), String> {
        let id_of = |r: &Row| r.get("id").and_then(|v| v.as_i64()).unwrap_or(0);
        let mut conn = self.conn.lock().unwrap();
        let top = self.top.load(Ordering::Relaxed);
        let mut had: Vec<i64> = rows.iter().map(|(r, _)| id_of(r)).collect();
        let last = had.last().copied().unwrap_or(0);
        // In order and none twice, and leaving room before the ids of captures that aren't in the library.
        let keep = had.first().is_some_and(|&f| f > top) && had.windows(2).all(|w| w[0] < w[1]) && last < crate::capture::SESSION_ID_BASE as i64 / 2;
        if !keep {
            had = (1..=rows.len() as i64).map(|n| top + n).collect();
        }
        let done = (|| {
            let tx = conn.transaction().map_err(err)?;
            for (n, ((row, path), id)) in rows.iter().zip(&had).enumerate() {
                let text = |k: &str| row.get(k).and_then(|v| v.as_str()).unwrap_or("").to_string();
                let int = |k: &str| row.get(k).and_then(|v| v.as_i64());
                let doc = Some(text("doc")).filter(|d| serde_json::from_str::<serde_json::Value>(d).is_ok_and(|d| d.is_object()));
                let kind = if text("kind") == "text" { "text" } else { "image" };
                let scale = row.get("scale").and_then(|v| v.as_f64()).filter(|s| (0.5..=8.0).contains(s)).unwrap_or(2.0);
                let row: Vec<(String, Value)> = vec![
                    ("id".into(), (*id).into()),
                    ("path".into(), path.to_string_lossy().into_owned().into()),
                    ("name".into(), stem(path).into()),
                    ("app".into(), text("app").into()),
                    ("taken".into(), int("taken").unwrap_or(0).into()),
                    ("width".into(), int("width").unwrap_or(0).clamp(0, u32::MAX as i64).into()),
                    ("height".into(), int("height").unwrap_or(0).clamp(0, u32::MAX as i64).into()),
                    ("scale".into(), scale.into()),
                    ("favourite".into(), i64::from(int("favourite") == Some(1)).into()),
                    ("ocr".into(), int("ocr").unwrap_or(0).into()),
                    ("text".into(), text("text").into()),
                    ("doc".into(), doc.into()),
                    ("tags".into(), text("tags").into()),
                    ("modified".into(), int("modified").into()),
                    ("title".into(), text("title").into()),
                    ("site".into(), text("site").into()),
                    ("url".into(), text("url").into()),
                    ("kind".into(), kind.to_string().into()),
                    ("given".into(), clean_name(&text("given")).into()),
                    ("bytes".into(), file_bytes(path).into()),
                ];
                put_row(&tx, &row)?;
                each(n, *id)?;
            }
            for (id, path) in found {
                relink(&tx, *id, path)?;
            }
            tx.commit().map_err(err)
        })();
        if done.is_err() {
            for id in &had {
                let _ = std::fs::remove_file(self.edited_thumb_path(*id));
            }
            return done;
        }
        self.top.fetch_max(had.iter().copied().max().unwrap_or(0), Ordering::Relaxed);
        drop(conn);
        // Newest first, for their previews and any words not read yet.
        for id in found.iter().map(|(id, _)| *id).chain(had.into_iter().rev()) {
            let _ = self.jobs.send(Job { id, image: None });
        }
        Ok(())
    }

    fn row(&self, r: &rusqlite::Row) -> rusqlite::Result<Item> {
        let id: i64 = r.get(0)?;
        let (thumb, thumb_rev) = self.preview(id);
        let path: String = r.get(1)?;
        Ok(Item {
            id,
            missing: !Path::new(&path).exists(),
            path,
            thumb: thumb.to_string_lossy().into_owned(),
            thumb_rev,
            name: r.get(2)?,
            app: r.get(3)?,
            taken: r.get(4)?,
            width: r.get(5)?,
            height: r.get(6)?,
            scale: r.get(7)?,
            favourite: r.get(8)?,
            ocr: r.get(9)?,
            tags: split_tags(&r.get::<_, String>(10)?),
            edited: r.get(11)?,
            modified: r.get(12)?,
            title: r.get(13)?,
            site: r.get(14)?,
            slip: r.get(15)?,
            given: r.get(16)?,
            bytes: r.get(17)?,
            snippet: r.get(18)?,
            title_hit: r.get(19)?,
            site_hit: r.get(20)?,
            given_hit: r.get(21)?,
        })
    }
}

/// Lets the captures just trashed go for good once Undo is no longer offered.
pub fn expire_undo(app: &AppHandle, token: u64) {
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(UNDO_FOR);
        if let Ok(lib) = get(&app) {
            lib.drop_kept(Some(token));
        }
    });
}

/// A capture's row by column, as a library file has it.
pub type Row = serde_json::Map<String, serde_json::Value>;

/// A capture's row, every column, for `put_row`.
fn take_row(conn: &Connection, id: i64) -> Result<Vec<(String, Value)>, String> {
    let mut stmt = conn.prepare("SELECT * FROM captures WHERE id = ?1").map_err(err)?;
    let names: Vec<String> = stmt.column_names().into_iter().map(String::from).collect();
    stmt.query_row([id], |r| names.iter().enumerate().map(|(i, n)| Ok((n.clone(), r.get(i)?))).collect()).map_err(err)
}

/// Puts a row from `take_row` back, unless it's there already.
fn put_row(conn: &Connection, row: &[(String, Value)]) -> Result<(), String> {
    let names: Vec<&str> = row.iter().map(|(n, _)| n.as_str()).collect();
    let marks = vec!["?"; row.len()].join(", ");
    conn.execute(
        &format!("INSERT INTO captures ({}) VALUES ({marks}) ON CONFLICT (id) DO NOTHING", names.join(", ")),
        params_from_iter(row.iter().map(|(_, v)| v)),
    )
    .map(|_| ())
    .map_err(err)
}

/// An arrow of a tolerance stack is on it: only those have this key (`stack.ts`). In something typed
/// the quotes are escaped, so words never match.
const HAS_STACK: &str = "instr(doc, '\"stack\":') > 0";

/// Saves a capture's annotations (?2) and, if they changed, when (?3).
const SET_DOC: &str = "UPDATE captures SET modified = CASE WHEN doc IS ?2 THEN modified ELSE ?3 END, doc = ?2 WHERE id = ?1";

const COLUMNS: &str = "c.id, c.path, c.name, c.app, c.taken, c.width, c.height, c.scale, c.favourite, c.ocr, c.tags, c.doc IS NOT NULL, coalesce(c.modified, c.taken), c.title, c.site, CASE WHEN c.kind = 'text' THEN substr(c.text, 1, 400) END, c.given, c.bytes"; // SLIP

/// Tags are stored one per line in `captures.tags` (so search sees them as words).
fn split_tags(s: &str) -> Vec<String> {
    s.split('\n').map(str::trim).filter(|t| !t.is_empty()).map(String::from).collect()
}

/// A tag as typed, tidied: single spaces, no line breaks, at most 40 characters.
fn clean_tag(t: &str) -> Option<String> {
    let t: String = t.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(40).collect();
    (!t.is_empty()).then_some(t)
}

/// A name as typed, tidied the same way.
fn clean_name(t: &str) -> String {
    t.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(200).collect::<String>().trim().to_string()
}

/// A name as a file can have it: nothing Finder shows oddly or hides, and not too long.
pub fn file_name(name: &str) -> String {
    let clean: String = name.chars().map(|c| if "/:\\".contains(c) || c.is_control() { '-' } else { c }).collect();
    let mut out = String::new();
    for c in clean.trim_start_matches(['.', ' ']).chars() {
        if out.len() + c.len_utf8() > 180 {
            break;
        }
        out.push(c);
    }
    let out = out.trim().to_string();
    if out.is_empty() { "Capture".into() } else { out }
}

fn file_bytes(path: &Path) -> i64 {
    std::fs::metadata(path).map_or(0, |m| m.len() as i64)
}

/// Counts tags across captures, ignoring case (the first spelling seen wins), A–Z.
fn count_tags(rows: &[String]) -> Vec<(String, i64)> {
    let mut out: Vec<(String, i64)> = Vec::new();
    for row in rows {
        for t in split_tags(row) {
            match out.iter_mut().find(|(k, _)| k.to_lowercase() == t.to_lowercase()) {
                Some((_, n)) => *n += 1,
                None => out.push((t, 1)),
            }
        }
    }
    out.sort_by_key(|(k, _)| k.to_lowercase());
    out
}

fn migrate(conn: &Connection) -> Result<(), String> {
    migrate_to(conn, SCHEMA_VERSION)
}

/// `to` is only ever lower in tests, to make a library as an older version left it.
fn migrate_to(conn: &Connection, to: i64) -> Result<(), String> {
    let version: i64 = conn.query_row("PRAGMA user_version", [], |r| r.get(0)).map_err(err)?;
    if version >= to {
        return Ok(());
    }
    if version < 1 {
        create_v1(conn)?;
    }
    if version < 2 {
        // v2: each capture's annotations (the editor's document as JSON), saved as you edit.
        step(conn, "ALTER TABLE captures ADD COLUMN doc TEXT; PRAGMA user_version = 2;")?;
    }
    if version < 3 {
        // v3: tags (PRD LB-4), searchable like the text, app and name.
        step(
            conn,
            "
            ALTER TABLE captures ADD COLUMN tags TEXT NOT NULL DEFAULT '';
            DROP TRIGGER captures_ai;
            DROP TRIGGER captures_ad;
            DROP TRIGGER captures_au;
            DROP TABLE captures_fts;
            CREATE VIRTUAL TABLE captures_fts USING fts5(
                text, app, name, tags,
                content = 'captures', content_rowid = 'id',
                tokenize = 'unicode61 remove_diacritics 2'
            );
            CREATE TRIGGER captures_ai AFTER INSERT ON captures BEGIN
                INSERT INTO captures_fts (rowid, text, app, name, tags) VALUES (new.id, new.text, new.app, new.name, new.tags);
            END;
            CREATE TRIGGER captures_ad AFTER DELETE ON captures BEGIN
                INSERT INTO captures_fts (captures_fts, rowid, text, app, name, tags) VALUES ('delete', old.id, old.text, old.app, old.name, old.tags);
            END;
            CREATE TRIGGER captures_au AFTER UPDATE OF text, app, name, tags ON captures BEGIN
                INSERT INTO captures_fts (captures_fts, rowid, text, app, name, tags) VALUES ('delete', old.id, old.text, old.app, old.name, old.tags);
                INSERT INTO captures_fts (rowid, text, app, name, tags) VALUES (new.id, new.text, new.app, new.name, new.tags);
            END;
            INSERT INTO captures_fts (captures_fts) VALUES ('rebuild');
            PRAGMA user_version = 3;
            ",
        )?;
    }
    if version < 4 {
        // v4: when each capture's annotations last changed, for sorting by recently modified.
        // Null means never edited (sorting falls back to the capture time).
        step(
            conn,
            "ALTER TABLE captures ADD COLUMN modified INTEGER;
             CREATE INDEX captures_modified ON captures (coalesce(modified, taken) DESC);
             PRAGMA user_version = 4;",
        )?;
    }
    if version < 5 && to >= 5 {
        // v5: the title of the window each capture shows (PRD LB-2), searchable like the rest.
        // Captures from before have none.
        step(
            conn,
            "
            ALTER TABLE captures ADD COLUMN title TEXT NOT NULL DEFAULT '';
            DROP TRIGGER captures_ai;
            DROP TRIGGER captures_ad;
            DROP TRIGGER captures_au;
            DROP TABLE captures_fts;
            CREATE VIRTUAL TABLE captures_fts USING fts5(
                text, app, name, tags, title,
                content = 'captures', content_rowid = 'id',
                tokenize = 'unicode61 remove_diacritics 2'
            );
            CREATE TRIGGER captures_ai AFTER INSERT ON captures BEGIN
                INSERT INTO captures_fts (rowid, text, app, name, tags, title) VALUES (new.id, new.text, new.app, new.name, new.tags, new.title);
            END;
            CREATE TRIGGER captures_ad AFTER DELETE ON captures BEGIN
                INSERT INTO captures_fts (captures_fts, rowid, text, app, name, tags, title) VALUES ('delete', old.id, old.text, old.app, old.name, old.tags, old.title);
            END;
            CREATE TRIGGER captures_au AFTER UPDATE OF text, app, name, tags, title ON captures BEGIN
                INSERT INTO captures_fts (captures_fts, rowid, text, app, name, tags, title) VALUES ('delete', old.id, old.text, old.app, old.name, old.tags, old.title);
                INSERT INTO captures_fts (rowid, text, app, name, tags, title) VALUES (new.id, new.text, new.app, new.name, new.tags, new.title);
            END;
            INSERT INTO captures_fts (captures_fts) VALUES ('rebuild');
            PRAGMA user_version = 5;
            ",
        )?;
    }
    if version < 6 && to >= 6 {
        // v6: the website each capture shows (PRD LB-9), searchable too. Only new captures
        // have one, and only if the user wants them saved.
        step(
            conn,
            "
            ALTER TABLE captures ADD COLUMN site TEXT NOT NULL DEFAULT '';
            DROP TRIGGER captures_ai;
            DROP TRIGGER captures_ad;
            DROP TRIGGER captures_au;
            DROP TABLE captures_fts;
            CREATE VIRTUAL TABLE captures_fts USING fts5(
                text, app, name, tags, title, site,
                content = 'captures', content_rowid = 'id',
                tokenize = 'unicode61 remove_diacritics 2'
            );
            CREATE TRIGGER captures_ai AFTER INSERT ON captures BEGIN
                INSERT INTO captures_fts (rowid, text, app, name, tags, title, site) VALUES (new.id, new.text, new.app, new.name, new.tags, new.title, new.site);
            END;
            CREATE TRIGGER captures_ad AFTER DELETE ON captures BEGIN
                INSERT INTO captures_fts (captures_fts, rowid, text, app, name, tags, title, site) VALUES ('delete', old.id, old.text, old.app, old.name, old.tags, old.title, old.site);
            END;
            CREATE TRIGGER captures_au AFTER UPDATE OF text, app, name, tags, title, site ON captures BEGIN
                INSERT INTO captures_fts (captures_fts, rowid, text, app, name, tags, title, site) VALUES ('delete', old.id, old.text, old.app, old.name, old.tags, old.title, old.site);
                INSERT INTO captures_fts (rowid, text, app, name, tags, title, site) VALUES (new.id, new.text, new.app, new.name, new.tags, new.title, new.site);
            END;
            INSERT INTO captures_fts (captures_fts) VALUES ('rebuild');
            PRAGMA user_version = 6;
            ",
        )?;
    }
    if version < 7 && to >= 7 {
        // v7: the page's exact address, for the Info panel. Not in the search index: addresses
        // are full of words that aren't on the page.
        step(
            conn,
            "
            ALTER TABLE captures ADD COLUMN url TEXT NOT NULL DEFAULT '';
            PRAGMA user_version = 7;
            ",
        )?;
    }
    if version < 8 && to >= 8 {
        // v8: whether it's an image or grabbed text.
        step(
            conn,
            "
            ALTER TABLE captures ADD COLUMN kind TEXT NOT NULL DEFAULT 'image';
            PRAGMA user_version = 8;
            ",
        )?;
    }
    if version < 9 && to >= 9 {
        // v9: reading could miss all the text in a wide picture with little on it. Captures that
        // came back empty are read once more. Not 0, which the Library shows as still being read,
        // for good if the file is missing.
        step(
            conn,
            &format!(
                "
                UPDATE captures SET ocr = {READ_AGAIN} WHERE ocr = 1 AND kind != 'text' AND trim(text, ' ' || char(9, 10)) = '';
                PRAGMA user_version = 9;
                "
            ),
        )?;
    }
    if version < 10 && to >= 10 {
        // v10: a name of the user's own (PRD LB-11), searchable, and the file's size, to sort by
        // (LB-8). `sync_folder` fills the sizes in.
        step(
            conn,
            "
            ALTER TABLE captures ADD COLUMN given TEXT NOT NULL DEFAULT '';
            ALTER TABLE captures ADD COLUMN bytes INTEGER NOT NULL DEFAULT 0;
            DROP TRIGGER captures_ai;
            DROP TRIGGER captures_ad;
            DROP TRIGGER captures_au;
            DROP TABLE captures_fts;
            CREATE VIRTUAL TABLE captures_fts USING fts5(
                text, app, name, tags, title, site, given,
                content = 'captures', content_rowid = 'id',
                tokenize = 'unicode61 remove_diacritics 2'
            );
            CREATE TRIGGER captures_ai AFTER INSERT ON captures BEGIN
                INSERT INTO captures_fts (rowid, text, app, name, tags, title, site, given) VALUES (new.id, new.text, new.app, new.name, new.tags, new.title, new.site, new.given);
            END;
            CREATE TRIGGER captures_ad AFTER DELETE ON captures BEGIN
                INSERT INTO captures_fts (captures_fts, rowid, text, app, name, tags, title, site, given) VALUES ('delete', old.id, old.text, old.app, old.name, old.tags, old.title, old.site, old.given);
            END;
            CREATE TRIGGER captures_au AFTER UPDATE OF text, app, name, tags, title, site, given ON captures BEGIN
                INSERT INTO captures_fts (captures_fts, rowid, text, app, name, tags, title, site, given) VALUES ('delete', old.id, old.text, old.app, old.name, old.tags, old.title, old.site, old.given);
                INSERT INTO captures_fts (rowid, text, app, name, tags, title, site, given) VALUES (new.id, new.text, new.app, new.name, new.tags, new.title, new.site, new.given);
            END;
            INSERT INTO captures_fts (captures_fts) VALUES ('rebuild');
            PRAGMA user_version = 10;
            ",
        )?;
    }
    Ok(())
}

/// Runs one migration step in a transaction, so a crash or error part-way leaves the database
/// at the previous version (and the step runs again next launch) rather than half-upgraded.
fn step(conn: &Connection, sql: &str) -> Result<(), String> {
    conn.execute_batch(&format!("BEGIN;\n{sql}\nCOMMIT;")).map_err(|e| {
        let _ = conn.execute_batch("ROLLBACK;");
        err(e)
    })
}

/// Edited captures from before v4 get their last edit time from their edited preview, which
/// is rewritten after every change.
fn backfill_modified(conn: &Connection, thumbs: &Path) {
    let ids: Vec<i64> = conn
        .prepare("SELECT id FROM captures WHERE doc IS NOT NULL AND modified IS NULL")
        .and_then(|mut s| s.query_map([], |r| r.get(0))?.collect())
        .unwrap_or_default();
    for id in ids {
        let at = std::fs::metadata(thumbs.join(format!("{id}-edited.png")))
            .and_then(|m| m.modified())
            .ok()
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as i64);
        if let Some(at) = at {
            let _ = conn.execute("UPDATE captures SET modified = ?2 WHERE id = ?1", params![id, at]);
        }
    }
}

fn create_v1(conn: &Connection) -> Result<(), String> {
    // The journal mode can't change inside a transaction.
    conn.execute_batch("PRAGMA journal_mode = WAL;").map_err(err)?;
    step(
        conn,
        "
        CREATE TABLE captures (
            id INTEGER PRIMARY KEY,
            path TEXT NOT NULL UNIQUE,
            name TEXT NOT NULL DEFAULT '',
            app TEXT NOT NULL DEFAULT '',
            taken INTEGER NOT NULL,
            width INTEGER NOT NULL DEFAULT 0,
            height INTEGER NOT NULL DEFAULT 0,
            scale REAL NOT NULL DEFAULT 2,
            favourite INTEGER NOT NULL DEFAULT 0,
            ocr INTEGER NOT NULL DEFAULT 0,
            text TEXT NOT NULL DEFAULT ''
        );
        CREATE INDEX captures_taken ON captures (taken DESC);
        CREATE VIRTUAL TABLE captures_fts USING fts5(
            text, app, name,
            content = 'captures', content_rowid = 'id',
            tokenize = 'unicode61 remove_diacritics 2'
        );
        CREATE TRIGGER captures_ai AFTER INSERT ON captures BEGIN
            INSERT INTO captures_fts (rowid, text, app, name) VALUES (new.id, new.text, new.app, new.name);
        END;
        CREATE TRIGGER captures_ad AFTER DELETE ON captures BEGIN
            INSERT INTO captures_fts (captures_fts, rowid, text, app, name) VALUES ('delete', old.id, old.text, old.app, old.name);
        END;
        CREATE TRIGGER captures_au AFTER UPDATE OF text, app, name ON captures BEGIN
            INSERT INTO captures_fts (captures_fts, rowid, text, app, name) VALUES ('delete', old.id, old.text, old.app, old.name);
            INSERT INTO captures_fts (rowid, text, app, name) VALUES (new.id, new.text, new.app, new.name);
        END;
        PRAGMA user_version = 1;
        ",
    )
}

/// Turns what the user typed into an FTS5 query: every word must appear, as a prefix
/// ("invo 44" finds "Invoice 4417"). Quotes keep punctuation from being read as syntax.
fn fts_query(input: &str) -> String {
    input
        .split_whitespace()
        .map(|w| format!("\"{}\"*", w.replace('"', "\"\"")))
        .collect::<Vec<_>>()
        .join(" ")
}

fn stem(path: &Path) -> String {
    path.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default()
}

/// A preview's file: on white where it's see-through.
fn preview_jpeg(small: &image::RgbaImage) -> Result<Vec<u8>, String> {
    crate::settings::encode_jpeg(small, 75, 72.0)
}

/// Whether a preview has black in it, as see-through parts had before 0.4.
fn has_black(thumb: &Path) -> bool {
    image::open(thumb).is_ok_and(|i| {
        let i = i.to_rgb8();
        i.pixels().filter(|p| p.0.iter().all(|&c| c < 3)).count() * 100 > i.pixels().len()
    })
}

fn make_thumb(image: &RgbaImage, to: &Path) -> Result<(), String> {
    let (w, h) = crate::util::fit(image.width(), image.height(), THUMB_W, THUMB_H);
    std::fs::write(to, preview_jpeg(&image::imageops::thumbnail(image, w, h))?).map_err(err)
}

/// Whether a preview was made when they were smaller (before 0.4.3). Only its header is read.
fn is_small(thumb: &Path, w: u32, h: u32) -> bool {
    image::image_dimensions(thumb).is_ok_and(|(tw, _)| tw < crate::util::fit(w, h, THUMB_W, THUMB_H).0)
}

/// Makes small previews again at today's size, one at a time on a thread of its own, so new
/// captures aren't kept waiting. If the app quits first, the rest are done next time.
fn enlarge(app: &AppHandle, ids: Vec<i64>) {
    if ids.is_empty() {
        return;
    }
    let app = app.clone();
    std::thread::spawn(move || {
        let Ok(lib) = get(&app) else { return };
        let t = std::time::Instant::now();
        for (n, id) in ids.iter().enumerate() {
            let made = lib.get(*id).and_then(|it| make_thumb(&image::open(&it.path).map_err(err)?.to_rgba8(), &lib.thumb_path(*id)));
            if let Err(e) = made {
                log::warn!("library: preview {id} not made larger: {e}");
            }
            if n % 40 == 39 {
                let _ = app.emit("library:changed", 0);
            }
            std::thread::sleep(std::time::Duration::from_millis(20));
        }
        log::info!("library: made {} previews larger in {} ms", ids.len(), t.elapsed().as_millis());
        let _ = app.emit("library:changed", 0);
    });
}

/// Background job: thumbnail first (so the grid fills in), then the text.
fn process(app: &AppHandle, job: &Job) -> Result<(), String> {
    let lib = get(app)?;
    let item = lib.get(job.id)?;
    if item.slip.is_some() {
        return Ok(()); // nothing to picture or read
    }
    let image = match &job.image {
        Some(img) => img.clone(),
        None => Arc::new(image::open(&item.path).map_err(err)?.to_rgba8()),
    };
    let thumb = lib.thumb_path(job.id);
    if !thumb.exists() {
        // The row is added before the picture is written.
        lib.set_bytes(job.id, file_bytes(Path::new(&item.path)))?;
        make_thumb(&image, &thumb)?;
        let _ = app.emit("library:changed", job.id);
    }
    if to_read(item.ocr) {
        let t = std::time::Instant::now();
        let (text, state) = match crate::ocr::recognize(&image, crate::ocr::For::Library) {
            Ok(lines) => (crate::ocr::layout(&lines), 1),
            Err(e) => {
                log::warn!("library: text recognition failed for {}: {e}", job.id);
                (String::new(), 2)
            }
        };
        log::info!("library: read {} chars from capture {} in {} ms", text.len(), job.id, t.elapsed().as_millis());
        lib.conn
            .lock()
            .unwrap()
            .execute("UPDATE captures SET text = ?2, ocr = ?3 WHERE id = ?1", params![job.id, text, state])
            .map_err(err)?;
        let _ = app.emit("library:changed", job.id);
    }
    Ok(())
}

/// A capture whose file isn't where the database says, for matching it to a renamed file.
struct Lost {
    id: i64,
    taken: i64,
    width: u32,
    height: u32,
}

/// Which lost capture a new file is, if exactly one fits: the same size in pixels, and made
/// when the capture was taken. (Renaming a file keeps its creation time.)
fn renamed_from(lost: &[Lost], made: i64, w: u32, h: u32) -> Option<i64> {
    let mut fits = lost.iter().filter(|l| l.width == w && l.height == h && (l.taken - made).abs() <= 3000);
    match (fits.next(), fits.next()) {
        (Some(l), None) => Some(l.id),
        _ => None,
    }
}

/// Points a capture at its file's new place, keeping everything else about it.
fn relink(conn: &Connection, id: i64, path: &Path) -> Result<(), String> {
    conn.execute("UPDATE captures SET path = ?2, name = ?3 WHERE id = ?1", params![id, path.to_string_lossy(), stem(path)])
        .map(|_| ())
        .map_err(err)
}

/// Whether a file has the kind of name GrabThat gives captures.
pub fn is_ours(path: &Path) -> bool {
    let name = stem(path);
    // macOS names its own screenshots much the same way, so the start counts too.
    ["GrabThat ", "Snapmark "].iter().any(|n| name.starts_with(n)) && taken_from_name(path).is_some()
}

/// An empty capture file over a minute old (a fresh one is empty only for the moment between
/// claiming its name and writing it).
fn is_dead_placeholder(path: &Path) -> bool {
    std::fs::metadata(path).is_ok_and(|m| {
        m.len() == 0 && m.modified().ok().and_then(|t| t.elapsed().ok()).is_some_and(|age| age.as_secs() > 60)
    })
}

/// Brings the database in line with the folder: imports new images, finds renamed ones, and
/// queues anything without a thumbnail or text. Runs once at launch.
pub fn sync_folder(app: &AppHandle) -> Result<(), String> {
    let lib = get(app)?;
    let dir = app.path().picture_dir().map_err(err)?.join(crate::rename::PICTURES);
    // First, captures cut off while being saved.
    let recovered = crate::capture::recover(&dir);
    if recovered > 0 {
        log::info!("library: recovered {recovered} interrupted captures");
    }
    let known: Vec<(Lost, String, i64, bool, i64)> = {
        let conn = lib.conn.lock().unwrap();
        let mut stmt = conn.prepare("SELECT id, taken, width, height, path, ocr, kind = 'text', bytes FROM captures").map_err(err)?;
        let rows = stmt
            .query_map([], |r| {
                Ok((Lost { id: r.get(0)?, taken: r.get(1)?, width: r.get(2)?, height: r.get(3)? }, r.get(4)?, r.get(5)?, r.get(6)?, r.get(7)?))
            })
            .map_err(err)?;
        rows.collect::<Result<_, _>>().map_err(err)?
    };
    let mut changed = false;
    let mut queue = Vec::new();
    let mut small = Vec::new();
    let mut sizes = Vec::new();
    // Once: previews that may show see-through parts as black are made again.
    let on_white = lib.thumbs.join("on-white");
    let look = !on_white.exists();
    let known_paths: std::collections::HashSet<String> = known.iter().map(|(_, p, ..)| p.clone()).collect();
    let total = known.len();
    let mut lost = Vec::new();
    for (row, path, ocr, text, bytes) in known {
        let now = file_bytes(Path::new(&path));
        if now > 0 && now != bytes {
            sizes.push((row.id, now));
        }
        if !Path::new(&path).exists() {
            lost.push(row);
        } else if is_dead_placeholder(Path::new(&path)) {
            // From before captures were saved first (0.1.3): the app stopped before writing the
            // picture, so there's none to keep.
            log::warn!("library: removing capture {} whose file was never written", row.id);
            let _ = std::fs::remove_file(&path);
            lib.forget(row.id);
            changed = true;
        } else if !text {
            let thumb = lib.thumb_path(row.id);
            if look && has_black(&thumb) {
                let _ = std::fs::remove_file(&thumb);
            }
            if to_read(ocr) || !thumb.exists() {
                queue.push(row.id);
            }
            if is_small(&thumb, row.width, row.height) {
                small.push(row.id);
            }
        }
    }
    if look {
        let _ = std::fs::write(&on_white, "");
    }
    if !sizes.is_empty() {
        let mut conn = lib.conn.lock().unwrap();
        let tx = conn.transaction().map_err(err)?;
        for (id, bytes) in sizes {
            tx.execute("UPDATE captures SET bytes = ?2 WHERE id = ?1", params![id, bytes]).map_err(err)?;
        }
        tx.commit().map_err(err)?;
        changed = true;
    }
    if let Ok(entries) = std::fs::read_dir(&dir) {
        let mut new: Vec<PathBuf> = entries
            .filter_map(|e| e.ok().map(|e| e.path()))
            .filter(|p| {
                let ext = p.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
                LISTED.contains(&ext.as_str()) && !known_paths.contains(p.to_string_lossy().as_ref())
            })
            .collect();
        new.sort();
        for path in new {
            if is_ours(&path) && is_dead_placeholder(&path) {
                let _ = std::fs::remove_file(&path); // a name claimed by a capture that was cut off
                continue;
            }
            let Ok((w, h)) = image::image_dimensions(&path) else { continue };
            let made = std::fs::metadata(&path).and_then(|m| m.created()).map(chrono::DateTime::<chrono::Local>::from);
            if let Some(id) = made.ok().and_then(|t| renamed_from(&lost, t.timestamp_millis(), w, h)) {
                relink(&lib.conn.lock().unwrap(), id, &path)?;
                lost.retain(|l| l.id != id);
                queue.push(id);
                changed = true;
                continue;
            }
            match lib.add(&path, &Source::default(), file_time(&path), w, h, 2.0) {
                Ok(id) => {
                    queue.push(id);
                    changed = true;
                }
                Err(e) => log::warn!("library: could not import {}: {e}", path.display()),
            }
        }
    }
    log::info!("library: {total} captures known, {} missing their file, {} queued for thumbnails/text", lost.len(), queue.len());
    // Newest first, so what the user is most likely to look for is ready soonest.
    queue.sort_unstable_by(|a, b| b.cmp(a));
    for id in queue {
        let _ = lib.jobs.send(Job { id, image: None });
    }
    small.sort_unstable_by(|a, b| b.cmp(a));
    enlarge(app, small);
    if changed {
        let _ = app.emit("library:changed", 0);
    }
    Ok(())
}

fn ext_of(p: &Path) -> String {
    p.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase()
}

/// Whether this is a kind of image GrabThat can open or convert.
pub fn readable(p: &Path) -> bool {
    LISTED.contains(&ext_of(p).as_str()) || needs_converting(p)
}

pub fn needs_converting(p: &Path) -> bool {
    CONVERTED.contains(&ext_of(p).as_str())
}

/// Converts an image to a PNG with macOS's `sips`.
pub fn convert(src: &Path, dest: &Path) -> bool {
    std::process::Command::new("/usr/bin/sips")
        .args(["-s", "format", "png"])
        .arg(src)
        .arg("--out")
        .arg(dest)
        .output()
        .is_ok_and(|o| o.status.success())
}

/// When an image was made: from a GrabThat-style name, else the file's creation time.
fn file_time(path: &Path) -> chrono::DateTime<chrono::Local> {
    taken_from_name(path).unwrap_or_else(|| {
        std::fs::metadata(path)
            .and_then(|m| m.created().or_else(|_| m.modified()))
            .map(chrono::DateTime::<chrono::Local>::from)
            .unwrap_or_else(|_| chrono::Local::now())
    })
}

/// A free file name in `dir`: "name.ext", else "name 2.ext", "name 3.ext"…
fn free_name(dir: &Path, stem: &str, ext: &str) -> PathBuf {
    let first = dir.join(format!("{stem}.{ext}"));
    if !first.exists() {
        return first;
    }
    (2..).map(|n| dir.join(format!("{stem} {n}.{ext}"))).find(|p| !p.exists()).unwrap()
}

fn same_file(a: &Path, b: &Path) -> bool {
    a == b || matches!((std::fs::read(a), std::fs::read(b)), (Ok(a), Ok(b)) if a == b)
}

/// The kinds of image GrabThat reads, for file dialogs.
pub fn extensions() -> Vec<&'static str> {
    LISTED.iter().chain(&CONVERTED).copied().collect()
}

/// Imports images (PRD LB-7): copies them into the GrabThat folder and adds them to the
/// library. Folders are looked through one level deep. PNG, JPEG and WebP are copied as they
/// are; HEIC, TIFF, GIF and BMP are converted to PNG with `sips`. Files already in the
/// library (same name and contents) are skipped. Slow for many files: call off the main thread.
pub fn import(app: &AppHandle, paths: &[PathBuf]) -> Result<Imported, String> {
    let lib = get(app)?;
    let dir = app.path().picture_dir().map_err(err)?.join(crate::rename::PICTURES);
    std::fs::create_dir_all(&dir).map_err(err)?;
    let mut files: Vec<PathBuf> = Vec::new();
    for p in paths {
        if p.is_dir() {
            if let Ok(entries) = std::fs::read_dir(p) {
                let mut inner: Vec<PathBuf> = entries.filter_map(|e| e.ok().map(|e| e.path())).filter(|p| p.is_file()).collect();
                inner.sort();
                files.extend(inner);
            }
        } else {
            files.push(p.clone());
        }
    }
    let known: Vec<(i64, PathBuf, u64)> = {
        let conn = lib.conn.lock().unwrap();
        let mut stmt = conn.prepare("SELECT id, path FROM captures").map_err(err)?;
        let rows = stmt.query_map([], |r| Ok((r.get(0)?, r.get::<_, String>(1)?))).map_err(err)?;
        rows.filter_map(Result::ok)
            .map(|(id, p)| {
                let size = std::fs::metadata(&p).map(|m| m.len()).unwrap_or(0);
                (id, PathBuf::from(p), size)
            })
            .collect()
    };
    let mut out = Imported::default();
    let mut added = Vec::new();
    for src in files {
        if crate::dragout::is_capture(&src) {
            out.duplicates += 1; // dragged here from the corner card
            continue;
        }
        let ext = ext_of(&src);
        let hidden = src.file_name().is_some_and(|n| n.to_string_lossy().starts_with('.'));
        if hidden || !readable(&src) {
            out.skipped += 1;
            continue;
        }
        let size = std::fs::metadata(&src).map(|m| m.len()).unwrap_or(0);
        if let Some((id, ..)) = known.iter().find(|(_, p, s)| *s == size && p.file_name() == src.file_name() && same_file(p, &src)) {
            out.duplicates += 1;
            out.same.push(*id);
            continue;
        }
        let taken = file_time(&src);
        let stem = stem(&src);
        let dest = if LISTED.contains(&ext.as_str()) {
            let dest = free_name(&dir, &stem, &ext);
            if let Err(e) = std::fs::copy(&src, &dest) {
                log::warn!("library: could not copy {}: {e}", src.display());
                out.skipped += 1;
                continue;
            }
            dest
        } else {
            let dest = free_name(&dir, &stem, "png");
            if !convert(&src, &dest) {
                log::warn!("library: could not convert {}", src.display());
                let _ = std::fs::remove_file(&dest);
                out.skipped += 1;
                continue;
            }
            dest
        };
        let Ok((w, h)) = image::image_dimensions(&dest) else {
            log::warn!("library: could not read {}", dest.display());
            let _ = std::fs::remove_file(&dest);
            out.skipped += 1;
            continue;
        };
        // Photos and other images have no Retina scale; treat them as 1 pixel per point.
        match lib.add(&dest, &Source::default(), taken, w, h, 1.0) {
            Ok(id) => {
                added.push(id);
                out.added += 1;
            }
            Err(e) => {
                log::warn!("library: could not add {}: {e}", dest.display());
                out.skipped += 1;
            }
        }
    }
    log::info!("library: imported {} ({} duplicates, {} skipped)", out.added, out.duplicates, out.skipped);
    added.sort_unstable_by(|a, b| b.cmp(a));
    for &id in &added {
        let _ = lib.jobs.send(Job { id, image: None });
    }
    out.ids = added;
    let _ = app.emit("library:changed", 0);
    Ok(out)
}

/// "GrabThat 2026-12-20 at 23.01.49.png" (or the old "Snapmark …") → that local time.
fn taken_from_name(path: &Path) -> Option<chrono::DateTime<chrono::Local>> {
    let stem = stem(path);
    let at = stem.find(" at ")?;
    let date = stem.get(at.checked_sub(10)?..at)?;
    let time = stem.get(at + 4..at + 12)?;
    let naive = chrono::NaiveDateTime::parse_from_str(&format!("{date} {time}"), "%Y-%m-%d %H.%M.%S").ok()?;
    naive.and_local_timezone(chrono::Local).single()
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use chrono::TimeZone;

    #[test]
    fn query_quotes_and_prefixes() {
        assert_eq!(fts_query(" invoice  44\"17 "), "\"invoice\"* \"44\"\"17\"*");
        assert_eq!(fts_query("   "), "");
    }

    #[test]
    fn time_from_file_name() {
        let t = taken_from_name(Path::new("/x/GrabThat 2026-12-20 at 23.01.49 (2).png")).unwrap();
        assert_eq!(t.format("%Y-%m-%d %H:%M:%S").to_string(), "2026-12-20 23:01:49");
        let old = taken_from_name(Path::new("/x/Snapmark 2026-12-20 at 23.01.49.png")).unwrap();
        assert_eq!(old, taken_from_name(Path::new("/x/GrabThat 2026-12-20 at 23.01.49.png")).unwrap(), "names from before the rename");
        assert!(taken_from_name(Path::new("/x/holiday.png")).is_none());
        assert!(is_ours(Path::new("/x/GrabThat 2026-12-20 at 23.01.49 (2).png.part")));
        assert!(!is_ours(Path::new("/x/Screenshot 2026-12-20 at 23.01.49.png")));
    }

    #[test]
    fn a_failed_migration_step_changes_nothing() {
        let conn = Connection::open_in_memory().unwrap();
        migrate(&conn).unwrap();
        let version = |c: &Connection| c.query_row("PRAGMA user_version", [], |r| r.get::<_, i64>(0)).unwrap();
        let before = version(&conn);
        // Adds a column, bumps the version, then fails: all of it must be undone.
        let failed = step(&conn, "ALTER TABLE captures ADD COLUMN extra INTEGER; PRAGMA user_version = 99; SELECT * FROM nowhere;");
        assert!(failed.is_err());
        assert_eq!(version(&conn), before);
        assert!(conn.prepare("SELECT extra FROM captures").is_err(), "the column was rolled back");
        // And the connection isn't left inside a transaction.
        step(&conn, "ALTER TABLE captures ADD COLUMN extra INTEGER;").unwrap();
    }

    #[test]
    fn captures_without_text_are_read_once_more() {
        let conn = Connection::open_in_memory().unwrap();
        migrate_to(&conn, 8).unwrap();
        let add = |id: i64, text: &str, ocr: i64, kind: &str| {
            conn.execute(
                "INSERT INTO captures (id, path, name, app, taken, text, ocr, kind) VALUES (?1, ?1, '', '', 1, ?2, ?3, ?4)",
                params![id, text, ocr, kind],
            )
            .unwrap();
        };
        add(1, "", 1, "image");
        add(2, "\n ", 1, "image");
        add(3, "Hello", 1, "image");
        add(4, "", 0, "image");
        add(5, "", 1, "text");
        let states = || -> Vec<i64> {
            let mut s = conn.prepare("SELECT ocr FROM captures ORDER BY id").unwrap();
            s.query_map([], |r| r.get(0)).unwrap().collect::<Result<_, _>>().unwrap()
        };
        migrate(&conn).unwrap();
        assert_eq!(states(), [READ_AGAIN, READ_AGAIN, 1, 0, 1]);
        assert!(to_read(READ_AGAIN) && to_read(0) && !to_read(1) && !to_read(2));
        // Still empty after that: left alone from then on.
        conn.execute("UPDATE captures SET ocr = 1 WHERE id = 1", []).unwrap();
        migrate(&conn).unwrap();
        assert_eq!(states()[0], 1);
    }

    #[test]
    fn search_finds_words_and_prefixes() {
        let conn = Connection::open_in_memory().unwrap();
        migrate(&conn).unwrap();
        conn.execute(
            "INSERT INTO captures (path, name, app, taken, text) VALUES ('/a.png', 'a', 'Safari', 1, 'Invoice 4417 total $20')",
            [],
        )
        .unwrap();
        conn.execute("INSERT INTO captures (path, name, app, taken, text) VALUES ('/b.png', 'b', 'Mail', 2, 'Hello')", [])
            .unwrap();
        let hits = |q: &str| -> Vec<i64> {
            let mut s = conn.prepare("SELECT rowid FROM captures_fts WHERE captures_fts MATCH ?1").unwrap();
            s.query_map([fts_query(q)], |r| r.get(0)).unwrap().map(|r| r.unwrap()).collect()
        };
        assert_eq!(hits("invo 44"), vec![1]);
        assert_eq!(hits("safari"), vec![1]);
        assert_eq!(hits("hello"), vec![2]);
        assert!(hits("invoice hello").is_empty());
        conn.execute("UPDATE captures SET text = 'Goodbye' WHERE id = 2", []).unwrap();
        assert!(hits("hello").is_empty());
        assert_eq!(hits("goodbye"), vec![2]);
    }

    #[test]
    fn tags_are_tidied_counted_and_searchable() {
        assert_eq!(clean_tag("  bug   report \n "), Some("bug report".into()));
        assert_eq!(clean_tag("   "), None);
        let counted = count_tags(&["Work\nbug".into(), "work".into(), "Bug\nzebra".into()]);
        assert_eq!(counted, vec![("bug".into(), 2), ("Work".into(), 2), ("zebra".into(), 1)]);

        let conn = Connection::open_in_memory().unwrap();
        migrate(&conn).unwrap();
        conn.execute("INSERT INTO captures (path, taken, tags) VALUES ('/a.png', 1, 'Invoices\nclient x')", []).unwrap();
        conn.execute("INSERT INTO captures (path, taken) VALUES ('/b.png', 2)", []).unwrap();
        let search = |q: &str| -> Vec<i64> {
            let mut s = conn.prepare("SELECT rowid FROM captures_fts WHERE captures_fts MATCH ?1").unwrap();
            s.query_map([fts_query(q)], |r| r.get(0)).unwrap().map(|r| r.unwrap()).collect()
        };
        assert_eq!(search("invoic"), vec![1]);
        conn.execute("UPDATE captures SET tags = 'receipts' WHERE id = 2", []).unwrap();
        assert_eq!(search("receipts"), vec![2]);
        let tagged = |t: &str| -> Vec<i64> {
            let mut s = conn
                .prepare("SELECT id FROM captures c WHERE instr(char(10) || lower(c.tags) || char(10), char(10) || lower(?1) || char(10)) > 0")
                .unwrap();
            s.query_map([t], |r| r.get(0)).unwrap().map(|r| r.unwrap()).collect()
        };
        assert_eq!(tagged("CLIENT X"), vec![1]);
        assert!(tagged("client").is_empty(), "a tag matches whole, not as a prefix");
    }

    #[test]
    fn a_renamed_file_keeps_its_annotations() {
        let conn = Connection::open_in_memory().unwrap();
        migrate(&conn).unwrap();
        conn.execute(
            "INSERT INTO captures (path, name, taken, doc, tags, favourite) VALUES ('/old.png', 'old', 1000, '{}', 'work', 1)",
            [],
        )
        .unwrap();
        relink(&conn, 1, Path::new("/new name.png")).unwrap();
        let row: (String, String, String, String, bool) = conn
            .query_row("SELECT path, name, doc, tags, favourite FROM captures", [], |r| {
                Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?))
            })
            .unwrap();
        assert_eq!(row, ("/new name.png".into(), "new name".into(), "{}".into(), "work".into(), true));
    }

    #[test]
    fn renamed_files_match_only_when_certain() {
        let lost = |id, taken, width, height| Lost { id, taken, width, height };
        let list = [lost(1, 10_000, 800, 600), lost(2, 60_000, 800, 600), lost(3, 60_500, 800, 600)];
        assert_eq!(renamed_from(&list, 10_400, 800, 600), Some(1));
        assert_eq!(renamed_from(&list, 10_400, 801, 600), None, "a different size is a different image");
        assert_eq!(renamed_from(&list, 30_000, 800, 600), None, "made at another time");
        assert_eq!(renamed_from(&list, 60_200, 800, 600), None, "two could fit: don't guess");
    }

    #[test]
    fn upgrades_a_v2_database() {
        // A library made before tags existed keeps its rows and gains searchable tags.
        let conn = Connection::open_in_memory().unwrap();
        create_v1(&conn).unwrap();
        conn.execute_batch("ALTER TABLE captures ADD COLUMN doc TEXT; PRAGMA user_version = 2;").unwrap();
        conn.execute("INSERT INTO captures (path, taken, text) VALUES ('/old.png', 1, 'quarterly report')", []).unwrap();
        migrate(&conn).unwrap();
        let hits = |q: &str| -> i64 {
            conn.query_row("SELECT count(*) FROM captures_fts WHERE captures_fts MATCH ?1", [fts_query(q)], |r| r.get(0)).unwrap()
        };
        assert_eq!(hits("quarterly"), 1, "old text is still found after the rebuild");
        conn.execute("UPDATE captures SET tags = 'finance' WHERE id = 1", []).unwrap();
        assert_eq!(hits("finance"), 1);
    }

    #[test]
    fn migrates_and_keeps_annotations() {
        let conn = Connection::open_in_memory().unwrap();
        migrate(&conn).unwrap();
        migrate(&conn).unwrap(); // a second launch changes nothing
        let v: i64 = conn.query_row("PRAGMA user_version", [], |r| r.get(0)).unwrap();
        assert_eq!(v, SCHEMA_VERSION);
        conn.execute("INSERT INTO captures (path, taken) VALUES ('/a.png', 1)", []).unwrap();
        conn.execute("UPDATE captures SET doc = '{\"anns\":[]}' WHERE id = 1", []).unwrap();
        let doc: Option<String> = conn.query_row("SELECT doc FROM captures WHERE id = 1", [], |r| r.get(0)).unwrap();
        assert_eq!(doc.as_deref(), Some("{\"anns\":[]}"));
    }

    #[test]
    fn modified_changes_only_when_the_document_does() {
        let conn = Connection::open_in_memory().unwrap();
        migrate(&conn).unwrap();
        conn.execute("INSERT INTO captures (path, taken) VALUES ('/old.png', 100)", []).unwrap();
        conn.execute("INSERT INTO captures (path, taken) VALUES ('/new.png', 200)", []).unwrap();
        let order = |by: &str| -> Vec<i64> {
            let mut s = conn.prepare(&format!("SELECT id FROM captures ORDER BY {by} DESC")).unwrap();
            s.query_map([], |r| r.get(0)).unwrap().map(|r| r.unwrap()).collect()
        };
        let modified = |id: i64| -> Option<i64> {
            conn.query_row("SELECT modified FROM captures WHERE id = ?1", [id], |r| r.get(0)).unwrap()
        };
        assert_eq!(order("coalesce(modified, taken)"), vec![2, 1], "never edited: capture order");
        conn.execute(SET_DOC, params![1, Some("{\"a\":1}"), 300]).unwrap();
        assert_eq!(modified(1), Some(300));
        assert_eq!(order("coalesce(modified, taken)"), vec![1, 2], "the edited one comes first");
        assert_eq!(order("taken"), vec![2, 1]);
        conn.execute(SET_DOC, params![1, Some("{\"a\":1}"), 400]).unwrap();
        assert_eq!(modified(1), Some(300), "saving the same document again isn't a change");
        conn.execute(SET_DOC, params![1, None::<&str>, 500]).unwrap();
        assert_eq!(modified(1), Some(500), "clearing the annotations is a change");
    }

    /// Every column is taken along: a new one has to be added to `take_in`.
    #[test]
    fn a_moved_row_has_every_column() {
        let (lib, dir) = scratch("columns");
        lib.add(&dir.join("a.png"), &Source::default(), chrono::Local::now(), 1, 1, 1.0).unwrap();
        let known = ["app", "bytes", "doc", "favourite", "given", "height", "id", "kind", "modified", "name", "ocr", "path", "scale", "site", "tags", "taken", "text", "title", "url", "width"];
        let mut has: Vec<String> = lib.rows().unwrap()[0].keys().cloned().collect();
        has.sort();
        assert_eq!(has, known);
        std::fs::remove_dir_all(dir).unwrap();
    }

    /// A library in a temporary folder, with no worker.
    pub(crate) fn scratch(name: &str) -> (Library, PathBuf) {
        let dir = std::env::temp_dir().join(format!("grabthat-test-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join("thumbs")).unwrap();
        let conn = Connection::open_in_memory().unwrap();
        migrate(&conn).unwrap();
        let lib = Library {
            conn: Mutex::new(conn),
            thumbs: dir.join("thumbs"),
            jobs: channel().0,
            top: AtomicI64::new(0),
            undo: dir.join("undo"),
            last_trash: Mutex::new(None),
            trash_seq: AtomicU64::new(0),
        };
        (lib, dir)
    }

    /// The library in a folder, as `scratch` makes one.
    pub(crate) fn opened(dir: &Path) -> Library {
        let conn = Connection::open(dir.join("library.db")).unwrap();
        migrate(&conn).unwrap();
        Library {
            conn: Mutex::new(conn),
            thumbs: dir.join("thumbs"),
            jobs: channel().0,
            top: AtomicI64::new(0),
            undo: dir.join("undo"),
            last_trash: Mutex::new(None),
            trash_seq: AtomicU64::new(0),
        }
    }

    #[test]
    fn a_trashed_capture_comes_back_whole() {
        let (lib, dir) = scratch("untrash");
        let path = dir.join("a.png");
        std::fs::write(&path, b"picture").unwrap();
        let id = lib.add(&path, &Source::new("Safari", "Q3 Budget – Sheets"), chrono::Local::now(), 8, 6, 2.0).unwrap();
        lib.set_doc(id, Some("{\"anns\":[1]}")).unwrap();
        lib.set_tags(&[id], &["Invoices".into()], &[]).unwrap();
        std::fs::write(lib.edited_thumb_path(id), b"preview").unwrap();
        // As `trash` does, without the real Trash.
        let kept = lib.keep(1, id, &path).unwrap();
        std::fs::remove_file(&path).unwrap();
        std::fs::remove_file(lib.edited_thumb_path(id)).unwrap();
        lib.forget(id);
        *lib.last_trash.lock().unwrap() = Some(Trashed { token: 1, captures: vec![kept] });

        assert!(lib.untrash(2).is_err(), "only the last move can be undone");
        lib.untrash(1).unwrap();
        assert_eq!(std::fs::read(&path).unwrap(), b"picture");
        assert_eq!(std::fs::read(lib.edited_thumb_path(id)).unwrap(), b"preview");
        assert_eq!(lib.doc(id).unwrap().as_deref(), Some("{\"anns\":[1]}"));
        assert_eq!(lib.get(id).unwrap().tags, vec!["Invoices"]);
        let found = lib.list(&Query { text: Some("invoices".into()), ..Default::default() }).unwrap();
        assert_eq!(found.len(), 1, "and it can be searched for again");
        assert_eq!(found[0].title, "Q3 Budget – Sheets");
        assert!(lib.untrash(1).is_err());
        assert!(!dir.join("undo/1").exists());
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn captures_are_found_by_window_title() {
        let (lib, dir) = scratch("titles");
        let add = |name: &str, app: &str, title: &str| lib.add(&dir.join(name), &Source::new(app, title), chrono::Local::now(), 1, 1, 1.0).unwrap();
        let sheet = add("a.png", "Safari", "Q3 Budget – Sheets");
        add("b.png", "Safari", "News");
        let find = |t: &str| lib.list(&Query { text: Some(t.into()), ..Default::default() }).unwrap();
        let page = crate::website::Page { site: "docs.google.com".into(), url: "https://docs.google.com/d/1?x=secret".into() };
        lib.set_page(sheet, &page).unwrap();
        assert_eq!(lib.info(sheet, "").unwrap().url, page.url);
        assert!(find("secret").is_empty(), "only the site is searched");
        let google = find("google");
        assert_eq!((google.len(), google[0].site_hit.as_deref()), (1, Some("docs.\u{1}google\u{2}.com")));
        assert_eq!(find("docs.google.com").len(), 1);
        let hits = find("budg safari");
        assert_eq!(hits.iter().map(|i| i.id).collect::<Vec<_>>(), [sheet]);
        assert_eq!(hits[0].title_hit.as_deref(), Some("Q3 \u{1}Budget\u{2} – Sheets"));
        assert_eq!(find("safari").len(), 2);
        assert!(lib.get(sheet).unwrap().title_hit.is_none());
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_name_of_its_own_is_shown_searched_and_undone() {
        let (lib, dir) = scratch("names");
        let path = dir.join("GrabThat 1.png");
        std::fs::write(&path, b"picture").unwrap();
        let at = chrono::Local.with_ymd_and_hms(2026, 12, 21, 9, 5, 7).unwrap();
        let id = lib.add(&path, &Source::new("Safari", "Checkout"), at, 1, 1, 1.0).unwrap();
        let find = |t: &str| lib.list(&Query { text: Some(t.into()), ..Default::default() }).unwrap();
        lib.rename(id, "  Card declined,\n bug: 41/2 ").unwrap();
        let hit = find("declin");
        assert_eq!(hit[0].given, "Card declined, bug: 41/2");
        assert_eq!(hit[0].given_hit.as_deref(), Some("Card \u{1}declined\u{2}, bug: 41/2"));
        assert_eq!(find("checkout").len(), 1, "still found by its window");
        assert_eq!(stem(Path::new(&lib.get(id).unwrap().path)), "GrabThat 1", "the file keeps its name unless asked");
        let named = "Card declined, bug- 41-2 2026-12-21 at 09.05.07";
        let t = crate::settings::DEFAULT_TEMPLATE;
        assert_eq!(lib.info(id, t).unwrap().rename_to, Some(format!("{named}.png")));

        std::fs::write(dir.join(format!("{named}.png")), b"other").unwrap();
        let new = lib.rename_file(id, t).unwrap();
        assert_eq!(new, dir.join(format!("{named} 2.png")), "never over another file");
        assert_eq!(std::fs::read(&new).unwrap(), b"picture");
        assert!(!path.exists() && !lib.get(id).unwrap().missing);
        assert_eq!(lib.rename_file(id, t).unwrap(), new, "and asking again changes nothing");
        assert_eq!(lib.info(id, t).unwrap().rename_to, None);

        lib.rename(id, " ").unwrap();
        assert_eq!(lib.get(id).unwrap().given, "");
        assert_eq!(file_name("..hidden"), "hidden");
        assert!(file_name(&"é".repeat(300)).len() <= 180);
        std::fs::remove_file(&new).unwrap();
        assert!(lib.rename_file(id, t).is_err());
        assert!(lib.rename(99, "x").is_err());
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn lists_by_name_and_by_size_both_ways() {
        let (lib, dir) = scratch("sorts");
        let add = |file: &str, app: &str, title: &str, bytes: usize, side: u32| {
            std::fs::write(dir.join(file), vec![0; bytes]).unwrap();
            lib.add(&dir.join(file), &Source::new(app, title), chrono::Local::now(), side, side, 1.0).unwrap()
        };
        let (a, b, c) = (add("1.png", "Notes", "banana", 30, 5), add("2.png", "Mail", "", 10, 9), add("3.png", "Notes", "Cherry", 20, 1));
        let by = |sort: &str, up: bool| lib.list(&Query { sort: Some(sort.into()), up, ..Default::default() }).unwrap().iter().map(|i| i.id).collect::<Vec<_>>();
        assert_eq!(by("name", true), [a, c, b]);
        lib.rename(c, "Apple").unwrap();
        assert_eq!(by("name", true), [c, a, b], "by the name shown");
        assert_eq!(by("name", false), [b, a, c]);
        assert_eq!((by("bytes", false), by("pixels", false)), (vec![a, c, b], vec![b, a, c]));
        assert_eq!(by("bytes", true), [b, c, a]);
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn previews_from_before_are_made_larger() {
        let (_lib, dir) = scratch("large");
        let (big, file) = (RgbaImage::new(1600, 1000), dir.join("t.jpg"));
        std::fs::write(&file, preview_jpeg(&RgbaImage::new(480, 300)).unwrap()).unwrap();
        assert!(is_small(&file, 1600, 1000));
        assert!(!is_small(&file, 480, 300), "all there is");
        make_thumb(&big, &file).unwrap();
        assert!(!is_small(&file, 1600, 1000));
        assert!(!is_small(&dir.join("none.jpg"), 1600, 1000), "one not made yet is made anyway");
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn grabbed_text_is_a_kind_of_its_own() {
        let (lib, dir) = scratch("kinds");
        let (from, now) = (Source::new("Mail", ""), chrono::Local::now());
        let image = lib.add(&dir.join("a.png"), &from, now, 1, 1, 1.0).unwrap();
        let long = format!("Order 4471 {}", "é".repeat(SLIP));
        let text = lib.add_text(&dir.join("b.txt"), &from, now, &long).unwrap();
        let of = |kind: &str| lib.list(&Query { kind: Some(kind.into()), ..Default::default() }).unwrap().iter().map(|i| i.id).collect::<Vec<_>>();
        assert_eq!((of("image"), of("text")), (vec![image], vec![text]));
        let item = lib.get(text).unwrap();
        assert_eq!((item.ocr, item.slip.unwrap().chars().count()), (1, SLIP), "read already, and only its start is listed");
        assert_eq!(lib.get(image).unwrap().slip, None);
        assert_eq!(lib.info(text, "").unwrap().text, long);
        let f = lib.facets().unwrap();
        assert_eq!((f.total, f.texts, f.pending), (2, 1, 1));
        let found = lib.list(&Query { text: Some("4471".into()), ..Default::default() }).unwrap();
        assert_eq!(found[0].id, text);
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn captures_with_a_tolerance_stack_are_found() {
        let (lib, dir) = scratch("stacks");
        let (from, now) = (Source::new("Preview", ""), chrono::Local::now());
        let [stack, words, _plain] = ["a", "b", "c"].map(|n| lib.add(&dir.join(format!("{n}.png")), &from, now, 1, 1, 1.0).unwrap());
        let doc = |ann: serde_json::Value| serde_json::json!({ "anns": [ann] }).to_string();
        lib.set_doc(stack, Some(&doc(serde_json::json!({ "type": "line", "stack": 1 })))).unwrap();
        lib.set_doc(words, Some(&doc(serde_json::json!({ "type": "text", "text": "\"stack\":1" })))).unwrap();
        let found = || lib.list(&Query { kind: Some("stack".into()), ..Default::default() }).unwrap().iter().map(|i| i.id).collect::<Vec<_>>();
        assert_eq!((found(), lib.facets().unwrap().stacks), (vec![stack], 1));
        lib.set_doc(stack, None).unwrap();
        assert_eq!((found(), lib.facets().unwrap().stacks), (vec![], 0), "its arrows were deleted");
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn see_through_previews_are_white() {
        let (_lib, dir) = scratch("clear");
        let clear = image::RgbaImage::new(60, 40);
        let file = dir.join("t.jpg");
        image::DynamicImage::ImageRgba8(clear.clone()).to_rgb8().save(&file).unwrap();
        assert!(has_black(&file), "as it was before");
        std::fs::write(&file, preview_jpeg(&clear).unwrap()).unwrap();
        assert!(!has_black(&file));
        assert!(image::open(&file).unwrap().to_rgb8().pixels().all(|p| p.0.iter().all(|&c| c > 250)));
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_library_from_an_older_version_still_works() {
        for version in [4, 5, 6, 7, 8, 9] {
            upgrades_from(version);
        }
    }

    /// Version 4 is as 0.1.3 left it.
    fn upgrades_from(version: i64) {
        let conn = Connection::open_in_memory().unwrap();
        migrate_to(&conn, version).unwrap();
        let old = "INSERT INTO captures (path, name, app, taken, text, tags) VALUES (?1, 'a', 'Mail', 1, 'Invoice 4417', 'work')";
        conn.execute(old, ["/a.png"]).unwrap();
        migrate(&conn).unwrap();
        let hits = |q: &str| conn.query_row("SELECT count(*) FROM captures_fts WHERE captures_fts MATCH ?1", [fts_query(q)], |r| r.get::<_, i64>(0)).unwrap();
        assert_eq!((hits("invoice"), hits("work"), hits("mail")), (1, 1, 1));
        // An older GrabThat can go on adding to it.
        conn.execute(old, ["/b.png"]).unwrap();
        assert_eq!(hits("invoice"), 2);
        conn.execute("DELETE FROM captures WHERE path = '/a.png'", []).unwrap();
        assert_eq!(hits("invoice"), 1);
    }

    #[test]
    fn a_trashed_captures_id_is_never_reused() {
        let (lib, dir) = scratch("ids");
        let add = |name: &str| lib.add(&dir.join(name), &Source::default(), chrono::Local::now(), 1, 1, 1.0).unwrap();
        let first = add("a.png");
        lib.forget(first);
        assert!(add("b.png") > first);
        std::fs::remove_dir_all(dir).unwrap();
    }
}
