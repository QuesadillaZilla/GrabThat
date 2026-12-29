//! Printing captures with the Mac's own print window (PRD EX-8).
//!
//! `layout` decides what goes on each page, and is worked out again whenever the paper changes.
//! Everything is in points, and a picture's own size is the size it had on screen.

use std::cell::{Cell, OnceCell, RefCell};
use std::path::{Path, PathBuf};
use std::ptr::null_mut;
use std::rc::Rc;

use objc2::rc::{Allocated, Retained};
use objc2::runtime::AnyObject;
use objc2::{AnyThread, DefinedClass, MainThreadMarker, MainThreadOnly, define_class, msg_send, sel};
use objc2_app_kit::{
    NSCompositingOperation, NSFont, NSFontAttributeName, NSImage, NSImageHintInterpolation, NSImageInterpolation, NSPaperOrientation, NSPopUpButton, NSPrintInfo, NSPrintOperation,
    NSPrintPanelAccessorizing, NSPrintPanelAccessorySummaryItemDescriptionKey, NSPrintPanelAccessorySummaryItemNameKey, NSPrintPanelOptions, NSStringDrawing, NSTextField, NSView,
    NSViewController, NSWindow,
};
use objc2_foundation::{NSArray, NSCopying, NSDictionary, NSInteger, NSNumber, NSObjectProtocol, NSPoint, NSRange, NSRect, NSSet, NSSize, NSString};

use crate::util::err;

/// Half an inch, which every printer can do.
const MARGIN: f64 = 36.0;
/// Grabbed text is printed in 11-point type, each line this high.
const TYPE: f64 = 11.0;
const LINE: f64 = 15.0;
/// How wide a letter of it is.
const LETTER: f64 = TYPE * 0.602;
/// "Fit to Page" puts a tall capture on one page if it needn't shrink more than this for it.
const SHRINK: f64 = 0.6;

/// Something to print, starting on a page of its own.
pub enum Thing {
    Picture {
        path: PathBuf,
        /// Its size on screen.
        w: f64,
        h: f64,
        /// How much is going on in each row of its pixels, to find the gaps.
        busy: Vec<u32>,
    },
    Text(String),
}

#[derive(Debug, Clone, PartialEq)]
enum Part {
    /// This much of the picture (x, y, w, h), drawn at this scale.
    Picture { from: [f64; 4], scale: f64 },
    Text(Vec<String>),
}

#[derive(Debug, Clone, PartialEq)]
struct Page {
    thing: usize,
    part: Part,
    /// The whole thing is on it.
    alone: bool,
}

impl Thing {
    pub fn read(path: &Path) -> Result<Thing, String> {
        if path.extension().is_some_and(|e| e == "txt") {
            return Ok(Thing::Text(std::fs::read_to_string(path).map_err(err)?));
        }
        let img = image::open(path).map_err(err)?.to_rgb8();
        let size = NSImage::initWithContentsOfFile(NSImage::alloc(), &NSString::from_str(&path.to_string_lossy())).ok_or("the picture couldn't be read")?.size();
        Ok(Thing::Picture { path: path.to_path_buf(), w: size.width.max(1.0), h: size.height.max(1.0), busy: busy(&img) })
    }
}

/// For each row of pixels, how many differ clearly from the one before. Text has many, and the
/// space between its lines has next to none.
fn busy(img: &image::RgbImage) -> Vec<u32> {
    let row = img.width() as usize * 3;
    img.as_raw()
        .chunks_exact(row.max(3))
        .map(|r| r.iter().zip(&r[3..]).filter(|(a, b)| a.abs_diff(**b) > 24).count() as u32)
        .collect()
}

/// Where to end a page that could go on to `to`: in the widest gap of its last third, or at `to`
/// if there's none. In rows of pixels.
fn cut(busy: &[u32], from: usize, to: usize) -> usize {
    let to = to.min(busy.len());
    let start = to - (to - from) / 3;
    let part = &busy[start..to];
    let Some(&least) = part.iter().min() else { return to };
    let mean = part.iter().map(|&b| b as f64).sum::<f64>() / part.len() as f64;
    if least as f64 > mean * 0.5 {
        return to; // a photo, say: anywhere is as good
    }
    let quiet = least + least / 10 + 1;
    let (mut best, mut run) = (0..0, 0);
    for (i, &b) in part.iter().enumerate() {
        run = if b <= quiet { run + 1 } else { 0 };
        if run > 0 && run >= best.len() {
            best = i + 1 - run..i + 1;
        }
    }
    // Quiet right to the end: there's nothing to cut.
    if best.end == part.len() { to } else { start + (best.start + best.end).div_ceil(2) }
}

/// Wraps text to so many letters, between words where it can. Wide letters count as two.
fn wrap(text: &str, letters: usize) -> Vec<String> {
    let wide = |c: char| if (c as u32) >= 0x1100 { 2 } else { 1 };
    let mut out = Vec::new();
    for line in text.replace('\t', "    ").lines() {
        let (mut now, mut len, mut space) = (String::new(), 0, None);
        for c in line.chars() {
            if len + wide(c) > letters && !now.is_empty() {
                // After the last space, unless this is one; a word longer than the line is split.
                let rest = match space {
                    Some(at) if c != ' ' => now.split_off(at),
                    _ => String::new(),
                };
                out.push(now.trim_end().to_string());
                now = rest;
                len = now.chars().map(wide).sum();
                space = None;
                if c == ' ' {
                    continue;
                }
            }
            now.push(c);
            len += wide(c);
            if c == ' ' && !now.trim().is_empty() {
                space = Some(now.len());
            }
        }
        out.push(now.trim_end().to_string());
    }
    out
}

/// The pages for these things on paper with this much room, at real size or made to fit.
fn layout(things: &[Thing], (pw, ph): (f64, f64), real: bool) -> Vec<Page> {
    let mut out = Vec::new();
    for (thing, t) in things.iter().enumerate() {
        let first = out.len();
        match t {
            Thing::Text(text) => {
                let lines = wrap(text, ((pw / LETTER) as usize).max(1));
                for some in lines.chunks(((ph / LINE) as usize).max(1)) {
                    out.push(Page { thing, part: Part::Text(some.to_vec()), alone: false });
                }
            }
            Thing::Picture { w, h, busy, .. } => {
                let mut scale = if real { 1.0 } else { (pw / w).min(1.0) };
                if !real && ph / h >= scale * SHRINK {
                    scale = scale.min(ph / h);
                }
                // A little over, from rounding, isn't worth a page.
                let (room_w, room_h) = (pw / scale + 0.5, ph / scale + 0.5);
                let rows = busy.len() as f64 / h;
                let mut y = 0.0;
                while y < *h {
                    let end = if h - y <= room_h { *h } else { cut(busy, (y * rows) as usize, ((y + room_h) * rows) as usize) as f64 / rows };
                    let end = if end > y { end } else { y + room_h };
                    let mut x = 0.0;
                    while x < *w {
                        let wide = room_w.min(w - x);
                        out.push(Page { thing, part: Part::Picture { from: [x, y, wide, end - y], scale }, alone: false });
                        x += wide;
                    }
                    y = end;
                }
            }
        }
        if out.len() == first + 1 {
            out[first].alone = true;
        }
    }
    out
}

/// Captures wider than the paper print larger on their side.
fn sideways(things: &[Thing], (pw, _): (f64, f64)) -> bool {
    things.iter().all(|t| matches!(t, Thing::Picture { w, h, .. } if w > h && *w > pw))
}

/// The room on the paper, inside its margins.
fn room(info: &NSPrintInfo) -> (f64, f64) {
    let p = info.paperSize();
    ((p.width - info.leftMargin() - info.rightMargin()).max(72.0), (p.height - info.topMargin() - info.bottomMargin()).max(72.0))
}

struct Sheets {
    things: Vec<Thing>,
    real: Rc<Cell<bool>>,
    room: Cell<(f64, f64)>,
    pages: RefCell<Vec<Page>>,
    /// The picture last drawn, as one often takes several pages.
    held: RefCell<Option<(usize, Retained<NSImage>)>>,
}

define_class!(
    // SAFETY: NSView has no rules for subclasses that this breaks.
    #[unsafe(super(NSView))]
    #[thread_kind = MainThreadOnly]
    #[name = "GrabThatPrintView"]
    #[ivars = Sheets]
    struct PrintView;

    impl PrintView {
        #[unsafe(method(isFlipped))]
        fn is_flipped(&self) -> bool {
            true
        }

        /// Asked again each time something in the print window changes.
        #[unsafe(method(knowsPageRange:))]
        fn knows_page_range(&self, range: *mut NSRange) -> bool {
            if let Some(op) = NSPrintOperation::currentOperation(self.mtm()) {
                self.lay_out(room(&op.printInfo()));
            }
            // SAFETY: AppKit passes a range to fill in.
            unsafe { range.write(NSRange::new(1, self.ivars().pages.borrow().len())) };
            true
        }

        #[unsafe(method(rectForPage:))]
        fn rect_for_page(&self, page: NSInteger) -> NSRect {
            let (w, h) = self.ivars().room.get();
            NSRect::new(NSPoint::new(0.0, (page - 1).max(0) as f64 * h), NSSize::new(w, h))
        }

        #[unsafe(method(drawRect:))]
        fn draw_rect(&self, dirty: NSRect) {
            let h = self.ivars().room.get().1;
            for (i, page) in self.ivars().pages.borrow().iter().enumerate() {
                let top = i as f64 * h;
                if top + h > dirty.origin.y + 0.01 && top < dirty.origin.y + dirty.size.height - 0.01 {
                    self.draw(page, top);
                }
            }
        }
    }
);

impl PrintView {
    fn new(mtm: MainThreadMarker, things: Vec<Thing>, real: Rc<Cell<bool>>) -> Retained<Self> {
        let sheets = Sheets { things, real, room: Cell::default(), pages: RefCell::default(), held: RefCell::default() };
        let this = Self::alloc(mtm).set_ivars(sheets);
        // SAFETY: NSView's own initializer.
        unsafe { msg_send![super(this), initWithFrame: NSRect::ZERO] }
    }

    fn lay_out(&self, room: (f64, f64)) {
        let s = self.ivars();
        let pages = layout(&s.things, room, s.real.get());
        s.room.set(room);
        self.setFrameSize(NSSize::new(room.0, room.1 * pages.len().max(1) as f64));
        *s.pages.borrow_mut() = pages;
    }

    fn draw(&self, page: &Page, top: f64) {
        let s = self.ivars();
        let (pw, ph) = s.room.get();
        match &page.part {
            Part::Text(lines) => {
                let font = NSFont::monospacedSystemFontOfSize_weight(TYPE, 0.0);
                // SAFETY: the font is what this key takes.
                let with = NSDictionary::from_slices(&[unsafe { NSFontAttributeName }], &[&*font as &AnyObject]);
                for (i, line) in lines.iter().enumerate() {
                    // SAFETY: as above.
                    unsafe { NSString::from_str(line).drawAtPoint_withAttributes(NSPoint::new(0.0, top + i as f64 * LINE), Some(&with)) };
                }
            }
            Part::Picture { from: [x, y, w, h], scale } => {
                let Thing::Picture { path, h: whole, .. } = &s.things[page.thing] else { return };
                let mut held = s.held.borrow_mut();
                if held.as_ref().is_none_or(|(of, _)| *of != page.thing) {
                    *held = NSImage::initWithContentsOfFile(NSImage::alloc(), &NSString::from_str(&path.to_string_lossy())).map(|i| (page.thing, i));
                }
                let Some((_, image)) = &*held else { return };
                let size = NSSize::new(w * scale, h * scale);
                // One on its own is in the middle; one over several pages starts at the corner.
                let (left, down) = if page.alone { ((pw - size.width) / 2.0, (ph - size.height) / 2.0) } else { (0.0, 0.0) };
                // Said here, as the preview's own context can't be asked for it.
                let smooth = NSNumber::new_usize(NSImageInterpolation::High.0);
                // SAFETY: an interpolation as a number is what this key takes.
                let hints = NSDictionary::from_slices(&[unsafe { NSImageHintInterpolation }], &[&*smooth as &AnyObject]);
                // A picture counts up from its bottom.
                let from = NSRect::new(NSPoint::new(*x, whole - y - h), NSSize::new(*w, *h));
                // SAFETY: the hints are as above.
                unsafe {
                    image.drawInRect_fromRect_operation_fraction_respectFlipped_hints(
                        NSRect::new(NSPoint::new(left.max(0.0), top + down.max(0.0)), size),
                        from,
                        NSCompositingOperation::SourceOver,
                        1.0,
                        true,
                        Some(&hints),
                    )
                };
            }
        }
    }
}

struct Choice {
    real: Rc<Cell<bool>>,
    menu: OnceCell<Retained<NSPopUpButton>>,
}

const FIT: &str = "Fit to Page";
const REAL: &str = "Real Size";

define_class!(
    // SAFETY: NSViewController has no rules for subclasses that this breaks.
    #[unsafe(super(NSViewController))]
    #[thread_kind = MainThreadOnly]
    #[name = "GrabThatPrintSize"]
    #[ivars = Choice]
    struct SizeChoice;

    impl SizeChoice {
        /// What the print window watches, to draw its preview again.
        #[unsafe(method(realSize))]
        fn real_size(&self) -> bool {
            self.ivars().real.get()
        }

        #[unsafe(method(chosen:))]
        fn chosen(&self, _from: Option<&AnyObject>) {
            let real = self.ivars().menu.get().is_some_and(|m| m.indexOfSelectedItem() == 1);
            let key = NSString::from_str("realSize");
            // SAFETY: both are NSObject's, around a change to a key it has.
            unsafe {
                let _: () = msg_send![self, willChangeValueForKey: &*key];
                self.ivars().real.set(real);
                let _: () = msg_send![self, didChangeValueForKey: &*key];
            }
        }
    }

    unsafe impl NSObjectProtocol for SizeChoice {}

    unsafe impl NSPrintPanelAccessorizing for SizeChoice {
        #[unsafe(method_id(localizedSummaryItems))]
        fn summary(&self) -> Retained<NSArray<NSDictionary<NSString, NSString>>> {
            let now = NSString::from_str(if self.ivars().real.get() { REAL } else { FIT });
            // SAFETY: AppKit's own constants.
            let keys = unsafe { [NSPrintPanelAccessorySummaryItemNameKey, NSPrintPanelAccessorySummaryItemDescriptionKey] };
            NSArray::from_retained_slice(&[NSDictionary::from_slices(&keys, &[&*NSString::from_str("Size"), &*now])])
        }

        #[unsafe(method_id(keyPathsForValuesAffectingPreview))]
        fn watched(&self) -> Retained<NSSet<NSString>> {
            NSSet::from_retained_slice(&[NSString::from_str("realSize")])
        }
    }
);

impl SizeChoice {
    fn new(mtm: MainThreadMarker, real: Rc<Cell<bool>>) -> Retained<Self> {
        let this: Allocated<Self> = Self::alloc(mtm);
        let this = this.set_ivars(Choice { real, menu: OnceCell::new() });
        // SAFETY: NSViewController's own initializer; the view is set below, so no file is looked for.
        let this: Retained<Self> = unsafe { msg_send![super(this), initWithNibName: None::<&NSString>, bundle: None::<&AnyObject>] };
        let at = |x: f64, y: f64, w: f64, h: f64| NSRect::new(NSPoint::new(x, y), NSSize::new(w, h));
        let view = NSView::initWithFrame(NSView::alloc(mtm), at(0.0, 0.0, 300.0, 44.0));
        let label = NSTextField::labelWithString(&NSString::from_str("Size:"), mtm);
        label.setFrame(at(20.0, 13.0, 40.0, 17.0));
        let menu = NSPopUpButton::initWithFrame_pullsDown(NSPopUpButton::alloc(mtm), at(62.0, 8.0, 160.0, 26.0), false);
        menu.addItemWithTitle(&NSString::from_str(FIT));
        menu.addItemWithTitle(&NSString::from_str(REAL));
        // SAFETY: the target has the action, and outlives the menu in its view.
        unsafe {
            menu.setTarget(Some(&this));
            menu.setAction(Some(sel!(chosen:)));
        }
        view.addSubview(&label);
        view.addSubview(&menu);
        this.setView(&view);
        this.setTitle(Some(&NSString::from_str("GrabThat")));
        let _ = this.ivars().menu.set(menu);
        this
    }
}

/// Gets a print job ready: its paper, pages and window. Main thread.
fn operation(mtm: MainThreadMarker, things: Vec<Thing>, title: &str) -> Retained<NSPrintOperation> {
    let info = NSPrintInfo::sharedPrintInfo().copy();
    info.setLeftMargin(MARGIN);
    info.setRightMargin(MARGIN);
    info.setTopMargin(MARGIN);
    info.setBottomMargin(MARGIN);
    info.setHorizontallyCentered(false);
    info.setVerticallyCentered(false);
    if sideways(&things, room(&info)) {
        info.setOrientation(NSPaperOrientation::Landscape);
    }
    let real = Rc::new(Cell::new(false));
    let view = PrintView::new(mtm, things, real.clone());
    view.lay_out(room(&info));
    let op = NSPrintOperation::printOperationWithView_printInfo(&view, &info);
    op.setJobTitle(Some(&NSString::from_str(title)));
    let panel = op.printPanel();
    panel.setOptions(panel.options() | NSPrintPanelOptions::ShowsPaperSize | NSPrintPanelOptions::ShowsOrientation | NSPrintPanelOptions::ShowsPreview);
    // SAFETY: it's a view controller that does what an accessory should.
    unsafe { panel.addAccessoryController(&SizeChoice::new(mtm, real)) };
    op
}

/// Opens the print window on `ns_window`. Main thread.
pub fn show(ns_window: *mut std::ffi::c_void, things: Vec<Thing>, title: &str) -> Result<(), String> {
    let mtm = MainThreadMarker::new().ok_or("not on the main thread")?;
    if ns_window.is_null() {
        return Err("the window is gone".into());
    }
    // SAFETY: Tauri hands us a valid NSWindow pointer that lives as long as the window.
    let window: &NSWindow = unsafe { &*(ns_window as *const NSWindow) };
    if window.attachedSheet().is_some() {
        return Ok(()); // it's open already
    }
    let op = operation(mtm, things, title);
    // SAFETY: nobody is told when it's done, so there's nothing to get wrong. AppKit keeps the
    // operation until then.
    unsafe { op.runOperationModalForWindow_delegate_didRunSelector_contextInfo(window, None, None, null_mut()) };
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    const PAPER: (f64, f64) = (540.0, 720.0);

    fn picture(w: f64, h: f64, busy: Vec<u32>) -> Thing {
        Thing::Picture { path: PathBuf::new(), w, h, busy }
    }

    /// Lines of text 14 points high with 6 between them, two pixels to a point.
    fn lines(h: f64) -> Vec<u32> {
        (0..(h * 2.0) as u32).map(|y| if y % 40 < 28 { 90 } else { 2 }).collect()
    }

    fn cuts(pages: &[Page]) -> Vec<[f64; 4]> {
        pages.iter().map(|p| if let Part::Picture { from, .. } = p.part { from } else { panic!() }).collect()
    }

    #[test]
    fn small_and_wide_captures_take_a_page_each() {
        let things = [picture(300.0, 200.0, lines(200.0)), picture(1080.0, 700.0, lines(700.0)), picture(400.0, 900.0, lines(900.0))];
        let pages = layout(&things, PAPER, false);
        let scales: Vec<f64> = pages.iter().map(|p| if let Part::Picture { scale, .. } = p.part { scale } else { panic!() }).collect();
        assert_eq!(scales, [1.0, 0.5, 0.8], "never enlarged, and a little too tall still fits");
        assert!(pages.iter().all(|p| p.alone));
    }

    #[test]
    fn a_tall_capture_is_cut_between_lines_and_loses_nothing() {
        let things = [picture(540.0, 3000.0, lines(3000.0))];
        let pages = cuts(&layout(&things, PAPER, false));
        assert!((5..=6).contains(&pages.len()), "{}", pages.len());
        let mut y = 0.0;
        for [_, top, _, h] in &pages {
            assert_eq!(*top, y);
            assert!(*h <= 720.5);
            y += h;
            let row = (y * 2.0) as u32 % 40;
            assert!(y == 3000.0 || (28..40).contains(&row), "cut at row {row} of a line");
        }
        assert_eq!(y, 3000.0);
    }

    #[test]
    fn with_no_gap_a_page_is_filled() {
        let pages = cuts(&layout(&[picture(540.0, 2000.0, vec![500; 4000])], PAPER, false));
        assert_eq!(pages.len(), 3);
        let blank = cuts(&layout(&[picture(540.0, 2000.0, vec![0; 4000])], PAPER, false));
        assert_eq!(blank.len(), 3);
    }

    #[test]
    fn real_size_goes_over_pages_both_ways() {
        let pages = cuts(&layout(&[picture(1000.0, 700.0, lines(700.0))], PAPER, true));
        assert_eq!(pages.len(), 2);
        assert_eq!(pages[1][0] + pages[1][2], 1000.0);
    }

    #[test]
    fn text_wraps_between_words() {
        assert_eq!(wrap("one two three\n\nfour", 8), ["one two", "three", "", "four"]);
        assert_eq!(wrap("abcdefghij", 4), ["abcd", "efgh", "ij"]);
        assert_eq!(wrap("    let x = 1;", 40), ["    let x = 1;"]);
        assert_eq!(wrap("日本語", 4), ["日本", "語"]);
        let long = layout(&[Thing::Text("line\n".repeat(100))], PAPER, false);
        assert_eq!(long.len(), 3, "48 lines to a page");
        assert_eq!(layout(&[Thing::Text(String::new())], PAPER, false).len(), 0);
    }

    #[test]
    fn wide_captures_turn_the_paper() {
        assert!(sideways(&[picture(1500.0, 900.0, vec![])], PAPER));
        assert!(!sideways(&[picture(300.0, 200.0, vec![])], PAPER));
        assert!(!sideways(&[picture(1500.0, 900.0, vec![]), Thing::Text("a".into())], PAPER));
    }
}
