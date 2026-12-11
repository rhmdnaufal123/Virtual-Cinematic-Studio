// UNTESTED SCAFFOLD: not compiled, not run (no Xcode toolchain, no A16 iPad available when written).

import Foundation
import Metal
import UIKit
import WebKit

/// `window.webkit.messageHandlers.vcsNative` for the web app (src/platform/NativeBridge.ts).
/// Messages: {type:"capabilities"} and {type:"upscaleImage", image, outputWidth, outputHeight, mime, quality}.
/// Every MetalFX field is what the framework reports on this device, never a setting.
final class NativeBridge: NSObject, WKScriptMessageHandlerWithReply {
    weak var webView: WKWebView?
    private let upscaler = MetalFXUpscaler()
    private let work = DispatchQueue(label: "vcs.metalfx", qos: .userInitiated)

    override init() {
        super.init()
        NotificationCenter.default.addObserver(self, selector: #selector(powerOrThermalChanged), name: ProcessInfo.thermalStateDidChangeNotification, object: nil)
        NotificationCenter.default.addObserver(self, selector: #selector(powerOrThermalChanged), name: .NSProcessInfoPowerStateDidChange, object: nil)
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        guard let body = message.body as? [String: Any], let type = body["type"] as? String else {
            replyHandler(nil, "Malformed message")
            return
        }
        switch type {
        case "capabilities":
            replyHandler(capabilities(), nil)
        case "upscaleImage":
            upscaleImage(body, replyHandler)
        default:
            replyHandler(nil, "Unknown message \(type)")
        }
    }

    private func capabilities() -> [String: Any] {
        let info = Bundle.main.infoDictionary
        let host = "VCSNative \(info?["CFBundleShortVersionString"] as? String ?? "?") (\(info?["CFBundleVersion"] as? String ?? "?"))"
        var metalfx: [String: Any] = ["framework": upscaler != nil, "spatial": false, "temporal": false]
        if let u = upscaler {
            metalfx["spatial"] = u.spatialSupported
            metalfx["temporal"] = u.temporalSupported
            if !u.spatialSupported { metalfx["reason"] = "MTLFXSpatialScalerDescriptor.supportsDevice returned false for \(u.device.name)" }
        } else {
            metalfx["reason"] = "No Metal device"
        }
        return [
            "host": host,
            "os": "\(UIDevice.current.systemName) \(UIDevice.current.systemVersion)",
            "model": Self.modelIdentifier(),
            "gpu": upscaler?.device.name ?? "unavailable",
            "gpuFamilies": upscaler?.gpuFamilies ?? [],
            "metalfx": metalfx,
            "thermalState": Self.thermalName(ProcessInfo.processInfo.thermalState),
            "lowPowerMode": ProcessInfo.processInfo.isLowPowerModeEnabled
        ]
    }

    private func upscaleImage(_ body: [String: Any], _ reply: @escaping (Any?, String?) -> Void) {
        guard let upscaler,
              let b64 = body["image"] as? String, let data = Data(base64Encoded: b64),
              let outW = (body["outputWidth"] as? NSNumber)?.intValue, let outH = (body["outputHeight"] as? NSNumber)?.intValue
        else {
            reply(["ok": false, "error": upscaler == nil ? "No Metal device" : "Malformed upscaleImage message"], nil)
            return
        }
        let jpeg = (body["mime"] as? String) == "image/jpeg"
        let quality = (body["quality"] as? NSNumber)?.doubleValue ?? 0.92
        work.async {
            var answer: [String: Any]
            do {
                let r = try upscaler.upscaleImage(data, outputWidth: outW, outputHeight: outH, jpeg: jpeg, quality: quality)
                answer = [
                    "ok": true,
                    "image": r.data.base64EncodedString(),
                    "executed": "MTLFXSpatialScaler",
                    "inputWidth": r.inputWidth, "inputHeight": r.inputHeight,
                    "outputWidth": r.outputWidth, "outputHeight": r.outputHeight,
                    "gpuMs": r.gpuMs.map { $0 as Any } ?? NSNull()
                ]
            } catch {
                answer = ["ok": false, "error": error.localizedDescription]
            }
            DispatchQueue.main.async { reply(answer, nil) }
        }
    }

    @objc private func powerOrThermalChanged() {
        let state = Self.thermalName(ProcessInfo.processInfo.thermalState)
        let low = ProcessInfo.processInfo.isLowPowerModeEnabled
        DispatchQueue.main.async { [weak self] in
            self?.webView?.evaluateJavaScript("window.__vcsNativeEvent && window.__vcsNativeEvent({type:'thermal',thermalState:'\(state)',lowPowerMode:\(low)})")
        }
    }

    private static func thermalName(_ s: ProcessInfo.ThermalState) -> String {
        switch s {
        case .nominal: return "nominal"
        case .fair: return "fair"
        case .serious: return "serious"
        case .critical: return "critical"
        @unknown default: return "nominal"
        }
    }

    private static func modelIdentifier() -> String {
        var u = utsname()
        uname(&u)
        return withUnsafeBytes(of: &u.machine) { raw in
            String(decoding: raw.prefix { $0 != 0 }, as: UTF8.self)
        }
    }
}
