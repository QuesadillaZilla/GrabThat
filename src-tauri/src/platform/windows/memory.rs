//! The system's own allocator, as it is: see `platform/mac/memory.rs`. Measure before doing more here.

use std::alloc::{GlobalAlloc, Layout, System};

pub struct Returning;

// SAFETY: every call goes straight to the system's.
unsafe impl GlobalAlloc for Returning {
    unsafe fn alloc(&self, l: Layout) -> *mut u8 {
        unsafe { System.alloc(l) }
    }
    unsafe fn dealloc(&self, at: *mut u8, l: Layout) {
        unsafe { System.dealloc(at, l) }
    }
}
