//! The Rust card's window, and the pieces it's drawn with: macOS's own layers, which the graphics
//! chip moves about, so a picture is only drawn once. Everything here is for the main thread, and
//! measured in points from the window's top left corner.

use std::ptr::null;

use image::RgbaImage;
use objc2::rc::Retained;
use objc2::runtime::AnyObject;
use objc2::{AnyThread, DefinedClass, MainThreadMarker, MainThreadOnly, define_class, msg_send, sel};
use objc2_app_kit::{
    NSAccessibility, NSAccessibilityAnnouncementKey, NSAccessibilityAnnouncementRequestedNotification, NSAccessibilityElement, NSAccessibilityGroupRole,
    NSAccessibilityPostNotificationWithUserInfo, NSAccessibilityPriorityKey, NSAccessibilityRole,
    NSAppearanceCustomization, NSAppearanceNameAqua, NSAppearanceNameDarkAqua, NSBackingStoreType, NSColor, NSEvent, NSFont, NSFontAttributeName, NSPanel, NSStringDrawing, NSTrackingArea,
    NSTrackingAreaOptions, NSView, NSVisualEffectBlendingMode, NSVisualEffectMaterial, NSVisualEffectState, NSVisualEffectView, NSWindowStyleMask, NSWorkspace,
};
use objc2_core_foundation::{CFData, CFRetained, CFType, CGAffineTransform, CGPoint, CGRect, CGSize};
use objc2_core_graphics::{CGBitmapInfo, CGColor, CGColorRenderingIntent, CGColorSpace, CGDataProvider, CGImage, CGImageAlphaInfo, CGMutablePath, CGPath, kCGColorSpaceSRGB};
use objc2_foundation::{NSArray, NSDictionary, NSNumber, NSRunLoop, NSRunLoopCommonModes, NSString};
use objc2_quartz_core::{
    CADisplayLink, CAGradientLayer, CALayer, CAShapeLayer, CATextLayer, CATransaction, kCAFillRuleEvenOdd, kCALineCapRound, kCALineJoinRound, kCATruncationEnd,
};

use super::motion::Pose;

pub type Color = (u8, u8, u8, f64);

pub fn color((r, g, b, a): Color) -> CFRetained<CGColor> {
    CGColor::new_srgb(r as f64 / 255.0, g as f64 / 255.0, b as f64 / 255.0, a)
}

pub fn rect(x: f64, y: f64, w: f64, h: f64) -> CGRect {
    CGRect::new(CGPoint::new(x, y), CGSize::new(w, h))
}

/// Changes to layers inside this happen at once, with none of the system's own fading.
pub fn at_once(f: impl FnOnce()) {
    CATransaction::begin();
    CATransaction::setDisableActions(true);
    f();
    CATransaction::commit();
}

define_class!(
    // SAFETY: NSView has no rules for subclasses that this breaks.
    #[unsafe(super(NSView))]
    #[thread_kind = MainThreadOnly]
    #[name = "GrabThatRustCard"]
    pub struct CardView;

    impl CardView {
        // Measured from the top. AppKit turns the layers over to match.
        #[unsafe(method(isFlipped))]
        fn is_flipped(&self) -> bool {
            true
        }
        // Another app is usually active: without this the first click would only wake the window.
        #[unsafe(method(acceptsFirstMouse:))]
        fn first_mouse(&self, _e: Option<&NSEvent>) -> bool {
            true
        }
        #[unsafe(method(mouseDown:))]
        fn down(&self, e: &NSEvent) {
            super::pressed(self.at(e), e.modifierFlags().contains(objc2_app_kit::NSEventModifierFlags::Control));
        }
        #[unsafe(method(mouseDragged:))]
        fn dragged(&self, e: &NSEvent) {
            super::dragged(self.at(e));
        }
        #[unsafe(method(mouseUp:))]
        fn up(&self, e: &NSEvent) {
            super::released(self.at(e));
        }
        #[unsafe(method(mouseMoved:))]
        fn moved(&self, e: &NSEvent) {
            super::pointed(self.at(e));
        }
        #[unsafe(method(scrollWheel:))]
        fn wheel(&self, e: &NSEvent) {
            // Fingers down is older, whichever way the Mac is set to scroll.
            let by = e.scrollingDeltaY() * if e.isDirectionInvertedFromDevice() { 1.0 } else { -1.0 };
            super::scrolled(self.at(e), by, e.hasPreciseScrollingDeltas());
        }
        #[unsafe(method(tick:))]
        fn tick(&self, _link: &CADisplayLink) {
            super::tick();
        }
    }
);

impl CardView {
    fn at(&self, e: &NSEvent) -> (f64, f64) {
        let p = e.locationInWindow();
        (p.x, self.frame().size.height - p.y)
    }
}

define_class!(
    // SAFETY: NSAccessibilityElement is made to be subclassed.
    #[unsafe(super(NSAccessibilityElement))]
    #[thread_kind = MainThreadOnly]
    #[name = "GrabThatRustCardPart"]
    #[ivars = Option<super::Do>]
    pub struct Part;

    impl Part {
        #[unsafe(method(accessibilityPerformPress))]
        fn press(&self) -> bool {
            self.ivars().is_some_and(super::pressed_by_voice)
        }
    }
);

/// Something on the card for VoiceOver: what it is and says, where, and what pressing it does.
pub struct Spoken {
    pub role: &'static NSAccessibilityRole,
    pub label: String,
    pub at: CGRect,
    pub does: Option<super::Do>,
}

/// Has VoiceOver say something, when it gets to it.
fn announce(words: &str) {
    let level = NSNumber::new_isize(50); // medium: after what it's saying now
    let words = NSString::from_str(words);
    // SAFETY: the keys take a string and a number.
    unsafe {
        let info = NSDictionary::<_, AnyObject>::from_slices(&[NSAccessibilityAnnouncementKey, NSAccessibilityPriorityKey], &[words.as_ref(), level.as_ref()]);
        let app = objc2_app_kit::NSApplication::sharedApplication(MainThreadMarker::new_unchecked());
        NSAccessibilityPostNotificationWithUserInfo(&app, NSAccessibilityAnnouncementRequestedNotification, Some(&info));
    }
}

/// The window. It's never closed, only hidden, like the page it stands in for.
pub struct Window {
    pub panel: Retained<NSPanel>,
    pub view: Retained<CardView>,
    pub root: Retained<CALayer>,
    link: Retained<CADisplayLink>,
}

impl Window {
    /// `glass`: where the frosted card is.
    pub fn new(mtm: MainThreadMarker, (w, h): (f64, f64), glass: (f64, f64, f64, f64)) -> Window {
        let style = NSWindowStyleMask::Borderless | NSWindowStyleMask::NonactivatingPanel;
        let all = rect(0.0, 0.0, w, h);
        let panel: Retained<NSPanel> =
            unsafe { msg_send![NSPanel::alloc(mtm), initWithContentRect: all, styleMask: style, backing: NSBackingStoreType::Buffered, defer: false] };
        unsafe { panel.setReleasedWhenClosed(false) };
        panel.setOpaque(false);
        panel.setBackgroundColor(Some(&NSColor::clearColor()));
        panel.setHasShadow(false);
        panel.setHidesOnDeactivate(false);
        panel.setAllowsToolTipsWhenApplicationIsInactive(true);
        panel.setTitle(&NSString::from_str("GrabThat"));
        crate::macos::make_floating_panel(Retained::as_ptr(&panel) as *mut _);

        let content = NSView::initWithFrame(NSView::alloc(mtm), all);
        let blur = NSVisualEffectView::initWithFrame(NSVisualEffectView::alloc(mtm), rect(glass.0, h - glass.1 - glass.3, glass.2, glass.3));
        blur.setMaterial(NSVisualEffectMaterial::Popover);
        blur.setBlendingMode(NSVisualEffectBlendingMode::BehindWindow);
        blur.setState(NSVisualEffectState::Active);
        blur.setWantsLayer(true);
        if let Some(l) = blur.layer() {
            l.setCornerRadius(16.0);
            l.setMasksToBounds(true);
        }
        content.addSubview(&blur);

        let view: Retained<CardView> = unsafe { msg_send![CardView::alloc(mtm), initWithFrame: all] };
        let root = CALayer::new();
        view.setLayer(Some(&root));
        view.setWantsLayer(true);
        let watch = NSTrackingAreaOptions::MouseMoved | NSTrackingAreaOptions::ActiveAlways | NSTrackingAreaOptions::InVisibleRect;
        let area = unsafe { NSTrackingArea::initWithRect_options_owner_userInfo(NSTrackingArea::alloc(), all, watch, Some(&view), None) };
        view.addTrackingArea(&area);
        view.setAccessibilityElement(true);
        view.setAccessibilityRole(Some(unsafe { NSAccessibilityGroupRole }));
        view.setAccessibilityLabel(Some(&NSString::from_str("Latest capture")));
        content.addSubview(&view);
        panel.setContentView(Some(&content));

        let link = unsafe { view.displayLinkWithTarget_selector(&view, sel!(tick:)) };
        link.setPaused(true);
        unsafe { link.addToRunLoop_forMode(&NSRunLoop::mainRunLoop(), NSRunLoopCommonModes) };
        Window { panel, view, root, link }
    }

    pub fn ns(&self) -> *mut std::ffi::c_void {
        Retained::as_ptr(&self.panel) as *mut _
    }

    /// Whether `tick` runs on every frame.
    pub fn animate(&self, on: bool) {
        if self.link.isPaused() == on {
            self.link.setPaused(!on);
        }
    }

    pub fn is_dark(&self) -> bool {
        unsafe {
            let names = NSArray::from_slice(&[NSAppearanceNameAqua, NSAppearanceNameDarkAqua]);
            self.view.effectiveAppearance().bestMatchFromAppearancesWithNames(&names).is_some_and(|n| &*n == NSAppearanceNameDarkAqua)
        }
    }

    /// What VoiceOver finds on the card; `news` is said at once.
    pub fn speak(&self, parts: Vec<Spoken>, news: Option<&str>) {
        let mtm = self.view.mtm();
        let parts: Vec<Retained<Part>> = parts
            .into_iter()
            .map(|p| {
                let e = Part::alloc(mtm).set_ivars(p.does);
                let e: Retained<Part> = unsafe { msg_send![super(e), init] };
                e.setAccessibilityElement(true);
                e.setAccessibilityRole(Some(p.role));
                e.setAccessibilityLabel(Some(&NSString::from_str(&p.label)));
                // SAFETY: a view may be a part's parent.
                unsafe { e.setAccessibilityParent(Some(&self.view)) };
                // From the bottom, though the view is measured from its top.
                let r = p.at;
                e.setAccessibilityFrameInParentSpace(rect(r.origin.x, self.view.frame().size.height - r.origin.y - r.size.height, r.size.width, r.size.height));
                e
            })
            .collect();
        let all: Vec<&AnyObject> = parts.iter().map(|p| -> &AnyObject { p }).collect();
        // SAFETY: they're all accessibility elements.
        unsafe { self.view.setAccessibilityChildren(Some(&NSArray::from_slice(&all))) };
        if let Some(news) = news {
            announce(news);
        }
    }

    /// The words that come up when the pointer rests on something. The view doesn't keep them, so
    /// the caller does.
    pub fn tips(&self, tips: &[(CGRect, Retained<NSString>)]) {
        self.view.removeAllToolTips();
        for (at, words) in tips {
            // SAFETY: a string is its own tooltip, and is kept until the tips are changed.
            unsafe { self.view.addToolTipRect_owner_userData(*at, words, std::ptr::null_mut()) };
        }
    }

    pub fn clear(&self) {
        unsafe { self.root.setSublayers(None) };
    }
}

pub fn less_motion() -> bool {
    NSWorkspace::sharedWorkspace().accessibilityDisplayShouldReduceMotion()
}

pub fn less_glass() -> bool {
    NSWorkspace::sharedWorkspace().accessibilityDisplayShouldReduceTransparency()
}

// ---- Layers ---------------------------------------------------------------------------------

/// A plain box.
pub fn block(on: &CALayer, frame: CGRect, radius: f64, fill: Option<Color>) -> Retained<CALayer> {
    let l = CALayer::new();
    l.setFrame(frame);
    l.setCornerRadius(radius);
    if let Some(c) = fill {
        l.setBackgroundColor(Some(&color(c)));
    }
    on.addSublayer(&l);
    l
}

pub fn rounded(r: CGRect, radius: f64) -> CFRetained<CGPath> {
    let most = (r.size.width / 2.0).min(r.size.height / 2.0);
    unsafe { CGPath::with_rounded_rect(r, radius.min(most), radius.min(most), null()) }
}

/// A box that goes from one color at its top to another at its foot.
pub fn fade(on: &CALayer, frame: CGRect, top: Color, foot: Color) -> Retained<CALayer> {
    let g = CAGradientLayer::new();
    g.setFrame(frame);
    let (a, b) = (color(top), color(foot));
    let any = |c: &CGColor| -> &AnyObject { unsafe { &*(c as *const CGColor as *const AnyObject) } };
    // SAFETY: a gradient takes an array of CGColors.
    unsafe { g.setColors(Some(&NSArray::from_slice(&[any(&a), any(&b)]))) };
    on.addSublayer(&g);
    g.into_super()
}

/// A line round a box, `out` points outside it (inside if that's negative).
pub fn rim(on: &CALayer, frame: CGRect, radius: f64, width: f64, out: f64, c: Color) -> Retained<CALayer> {
    let f = rect(frame.origin.x - out, frame.origin.y - out, frame.size.width + 2.0 * out, frame.size.height + 2.0 * out);
    let l = block(on, f, radius + out, None);
    l.setBorderWidth(width);
    l.setBorderColor(Some(&color(c)));
    l
}

/// A soft shadow under a box. `hollow`: not under the box itself, for one that's see-through.
pub fn shadow(on: &CALayer, frame: CGRect, radius: f64, down: f64, blur: f64, alpha: f64, hollow: bool) -> Retained<CALayer> {
    let l = CALayer::new();
    l.setFrame(frame);
    let size = rect(0.0, 0.0, frame.size.width, frame.size.height);
    l.setShadowPath(Some(&rounded(size, radius)));
    l.setShadowColor(Some(&color((0, 0, 0, 1.0))));
    l.setShadowOpacity(alpha as f32);
    l.setShadowRadius(blur / 2.0); // CSS gives twice the spread
    l.setShadowOffset(CGSize::new(0.0, down));
    if hollow {
        let m = CAShapeLayer::new();
        let path = CGMutablePath::new();
        unsafe {
            CGMutablePath::add_rect(Some(&path), null(), rect(-60.0, -60.0, frame.size.width + 120.0, frame.size.height + 120.0));
            CGMutablePath::add_rounded_rect(Some(&path), null(), size, radius, radius);
        }
        m.setPath(Some(&path));
        m.setFillRule(unsafe { kCAFillRuleEvenOdd });
        unsafe { l.setMask(Some(&m)) };
    }
    on.addSublayer(&l);
    l
}

/// A dashed outline, drawn inside its box as CSS does.
pub fn dashes(on: &CALayer, frame: CGRect, radius: f64, width: f64, line: Color, fill: Option<Color>) -> Retained<CAShapeLayer> {
    let l = CAShapeLayer::new();
    l.setFrame(frame);
    let i = width / 2.0;
    l.setPath(Some(&rounded(rect(i, i, frame.size.width - width, frame.size.height - width), radius - i)));
    l.setLineWidth(width);
    l.setStrokeColor(Some(&color(line)));
    l.setFillColor(Some(&color(fill.unwrap_or((0, 0, 0, 0.0)))));
    l.setLineDashPattern(Some(&NSArray::from_retained_slice(&[NSNumber::new_f64(width * 3.0), NSNumber::new_f64(width * 3.0)])));
    on.addSublayer(&l);
    l
}

/// An icon drawn as an SVG path on a 24 × 24 grid.
pub fn icon(on: &CALayer, d: &str, (x, y): (f64, f64), size: f64, stroke: f64, c: Color) -> Retained<CAShapeLayer> {
    let l = CAShapeLayer::new();
    l.setFrame(rect(x, y, size, size));
    l.setPath(Some(&svg(d, size / 24.0)));
    l.setLineWidth(stroke * size / 24.0);
    l.setStrokeColor(Some(&color(c)));
    l.setFillColor(None);
    l.setLineCap(unsafe { kCALineCapRound });
    l.setLineJoin(unsafe { kCALineJoinRound });
    l.setContentsScale(2.0);
    on.addSublayer(&l);
    l
}

/// The part of SVG's path language the card's icons use: M L H V C Z, both cases.
fn svg(d: &str, k: f64) -> CFRetained<CGMutablePath> {
    let path = CGMutablePath::new();
    let (mut x, mut y) = (0.0, 0.0);
    let mut start = (0.0, 0.0);
    for (i, c) in d.char_indices().filter(|(_, c)| c.is_ascii_alphabetic()) {
        let rest = &d[i + 1..];
        let args = &rest[..rest.find(|c: char| c.is_ascii_alphabetic()).unwrap_or(rest.len())];
        let n = numbers(args);
        let rel = c.is_ascii_lowercase();
        let step = match c.to_ascii_uppercase() {
            'H' | 'V' => 1,
            'C' => 6,
            'Z' => 0,
            _ => 2,
        };
        if step == 0 {
            CGMutablePath::close_subpath(Some(&path));
            (x, y) = start;
            continue;
        }
        for (j, a) in n.chunks_exact(step).enumerate() {
            let (ox, oy) = if rel { (x, y) } else { (0.0, 0.0) };
            unsafe {
                match c.to_ascii_uppercase() {
                    'H' => x = ox + a[0],
                    'V' => y = oy + a[0],
                    'C' => {
                        CGMutablePath::add_curve_to_point(
                            Some(&path),
                            null(),
                            (ox + a[0]) * k,
                            (oy + a[1]) * k,
                            (ox + a[2]) * k,
                            (oy + a[3]) * k,
                            (ox + a[4]) * k,
                            (oy + a[5]) * k,
                        );
                        (x, y) = (ox + a[4], oy + a[5]);
                        continue;
                    }
                    _ => (x, y) = (ox + a[0], oy + a[1]),
                }
                if c.eq_ignore_ascii_case(&'M') && j == 0 {
                    CGMutablePath::move_to_point(Some(&path), null(), x * k, y * k);
                    start = (x, y);
                } else {
                    CGMutablePath::add_line_to_point(Some(&path), null(), x * k, y * k);
                }
            }
        }
    }
    path
}

fn numbers(s: &str) -> Vec<f64> {
    let mut out: Vec<String> = vec![];
    for c in s.chars() {
        let last = out.last_mut().filter(|l| !l.ends_with(' '));
        match c {
            ' ' | ',' => {
                if let Some(l) = last {
                    l.push(' ')
                }
            }
            '-' => out.push("-".into()),
            '.' if last.as_ref().is_some_and(|l| l.contains('.')) => out.push(".".into()),
            _ => match last {
                Some(l) => l.push(c),
                None => out.push(c.into()),
            },
        }
    }
    out.iter().filter_map(|n| n.trim().parse().ok()).collect()
}

#[derive(Clone, Copy, PartialEq)]
pub enum Face {
    Plain,
    Bold,
    Mono,
}

pub fn font(size: f64, face: Face) -> Retained<NSFont> {
    // Regular is 0 and semibold 0.3. A little more than that: a web page's text is drawn a
    // touch heavier than a layer's.
    match face {
        Face::Plain => NSFont::monospacedDigitSystemFontOfSize_weight(size, 0.1),
        Face::Bold => NSFont::monospacedDigitSystemFontOfSize_weight(size, 0.36),
        Face::Mono => NSFont::monospacedSystemFontOfSize_weight(size, 0.1),
    }
}

pub fn text_width(s: &str, size: f64, face: Face) -> f64 {
    let f = font(size, face);
    let f: &AnyObject = f.as_ref();
    unsafe { NSString::from_str(s).sizeWithAttributes(Some(&NSDictionary::from_slices(&[NSFontAttributeName], &[f]))).width.ceil() }
}

/// Words, set as CSS would: `line` is the height of a line, and `rows` how many may be used.
pub fn text(on: &CALayer, s: &str, (x, y, w): (f64, f64, f64), (size, line): (f64, f64), face: Face, c: Color, rows: usize) -> Retained<CATextLayer> {
    let f = font(size, face);
    let own = f.ascender() - f.descender();
    // By eye, next to the page's.
    let y = y - if size < 13.0 { 1.0 } else if face == Face::Bold { 0.25 } else { 0.0 };
    let l = CATextLayer::new();
    l.setFrame(rect(x, y + (line - own) / 2.0, w, line * rows as f64 + if rows > 1 { 1.0 } else { 0.0 }));
    // SAFETY: a string, and a font, which NSFont is to Core Foundation too.
    unsafe {
        l.setString(Some(&NSString::from_str(s)));
        l.setFont(Some(&*(Retained::as_ptr(&f) as *const CFType)));
        l.setTruncationMode(kCATruncationEnd);
    }
    l.setFontSize(size);
    l.setForegroundColor(Some(&color(c)));
    l.setWrapped(rows > 1);
    l.setContentsScale(2.0);
    on.addSublayer(&l);
    l
}

pub fn cg_image(img: &RgbaImage) -> Option<CFRetained<CGImage>> {
    let (w, h) = (img.width() as usize, img.height() as usize);
    // SAFETY: the bytes are copied, and there are w × h × 4 of them.
    unsafe {
        let data = CFData::new(None, img.as_ptr(), img.len() as isize)?;
        let provider = CGDataProvider::with_cf_data(Some(&data))?;
        let space = CGColorSpace::with_name(Some(kCGColorSpaceSRGB))?;
        CGImage::new(w, h, 8, 32, w * 4, Some(&space), CGBitmapInfo(CGImageAlphaInfo::Last.0), Some(&provider), null(), false, CGColorRenderingIntent::RenderingIntentDefault)
    }
}

pub fn show_image(on: &CALayer, img: &RgbaImage) {
    if let Some(i) = cg_image(img) {
        let i: &CGImage = &i;
        // SAFETY: a CGImage is what a layer expects.
        unsafe { on.setContents(Some(&*(i as *const CGImage as *const AnyObject))) };
    }
}

/// Puts a layer whose middle is at `mid` in a pose.
pub fn put(l: &CALayer, mid: (f64, f64), [x, y, turn, scale, opacity]: Pose) {
    let (s, c) = turn.to_radians().sin_cos();
    l.setPosition(CGPoint::new(mid.0 + x, mid.1 + y));
    l.setAffineTransform(CGAffineTransform { a: c * scale, b: s * scale, c: -s * scale, d: c * scale, tx: 0.0, ty: 0.0 });
    l.setOpacity(opacity as f32);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_svg_numbers() {
        assert_eq!(numbers("4 20l4-1".split('l').nth(1).unwrap()), [4.0, -1.0]);
        assert_eq!(numbers("-2.1-5"), [-2.1, -5.0]);
        assert_eq!(numbers("0 1 .5.25, 3"), [0.0, 1.0, 0.5, 0.25, 3.0]);
        let b = CGPath::bounding_box(Some(&svg("M9 9h11v11H9zM5 15H4V4h11v1", 1.0)));
        assert_eq!((b.origin.x, b.origin.y, b.size.width, b.size.height), (4.0, 4.0, 16.0, 16.0));
    }
}
