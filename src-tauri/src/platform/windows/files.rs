//! Files and disks: see `platform/mac/files.rs`.

use std::fs::FileTimes;
use std::path::Path;
use std::time::SystemTime;

pub fn convert(_src: &Path, _dest: &Path) -> bool {
    false
}

/// Not kept yet.
pub fn made(times: FileTimes, _at: SystemTime) -> FileTimes {
    times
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
