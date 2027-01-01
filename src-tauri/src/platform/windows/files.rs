//! Files and disks: see `platform/mac/files.rs`.

use std::fs::{FileTimes, Metadata};
use std::path::Path;
use std::time::SystemTime;

#[cfg(not(windows))]
pub fn convert(_src: &Path, _dest: &Path) -> bool {
    false
}

/// Converts an image to a PNG with what Windows itself reads. HEIC needs Microsoft's HEIF and HEVC
/// extensions, which many PCs come with.
#[cfg(windows)]
pub fn convert(src: &Path, dest: &Path) -> bool {
    let file = src.to_path_buf();
    // On a thread of its own, as the main one mustn't wait for this kind of answer.
    let read = std::thread::spawn(move || decode(&std::fs::read(file).map_err(crate::util::err)?)).join();
    let done = read.unwrap_or_else(|_| Err("reading it stopped".into())).and_then(|img| img.save_with_format(dest, image::ImageFormat::Png).map_err(crate::util::err));
    done.inspect_err(|e| log::warn!("{} couldn't be converted: {e}", src.extension().unwrap_or_default().display())).is_ok()
}

/// The first picture in a file, the right way up and in the usual colors.
#[cfg(windows)]
fn decode(file: &[u8]) -> Result<image::RgbaImage, String> {
    use windows::Graphics::Imaging::{BitmapAlphaMode, BitmapDecoder, BitmapPixelFormat, BitmapTransform, ColorManagementMode, ExifOrientationMode};
    use windows::Storage::Streams::{DataWriter, InMemoryRandomAccessStream};
    let (w, h, pixels) = (|| {
        let stream = InMemoryRandomAccessStream::new()?;
        let writer = DataWriter::CreateDataWriter(&stream)?;
        writer.WriteBytes(file)?;
        writer.StoreAsync()?.join()?;
        writer.DetachStream()?;
        stream.Seek(0)?;
        let picture = BitmapDecoder::CreateAsync(&stream)?.join()?;
        let pixels = picture
            .GetPixelDataTransformedAsync(BitmapPixelFormat::Rgba8, BitmapAlphaMode::Straight, &BitmapTransform::new()?, ExifOrientationMode::RespectExifOrientation, ColorManagementMode::ColorManageToSRgb)?
            .join()?
            .DetachPixelData()?;
        Ok((picture.OrientedPixelWidth()?, picture.OrientedPixelHeight()?, pixels.to_vec()))
    })()
    .map_err(|e: windows::core::Error| e.message())?;
    image::RgbaImage::from_raw(w, h, pixels).ok_or_else(|| "its size isn't what it says".into())
}

#[cfg(windows)]
pub fn made(times: FileTimes, at: SystemTime) -> FileTimes {
    use std::os::windows::fs::FileTimesExt;
    times.set_created(at)
}

/// Linux lets nobody set when a file was made, so `when_made` does without.
#[cfg(not(windows))]
pub fn made(times: FileTimes, _at: SystemTime) -> FileTimes {
    times
}

#[cfg(windows)]
pub fn when_made(file: &Metadata) -> std::io::Result<SystemTime> {
    file.created()
}

/// A copy counts as made when it was copied there, but it can keep when it was last changed.
#[cfg(not(windows))]
pub fn when_made(file: &Metadata) -> std::io::Result<SystemTime> {
    match (file.created(), file.modified()) {
        (Ok(made), Ok(changed)) => Ok(made.min(changed)),
        (made, changed) => made.or(changed),
    }
}

/// Free room on the disk a folder is on.
#[cfg(windows)]
pub fn free(at: &Path) -> u64 {
    use std::os::windows::ffi::OsStrExt;
    let path: Vec<u16> = at.as_os_str().encode_wide().chain([0]).collect();
    let mut room = 0;
    // SAFETY: the path ends in a zero, `room` outlives the call, and the other two answers may be left out.
    let ok = unsafe { windows_sys::Win32::Storage::FileSystem::GetDiskFreeSpaceExW(path.as_ptr(), &mut room, std::ptr::null_mut(), std::ptr::null_mut()) };
    if ok == 0 { 0 } else { room }
}

/// Not known: nothing is refused for it.
#[cfg(not(windows))]
pub fn free(_at: &Path) -> u64 {
    u64::MAX
}

pub fn allowed_name(stem: String) -> String {
    super::super::windows_name(&stem)
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;

    fn number(n: u32) -> [u8; 4] {
        n.to_le_bytes()
    }

    /// Red then blue, side by side, with the bottom row first as a BMP has it.
    fn bmp() -> Vec<u8> {
        let head = [b"BM".to_vec(), number(62).into(), number(0).into(), number(54).into(), number(40).into(), number(2).into(), number(1).into(), vec![1, 0, 24, 0]].concat();
        [head, vec![0; 24], vec![0, 0, 255, 255, 0, 0, 0, 0]].concat()
    }

    /// The same as a TIFF that says it's to be turned a quarter to the right.
    fn tiff() -> Vec<u8> {
        let entries: [(u16, u16, u32, u32); 10] =
            [(256, 4, 1, 2), (257, 4, 1, 1), (258, 3, 3, 134), (259, 3, 1, 1), (262, 3, 1, 2), (273, 4, 1, 140), (274, 3, 1, 6), (277, 3, 1, 3), (278, 4, 1, 1), (279, 4, 1, 6)];
        let mut out = [b"II*\0".to_vec(), number(8).into(), vec![10, 0]].concat();
        for (tag, kind, count, value) in entries {
            out.extend([&tag.to_le_bytes()[..], &kind.to_le_bytes(), &number(count), &number(value)].concat());
        }
        out.extend([0; 4]);
        out.extend([8, 0, 8, 0, 8, 0, 255, 0, 0, 0, 0, 255]);
        out
    }

    /// One dot, red.
    const GIF: &[u8] = b"GIF89a\x01\0\x01\0\x80\0\0\xff\0\0\0\0\0,\0\0\0\0\x01\0\x01\0\0\x02\x02D\x01\0;";

    #[test]
    fn other_kinds_of_picture_become_pngs() {
        let dir = std::env::temp_dir().join(format!("grabthat kinds {}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let (red, blue) = ([255, 0, 0, 255], [0, 0, 255, 255]);
        for (name, file, size, dots) in [("a.bmp", &bmp()[..], (2, 1), vec![red, blue]), ("b.tiff", &tiff(), (1, 2), vec![red, blue]), ("c.gif", GIF, (1, 1), vec![red])] {
            let (src, dest) = (dir.join(name), dir.join(format!("{name}.png")));
            std::fs::write(&src, file).unwrap();
            assert!(convert(&src, &dest), "{name}: {:?}", decode(file));
            let img = image::open(&dest).unwrap().to_rgba8();
            assert_eq!((img.dimensions(), img.pixels().map(|p| p.0).collect::<Vec<_>>()), (size, dots), "{name}");
        }
        std::fs::write(dir.join("not.heic"), "words").unwrap();
        assert!(!convert(&dir.join("not.heic"), &dir.join("not.png")));
        std::fs::remove_dir_all(dir).unwrap();
    }
}
