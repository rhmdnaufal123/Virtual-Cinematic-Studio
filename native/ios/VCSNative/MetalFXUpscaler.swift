// UNTESTED SCAFFOLD: written without an Xcode toolchain and without an A16 iPad. It has not been
// compiled or run. Build it, run it on the device and check the results before relying on it
// (see docs/METALFX.md, "Acceptance test on the iPad").

import CoreGraphics
import Foundation
import ImageIO
import Metal
import MetalFX
import MetalKit
import UniformTypeIdentifiers

enum UpscaleError: LocalizedError {
    case noMetalDevice
    case spatialUnsupported
    case scalerCreationFailed
    case unsupportedPixelFormat(MTLPixelFormat)
    case resourceCreationFailed(String)
    case encodeFailed

    var errorDescription: String? {
        switch self {
        case .noMetalDevice: return "No Metal device"
        case .spatialUnsupported: return "MTLFXSpatialScalerDescriptor.supportsDevice returned false on this GPU"
        case .scalerCreationFailed: return "makeSpatialScaler(device:) returned nil (unsupported size or format)"
        case .unsupportedPixelFormat(let f): return "Unsupported pixel format \(f.rawValue)"
        case .resourceCreationFailed(let what): return "Could not create \(what)"
        case .encodeFailed: return "Could not encode the upscaled image"
        }
    }
}

/// MetalFX spatial upscaling of finished frames (Phase 1: final-render stills sent over the bridge).
final class MetalFXUpscaler {
    let device: MTLDevice
    private let queue: MTLCommandQueue
    private let loader: MTKTextureLoader
    private var spatial: MTLFXSpatialScaler?
    private var spatialKey = ""

    init?() {
        guard let device = MTLCreateSystemDefaultDevice(), let queue = device.makeCommandQueue() else { return nil }
        self.device = device
        self.queue = queue
        self.loader = MTKTextureLoader(device: device)
    }

    /// Apple GPU families reported by the device (A16 Bionic reports apple8).
    var gpuFamilies: [String] {
        let families: [(MTLGPUFamily, String)] = [(.apple6, "apple6"), (.apple7, "apple7"), (.apple8, "apple8"), (.apple9, "apple9")]
        return families.filter { device.supportsFamily($0.0) }.map { $0.1 }
    }

    /// Asked from the MetalFX framework itself, never assumed from the model name.
    var spatialSupported: Bool { MTLFXSpatialScalerDescriptor.supportsDevice(device) }
    var temporalSupported: Bool { MTLFXTemporalScalerDescriptor.supportsDevice(device) }

    struct Result {
        let data: Data
        let inputWidth: Int
        let inputHeight: Int
        let outputWidth: Int
        let outputHeight: Int
        /// MTLCommandBuffer GPU time of the copy + MetalFX + readback, ms
        let gpuMs: Double?
    }

    /// Decodes an 8-bit PNG / JPEG, upscales it with MTLFXSpatialScaler and encodes the result.
    func upscaleImage(_ encoded: Data, outputWidth: Int, outputHeight: Int, jpeg: Bool, quality: Double) throws -> Result {
        guard spatialSupported else { throw UpscaleError.spatialUnsupported }
        // sRGB-encoded 8-bit values are kept as they are (no linearisation): the scaler runs in
        // perceptual mode, which expects perceptually encoded colour
        let source = try loader.newTexture(data: encoded, options: [
            .SRGB: false,
            .generateMipmaps: false,
            .textureUsage: NSNumber(value: MTLTextureUsage.shaderRead.rawValue),
            .textureStorageMode: NSNumber(value: MTLStorageMode.private.rawValue)
        ])
        let format = source.pixelFormat
        guard format == .rgba8Unorm || format == .bgra8Unorm else { throw UpscaleError.unsupportedPixelFormat(format) }
        let scaler = try spatialScaler(inputWidth: source.width, inputHeight: source.height, outputWidth: outputWidth, outputHeight: outputHeight, format: format)
        let color = try makeTexture(source.width, source.height, format, scaler.colorTextureUsage.union(.shaderRead), "color texture")
        let output = try makeTexture(outputWidth, outputHeight, format, scaler.outputTextureUsage, "output texture")
        let rowBytes = outputWidth * 4
        guard let readback = device.makeBuffer(length: rowBytes * outputHeight, options: .storageModeShared) else { throw UpscaleError.resourceCreationFailed("readback buffer") }
        guard let cb = queue.makeCommandBuffer() else { throw UpscaleError.resourceCreationFailed("command buffer") }
        cb.label = "VCS MetalFX spatial"

        // loaded texture -> texture with the usage the scaler asks for
        guard let copyIn = cb.makeBlitCommandEncoder() else { throw UpscaleError.resourceCreationFailed("blit encoder") }
        copyIn.copy(from: source, to: color)
        copyIn.endEncoding()

        scaler.colorTexture = color
        scaler.outputTexture = output
        scaler.inputContentWidth = source.width
        scaler.inputContentHeight = source.height
        scaler.encode(commandBuffer: cb)

        guard let copyOut = cb.makeBlitCommandEncoder() else { throw UpscaleError.resourceCreationFailed("blit encoder") }
        copyOut.copy(from: output, sourceSlice: 0, sourceLevel: 0, sourceOrigin: MTLOrigin(x: 0, y: 0, z: 0),
                     sourceSize: MTLSize(width: outputWidth, height: outputHeight, depth: 1),
                     to: readback, destinationOffset: 0, destinationBytesPerRow: rowBytes, destinationBytesPerImage: rowBytes * outputHeight)
        copyOut.endEncoding()
        cb.commit()
        cb.waitUntilCompleted()
        if let error = cb.error { throw error }
        let gpuMs = cb.gpuEndTime > cb.gpuStartTime ? (cb.gpuEndTime - cb.gpuStartTime) * 1000 : nil

        let data = try encode(readback, outputWidth, outputHeight, rowBytes, bgra: format == .bgra8Unorm, jpeg: jpeg, quality: quality)
        return Result(data: data, inputWidth: source.width, inputHeight: source.height, outputWidth: outputWidth, outputHeight: outputHeight, gpuMs: gpuMs)
    }

    private func spatialScaler(inputWidth: Int, inputHeight: Int, outputWidth: Int, outputHeight: Int, format: MTLPixelFormat) throws -> MTLFXSpatialScaler {
        let key = "\(inputWidth)x\(inputHeight)>\(outputWidth)x\(outputHeight)/\(format.rawValue)"
        if let s = spatial, key == spatialKey { return s }
        let d = MTLFXSpatialScalerDescriptor()
        d.inputWidth = inputWidth
        d.inputHeight = inputHeight
        d.outputWidth = outputWidth
        d.outputHeight = outputHeight
        d.colorTextureFormat = format
        d.outputTextureFormat = format
        d.colorProcessingMode = .perceptual
        guard let s = d.makeSpatialScaler(device: device) else { throw UpscaleError.scalerCreationFailed }
        spatial = s
        spatialKey = key
        return s
    }

    private func makeTexture(_ w: Int, _ h: Int, _ format: MTLPixelFormat, _ usage: MTLTextureUsage, _ what: String) throws -> MTLTexture {
        let d = MTLTextureDescriptor.texture2DDescriptor(pixelFormat: format, width: w, height: h, mipmapped: false)
        d.usage = usage
        d.storageMode = .private
        guard let t = device.makeTexture(descriptor: d) else { throw UpscaleError.resourceCreationFailed(what) }
        return t
    }

    private func encode(_ buffer: MTLBuffer, _ w: Int, _ h: Int, _ rowBytes: Int, bgra: Bool, jpeg: Bool, quality: Double) throws -> Data {
        // the canvas is opaque: alpha is ignored
        let info = bgra ? CGImageAlphaInfo.noneSkipFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue
                        : CGImageAlphaInfo.noneSkipLast.rawValue | CGBitmapInfo.byteOrder32Big.rawValue
        let pixels = Data(bytes: buffer.contents(), count: rowBytes * h)
        guard let provider = CGDataProvider(data: pixels as CFData),
              let space = CGColorSpace(name: CGColorSpace.sRGB),
              let image = CGImage(width: w, height: h, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: rowBytes, space: space,
                                  bitmapInfo: CGBitmapInfo(rawValue: info), provider: provider, decode: nil, shouldInterpolate: false, intent: .defaultIntent)
        else { throw UpscaleError.encodeFailed }
        let out = NSMutableData()
        let type = (jpeg ? UTType.jpeg : UTType.png).identifier as CFString
        guard let dest = CGImageDestinationCreateWithData(out as CFMutableData, type, 1, nil) else { throw UpscaleError.encodeFailed }
        let props: [CFString: Any] = jpeg ? [kCGImageDestinationLossyCompressionQuality: quality] : [:]
        CGImageDestinationAddImage(dest, image, props as CFDictionary)
        guard CGImageDestinationFinalize(dest) else { throw UpscaleError.encodeFailed }
        return out as Data
    }
}

/// Phase 2 (design, not wired to anything): MetalFX temporal upscaling for a native Metal renderer
/// that owns its colour, depth and motion-vector textures. WKWebView cannot provide those: its
/// WebGPU / WebGL textures live in the WebKit GPU process.
final class MetalFXTemporalUpscaler {
    let scaler: MTLFXTemporalScaler
    let inputWidth: Int
    let inputHeight: Int

    init?(device: MTLDevice, inputWidth: Int, inputHeight: Int, outputWidth: Int, outputHeight: Int,
          colorFormat: MTLPixelFormat = .rgba16Float, depthFormat: MTLPixelFormat = .depth32Float, motionFormat: MTLPixelFormat = .rg16Float) {
        guard MTLFXTemporalScalerDescriptor.supportsDevice(device) else { return nil }
        let d = MTLFXTemporalScalerDescriptor()
        d.inputWidth = inputWidth
        d.inputHeight = inputHeight
        d.outputWidth = outputWidth
        d.outputHeight = outputHeight
        d.colorTextureFormat = colorFormat
        d.depthTextureFormat = depthFormat
        d.motionTextureFormat = motionFormat
        d.outputTextureFormat = colorFormat
        d.isAutoExposureEnabled = true
        guard let s = d.makeTemporalScaler(device: device) else { return nil }
        scaler = s
        self.inputWidth = inputWidth
        self.inputHeight = inputHeight
    }

    /// `jitter` is the sub-pixel projection offset of this frame in pixels; `reset` on camera cuts,
    /// FOV / focus jumps and resolution changes (the same events the web viewport resets TAA on).
    func encode(_ cb: MTLCommandBuffer, color: MTLTexture, depth: MTLTexture, motion: MTLTexture, output: MTLTexture,
                jitter: SIMD2<Float>, reset: Bool, depthReversed: Bool) {
        scaler.colorTexture = color
        scaler.depthTexture = depth
        scaler.motionTexture = motion
        scaler.outputTexture = output
        scaler.inputContentWidth = inputWidth
        scaler.inputContentHeight = inputHeight
        scaler.jitterOffsetX = jitter.x
        scaler.jitterOffsetY = jitter.y
        // motion vectors in UV units -> pixels
        scaler.motionVectorScaleX = Float(inputWidth)
        scaler.motionVectorScaleY = Float(inputHeight)
        scaler.reset = reset
        scaler.isDepthReversed = depthReversed
        scaler.encode(commandBuffer: cb)
    }
}
