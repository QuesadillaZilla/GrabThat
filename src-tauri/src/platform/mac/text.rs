//! Reading text on a Mac, with Apple's Vision.

use std::ops::Range;

use image::RgbaImage;
use objc2::{AnyThread, rc::Retained, runtime::AnyObject};
use objc2_core_foundation::CGRect;
use objc2_core_graphics::{
    CGBitmapInfo, CGColorRenderingIntent, CGColorSpace, CGDataProvider, CGImage, CGImageAlphaInfo,
};
use objc2_foundation::{NSArray, NSDictionary, NSError, NSRange};
use objc2_vision::{
    VNImageOption, VNImageRequestHandler, VNRecognizeTextRequest, VNRecognizedText, VNRectangleObservation, VNRequest,
    VNRequestTextRecognitionLevel,
};

use super::super::Effort;
use crate::ocr::Piece;

/// A line it read. Its places are parts of the piece's width and height, from the top left.
pub struct Seen {
    pub text: String,
    pub area: (f64, f64, f64, f64),
    read: Retained<VNRecognizedText>,
}

impl Seen {
    /// The box of a byte range of the text, if Vision can say.
    pub fn part(&self, range: &Range<usize>) -> Option<(f64, f64, f64, f64)> {
        // NSString ranges count UTF-16 units.
        let start = self.text[..range.start].encode_utf16().count();
        let len = self.text[range.clone()].encode_utf16().count();
        let r: Result<Retained<VNRectangleObservation>, Retained<NSError>> =
            unsafe { objc2::msg_send![&*self.read, boundingBoxForRange: NSRange::new(start, len), error: _] };
        Some(from_top(unsafe { r.ok()?.boundingBox() }))
    }
}

/// Vision measures from the bottom left.
fn from_top(b: CGRect) -> (f64, f64, f64, f64) {
    (b.origin.x, 1.0 - b.origin.y - b.size.height, b.size.width, b.size.height)
}

/// Reads the text in one piece of an image.
pub fn read(img: &RgbaImage, p: Piece, effort: Effort) -> Result<Vec<Seen>, String> {
    with_piece(img, p, |handler| {
        let request = VNRecognizeTextRequest::new();
        request.setRecognitionLevel(match effort {
            Effort::Careful => VNRequestTextRecognitionLevel::Accurate,
            Effort::Quick => VNRequestTextRecognitionLevel::Fast,
        });
        request.setUsesLanguageCorrection(true);
        request.setAutomaticallyDetectsLanguage(true);
        let as_request: &VNRequest = &request;
        handler.performRequests_error(&NSArray::from_slice(&[as_request])).map_err(|e| e.localizedDescription().to_string())?;
        let mut out = Vec::new();
        for obs in request.results().iter().flat_map(|r| r.iter()) {
            let Some(best) = obs.topCandidates(1).firstObject() else { continue };
            out.push(Seen { text: best.string().to_string(), area: from_top(unsafe { obs.boundingBox() }), read: best });
        }
        Ok(out)
    })
}

/// Gives Vision one piece of an image.
///
/// Inside its own autorelease pool: this runs on long-lived worker threads (the library's
/// lives as long as the app), where nothing else would ever drain what Vision autoreleases.
/// Draining before returning also means nothing that might still point at the pixels outlives them.
fn with_piece<T>(img: &RgbaImage, p: Piece, ask: impl FnOnce(&VNImageRequestHandler) -> Result<T, String>) -> Result<T, String> {
    let row = img.width() as usize * 4;
    let raw = &img.as_raw()[p.y * row + p.x * 4..(p.y + p.h - 1) * row + (p.x + p.w) * 4];
    objc2::rc::autoreleasepool(|_| {
        // SAFETY: the provider borrows `raw` without a release callback; `raw` outlives the
        // image and the request handler, which are dropped (and the request finished) before
        // this function returns.
        let provider = unsafe { CGDataProvider::with_data(std::ptr::null_mut(), raw.as_ptr().cast(), raw.len(), None) }
            .ok_or("could not wrap image data")?;
        let space = CGColorSpace::new_device_rgb().ok_or("no RGB color space")?;
        let cg = unsafe {
            CGImage::new(
                p.w,
                p.h,
                8,
                32,
                row,
                Some(&space),
                CGBitmapInfo(CGImageAlphaInfo::NoneSkipLast.0),
                Some(&provider),
                std::ptr::null(),
                false,
                CGColorRenderingIntent::RenderingIntentDefault,
            )
        }
        .ok_or("could not create image")?;
        let options = NSDictionary::<VNImageOption, AnyObject>::new();
        let handler = unsafe { VNImageRequestHandler::initWithCGImage_options(VNImageRequestHandler::alloc(), &cg, &options) };
        ask(&handler)
    })
}
