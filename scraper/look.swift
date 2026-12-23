// look <frames dir>: reads video ids on stdin and prints what the three preview frames
// of each clip show, one JSON line per clip. Everything runs on this Mac (Vision framework).
import Foundation
import ImageIO
import Vision

let dir = CommandLine.arguments[1]
var ids: [String] = []
while let line = readLine() { ids.append(line) }
let lock = NSLock()

func round2(_ x: Double) -> Double { (x * 100).rounded() / 100 }

/// Grey pixels at 320x180, the size YouTube serves these frames in.
func grey(_ image: CGImage) -> [Double] {
  var px = [UInt8](repeating: 0, count: 320 * 180)
  px.withUnsafeMutableBytes { buf in
    let ctx = CGContext(data: buf.baseAddress, width: 320, height: 180, bitsPerComponent: 8, bytesPerRow: 320,
                        space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue)
    ctx?.draw(image, in: CGRect(x: 0, y: 0, width: 320, height: 180))
  }
  return px.map(Double.init)
}

/// Spread of the Laplacian: low when nothing in the picture has an edge.
func sharpness(_ g: [Double]) -> Double {
  var sum = 0.0, squares = 0.0, n = 0.0
  for y in 1..<179 { for x in 1..<319 {
    let i = y * 320 + x
    let v = 4 * g[i] - g[i - 1] - g[i + 1] - g[i - 320] - g[i + 320]
    sum += v; squares += v * v; n += 1
  } }
  return (squares / n - (sum / n) * (sum / n)).squareRoot()
}

// Vision waits on the shared thread pool, so taking every thread for ourselves would lock it up.
let queue = OperationQueue()
queue.maxConcurrentOperationCount = 3
for n in ids.indices { queue.addOperation {
  autoreleasepool {
    var pictures: [[Double]] = [], frames: [[String: Any]] = []
    for k in 1...3 {
      guard let src = CGImageSourceCreateWithURL(URL(fileURLWithPath: "\(dir)/\(ids[n])_\(k).jpg") as CFURL, nil),
            let image = CGImageSourceCreateImageAtIndex(src, 0, nil) else { return }
      let labels = VNClassifyImageRequest(), text = VNRecognizeTextRequest()
      let score = VNCalculateImageAestheticsScoresRequest()
      let faces = VNDetectFaceRectanglesRequest(), bodies = VNDetectHumanRectanglesRequest()
      let pets = VNRecognizeAnimalsRequest()
      bodies.upperBodyOnly = true
      text.recognitionLevel = .fast
      do { try VNImageRequestHandler(cgImage: image).perform([labels, text, score, faces, bodies, pets]) } catch {
        FileHandle.standardError.write("\(ids[n]): \(error)\n".data(using: .utf8)!)
        return
      }
      let g = grey(image), sorted = g.sorted()
      frames.append([
        "labels": Dictionary(uniqueKeysWithValues: (labels.results ?? []).filter { $0.confidence >= 0.05 }
          .map { ($0.identifier, round2(Double($0.confidence))) }),
        "text": (text.results ?? []).compactMap { o -> [String: Any]? in
          guard let t = o.topCandidates(1).first, t.confidence >= 0.5 else { return nil }
          let b = o.boundingBox
          return ["s": t.string, "x": round2(b.midX), "y": round2(b.minY), "w": round2(b.width)]
        },
        "utility": score.results?.first?.isUtility ?? false,
        "living": (faces.results ?? []).count + (bodies.results ?? []).count + (pets.results ?? []).count,
        "mean": round2(g.reduce(0, +) / Double(g.count)),
        "bright": sorted[g.count * 99 / 100],
        "sharp": round2(sharpness(g)),
      ])
      pictures.append(g)
    }
    let change = [(0, 1), (1, 2), (0, 2)].map { a, b in
      round2(zip(pictures[a], pictures[b]).reduce(0) { $0 + abs($1.0 - $1.1) } / Double(320 * 180))
    }
    guard let json = try? JSONSerialization.data(withJSONObject: ["id": ids[n], "frames": frames, "change": change]) else { return }
    lock.lock()
    FileHandle.standardOutput.write(json + "\n".data(using: .utf8)!)
    lock.unlock()
  }
} }
queue.waitUntilAllOperationsAreFinished()
