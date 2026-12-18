// UNTESTED SCAFFOLD: not compiled, not run (no Xcode toolchain, no A16 iPad available when written).

import SwiftUI
import WebKit

@main
struct VCSNativeApp: App {
    var body: some Scene {
        WindowGroup {
            WebContainer().ignoresSafeArea()
        }
    }
}

struct WebContainer: UIViewControllerRepresentable {
    func makeUIViewController(context: Context) -> WebViewController { WebViewController() }
    func updateUIViewController(_ controller: WebViewController, context: Context) {}
}

/// Hosts the web studio in a WKWebView and installs the `vcsNative` bridge. The web app renders
/// with WebGPU / WebGL inside WebKit exactly as in Safari; the bridge only adds native services
/// (MetalFX for final stills, thermal state).
final class WebViewController: UIViewController {
    private let bridge = NativeBridge()
    private var webView: WKWebView!

    override func loadView() {
        let config = WKWebViewConfiguration()
        config.userContentController.addScriptMessageHandler(bridge, contentWorld: .page, name: "vcsNative")
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        let wv = WKWebView(frame: .zero, configuration: config)
        wv.isInspectable = true // Safari Web Inspector on a Mac, for the acceptance test
        wv.scrollView.contentInsetAdjustmentBehavior = .never
        bridge.webView = wv
        webView = wv
        view = wv
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        // An https origin keeps the page a secure context (WebGPU, service worker, IndexedDB)
        let start = Bundle.main.object(forInfoDictionaryKey: "VCSStartURL") as? String ?? ""
        if let url = URL(string: start), url.scheme == "https" {
            webView.load(URLRequest(url: url))
        } else {
            webView.loadHTMLString("<p style='font:17px -apple-system;padding:32px'>Set <b>VCSStartURL</b> in Info.plist (project.yml) to the https address of the deployed studio.</p>", baseURL: nil)
        }
    }
}
