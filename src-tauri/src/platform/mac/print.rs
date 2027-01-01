//! The Mac's own print window, and drawing the pages that `print::layout` works out.

use std::cell::{Cell, OnceCell, RefCell};
use std::path::Path;
use std::ptr::null_mut;
use std::rc::Rc;

use objc2::rc::{Allocated, Retained};
use objc2::runtime::AnyObject;
use objc2::{AnyThread, DefinedClass, MainThreadMarker, MainThreadOnly, define_class, msg_send, sel};
use objc2_app_kit::{
    NSCompositingOperation, NSFont, NSFontAttributeName, NSImage, NSImageHintInterpolation, NSImageInterpolation, NSPaperOrientation, NSPopUpButton, NSPrintInfo, NSPrintOperation,
    NSPrintPanelAccessorizing, NSPrintPanelAccessorySummaryItemDescriptionKey, NSPrintPanelAccessorySummaryItemNameKey, NSPrintPanelOptions, NSStringDrawing, NSTextField, NSView,
    NSViewController,
};
use objc2_foundation::{NSArray, NSCopying, NSDictionary, NSInteger, NSNumber, NSObjectProtocol, NSPoint, NSRange, NSRect, NSSet, NSSize, NSString};
use tauri::WebviewWindow;

use super::desktop::window_at;
use crate::print::{LINE, MARGIN, Page, Part, TYPE, Thing, layout, sideways};
use crate::util::err;

/// The size a picture had on screen, in points, by what its file says.
pub fn size_of(path: &Path) -> Result<(f64, f64), String> {
    let size = NSImage::initWithContentsOfFile(NSImage::alloc(), &NSString::from_str(&path.to_string_lossy())).ok_or("the picture couldn't be read")?.size();
    Ok((size.width, size.height))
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

/// Opens the print window on `window`. Main thread.
pub fn show(window: &WebviewWindow, things: Vec<Thing>, title: &str) -> Result<(), String> {
    let mtm = MainThreadMarker::new().ok_or("not on the main thread")?;
    let window = window_at(window.ns_window().map_err(err)?).ok_or("the window is gone")?;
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
    use std::path::PathBuf;

    use super::*;

    /// Draws the pages of the files in `GRABTHAT_PRINT_SAMPLES` (split at commas) into a PDF in the
    /// folder `GRABTHAT_OUT`, both sizes, without a print window:
    /// `cargo test --lib draws_pages -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn draws_pages() {
        let files = std::env::var("GRABTHAT_PRINT_SAMPLES").expect("set GRABTHAT_PRINT_SAMPLES");
        let out = PathBuf::from(std::env::var("GRABTHAT_OUT").expect("set GRABTHAT_OUT"));
        // SAFETY: only this thread has the view, and it's never in a window.
        let mtm = unsafe { MainThreadMarker::new_unchecked() };
        for real in [false, true] {
            let things = files.split(',').map(|f| Thing::read(Path::new(f)).unwrap()).collect();
            let view = PrintView::new(mtm, things, Rc::new(Cell::new(real)));
            view.lay_out((540.0, 720.0));
            for (i, p) in view.ivars().pages.borrow().iter().enumerate() {
                println!("page {i}: {p:?}");
            }
            let pdf = view.dataWithPDFInsideRect(view.bounds());
            std::fs::write(out.join(format!("pages-{}.pdf", if real { "real" } else { "fit" })), pdf.to_vec()).unwrap();
        }
    }
}
