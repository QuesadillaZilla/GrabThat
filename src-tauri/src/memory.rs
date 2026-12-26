//! Gives big blocks of memory back to the Mac the moment they're freed. macOS's own allocator
//! keeps them, still counted as the app's, in case they're wanted again: after a few screenshots
//! of over 20 MB each, that was most of what GrabThat used while it sat in the menu bar.

use std::alloc::{GlobalAlloc, Layout, System};

pub struct Returning;

/// From this size on, a block gets pages of its own. Smaller ones are the system's.
const BIG: usize = 1 << 20;

#[cfg(target_os = "macos")]
mod pages {
    use std::ffi::{c_int, c_void};

    /// Every kind of Mac's page size divides this.
    pub const ALIGNED: usize = 4096;
    const READ_WRITE: c_int = 1 | 2;
    const PRIVATE_ANON: c_int = 0x0002 | 0x1000;
    /// Shows these apart in `vmmap`, as "Memory Tag 240".
    const TAG: c_int = 240 << 24;

    unsafe extern "C" {
        fn mmap(at: *mut c_void, len: usize, prot: c_int, flags: c_int, fd: c_int, offset: i64) -> *mut c_void;
        fn munmap(at: *mut c_void, len: usize) -> c_int;
    }

    /// Zeroed pages, or null.
    pub fn get(len: usize) -> *mut u8 {
        // SAFETY: a new mapping, wherever the system likes.
        let at = unsafe { mmap(std::ptr::null_mut(), len, READ_WRITE, PRIVATE_ANON, TAG, 0) };
        if at as isize == -1 { std::ptr::null_mut() } else { at.cast() }
    }

    /// # Safety
    /// `at` came from `get` with the same length, and nothing uses it any more.
    pub unsafe fn give_back(at: *mut u8, len: usize) {
        unsafe { munmap(at.cast(), len) };
    }
}

#[cfg(target_os = "macos")]
fn own_pages(l: &Layout) -> bool {
    l.size() >= BIG && l.align() <= pages::ALIGNED
}

// SAFETY: which of the two a block came from follows from its layout alone, so it always goes
// back to the same one. `realloc` that crosses or stays above the line makes a new block.
#[cfg(target_os = "macos")]
unsafe impl GlobalAlloc for Returning {
    unsafe fn alloc(&self, l: Layout) -> *mut u8 {
        if own_pages(&l) { pages::get(l.size()) } else { unsafe { System.alloc(l) } }
    }

    unsafe fn alloc_zeroed(&self, l: Layout) -> *mut u8 {
        if own_pages(&l) { pages::get(l.size()) } else { unsafe { System.alloc_zeroed(l) } }
    }

    unsafe fn dealloc(&self, at: *mut u8, l: Layout) {
        if own_pages(&l) { unsafe { pages::give_back(at, l.size()) } } else { unsafe { System.dealloc(at, l) } }
    }

    unsafe fn realloc(&self, at: *mut u8, l: Layout, size: usize) -> *mut u8 {
        let new = unsafe { Layout::from_size_align_unchecked(size, l.align()) };
        if !own_pages(&l) && !own_pages(&new) {
            return unsafe { System.realloc(at, l, size) };
        }
        let to = unsafe { self.alloc(new) };
        if !to.is_null() {
            unsafe {
                std::ptr::copy_nonoverlapping(at, to, l.size().min(size));
                self.dealloc(at, l);
            }
        }
        to
    }
}

#[cfg(not(target_os = "macos"))]
unsafe impl GlobalAlloc for Returning {
    unsafe fn alloc(&self, l: Layout) -> *mut u8 {
        unsafe { System.alloc(l) }
    }
    unsafe fn dealloc(&self, at: *mut u8, l: Layout) {
        unsafe { System.dealloc(at, l) }
    }
}

#[cfg(all(test, target_os = "macos"))]
mod tests {
    use super::*;

    #[test]
    fn blocks_keep_what_is_in_them_as_they_grow_and_shrink() {
        let mut v: Vec<u8> = (0..1000).map(|i| i as u8).collect();
        for size in [BIG - 1, BIG, BIG * 3 + 5, BIG + 1, 900, BIG * 2] {
            v.truncate(size);
            v.shrink_to_fit();
            v.resize(size, 9);
            v.shrink_to_fit();
            assert!((0..900).all(|i| v[i] == i as u8), "{size}");
        }
        assert!(vec![0u8; BIG * 2].iter().all(|&b| b == 0));
    }
}
