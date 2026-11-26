// Apple Vision OCR. Usage: ocr <image> ; prints JSON lines with character boxes.
// Boxes are normalized [x, y, w, h] with a top-left origin.
import Foundation
import Vision
import AppKit

guard CommandLine.arguments.count > 1,
      let img = NSImage(contentsOfFile: CommandLine.arguments[1]),
      let cg = img.cgImage(forProposedRect: nil, context: nil, hints: nil) else {
  FileHandle.standardError.write("cannot read image\n".data(using: .utf8)!); exit(1)
}
func box(_ r: CGRect) -> [Double] { [r.minX, 1 - r.maxY, r.width, r.height].map { Double($0) } }
var out: [[String: Any]] = []
let req = VNRecognizeTextRequest { req, _ in
  for o in (req.results as? [VNRecognizedTextObservation]) ?? [] {
    guard let c = o.topCandidates(1).first else { continue }
    // per-character boxes (index = UTF-16 offset into text) for precise symbol insertion
    var chars: [[String: Any]] = []
    let s = c.string
    var i = s.startIndex
    while i < s.endIndex {
      let n = s.index(after: i)
      if !s[i].isWhitespace, let b = try? c.boundingBox(for: i..<n) {
        chars.append(["i": i.utf16Offset(in: s), "c": String(s[i]), "box": box(b.boundingBox)])
      }
      i = n
    }
    out.append(["text": s, "confidence": c.confidence, "box": box(o.boundingBox), "chars": chars])
  }
}
req.recognitionLevel = .accurate
req.usesLanguageCorrection = true
req.recognitionLanguages = ["en-US"]
try VNImageRequestHandler(cgImage: cg).perform([req])
let data = try JSONSerialization.data(withJSONObject: out, options: [.prettyPrinted])
print(String(data: data, encoding: .utf8)!)
