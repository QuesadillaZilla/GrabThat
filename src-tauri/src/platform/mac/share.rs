//! The Mac's share menu.

use std::path::PathBuf;

use objc2::AnyThread;
use objc2::rc::Retained;
use objc2::runtime::AnyObject;
use objc2_app_kit::NSSharingServicePicker;
use objc2_foundation::{NSArray, NSPoint, NSRect, NSRectEdge, NSSize, NSString, NSURL};
use tauri::WebviewWindow;

use super::desktop::window_at;
use crate::util::err;

/// Opens the share menu (AirDrop, Messages, Mail…) for files, beside a rectangle of the window's
/// page (x, y, width, height from the top left). Main thread.
pub fn share(window: &WebviewWindow, files: &[PathBuf], [x, y, w, h]: [f64; 4]) -> Result<(), String> {
    let window = window_at(window.ns_window().map_err(err)?).ok_or("the window is gone")?;
    let view = window.contentView().ok_or("the window has nothing in it")?;
    let urls: Vec<Retained<AnyObject>> = files
        .iter()
        .map(|f| NSURL::fileURLWithPath(&NSString::from_str(&f.to_string_lossy())).into_super().into_super())
        .collect();
    let items = NSArray::from_retained_slice(&urls);
    // SAFETY: file URLs are what the picker takes.
    let picker = unsafe { NSSharingServicePicker::initWithItems(NSSharingServicePicker::alloc(), &items) };
    // AppKit counts up from the bottom, unless the view is flipped.
    let (top, below) = if view.isFlipped() { (y, NSRectEdge::MaxY) } else { (view.bounds().size.height - y - h, NSRectEdge::MinY) };
    picker.showRelativeToRect_ofView_preferredEdge(NSRect::new(NSPoint::new(x, top), NSSize::new(w, h)), &view, below);
    Ok(())
}
