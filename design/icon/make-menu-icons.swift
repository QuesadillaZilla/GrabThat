// Draws the menu bar menu's icons from SF Symbols, as 16 pt template images at 2× (32×32 px,
// black on transparent; macOS recolours them for light and dark menus).
//
//   swift design/icon/make-menu-icons.swift src-tauri/icons/menu
//
// Each icon lists symbol names newest first; the first one this Mac has is used.
import AppKit

let icons: [(file: String, symbols: [String])] = [
    ("region", ["plus.viewfinder"]),
    ("window", ["macwindow"]),
    ("screen", ["display"]),
    ("text", ["text.viewfinder"]),
    ("scroll", ["arrow.down.document", "arrow.down.doc"]),
    ("repeat", ["arrow.triangle.2.circlepath"]),
    ("timed", ["timer"]),
    ("library", ["square.grid.2x2"]),
    ("open", ["folder"]),
    ("settings", ["gearshape"]),
    ("update", ["arrow.down.circle"]),
    ("quit", ["power"]),
]

let out = URL(fileURLWithPath: CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : ".")
try FileManager.default.createDirectory(at: out, withIntermediateDirectories: true)

let side = 16.0 // points
let config = NSImage.SymbolConfiguration(pointSize: 13, weight: .regular)

for icon in icons {
    guard let name = icon.symbols.first(where: { NSImage(systemSymbolName: $0, accessibilityDescription: nil) != nil }),
          let symbol = NSImage(systemSymbolName: name, accessibilityDescription: nil)?.withSymbolConfiguration(config)
    else {
        FileHandle.standardError.write("no symbol for \(icon.file)\n".data(using: .utf8)!)
        exit(1)
    }
    let rep = NSBitmapImageRep(
        bitmapDataPlanes: nil, pixelsWide: Int(side * 2), pixelsHigh: Int(side * 2),
        bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
        colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
    rep.size = NSSize(width: side, height: side)
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
    // Fit within the square, centred.
    var s = symbol.size
    let k = min(1, side / max(s.width, s.height))
    s = NSSize(width: s.width * k, height: s.height * k)
    let r = NSRect(x: (side - s.width) / 2, y: (side - s.height) / 2, width: s.width, height: s.height)
    // Black through the symbol's shape.
    let tinted = NSImage(size: s, flipped: false) { rect in
        symbol.draw(in: rect)
        NSColor.black.set()
        rect.fill(using: .sourceAtop)
        return true
    }
    tinted.draw(in: r)
    NSGraphicsContext.restoreGraphicsState()
    let png = rep.representation(using: .png, properties: [:])!
    try png.write(to: out.appendingPathComponent("\(icon.file).png"))
    print("\(icon.file).png  \(name)")
}
