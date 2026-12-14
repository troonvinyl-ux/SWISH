import ExpoModulesCore
import Foundation
import Vision
import CoreImage
import ImageIO
import CryptoKit
#if canImport(onnxruntime_objc)
import onnxruntime_objc
#endif

// Phase 1 evaluation only. All work runs on a serial background queue.
public class NumisPhotoProofModule: Module {
  private let queue = DispatchQueue(label: "numis.photo.proof", qos: .userInitiated)
  private let renderer = CIContext(options: [.cacheIntermediates: false])
  #if canImport(onnxruntime_objc)
  private var environment: ORTEnv?
  private var session: ORTSession?
  #endif
  private var onnxAvailable: Bool {
    #if canImport(onnxruntime_objc)
    return resource("u2netp", "onnx") != nil
    #else
    return false
    #endif
  }
  private func prepareOnnx() throws {
    #if canImport(onnxruntime_objc)
    _ = try loadOnnx()
    #else
    throw failure("ONNX is not included in this Apple Vision-only build")
    #endif
  }
  private let algorithm = "numis-photo-proof-v1-native-rgb-mask"
  private func now() -> Double { ProcessInfo.processInfo.systemUptime * 1000 }
  private func failure(_ message: String) -> NSError { NSError(domain: "NumisPhotoProof", code: 1, userInfo: [NSLocalizedDescriptionKey: message]) }
  private func resource(_ name: String, _ ext: String) -> URL? {
    let owners = [Bundle.main, Bundle(for: NumisPhotoProofModule.self)]
    for owner in owners {
      if let url = owner.url(forResource: "NumisPhotoProofAssets", withExtension: "bundle"), let bundle = Bundle(url: url), let file = bundle.url(forResource: name, withExtension: ext) { return file }
    }
    return nil
  }
  private func modelVersion() throws -> String {
    guard let url = resource("model", "json"), let data = try JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? [String: Any], let hash = data["sha256"] as? String else { throw failure("Bundled model provenance is missing") }
    return hash
  }
  private func hash(_ data: Data) -> String { SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined() }
  #if canImport(onnxruntime_objc)
  private func loadOnnx() throws -> ORTSession {
    if let session { return session }
    guard let url = resource("u2netp", "onnx") else { throw failure("Evaluation model is not bundled. A new native build is required.") }
    guard hash(try Data(contentsOf: url)) == (try modelVersion()) else { throw failure("ONNX model integrity failed") }
    let env = try ORTEnv(loggingLevel: .warning)
    let options = try ORTSessionOptions(); try options.setIntraOpNumThreads(2)
    let loaded = try ORTSession(env: env, modelPath: url.path, sessionOptions: options)
    environment = env; session = loaded; return loaded
  }
  #endif
  public func definition() -> ModuleDefinition {
    Name("NumisPhotoProof")
    AsyncFunction("capabilitiesAsync") { () -> [[String: Any]] in
      var apple = false
      if #available(iOS 17.0, *) { apple = true }
      return [
        ["engine": "apple-vision", "available": apple, "reason": "Apple foreground instance masks require iOS 17+. Real-device evaluation required."],
        ["engine": "mlkit-subject", "available": false, "reason": "Google subject segmentation is Android-only; not person/selfie segmentation."],
        ["engine": "onnx-u2netp", "available": self.onnxAvailable, "reason": self.onnxAvailable ? "Bundled evaluation weights; commercial redistribution approval pending." : "ONNX unavailable in this Apple Vision-only build."]
      ]
    }
    AsyncFunction("prepareAsync") { (engine: String, promise: Promise) in
      self.queue.async {
        do {
          let started = self.now()
          if engine == "onnx-u2netp" { try self.prepareOnnx() }
          else if engine != "apple-vision" { throw self.failure("Unsupported engine on this device") }
          promise.resolve(["ready": true, "modelLoadMs": self.now()-started])
        } catch { promise.reject("PROOF_PREPARE", error.localizedDescription) }
      }
    }
    AsyncFunction("processAsync") { (uri: String, engine: String, promise: Promise) in
      self.queue.async {
        autoreleasepool {
          do { promise.resolve(try self.process(uri, engine)) }
          catch { promise.reject("PROOF_PROCESS", error.localizedDescription) }
        }
      }
    }
  }
  private func decode(_ data: Data) throws -> CGImage {
    guard let original = CIImage(data: data, options: [.applyOrientationProperty: true]) else { throw failure("Photograph cannot be decoded") }
    let scale = min(1, 2048 / max(original.extent.width, original.extent.height))
    let translated = original.transformed(by: CGAffineTransform(translationX: -original.extent.minX, y: -original.extent.minY))
    let image = translated.transformed(by: CGAffineTransform(scaleX: scale, y: scale))
    guard let result = renderer.createCGImage(image, from: image.extent.integral) else { throw failure("Orientation normalization failed") }
    return result
  }
  private func rgba(_ image: CGImage, width: Int? = nil, height: Int? = nil) throws -> [UInt8] {
    let w = width ?? image.width, h = height ?? image.height
    var pixels = [UInt8](repeating: 0, count: w*h*4)
    let ok = pixels.withUnsafeMutableBytes { pointer -> Bool in
      guard let context = CGContext(data: pointer.baseAddress, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w*4, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue | CGBitmapInfo.byteOrder32Big.rawValue) else { return false }
      context.interpolationQuality = .high; context.draw(image, in: CGRect(x: 0, y: 0, width: w, height: h)); return true
    }
    guard ok else { throw failure("Photographic raster unavailable") }; return pixels
  }
  private func cgImage(_ pixels: [UInt8], _ w: Int, _ h: Int) throws -> CGImage {
    let data = Data(pixels)
    guard let provider = CGDataProvider(data: data as CFData), let image = CGImage(width: w, height: h, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: w*4, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.premultipliedLast.rawValue | CGBitmapInfo.byteOrder32Big.rawValue), provider: provider, decode: nil, shouldInterpolate: true, intent: .defaultIntent) else { throw failure("Image composition failed") }
    return image
  }
  @available(iOS 17.0, *)
  private func visionMask(_ image: CGImage) throws -> [UInt8] {
    let handler = VNImageRequestHandler(cgImage: image, orientation: .up, options: [:])
    let request = VNGenerateForegroundInstanceMaskRequest(); try handler.perform([request])
    guard let observation = request.results?.first, !observation.allInstances.isEmpty else { throw failure("Apple Vision returned no foreground instance") }
    guard observation.allInstances.count == 1 else { throw failure("Apple Vision found multiple foreground instances; sample requires review") }
    let buffer = try observation.generateScaledMaskForImage(forInstances: observation.allInstances, from: handler)
    let ci = CIImage(cvPixelBuffer: buffer)
    guard let mask = renderer.createCGImage(ci, from: ci.extent) else { throw failure("Apple mask conversion failed") }
    let pixels = try rgba(mask, width: image.width, height: image.height)
    return stride(from: 0, to: pixels.count, by: 4).map { pixels[$0] }
  }
  private func onnxMask(_ image: CGImage) throws -> [UInt8] {
    #if canImport(onnxruntime_objc)
    let size = 320, n = size*size, pixels = try rgba(image, width: size, height: size)
    var maximum: Float = 1
    for p in 0..<n { for c in 0..<3 { maximum = max(maximum, Float(pixels[p*4+c])) } }
    let means: [Float] = [0.485,0.456,0.406], deviations: [Float] = [0.229,0.224,0.225]
    var input = [Float](repeating: 0, count: n*3)
    for p in 0..<n { for c in 0..<3 { input[c*n+p] = (Float(pixels[p*4+c])/maximum-means[c])/deviations[c] } }
    let data = input.withUnsafeBytes { NSMutableData(bytes: $0.baseAddress!, length: $0.count) }
    let tensor = try ORTValue(tensorData: data, elementType: .float, shape: [1,3,320,320])
    let model = try loadOnnx()
    guard let inputName = try model.inputNames().first, let outputName = try model.outputNames().first else { throw failure("ONNX tensor names unavailable") }
    let outputs = try model.run(withInputs: [inputName: tensor], outputNames: Set([outputName]), runOptions: nil)
    guard let output = outputs[outputName] else { throw failure("ONNX returned no mask") }
    let info = try output.tensorTypeAndShapeInfo()
    guard info.shape.map({ $0.intValue }) == [1,1,320,320] else { throw failure("Unexpected ONNX mask shape") }
    let raw = try output.tensorData(); guard raw.length == n*MemoryLayout<Float>.size else { throw failure("Unexpected ONNX mask length") }
    let pointer = raw.bytes.bindMemory(to: Float.self, capacity: n)
    let values = Array(UnsafeBufferPointer(start: pointer, count: n))
    guard values.allSatisfy({ $0.isFinite }), let low = values.min(), let high = values.max(), high-low > 0.000001 else { throw failure("ONNX returned an invalid or constant mask") }
    var mask = [UInt8](repeating: 255, count: n*4)
    for p in 0..<n { let a = UInt8(max(0,min(255,Int(((values[p]-low)/(high-low)*255).rounded())))); mask[p*4] = a; mask[p*4+1] = a; mask[p*4+2] = a }
    let small = try cgImage(mask,size,size), full = try rgba(small, width: image.width, height: image.height)
    return stride(from: 0, to: full.count, by: 4).map { full[$0] }
    #else
    throw failure("ONNX is not included in this Apple Vision-only build")
    #endif
  }
  private func export(_ image: CGImage, _ url: URL, jpeg: Bool = false) throws {
    guard let destination = CGImageDestinationCreateWithURL(url as CFURL, jpeg ? "public.jpeg" as CFString : "public.png" as CFString, 1, nil) else { throw failure("Photograph file could not be created") }
    CGImageDestinationAddImage(destination, image, jpeg ? [kCGImageDestinationLossyCompressionQuality: 0.95] as CFDictionary : nil)
    guard CGImageDestinationFinalize(destination) else { throw failure("Photograph export failed") }
  }
  private func canvas(_ image: CGImage, rect: CGRect, white: Bool) throws -> CGImage {
    guard let context = CGContext(data: nil, width: 1200, height: 1200, bitsPerComponent: 8, bytesPerRow: 4800, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue | CGBitmapInfo.byteOrder32Big.rawValue) else { throw failure("Canvas allocation failed") }
    if white { context.setFillColor(CGColor(gray: 1, alpha: 1)); context.fill(CGRect(x:0,y:0,width:1200,height:1200)) }
    context.interpolationQuality = .high; context.draw(image, in: rect)
    guard let result = context.makeImage() else { throw failure("Canvas render failed") }; return result
  }
  private func process(_ uri: String, _ engine: String) throws -> [String: Any] {
    guard engine == "apple-vision" || engine == "onnx-u2netp" else { throw failure("Unsupported engine on this device") }
    let started = now(), fm = FileManager.default
    guard let source = URL(string: uri), source.isFileURL, let cache = fm.urls(for: .cachesDirectory, in: .userDomainMask).first, source.standardizedFileURL.path.hasPrefix(cache.standardizedFileURL.path + "/") else { throw failure("Only gallery copies in app cache are accepted") }
    let attributes = try fm.attributesOfItem(atPath: source.path)
    guard let size = attributes[.size] as? NSNumber, size.intValue > 0, size.intValue <= 25165824 else { throw failure("Original must be nonempty and at most 24 MB") }
    let bytes = try Data(contentsOf: source), sourceHash = hash(bytes)
    let documents = fm.urls(for: .documentDirectory, in: .userDomainMask)[0]
    let root = documents.appendingPathComponent("numis-photo-proof/v1/\(sourceHash)", isDirectory: true)
    try fm.createDirectory(at: root, withIntermediateDirectories: true)
    let original = root.appendingPathComponent("original.image")
    if !fm.fileExists(atPath: original.path) { try bytes.write(to: original, options: .atomic) }
    guard hash(try Data(contentsOf: original)) == sourceHash else { throw failure("Original archive hash mismatch") }
    let archiveMs = now()-started
    let version: String
    if engine == "onnx-u2netp" { guard onnxAvailable else { throw failure("ONNX unavailable in this build") }; version = try modelVersion() }
    else { version = "apple-vision-revision1-iOS-\(ProcessInfo.processInfo.operatingSystemVersionString)" }
    let output = root.appendingPathComponent("\(engine)-\(algorithm)-\(version)", isDirectory: true)
    try fm.createDirectory(at: output, withIntermediateDirectories: true)
    let receipt = output.appendingPathComponent("result.json")
    let files = ["transparent.png","white.jpg","white.png","source-mask.png"]
    if fm.fileExists(atPath: receipt.path), var cached = try JSONSerialization.jsonObject(with: Data(contentsOf: receipt)) as? [String: Any], let hashes = cached["assetHashes"] as? [String: String], files.allSatisfy({ name in
      guard let bytes = try? Data(contentsOf: output.appendingPathComponent(name)) else { return false }
      return hash(bytes) == hashes[name]
    }) { cached["cached"] = true; return cached }
    let decodeStarted = now(), image = try decode(bytes), decodeMs = now()-decodeStarted
    let loadStarted = now(); if engine == "onnx-u2netp" { try prepareOnnx() }; let modelLoadMs = now()-loadStarted
    let inferenceStarted = now(); let alpha: [UInt8]
    if engine == "onnx-u2netp" { alpha = try onnxMask(image) }
    else if #available(iOS 17.0, *) { alpha = try visionMask(image) }
    else { throw failure("Apple foreground segmentation requires iOS 17+") }
    let inferenceMs = now()-inferenceStarted, renderStarted = now(), w = image.width, h = image.height
    var pixels = try rgba(image), maskPixels = [UInt8](repeating: 255, count: pixels.count)
    var left = w, top = h, right = -1, bottom = -1, occupied = 0
    for p in 0..<(w*h) {
      let a = alpha[p], x = p%w, y = p/w
      if a >= 8 { left=min(left,x); top=min(top,y); right=max(right,x); bottom=max(bottom,y); occupied += 1 }
      // Core Graphics uses premultiplied RGB. Multiply source by alpha, never redraw surface detail.
      for c in 0..<3 { pixels[p*4+c] = UInt8((Int(pixels[p*4+c])*Int(a)+127)/255); maskPixels[p*4+c] = a }
      pixels[p*4+3] = UInt8((Int(pixels[p*4+3])*Int(a)+127)/255)
    }
    guard right>=left, bottom>=top, Double(occupied)>Double(w*h)*0.005, Double(occupied)<Double(w*h)*0.90 else { throw failure("No isolated foreground. This sample failed; original retained.") }
    guard left>0, top>0, right<w-1, bottom<h-1 else { throw failure("Foreground touches the photo edge; complete silhouette is not established") }
    let cutout = try cgImage(pixels,w,h)
    guard let cropped = cutout.cropping(to: CGRect(x:left,y:top,width:right-left+1,height:bottom-top+1)) else { throw failure("Foreground crop failed") }
    let scale = 1080/Double(max(cropped.width,cropped.height)), tw = max(1,Int((Double(cropped.width)*scale).rounded())), th = max(1,Int((Double(cropped.height)*scale).rounded()))
    let dx=(1200-tw)/2, dy=(1200-th)/2, rect=CGRect(x:dx,y:dy,width:tw,height:th)
    let transparent = try canvas(cropped,rect:rect,white:false), white = try canvas(cropped,rect:rect,white:true)
    try export(transparent,output.appendingPathComponent("transparent.png")); try export(white,output.appendingPathComponent("white.jpg"),jpeg:true); try export(white,output.appendingPathComponent("white.png")); try export(cgImage(maskPixels,w,h),output.appendingPathComponent("source-mask.png"))
    let after = hash(try Data(contentsOf: original))
    guard after==sourceHash, hash(try Data(contentsOf: source))==sourceHash else { throw failure("Original evidence changed") }
    let result: [String: Any] = ["engine":engine,"sourceHash":sourceHash,"originalHashAfter":after,"originalUri":original.absoluteString,"transparentUri":output.appendingPathComponent("transparent.png").absoluteString,"whiteUri":output.appendingPathComponent("white.jpg").absoluteString,"whitePngUri":output.appendingPathComponent("white.png").absoluteString,"maskUri":output.appendingPathComponent("source-mask.png").absoluteString,"width":1200,"height":1200,"sourceWidth":w,"sourceHeight":h,"bounds":[dx,dy,tw,th],"cached":false,"modelVersion":version,"device":"iOS \(ProcessInfo.processInfo.operatingSystemVersionString)","timings":["archiveMs":archiveMs,"decodeMs":decodeMs,"modelLoadMs":modelLoadMs,"inferenceMs":inferenceMs,"renderMs":now()-renderStarted,"totalMs":now()-started],"warnings":["Silhouette and shadows require visual acceptance; no circle, morphology or reconstruction applied.","Working raster capped at 2048px; original bytes retained. Core Graphics high-quality aspect-preserving resampling; no colour/contrast correction."]]
    var verified = result
    var hashes: [String: String] = [:]
    for name in files { hashes[name] = hash(try Data(contentsOf: output.appendingPathComponent(name))) }
    verified["assetHashes"] = hashes
    try JSONSerialization.data(withJSONObject: verified).write(to: receipt, options: .atomic)
    return verified
  }
}
