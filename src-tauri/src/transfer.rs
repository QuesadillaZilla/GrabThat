//! The whole library in one file, to move it to another Mac or keep it safe (PRD LB-17): every
//! capture with its edits, name, tags and text, the pasted images and stamps they use, and, if
//! wanted there, the settings, looks, colors and stamps.
//!
//! - The file is a zip. `library.json` says what's inside, `captures.json` holds the captures as
//!   the database has them, `setup.json` the settings, and `p/` the pictures.
//! - Pictures are packed as lossless WebP, about half a PNG's size, and checked pixel by pixel as
//!   they're packed. One that WebP can't hold exactly is kept as its own file. The same picture
//!   used twice is there once: it goes by a hash of its pixels, which is also how a capture that's
//!   already in the library is told from a new one.
//! - An import only ever adds. Pictures are unpacked to `incoming/` first, then moved into place
//!   and listed in one go; `recover` tidies up if that was cut short.
//! - The file may come from anyone: names, sizes and ids in it are checked before use.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs::File;
use std::io::{BufReader, BufWriter, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Condvar, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use image::{ExtendedColorType, ImageEncoder};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use sha2::{Digest, Sha256};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

use crate::library::{self, Library};
use crate::pasted;
use crate::util::err;
use crate::webp;

pub const EXT: &str = "grabthatlibrary";
/// Raised when an older GrabThat couldn't read the file properly.
const FORMAT: u32 = 1;
const STOPPED: &str = "stopped";
const DAMAGED: &str = "This file is damaged, so nothing was changed";
/// The most a list in the file may unpack to. A hundred thousand captures take about this.
const MAX_LIST: u64 = 1 << 30;
/// The most pixels of a picture, a little over the largest GrabThat makes.
const MAX_PIXELS: u64 = 400_000_000;
/// The most a picture kept as its own file may take.
const MAX_FILE: u64 = 4 << 30;
/// Pixels being worked on at once, so large captures don't take all the memory.
const AT_ONCE: u64 = 60_000_000;

/// Where everything is.
#[derive(Clone)]
pub struct Places {
    /// `~/Pictures/GrabThat`
    pub pictures: PathBuf,
    /// The app's own folder.
    pub data: PathBuf,
}

impl Places {
    fn kept(&self, id: &str) -> PathBuf {
        self.data.join(pasted::folder_of(id)).join(format!("{id}.png"))
    }

    fn incoming(&self) -> PathBuf {
        self.data.join("incoming")
    }
}

/// How far it is, and whether to stop.
pub struct Watch<'a> {
    pub stop: &'a AtomicBool,
    pub said: &'a (dyn Fn(usize, usize) + Sync),
}

impl Watch<'_> {
    fn go(&self) -> Result<(), String> {
        if self.stop.load(Ordering::Relaxed) { Err(STOPPED.into()) } else { Ok(()) }
    }
}

pub fn was_stopped(e: &str) -> bool {
    e == STOPPED
}

// ---- What's in the file ----------------------------------------------------------------------

#[derive(Clone, Debug, Serialize, Deserialize)]
struct Cover {
    format: u32,
    /// The GrabThat that made it.
    app: String,
    /// When, in Unix ms.
    made: i64,
    captures: usize,
    /// How many of them have lost their picture.
    missing: usize,
}

#[derive(Default, Serialize, Deserialize)]
struct Contents {
    captures: Vec<Capture>,
    /// Pasted images and stamps: which picture each is.
    pasted: BTreeMap<String, String>,
    pictures: BTreeMap<String, Picture>,
}

#[derive(Clone, Serialize, Deserialize)]
struct Capture {
    /// The database's row, but for its path.
    row: Map<String, Value>,
    /// Its file's name.
    file: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    picture: Option<String>,
    /// Its preview with the edits on it, which only the editor can draw.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    preview: Option<String>,
    /// When its file was made and last changed, in Unix ms.
    #[serde(default)]
    times: Option<(i64, i64)>,
}

impl Capture {
    fn int(&self, k: &str) -> i64 {
        self.row.get(k).and_then(Value::as_i64).unwrap_or(0)
    }
    fn str(&self, k: &str) -> &str {
        self.row.get(k).and_then(Value::as_str).unwrap_or("")
    }
}

#[derive(Clone, Serialize, Deserialize)]
struct Picture {
    /// What its file takes, unpacked.
    bytes: u64,
    /// Width, height and channels if it's packed as WebP; without them it's the file itself.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    size: Option<(u32, u32, u8)>,
}

/// Settings and what else belongs to the person rather than to a capture.
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Setup {
    pub settings: Value,
    pub quick_styles: Value,
    pub colors: Value,
    pub stamps: Vec<String>,
    /// What the pages keep for themselves, by key.
    pub pages: BTreeMap<String, String>,
}

// ---- Packing pictures ------------------------------------------------------------------------

/// Whether a PNG is nothing but 8-bit color, with or without see-through parts. Then its pixels
/// are all there is to keep.
fn plain_png(b: &[u8]) -> bool {
    if b.len() < 33 || &b[..8] != b"\x89PNG\r\n\x1a\n" || &b[12..16] != b"IHDR" || b[24] != 8 || !matches!(b[25], 2 | 6) || b[28] != 0 {
        return false;
    }
    let mut at = 8;
    while let Some(head) = b.get(at..at + 8) {
        let len = u32::from_be_bytes([head[0], head[1], head[2], head[3]]) as usize;
        match &head[4..] {
            b"IHDR" | b"IDAT" => at += len + 12,
            b"IEND" => return true,
            _ => return false,
        }
    }
    false
}

/// A PNG without the notes some have between its picture. The editor's window adds two to every
/// preview, and they say nothing.
fn bare(png: Vec<u8>) -> Vec<u8> {
    let mut out = png.get(..8).unwrap_or_default().to_vec();
    let mut at = 8;
    while let Some(head) = png.get(at..at + 8) {
        let end = at + u32::from_be_bytes([head[0], head[1], head[2], head[3]]) as usize + 12;
        let Some(chunk) = png.get(at..end) else { return png };
        if !matches!(&head[4..], b"sRGB" | b"eXIf") {
            out.extend_from_slice(chunk);
        }
        at = end;
    }
    if at == png.len() { out } else { png }
}

struct Pixels {
    w: u32,
    h: u32,
    channels: u8,
    rgba: Vec<u8>,
}

impl Pixels {
    fn read(png: &[u8]) -> Option<Pixels> {
        if !plain_png(png) {
            return None;
        }
        let img = image::load_from_memory_with_format(png, image::ImageFormat::Png).ok()?;
        let channels = img.color().channel_count();
        let (w, h) = (img.width(), img.height());
        (w <= webp::SIDE && w as u64 * h as u64 <= MAX_PIXELS).then(|| Pixels { w, h, channels, rgba: img.into_rgba8().into_raw() })
    }

    fn id(&self) -> String {
        let mut s = Sha256::new();
        for n in [self.w, self.h, self.channels as u32] {
            s.update(n.to_le_bytes());
        }
        s.update(&self.rgba);
        short(s)
    }

    /// The picture's strips, top to bottom: a WebP can't be as tall as a long scrolling capture.
    fn pack(&self) -> Option<Vec<Vec<u8>>> {
        let row = self.w as usize * 4;
        let mut back = Vec::new();
        self.rgba
            .chunks(row * webp::SIDE as usize)
            .map(|strip| {
                let h = (strip.len() / row) as u32;
                let packed = webp::pack(strip, self.w, h)?;
                back.resize(strip.len(), 0);
                (webp::unpack(&packed, self.w, h, &mut back) && back == strip).then_some(packed)
            })
            .collect()
    }

    fn png(&self) -> Result<Vec<u8>, String> {
        use image::codecs::png::{CompressionType, FilterType, PngEncoder};
        let mut out = Vec::new();
        let to = PngEncoder::new_with_quality(&mut out, CompressionType::Default, FilterType::Adaptive);
        if self.channels == 3 {
            let rgb: Vec<u8> = self.rgba.chunks_exact(4).flat_map(|p| [p[0], p[1], p[2]]).collect();
            to.write_image(&rgb, self.w, self.h, ExtendedColorType::Rgb8).map_err(err)?;
        } else {
            to.write_image(&self.rgba, self.w, self.h, ExtendedColorType::Rgba8).map_err(err)?;
        }
        Ok(out)
    }
}

fn short(s: Sha256) -> String {
    s.finalize().iter().take(16).map(|b| format!("{b:02x}")).collect()
}

/// Which picture a file is, whatever it's packed like.
fn identify(bytes: &[u8]) -> (String, Option<Pixels>) {
    match Pixels::read(bytes) {
        Some(p) => (p.id(), Some(p)),
        None => {
            let mut s = Sha256::new();
            s.update(b"file");
            s.update(bytes);
            (short(s), None)
        }
    }
}

fn valid_picture(id: &str) -> bool {
    id.len() == 32 && id.bytes().all(|b| b.is_ascii_hexdigit())
}

fn entry(id: &str, part: usize) -> String {
    format!("p/{id}-{part}")
}

/// Lets work through while the pixels at hand stay under `AT_ONCE`. Anything larger goes alone.
#[derive(Default)]
struct Room {
    used: Mutex<u64>,
    freed: Condvar,
}

impl Room {
    fn with<T>(&self, pixels: u64, work: impl FnOnce() -> T) -> T {
        let need = pixels.clamp(1, AT_ONCE);
        let mut used = self.used.lock().unwrap();
        while *used + need > AT_ONCE {
            used = self.freed.wait(used).unwrap();
        }
        *used += need;
        drop(used);
        let out = work();
        *self.used.lock().unwrap() -= need;
        self.freed.notify_all();
        out
    }
}

/// Runs `work` for 0..n on several threads, leaving a couple of cores for everything else. The
/// first thing to go wrong stops the rest.
fn spread(n: usize, watch: &Watch, work: impl Fn(usize) -> Result<(), String> + Sync) -> Result<(), String> {
    let threads = std::thread::available_parallelism().map_or(2, |n| n.get()).saturating_sub(2).clamp(1, 8).min(n.max(1));
    let (next, done, wrong) = (AtomicUsize::new(0), AtomicUsize::new(0), Mutex::new(None::<String>));
    std::thread::scope(|s| {
        for _ in 0..threads {
            s.spawn(|| {
                loop {
                    let i = next.fetch_add(1, Ordering::Relaxed);
                    if i >= n || wrong.lock().unwrap().is_some() {
                        return;
                    }
                    if let Err(e) = watch.go().and_then(|()| work(i)) {
                        wrong.lock().unwrap().get_or_insert(e);
                        return;
                    }
                    (watch.said)(done.fetch_add(1, Ordering::Relaxed) + 1, n);
                }
            });
        }
    });
    wrong.into_inner().unwrap().map_or(Ok(()), Err)
}

/// Pixels a picture has, from its first bytes. Only used to share out the work.
fn pixels_of(path: &Path) -> u64 {
    image::image_dimensions(path).map_or(1, |(w, h)| w as u64 * h as u64)
}

fn ms(t: std::io::Result<SystemTime>) -> Option<i64> {
    t.ok()?.duration_since(UNIX_EPOCH).ok().map(|d| d.as_millis() as i64)
}

// ---- Export ----------------------------------------------------------------------------------

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Exported {
    pub path: String,
    pub captures: usize,
    pub missing: usize,
    pub bytes: u64,
}

/// Writes the library to `to`. It's made beside it and checked, then takes its name, so a file
/// with that name is always whole.
pub fn export(lib: &Library, at: &Places, setup: Setup, to: &Path, watch: &Watch) -> Result<Exported, String> {
    let part = to.with_extension(format!("{EXT}-part"));
    let made = write(lib, at, setup, &part, watch).and_then(|(captures, missing)| {
        check(&part, watch)?;
        std::fs::rename(&part, to).map_err(|e| format!("The file couldn't be saved: {e}"))?;
        let bytes = std::fs::metadata(to).map_or(0, |m| m.len());
        Ok(Exported { path: to.to_string_lossy().into_owned(), captures, missing, bytes })
    });
    if made.is_err() {
        let _ = std::fs::remove_file(&part);
    }
    made
}

/// What a picture found on disk is for.
enum For {
    Capture(usize),
    Preview(usize),
    Pasted(String),
}

fn write(lib: &Library, at: &Places, setup: Setup, to: &Path, watch: &Watch) -> Result<(usize, usize), String> {
    let mut contents = Contents::default();
    let mut files: Vec<(PathBuf, For, u64)> = Vec::new();
    let mut kept: HashSet<String> = setup.stamps.iter().cloned().collect();
    for mut row in lib.rows()? {
        let i = contents.captures.len();
        let path = PathBuf::from(row.remove("path").as_ref().and_then(Value::as_str).unwrap_or_default());
        row.remove("bytes");
        let id = row.get("id").and_then(Value::as_i64).unwrap_or(0);
        if let Some(doc) = row.get("doc").and_then(Value::as_str).and_then(|d| serde_json::from_str(d).ok()) {
            kept.extend(pasted::used_by(&doc));
        }
        let meta = std::fs::metadata(&path).ok().filter(|m| m.len() > 0);
        contents.captures.push(Capture {
            row,
            file: path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default(),
            picture: None,
            preview: None,
            times: meta.as_ref().and_then(|m| Some((ms(m.created())?, ms(m.modified())?))),
        });
        if meta.is_some() {
            files.push((path.clone(), For::Capture(i), pixels_of(&path)));
        }
        let preview = lib.edited_thumb_path(id);
        if preview.exists() {
            files.push((preview, For::Preview(i), 1));
        }
    }
    for id in kept {
        let path = at.kept(&id);
        if pasted::valid(&id) && path.exists() {
            let px = pixels_of(&path);
            files.push((path, For::Pasted(id), px));
        }
    }
    // The largest first, so none is left to finish alone at the end.
    files.sort_by_key(|f| std::cmp::Reverse(f.2));

    let out = File::create(to).map_err(|e| format!("The file couldn't be made there: {e}"))?;
    let zip = Mutex::new(ZipWriter::new(BufWriter::with_capacity(1 << 20, out)));
    let seen = Mutex::new(HashSet::new());
    let pictures = Mutex::new(BTreeMap::new());
    let which = Mutex::new(vec![None::<String>; files.len()]);
    let room = Room::default();
    let stored = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);
    spread(files.len(), watch, |i| {
        let (path, what, pixels) = &files[i];
        room.with(*pixels, || {
            let bytes = match std::fs::read(path) {
                Ok(b) if !b.is_empty() => if matches!(what, For::Preview(_)) { bare(b) } else { b },
                // Moved to the Trash since the list was made: it goes as one without its picture.
                _ => return Ok(()),
            };
            let (id, px) = identify(&bytes);
            which.lock().unwrap()[i] = Some(id.clone());
            if !seen.lock().unwrap().insert(id.clone()) {
                return Ok(());
            }
            let packed = px.as_ref().and_then(|p| Some((p.pack()?, (p.w, p.h, p.channels)))).filter(|(p, _)| p.iter().map(Vec::len).sum::<usize>() < bytes.len());
            let picture = Picture { bytes: bytes.len() as u64, size: packed.as_ref().map(|(_, s)| *s) };
            let parts = packed.map_or_else(|| vec![bytes], |(p, _)| p);
            let mut zip = zip.lock().unwrap();
            for (n, part) in parts.iter().enumerate() {
                zip.start_file(entry(&id, n), stored.large_file(part.len() as u64 > u32::MAX as u64)).map_err(err)?;
                zip.write_all(part).map_err(|e| format!("The file couldn't be written: {e}"))?;
            }
            pictures.lock().unwrap().insert(id, picture);
            Ok(())
        })
    })?;
    for ((_, what, _), id) in files.into_iter().zip(which.into_inner().unwrap()) {
        match what {
            For::Capture(i) => contents.captures[i].picture = id,
            For::Preview(i) => contents.captures[i].preview = id,
            For::Pasted(name) => contents.pasted.extend(id.map(|id| (name, id))),
        }
    }
    contents.pictures = pictures.into_inner().unwrap();
    let missing = contents.captures.iter().filter(|c| c.picture.is_none()).count();
    let cover = Cover {
        format: FORMAT,
        app: env!("CARGO_PKG_VERSION").into(),
        made: chrono::Local::now().timestamp_millis(),
        captures: contents.captures.len(),
        missing,
    };
    let mut zip = zip.into_inner().unwrap();
    let small = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated).compression_level(Some(9));
    for (name, json) in [("captures.json", serde_json::to_vec(&contents)), ("setup.json", serde_json::to_vec(&setup)), ("library.json", serde_json::to_vec(&cover))] {
        zip.start_file(name, small).map_err(err)?;
        zip.write_all(&json.map_err(err)?).map_err(|e| format!("The file couldn't be written: {e}"))?;
    }
    let out = zip.finish().map_err(err)?.into_inner().map_err(err)?;
    out.sync_all().map_err(|e| format!("The file couldn't be written: {e}"))?;
    Ok((contents.captures.len(), missing))
}

/// Reads the finished file back: every entry against its checksum, and every picture that's
/// listed is there. (Its pixels were compared as it was packed.)
fn check(path: &Path, watch: &Watch) -> Result<(), String> {
    let (_, contents, mut zip) = open(path)?;
    for i in 0..zip.len() {
        watch.go()?;
        std::io::copy(&mut zip.by_index(i).map_err(err)?, &mut std::io::sink()).map_err(|_| "The file didn't save properly. Try again, or another place".to_string())?;
    }
    let named = contents.captures.iter().flat_map(|c| c.picture.iter().chain(&c.preview)).chain(contents.pasted.values());
    for id in named {
        let whole = contents.pictures.get(id).is_some_and(|p| (0..parts(p)).all(|n| zip.index_for_name(&entry(id, n)).is_some()));
        if !whole {
            return Err("The file didn't save properly. Try again, or another place".into());
        }
    }
    Ok(())
}

fn parts(p: &Picture) -> usize {
    p.size.map_or(1, |(_, h, _)| h.div_ceil(webp::SIDE).max(1) as usize)
}

// ---- Import ----------------------------------------------------------------------------------

type Zip = ZipArchive<BufReader<File>>;

fn open(path: &Path) -> Result<(Cover, Contents, Zip), String> {
    let file = File::open(path).map_err(|e| format!("The file couldn't be opened: {e}"))?;
    let mut zip = ZipArchive::new(BufReader::new(file)).map_err(|_| "This isn't a GrabThat library, or it's not all there".to_string())?;
    let cover: Cover = list(&mut zip, "library.json").map_err(|_| "This isn't a GrabThat library".to_string())?;
    if cover.format > FORMAT {
        return Err(format!("This was made by a newer GrabThat ({}). Update GrabThat here first", cover.app));
    }
    let contents: Contents = list(&mut zip, "captures.json")?;
    let sound = |id: &String| valid_picture(id) && contents.pictures.contains_key(id);
    let fine = contents.captures.iter().flat_map(|c| c.picture.iter().chain(&c.preview)).chain(contents.pasted.values()).all(sound)
        && contents.pasted.keys().all(|k| pasted::valid(k))
        && contents.pictures.values().all(|p| match p.size {
            Some((w, h, c)) => w > 0 && h > 0 && w <= webp::SIDE && w as u64 * h as u64 <= MAX_PIXELS && matches!(c, 3 | 4),
            None => p.bytes <= MAX_FILE,
        });
    if fine { Ok((cover, contents, zip)) } else { Err(DAMAGED.into()) }
}

fn list<T: serde::de::DeserializeOwned>(zip: &mut Zip, name: &str) -> Result<T, String> {
    let bytes = take(zip, name, MAX_LIST)?;
    serde_json::from_slice(&bytes).map_err(|_| DAMAGED.to_string())
}

fn take(zip: &mut Zip, name: &str, max: u64) -> Result<Vec<u8>, String> {
    let mut out = Vec::new();
    zip.by_name(name).map_err(|_| DAMAGED.to_string())?.take(max + 1).read_to_end(&mut out).map_err(|_| DAMAGED.to_string())?;
    if out.len() as u64 > max { Err(DAMAGED.into()) } else { Ok(out) }
}

/// A picture's file, made again from the way it's packed.
fn unpack(zip: &mut Zip, id: &str, p: &Picture) -> Result<Vec<u8>, String> {
    let Some((w, h, channels)) = p.size else {
        let bytes = take(zip, &entry(id, 0), p.bytes)?;
        return if identify(&bytes).0 == id { Ok(bytes) } else { Err(DAMAGED.into()) };
    };
    let row = w as usize * 4;
    let mut px = Pixels { w, h, channels, rgba: vec![0; row * h as usize] };
    for (n, strip) in px.rgba.chunks_mut(row * webp::SIDE as usize).enumerate() {
        let packed = take(zip, &entry(id, n), strip.len() as u64 + 65_536)?;
        if !webp::unpack(&packed, w, (strip.len() / row) as u32, strip) {
            return Err(DAMAGED.into());
        }
    }
    if px.id() == id { px.png() } else { Err(DAMAGED.into()) }
}

/// What an import would do.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Look {
    pub made: i64,
    pub captures: usize,
    pub new: usize,
    /// Already here, just the same.
    pub same: usize,
    /// Here with other edits: both are kept. Counted in `new` too.
    pub both: usize,
    /// New ones that have lost their picture.
    pub missing: usize,
    /// Room the new ones take, and what's free.
    pub needs: u64,
    pub free: u64,
}

/// What happens to each capture in the file.
enum Fate {
    New,
    /// Here with other edits.
    Both,
    Same,
    /// Here, but without its picture, which the file has.
    Refind(i64),
}

pub fn look(lib: &Library, at: &Places, path: &Path, watch: &Watch) -> Result<Look, String> {
    let (cover, contents, _) = open(path)?;
    let fates = fates(lib, &contents, watch)?;
    let count = |f: fn(&Fate) -> bool| fates.iter().filter(|x| f(x)).count();
    let both = count(|f| matches!(f, Fate::Both));
    let new = count(|f| matches!(f, Fate::New)) + both;
    Ok(Look {
        made: cover.made,
        captures: contents.captures.len(),
        new,
        same: contents.captures.len() - new,
        both,
        missing: contents.captures.iter().zip(&fates).filter(|(c, f)| c.picture.is_none() && matches!(f, Fate::New | Fate::Both)).count(),
        needs: needs(&contents, &fates),
        free: free(&at.data),
    })
}

/// A capture by what never changes about it.
fn mark(c: &Capture) -> (i64, i64, i64, String) {
    (c.int("taken"), c.int("width"), c.int("height"), c.str("kind").to_string())
}

fn fates(lib: &Library, contents: &Contents, watch: &Watch) -> Result<Vec<Fate>, String> {
    let mut here: HashMap<_, Vec<(Capture, PathBuf)>> = HashMap::new();
    for mut row in lib.rows()? {
        let path = PathBuf::from(row.remove("path").as_ref().and_then(Value::as_str).unwrap_or_default());
        let c = Capture { row, file: path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default(), picture: None, preview: None, times: None };
        here.entry(mark(&c)).or_default().push((c, path));
    }
    let out: Mutex<Vec<Fate>> = Mutex::new(contents.captures.iter().map(|_| Fate::New).collect());
    let maybe: Vec<usize> = (0..contents.captures.len()).filter(|&i| here.contains_key(&mark(&contents.captures[i]))).collect();
    let room = Room::default();
    spread(maybe.len(), watch, |n| {
        let c = &contents.captures[maybe[n]];
        let mut fate = Fate::New;
        for (h, path) in &here[&mark(c)] {
            let bytes = room.with((c.int("width") * c.int("height")).max(1) as u64, || std::fs::read(path).ok().filter(|b| !b.is_empty()).map(|b| identify(&b).0));
            let same_picture = match (&bytes, &c.picture) {
                (Some(a), Some(b)) => a == b,
                // One of them has no picture to compare: its file's name has to do.
                _ => h.file == c.file,
            };
            if !same_picture {
                continue;
            }
            if h.row.get("doc") == c.row.get("doc") {
                fate = if bytes.is_none() && c.picture.is_some() { Fate::Refind(h.int("id")) } else { Fate::Same };
                break;
            }
            fate = Fate::Both;
        }
        out.lock().unwrap()[maybe[n]] = fate;
        Ok(())
    })?;
    Ok(out.into_inner().unwrap())
}

fn wanted<'a>(contents: &'a Contents, fates: &'a [Fate]) -> impl Iterator<Item = (&'a Capture, &'a Fate)> {
    contents.captures.iter().zip(fates).filter(|(_, f)| !matches!(f, Fate::Same))
}

fn needs(contents: &Contents, fates: &[Fate]) -> u64 {
    let size = |id: &String| contents.pictures.get(id).map_or(0, |p| p.bytes);
    let captures: u64 = wanted(contents, fates).map(|(c, _)| c.picture.as_ref().map_or(0, size) + c.preview.as_ref().map_or(0, size)).sum();
    captures + contents.pasted.values().map(size).sum::<u64>()
}

/// Free room on the disk a folder is on.
fn free(at: &Path) -> u64 {
    use std::os::unix::ffi::OsStrExt;
    let Ok(path) = std::ffi::CString::new(at.as_os_str().as_bytes()) else { return 0 };
    let mut s = std::mem::MaybeUninit::<libc::statvfs>::zeroed();
    // SAFETY: the path ends in a zero and `s` is large enough for the answer.
    unsafe { if libc::statvfs(path.as_ptr(), s.as_mut_ptr()) == 0 { let s = s.assume_init(); s.f_bavail as u64 * s.f_frsize } else { 0 } }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Imported {
    pub added: usize,
    pub same: usize,
    pub both: usize,
    pub missing: usize,
}

/// Adds what's in the file to the library. Returns that, and the settings that came with it.
pub fn import(lib: &Library, at: &Places, path: &Path, watch: &Watch) -> Result<(Imported, Setup), String> {
    let (_, contents, mut zip) = open(path)?;
    let setup: Setup = list(&mut zip, "setup.json")?;
    let still = Watch { stop: watch.stop, said: &|_, _| {} };
    let fates = fates(lib, &contents, &still)?;
    let need = needs(&contents, &fates);
    if free(&at.data) < need + need / 10 + 200_000_000 {
        return Err(format!("There isn't enough room on this Mac. It needs about {} MB more than is free", (need + need / 10 + 200_000_000 - free(&at.data)) / 1_000_000 + 1));
    }
    let staged = at.incoming();
    let _ = std::fs::remove_dir_all(&staged);
    std::fs::create_dir_all(&staged).map_err(err)?;
    let done = bring(lib, at, path, &contents, &fates, &staged, watch);
    let _ = std::fs::remove_dir_all(&staged);
    let (added, both, missing) = done?;
    Ok((Imported { added, same: fates.iter().filter(|f| matches!(f, Fate::Same | Fate::Refind(_))).count(), both, missing }, setup))
}

/// The list of files about to be moved into the pictures folder, for `recover`.
const MOVES: &str = "moves.json";

fn bring(lib: &Library, at: &Places, path: &Path, contents: &Contents, fates: &[Fate], staged: &Path, watch: &Watch) -> Result<(usize, usize, usize), String> {
    // Unpacked beside the library first: until they're all there, nothing is touched.
    let mut ids: Vec<&String> = wanted(contents, fates).flat_map(|(c, _)| c.picture.iter().chain(&c.preview)).collect();
    let pasted: Vec<(&String, &String)> = contents.pasted.iter().filter(|(name, _)| !at.kept(name).exists()).collect();
    ids.extend(pasted.iter().map(|(_, id)| *id));
    ids.sort();
    ids.dedup();
    let size = |id: &str| contents.pictures[id].size.map_or(1, |(w, h, _)| w as u64 * h as u64);
    ids.sort_by_key(|id| std::cmp::Reverse(size(id)));
    let room = Room::default();
    spread(ids.len(), watch, |i| {
        let id = ids[i];
        room.with(size(id), || {
            let file = File::open(path).map_err(err)?;
            let mut zip = ZipArchive::new(BufReader::new(file)).map_err(|_| DAMAGED.to_string())?;
            let bytes = unpack(&mut zip, id, &contents.pictures[id])?;
            std::fs::write(staged.join(id), bytes).map_err(|e| format!("The pictures couldn't be written: {e}"))
        })
    })?;
    watch.go()?;

    // Pasted images and previews can be left behind by a stop without harm: nothing lists them.
    for (name, id) in pasted {
        let to = at.kept(name);
        if let Some(dir) = to.parent() {
            std::fs::create_dir_all(dir).map_err(err)?;
        }
        std::fs::copy(staged.join(id), to).map_err(err)?;
    }
    std::fs::create_dir_all(&at.pictures).map_err(err)?;
    let mut order: Vec<(&Capture, &Fate)> = wanted(contents, fates).collect();
    // Ids go up with time, so the order they were made in stays.
    order.sort_by_key(|(c, _)| c.int("id"));
    let mut names = HashSet::new();
    let mut coming = Vec::new();
    for (c, fate) in order {
        let to = place(&at.pictures, c, &mut names);
        coming.push((c, fate, to));
    }
    let moves: Vec<&PathBuf> = coming.iter().filter(|(c, ..)| c.picture.is_some()).map(|(.., to)| to).collect();
    std::fs::write(staged.join(MOVES), serde_json::to_vec(&moves).map_err(err)?).map_err(err)?;
    let result = settle(lib, staged, &coming);
    if result.is_err() {
        undo(lib, &moves);
    }
    result
}

/// Takes the files that were moved in out again, but for any a capture in the library has.
fn undo(lib: &Library, moves: &[impl AsRef<Path>]) {
    for p in moves {
        if !lib.has_path(p.as_ref()).unwrap_or(true) {
            let _ = std::fs::remove_file(p);
        }
    }
}

/// A free name in the pictures folder, as close to the one it had as can be.
fn place(dir: &Path, c: &Capture, taken: &mut HashSet<String>) -> PathBuf {
    let was = Path::new(&c.file);
    let ext = was.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
    let ext = if c.str("kind") == "text" { "txt" } else if matches!(ext.as_str(), "png" | "jpg" | "jpeg" | "webp") { &ext } else { "png" };
    let stem = library::file_name(&was.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default());
    (1..)
        .map(|n| if n == 1 { format!("{stem}.{ext}") } else { format!("{stem} {n}.{ext}") })
        .find(|name| !dir.join(name).exists() && taken.insert(name.to_lowercase()))
        .map(|name| dir.join(name))
        .unwrap()
}

/// Moves the pictures into place and lists them, all or none.
fn settle(lib: &Library, staged: &Path, coming: &[(&Capture, &Fate, PathBuf)]) -> Result<(usize, usize, usize), String> {
    let (mut added, mut both, mut missing) = (0, 0, 0);
    let mut rows = Vec::new();
    let mut found = Vec::new();
    let mut previews = Vec::new();
    for (c, fate, to) in coming {
        if let Some(id) = &c.picture {
            // A copy takes no room or time on a Mac's own disk, and the picture may be wanted twice.
            std::fs::copy(staged.join(id), to).map_err(|e| format!("The pictures couldn't be put in place: {e}"))?;
            if let Some((made, changed)) = c.times {
                let at = |ms: i64| UNIX_EPOCH + Duration::from_millis(ms.max(0) as u64);
                #[allow(unused_mut)]
                let mut t = std::fs::FileTimes::new().set_modified(at(changed));
                #[cfg(target_os = "macos")]
                {
                    use std::os::macos::fs::FileTimesExt;
                    // A renamed file is found again by when it was made (library.rs).
                    t = t.set_created(at(made));
                }
                let _ = File::options().write(true).open(to).and_then(|f| f.set_times(t));
            }
        }
        if let Fate::Refind(id) = fate {
            found.push((*id, to.clone()));
            continue;
        }
        added += 1;
        both += matches!(fate, Fate::Both) as usize;
        missing += c.picture.is_none() as usize;
        previews.push(c.preview.clone());
        rows.push((c.row.clone(), to.clone()));
    }
    // The previews are copied before anything shows the captures.
    lib.take_in(rows, &found, |n, id| {
        let _ = std::fs::remove_file(lib.thumb_path(id));
        match &previews[n] {
            Some(p) => std::fs::copy(staged.join(p), lib.edited_thumb_path(id)).map(|_| ()).map_err(err),
            None => std::fs::remove_file(lib.edited_thumb_path(id)).or(Ok(())),
        }
    })?;
    Ok((added, both, missing))
}

/// Puts the pictures folder back as it was if the app stopped halfway through an import. Goes
/// before the folder is looked through at launch, which would list what's left as new pictures.
pub fn recover(lib: &Library, at: &Places) {
    let staged = at.incoming();
    let Ok(moves) = std::fs::read(staged.join(MOVES)) else {
        let _ = std::fs::remove_dir_all(staged);
        return;
    };
    let moves: Vec<PathBuf> = serde_json::from_slice(&moves).unwrap_or_default();
    undo(lib, &moves);
    log::info!("library: tidied up after an import that was cut short");
    let _ = std::fs::remove_dir_all(staged);
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::capture::Source;
    use crate::library::tests::scratch;
    use image::{Rgba, RgbaImage};

    const GO: AtomicBool = AtomicBool::new(false);

    fn quiet(stop: &AtomicBool) -> Watch<'_> {
        Watch { stop, said: &|_, _| {} }
    }

    struct Mac {
        lib: Library,
        dir: PathBuf,
        at: Places,
    }

    impl Drop for Mac {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.dir);
        }
    }

    fn mac(name: &str) -> Mac {
        let (lib, dir) = scratch(name);
        let at = Places { pictures: dir.join("pictures"), data: dir.clone() };
        for d in ["pictures", "pasted", "stamps", "painted"] {
            std::fs::create_dir_all(dir.join(d)).unwrap();
        }
        Mac { lib, dir, at }
    }

    fn picture(seed: u32, w: u32, h: u32) -> RgbaImage {
        RgbaImage::from_fn(w, h, |x, y| Rgba([(x * seed) as u8, (y / 3 + seed) as u8, (x / 9 * 40) as u8, if (x + y) % 17 == 0 { 90 } else { 255 }]))
    }

    impl Mac {
        fn add(&self, name: &str, img: &RgbaImage, taken: i64) -> i64 {
            let path = self.at.pictures.join(name);
            img.save(&path).unwrap();
            let when = chrono::DateTime::from_timestamp_millis(taken).unwrap().into();
            self.lib.add(&path, &Source::new("Safari", "Q3 Budget"), when, img.width(), img.height(), 2.0).unwrap()
        }

        fn out(&self, file: &str) -> PathBuf {
            let to = self.dir.join(file);
            let setup = Setup { settings: serde_json::json!({ "welcomed": true }), stamps: vec!["s1".into()], pages: [("grabthat.motion".to_string(), "off".to_string())].into(), ..Default::default() };
            export(&self.lib, &self.at, setup, &to, &quiet(&GO)).unwrap();
            to
        }

        fn take(&self, file: &Path) -> Imported {
            import(&self.lib, &self.at, file, &quiet(&GO)).unwrap().0
        }

        /// Each capture without its place on disk, and its picture's pixels.
        fn whole(&self) -> Vec<(library::Row, Option<Vec<u8>>, Option<Vec<u8>>)> {
            let px = |p: &Path| image::open(p).ok().map(|i| i.to_rgba8().into_raw()).or_else(|| std::fs::read(p).ok());
            let mut rows = self.lib.rows().unwrap();
            rows.iter_mut()
                .map(|r| {
                    let path = PathBuf::from(r.remove("path").unwrap().as_str().unwrap());
                    r.remove("bytes");
                    (r.clone(), px(&path), px(&self.lib.edited_thumb_path(r["id"].as_i64().unwrap())))
                })
                .collect()
        }
    }

    /// Four kinds of capture, one with everything on it.
    fn full(name: &str) -> Mac {
        let m = mac(name);
        let a = m.add("GrabThat 1.png", &picture(3, 220, 90), 1_000);
        m.lib.set_doc(a, Some(r#"{"anns":[{"type":"picture","picture":"p9"},{"type":"stamp","value":"own:s2"}]}"#)).unwrap();
        m.lib.set_tags(&[a], &["Work".into(), "Q3".into()], &[]).unwrap();
        m.lib.set_favourite(a, true).unwrap();
        m.lib.rename(a, "The budget").unwrap();
        m.lib.set_page(a, &crate::website::Page { site: "example.com".into(), url: "https://example.com/a".into() }).unwrap();
        picture(9, 60, 40).save(m.lib.edited_thumb_path(a)).unwrap();
        picture(5, 30, 30).save(m.at.kept("p9")).unwrap();
        picture(6, 30, 30).save(m.at.kept("s1")).unwrap();
        picture(7, 30, 30).save(m.at.kept("s2")).unwrap();
        // The same picture again, one that's a JPEG, a very tall one, words, and one that's lost.
        m.add("GrabThat 2.png", &picture(3, 220, 90), 2_000);
        let jpeg = m.at.pictures.join("photo.jpg");
        image::DynamicImage::ImageRgba8(picture(4, 80, 50)).to_rgb8().save(&jpeg).unwrap();
        m.lib.add(&jpeg, &Source::default(), chrono::DateTime::from_timestamp_millis(3_000).unwrap().into(), 80, 50, 1.0).unwrap();
        m.add("tall.png", &picture(2, 12, webp::SIDE + 700), 4_000);
        let txt = m.at.pictures.join("words.txt");
        std::fs::write(&txt, "Hello there").unwrap();
        m.lib.add_text(&txt, &Source::default(), chrono::DateTime::from_timestamp_millis(5_000).unwrap().into(), "Hello there").unwrap();
        m.add("gone.png", &picture(8, 20, 20), 6_000);
        std::fs::remove_file(m.at.pictures.join("gone.png")).unwrap();
        m
    }

    #[test]
    fn a_library_arrives_as_it_left() {
        let (old, new) = (full("move-old"), mac("move-new"));
        let file = old.out("all.grabthatlibrary");
        let l = look(&new.lib, &new.at, &file, &quiet(&GO)).unwrap();
        assert_eq!((l.captures, l.new, l.same, l.both, l.missing), (6, 6, 0, 0, 1));
        let (got, setup) = import(&new.lib, &new.at, &file, &quiet(&GO)).unwrap();
        assert_eq!((got.added, got.same, got.both, got.missing), (6, 0, 0, 1));
        assert_eq!(setup.stamps, ["s1"]);
        assert_eq!(setup.pages["grabthat.motion"], "off");
        assert!(old.whole() == new.whole(), "every column, pixel and preview is the same");
        for id in ["p9", "s1", "s2"] {
            assert_eq!(image::open(old.at.kept(id)).unwrap(), image::open(new.at.kept(id)).unwrap(), "{id}");
        }
        assert_eq!(std::fs::read(old.at.pictures.join("photo.jpg")).unwrap(), std::fs::read(new.at.pictures.join("photo.jpg")).unwrap());
        let made = |m: &Mac| ms(std::fs::metadata(m.at.pictures.join("GrabThat 1.png")).unwrap().created()).unwrap();
        assert!((made(&old) - made(&new)).abs() < 5, "files keep when they were made");
        assert!(!new.at.incoming().exists());
        // A new capture comes after them all.
        assert_eq!(new.add("next.png", &picture(1, 5, 5), 9_000), 7);
    }

    #[test]
    fn bringing_it_again_adds_nothing_and_other_edits_are_both_kept() {
        let (old, new) = (full("again-old"), mac("again-new"));
        new.add("GrabThat 1.png", &picture(77, 220, 90), 1_000); // another capture, at the same moment
        let file = old.out("all.grabthatlibrary");
        assert_eq!(new.take(&file).added, 6);
        let names: HashSet<String> = new.lib.rows().unwrap().iter().map(|r| r["name"].as_str().unwrap().to_string()).collect();
        assert!(names.contains("GrabThat 1 2"), "never over another file: {names:?}");
        let got = new.take(&file);
        assert_eq!((got.added, got.same), (0, 6));

        // Edited differently here since: the file's version comes in beside it, once.
        new.lib.set_doc(3, Some(r#"{"anns":[]}"#)).unwrap();
        assert_eq!(look(&new.lib, &new.at, &file, &quiet(&GO)).unwrap().both, 1);
        let got = new.take(&file);
        assert_eq!((got.added, got.both), (1, 1));
        assert_eq!(new.take(&file).added, 0);
        assert_eq!(new.lib.doc(3).unwrap().unwrap(), r#"{"anns":[]}"#);
    }

    #[test]
    fn a_lost_picture_comes_back_from_the_file() {
        let m = full("refind");
        let file = m.out("all.grabthatlibrary");
        std::fs::remove_file(m.at.pictures.join("tall.png")).unwrap();
        assert_eq!(m.take(&file).added, 0);
        assert_eq!(image::open(m.at.pictures.join("tall.png")).unwrap().to_rgba8(), picture(2, 12, webp::SIDE + 700));
        assert_eq!(m.lib.rows().unwrap().len(), 6);
    }

    #[test]
    fn stopping_or_a_damaged_file_changes_nothing() {
        let (old, mut new) = (full("stop-old"), mac("stop-new"));
        let file = old.out("all.grabthatlibrary");
        let empty = |m: &Mac| m.lib.rows().unwrap().is_empty() && std::fs::read_dir(&m.at.pictures).unwrap().count() == 0 && !m.at.incoming().exists();
        // Stopped once a few pictures are unpacked.
        let stop = AtomicBool::new(false);
        let said = |done: usize, _: usize| stop.store(done >= 2, Ordering::Relaxed);
        let e = import(&new.lib, &new.at, &file, &Watch { stop: &stop, said: &said }).unwrap_err();
        assert!(was_stopped(&e) && empty(&new));
        stop.store(false, Ordering::Relaxed);
        let to = old.dir.join("stopped.grabthatlibrary");
        assert!(export(&old.lib, &old.at, Setup::default(), &to, &Watch { stop: &stop, said: &said }).is_err());
        assert_eq!(std::fs::read_dir(&old.dir).unwrap().flatten().filter(|e| e.file_name().to_string_lossy().starts_with("stopped")).count(), 0);
        // A byte turned in each part of the file, and the end cut off.
        let whole = std::fs::read(&file).unwrap();
        for at in (40..whole.len()).step_by(whole.len() / 40) {
            let mut bad = whole.clone();
            bad[at] ^= 0x55;
            std::fs::write(&file, &bad).unwrap();
            match import(&new.lib, &new.at, &file, &quiet(&GO)) {
                Err(_) => assert!(empty(&new), "changed something for a bad byte at {at}"),
                Ok(_) => {
                    // It fell where nothing reads it, such as an entry's date.
                    assert_eq!(new.whole().len(), 6);
                    new = mac(&format!("stop-new-{at}"));
                }
            }
        }
        std::fs::write(&file, &whole[..whole.len() / 2]).unwrap();
        assert!(import(&new.lib, &new.at, &file, &quiet(&GO)).is_err() && empty(&new));
    }

    #[test]
    fn an_import_cut_short_is_tidied_up() {
        let m = mac("move-recover");
        m.add("mine.png", &picture(3, 9, 9), 1_000);
        let half = m.at.pictures.join("half.png");
        std::fs::write(&half, b"x").unwrap();
        std::fs::create_dir_all(m.at.incoming()).unwrap();
        std::fs::write(m.at.incoming().join(MOVES), serde_json::to_vec(&[&half, &m.at.pictures.join("mine.png")]).unwrap()).unwrap();
        recover(&m.lib, &m.at);
        assert!(!half.exists() && m.at.pictures.join("mine.png").exists() && !m.at.incoming().exists());
    }

    #[test]
    fn a_previews_notes_are_left_out() {
        let plain = Pixels { w: 2, h: 1, channels: 4, rgba: vec![1, 2, 3, 4, 5, 6, 7, 8] }.png().unwrap();
        let mut noted = plain.clone();
        noted.splice(33..33, [0, 0, 0, 1, b's', b'R', b'G', b'B', 0, 0xAE, 0xCE, 0x1C, 0xE9]);
        assert!(plain_png(&plain) && !plain_png(&noted));
        assert_eq!(bare(noted), plain);
        assert_eq!(bare(plain[..40].to_vec()), plain[..40]);
    }

    #[test]
    fn a_name_from_a_file_cant_leave_the_folder() {
        let c = |file: &str, kind: &str| Capture { row: [("kind".to_string(), Value::from(kind))].into_iter().collect(), file: file.into(), picture: None, preview: None, times: None };
        let mut taken = HashSet::new();
        let dir = Path::new("/nowhere");
        for (file, kind, want) in [("../../evil.png", "image", "evil.png"), ("run.command", "image", "run.png"), (".hidden.jpg", "image", "hidden.jpg"), ("a.PNG", "image", "a.png"), ("A.png", "image", "A 2.png"), ("", "image", "Capture.png"), ("x.html", "text", "x.txt")] {
            assert_eq!(place(dir, &c(file, kind), &mut taken), dir.join(want), "{file}");
        }
    }

    /// Times a move of the library in `GRABTHAT_LIBRARY` (a folder with `pictures/`, `library.db`,
    /// `thumbs/`, `pasted/` and `stamps/`): cargo test --release a_real_move -- --ignored --nocapture
    #[test]
    #[ignore]
    fn a_real_move() {
        let dir = PathBuf::from(std::env::var("GRABTHAT_LIBRARY").unwrap());
        let at = Places { pictures: dir.join("pictures"), data: dir.clone() };
        let lib = library::tests::opened(&dir);
        let to = dir.join("all.grabthatlibrary");
        let t = std::time::Instant::now();
        let made = export(&lib, &at, Setup::default(), &to, &quiet(&GO)).unwrap();
        println!("export: {} captures, {} missing, {:.1} MB, {} ms", made.captures, made.missing, made.bytes as f64 / 1e6, t.elapsed().as_millis());
        let new = mac("real");
        let t = std::time::Instant::now();
        let got = new.take(&to);
        println!("import: {got:?} in {} ms", t.elapsed().as_millis());
        let t = std::time::Instant::now();
        println!("look again: {:?} in {} ms", look(&new.lib, &new.at, &to, &quiet(&GO)).unwrap(), t.elapsed().as_millis());
        let old = Mac { lib, dir: std::env::temp_dir().join("grabthat-nothing"), at };
        for (a, b) in old.whole().iter().zip(&new.whole()) {
            assert!(a.0 == b.0 || a.0["name"] != b.0["name"], "{:?}", a.0["id"]);
            assert!(a.1 == b.1 && a.2 == b.2, "pixels of {:?}", a.0["id"]);
        }
    }
}
