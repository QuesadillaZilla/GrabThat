// Draws the GrabThat app icon (1024×1024 PNG) and its menu bar glyph (36×36 template PNG),
// from the "GrabThat icon and menu bar glyph" design canvas (AppIcon and MenuGlyph artboards).
// The icon is a tangerine tile with a white card lifting out of its dashed spot, an azure ring
// on the card; the glyph is the same idea in one colour.
// Run: swift design/icon/make-icon.swift design/icon/grabthat-icon.png src-tauri/icons/tray.png
// Then: npx tauri icon design/icon/grabthat-icon.png
import AppKit

let cs = CGColorSpace(name: CGColorSpace.sRGB)!
func rgb(_ hex: UInt32, _ a: CGFloat = 1) -> CGColor {
    CGColor(srgbRed: CGFloat((hex >> 16) & 255) / 255, green: CGFloat((hex >> 8) & 255) / 255, blue: CGFloat(hex & 255) / 255, alpha: a)
}
func context(_ px: Int) -> CGContext {
    CGContext(data: nil, width: px, height: px, bitsPerComponent: 8, bytesPerRow: 0,
              space: cs, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
}
func save(_ ctx: CGContext, _ path: String) {
    let rep = NSBitmapImageRep(cgImage: ctx.makeImage()!)
    try! rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: path))
}
func rounded(_ x: CGFloat, _ y: CGFloat, _ w: CGFloat, _ h: CGFloat, _ r: CGFloat) -> CGPath {
    CGPath(roundedRect: CGRect(x: x, y: y, width: w, height: h), cornerWidth: r, cornerHeight: r, transform: nil)
}

// MARK: App icon

// The design is drawn in a 100-unit square, y down. macOS icons put an 824 px body 100 px in
// from each edge of the 1024 canvas, with room for a soft shadow.
let size = 1024
let ctx = context(size)
let unit: CGFloat = 8.24
func pts(_ v: CGFloat) -> CGFloat { v * unit }   // design units to pixels, for shadows

let tile = rounded(0, 0, 100, 100, 22.5)
ctx.translateBy(x: 0, y: CGFloat(size))
ctx.scaleBy(x: 1, y: -1)
ctx.translateBy(x: 100, y: 100)
ctx.scaleBy(x: unit, y: unit)

// Tile shadow, as macOS draws under every icon.
ctx.saveGState()
ctx.setShadow(offset: CGSize(width: 0, height: -12), blur: 28, color: rgb(0x000000, 0.3))
ctx.addPath(tile); ctx.setFillColor(rgb(0xF0651C)); ctx.fillPath()
ctx.restoreGState()

// Tile: a tangerine glow centred just above the middle, a white sheen down to the middle, and
// a faint white edge.
ctx.saveGState()
ctx.addPath(tile); ctx.clip()
let bg = CGGradient(colorsSpace: cs, colors: [rgb(0xFF9447), rgb(0xEC5E17)] as CFArray, locations: [0, 1])!
ctx.drawRadialGradient(bg, startCenter: CGPoint(x: 50, y: 42), startRadius: 0,
                       endCenter: CGPoint(x: 50, y: 42), endRadius: 62, options: [.drawsAfterEndLocation])
let sheen = CGGradient(colorsSpace: cs, colors: [rgb(0xFFFFFF, 0.18), rgb(0xFFFFFF, 0)] as CFArray, locations: [0, 1])!
ctx.drawLinearGradient(sheen, start: CGPoint(x: 50, y: 0), end: CGPoint(x: 50, y: 50), options: [])
ctx.restoreGState()
ctx.addPath(rounded(0.5, 0.5, 99, 99, 22)); ctx.setStrokeColor(rgb(0xFFFFFF, 0.22)); ctx.setLineWidth(1); ctx.strokePath()

// The spot the card came from: a dashed outline over a faint fill.
let spot = rounded(17, 43, 62, 41, 7.5)
ctx.addPath(spot); ctx.setFillColor(rgb(0xFFFFFF, 0.12)); ctx.fillPath()
ctx.saveGState()
ctx.addPath(spot)
ctx.setStrokeColor(rgb(0xFFFFFF, 0.8)); ctx.setLineWidth(2.8); ctx.setLineDash(phase: 0, lengths: [6.5, 4.8])
ctx.strokePath()
ctx.restoreGState()

// The card, tilted 8° about (50, 40), casting one warm shadow.
ctx.saveGState()
ctx.setShadow(offset: CGSize(width: 0, height: -pts(5.5)), blur: pts(4.2) * 2, color: rgb(0x6A2604, 0.48))
ctx.beginTransparencyLayer(auxiliaryInfo: nil)
ctx.translateBy(x: 50, y: 40); ctx.rotate(by: -8 * .pi / 180); ctx.translateBy(x: -50, y: -40)
ctx.addPath(rounded(21, 20.8, 60, 43, 7.5)); ctx.setFillColor(rgb(0xF5D3B8)); ctx.fillPath()
let card = rounded(21, 19, 60, 43, 7.5)
ctx.addPath(card); ctx.setFillColor(rgb(0xFFFFFF)); ctx.fillPath()
ctx.saveGState()
ctx.addPath(card); ctx.clip()
ctx.setFillColor(rgb(0xEEF2F6)); ctx.fill(CGRect(x: 21, y: 19, width: 60, height: 9))
ctx.restoreGState()
ctx.addPath(rounded(28, 36, 24, 5, 2.5)); ctx.setFillColor(rgb(0xF0651C, 0.32)); ctx.fillPath()
ctx.addPath(rounded(28, 46, 16, 4, 2)); ctx.setFillColor(rgb(0xF0651C, 0.2)); ctx.fillPath()
ctx.addEllipse(in: CGRect(x: 67 - 8.3, y: 44 - 8.3, width: 16.6, height: 16.6))
ctx.setStrokeColor(rgb(0x1E8CFF)); ctx.setLineWidth(3.3); ctx.strokePath()
ctx.endTransparencyLayer()
ctx.restoreGState()

save(ctx, CommandLine.arguments[1])

// MARK: Menu bar glyph

// Black on clear, 36×36 (18 pt @2x), used as a template image so macOS tints it for light and
// dark menu bars. Drawn in an 18-unit square, y down: a solid card tilted 9°, over the dashed
// outline of its spot, each corner one short dash bent round a 1 pt radius.
let glyphPx = 36
let gc = context(glyphPx)
gc.translateBy(x: 0, y: CGFloat(glyphPx))
gc.scaleBy(x: CGFloat(glyphPx) / 18, y: -CGFloat(glyphPx) / 18)
gc.setStrokeColor(rgb(0x000000)); gc.setFillColor(rgb(0x000000))
gc.setLineWidth(1.1); gc.setLineCap(.round); gc.setLineJoin(.round)

// Each corner: from `a` along an edge to the corner `c`, rounded with radius 1, on to `b`.
let corners: [(CGPoint, CGPoint, CGPoint)] = [
    (CGPoint(x: 1.75, y: 14.7), CGPoint(x: 1.75, y: 16.25), CGPoint(x: 3.3, y: 16.25)),
    (CGPoint(x: 12.2, y: 16.25), CGPoint(x: 13.75, y: 16.25), CGPoint(x: 13.75, y: 14.7)),
    (CGPoint(x: 1.75, y: 9.55), CGPoint(x: 1.75, y: 8), CGPoint(x: 3.3, y: 8)),
    (CGPoint(x: 12.2, y: 8), CGPoint(x: 13.75, y: 8), CGPoint(x: 13.75, y: 9.55)),
]
for (a, c, b) in corners {
    gc.move(to: a)
    gc.addArc(tangent1End: c, tangent2End: b, radius: 1)
    gc.addLine(to: b)
}
// The even dashes between: two per long edge, one per short edge.
for (x, y, dx, dy) in [(5.2, 16.25, 1.6, 0.0), (8.7, 16.25, 1.6, 0.0), (5.2, 8.0, 1.6, 0.0), (8.7, 8.0, 1.6, 0.0),
                       (1.75, 11.45, 0.0, 1.35), (13.75, 11.45, 0.0, 1.35)] as [(CGFloat, CGFloat, CGFloat, CGFloat)] {
    gc.move(to: CGPoint(x: x, y: y))
    gc.addLine(to: CGPoint(x: x + dx, y: y + dy))
}
gc.strokePath()

gc.translateBy(x: 10.6, y: 6.5); gc.rotate(by: -9 * .pi / 180); gc.translateBy(x: -10.6, y: -6.5)
gc.addPath(rounded(5, 2.25, 11.25, 8.5, 2)); gc.fillPath()

save(gc, CommandLine.arguments[2])
