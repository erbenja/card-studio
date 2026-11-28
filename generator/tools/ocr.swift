// Apple Vision OCR.
//   ocr <image>     prints a JSON array of recognized lines with character boxes
//   ocr --serve     reads image paths from stdin (one per line) and writes one JSON object per line:
//                   {"lines":[...]} or {"error":"..."} — Vision is initialized once for all images
// Boxes are normalized [x, y, w, h] with a top-left origin.
import Foundation
import Vision
import AppKit

func box(_ r: CGRect) -> [Double] { [r.minX, 1 - r.maxY, r.width, r.height].map { Double($0) } }

func recognize(_ path: String) throws -> [[String: Any]] {
  guard let img = NSImage(contentsOfFile: path),
        let cg = img.cgImage(forProposedRect: nil, context: nil, hints: nil) else {
    throw NSError(domain: "ocr", code: 1, userInfo: [NSLocalizedDescriptionKey: "cannot read image \(path)"])
  }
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
  return out
}

func json(_ obj: Any) -> String {
  String(data: try! JSONSerialization.data(withJSONObject: obj), encoding: .utf8)!
}

let args = CommandLine.arguments
if args.count > 1 && args[1] == "--serve" {
  setvbuf(stdout, nil, _IOLBF, 0) // line-buffered: each result is flushed as soon as it is written
  while let line = readLine() {
    let path = line.trimmingCharacters(in: .whitespacesAndNewlines)
    if path.isEmpty { continue }
    do { print(json(["lines": try recognize(path)])) }
    catch { print(json(["error": error.localizedDescription])) }
  }
} else if args.count > 1 {
  do { print(json(try recognize(args[1]))) }
  catch { FileHandle.standardError.write("\(error.localizedDescription)\n".data(using: .utf8)!); exit(1) }
} else {
  FileHandle.standardError.write("usage: ocr <image> | ocr --serve\n".data(using: .utf8)!); exit(1)
}
