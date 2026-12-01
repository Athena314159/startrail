import AppKit

func tone(_ hex: UInt32) -> NSColor {
    NSColor(srgbRed: CGFloat((hex >> 16) & 255) / 255,
            green: CGFloat((hex >> 8) & 255) / 255,
            blue: CGFloat(hex & 255) / 255, alpha: 1)
}

let sizes = [16, 32, 128, 256, 512]
let output = URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true)
for size in sizes {
    for scale in [1, 2] {
        let pixels = size * scale
        let bitmap = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: pixels, pixelsHigh: pixels,
                                      bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
                                      colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
        let context = NSGraphicsContext(bitmapImageRep: bitmap)!
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current = context
        context.cgContext.scaleBy(x: CGFloat(pixels) / 1024, y: CGFloat(pixels) / 1024)

        let base = NSBezierPath(roundedRect: NSRect(x: 84, y: 84, width: 856, height: 856), xRadius: 180, yRadius: 180)
        tone(0x232320).setFill()
        base.fill()
        tone(0x3c3a33).setStroke()
        base.lineWidth = 12
        base.stroke()

        let trail = NSBezierPath()
        trail.lineWidth = 34
        trail.lineCapStyle = .round
        trail.move(to: NSPoint(x: 272, y: 350))
        trail.curve(to: NSPoint(x: 727, y: 706),
                    controlPoint1: NSPoint(x: 382, y: 352), controlPoint2: NSPoint(x: 556, y: 452))
        tone(0xefc483).setStroke()
        trail.stroke()

        for (x, y, radius) in [(272.0, 350.0, 38.0), (518, 482, 32), (727, 706, 66)] {
            tone(0xefc483).setFill()
            NSBezierPath(ovalIn: NSRect(x: x-radius, y: y-radius, width: 2*radius, height: 2*radius)).fill()
        }
        NSGraphicsContext.restoreGraphicsState()

        let suffix = scale == 2 ? "@2x" : ""
        let name = "icon_\(size)x\(size)\(suffix).png"
        try bitmap.representation(using: .png, properties: [:])!.write(to: output.appendingPathComponent(name))
    }
}
