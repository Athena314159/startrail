import Foundation
import ImageIO
import Vision

// Keep images in memory and allow only a single bounded batch on stdin.
enum InputError: Error { case invalid }

func featurePrint(_ data: Data) throws -> VNFeaturePrintObservation {
    guard data.count <= 512 * 1024,
          let source = CGImageSourceCreateWithData(data as CFData, nil),
          let type = CGImageSourceGetType(source),
          ["public.jpeg", "public.png", "org.webmproject.webp"].contains(type as String),
          CGImageSourceGetCount(source) == 1,
          let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
          let width = properties[kCGImagePropertyPixelWidth] as? Int,
          let height = properties[kCGImagePropertyPixelHeight] as? Int,
          (1...2048).contains(width), (1...2048).contains(height)
    else { throw InputError.invalid }

    let options: [CFString: Any] = [
        kCGImageSourceCreateThumbnailFromImageAlways: true,
        kCGImageSourceCreateThumbnailWithTransform: true,
        kCGImageSourceThumbnailMaxPixelSize: 512
    ]
    guard let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary),
          CGImageSourceGetStatusAtIndex(source, 0) == .statusComplete
    else { throw InputError.invalid }

    let request = VNGenerateImageFeaturePrintRequest()
    // Different Vision revisions have different distance scales. Never persist a cutoff.
    if #available(macOS 14, *) {
        request.revision = VNGenerateImageFeaturePrintRequestRevision2
    } else {
        request.revision = VNGenerateImageFeaturePrintRequestRevision1
    }
    request.imageCropAndScaleOption = .scaleFit
    try VNImageRequestHandler(cgImage: image, options: [:]).perform([request])
    guard let print = request.results?.first as? VNFeaturePrintObservation else { exit(1) }
    return print
}

struct Pair: Encodable {
    let left: Int
    let right: Int
    let distance: Float
}

do {
    let input = FileHandle.standardInput.readData(ofLength: 8_000_001)
    guard input.count <= 8_000_000,
          let images = try? JSONDecoder().decode([Data].self, from: input),
          (2...32).contains(images.count) else { throw InputError.invalid }
    let prints = try images.map { data in try autoreleasepool { try featurePrint(data) } }
    var pairs = [Pair]()
    for left in prints.indices {
        for right in (left + 1)..<prints.count {
            var distance: Float = 0
            try prints[left].computeDistance(&distance, to: prints[right])
            guard distance.isFinite && distance >= 0 else { exit(1) }
            pairs.append(Pair(left: left, right: right, distance: distance))
        }
    }
    FileHandle.standardOutput.write(try JSONEncoder().encode(pairs))
} catch is InputError {
    exit(2)
} catch {
    exit(1)
}
