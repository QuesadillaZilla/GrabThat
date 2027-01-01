//! Files and disks on a Mac.

use std::fs::{FileTimes, Metadata};
use std::path::Path;
use std::time::SystemTime;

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

/// Adds when a file was made to the dates it's about to get.
pub fn made(times: FileTimes, at: SystemTime) -> FileTimes {
    use std::os::macos::fs::FileTimesExt;
    times.set_created(at)
}

/// When a file was made. Renaming it, or `made`, keeps this.
pub fn when_made(file: &Metadata) -> std::io::Result<SystemTime> {
    file.created()
}

/// Free room on the disk a folder is on.
pub fn free(at: &Path) -> u64 {
    use std::os::unix::ffi::OsStrExt;
    let Ok(path) = std::ffi::CString::new(at.as_os_str().as_bytes()) else { return 0 };
    let mut s = std::mem::MaybeUninit::<libc::statvfs>::zeroed();
    // SAFETY: the path ends in a zero and `s` is large enough for the answer.
    unsafe { if libc::statvfs(path.as_ptr(), s.as_mut_ptr()) == 0 { let s = s.assume_init(); s.f_bavail as u64 * s.f_frsize } else { 0 } }
}

/// A file's name, without its extension, as the system can have it. What a Mac refuses, `/` and `:`, is
/// already gone from every name.
pub fn allowed_name(stem: String) -> String {
    stem
}
