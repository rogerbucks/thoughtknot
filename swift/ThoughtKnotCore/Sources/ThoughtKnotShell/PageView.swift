// The research app's page inside a native app: a web view, with the store bridge between the page and the core.
// The page is the same built page that runs inside Claude. packages/research/native/store-bridge.js runs before it and
// stands where the Claude runtime stands. Every message the page sends goes to the core's BridgeHost, which checks it.
// This file builds for macOS and iOS. Elsewhere it is empty, so the package still builds where there is no web view.
#if canImport(WebKit) && canImport(SwiftUI)
import Foundation
import SwiftUI
import ThoughtKnotCore
import WebKit

/// Carries messages between the page and the core. It decides nothing: the core answers.
@MainActor
public final class StoreBridge: NSObject, WKScriptMessageHandler {
    /// The name the bridge script posts to: window.webkit.messageHandlers.thoughtknot.
    public static let handlerName = "thoughtknot"

    private let host: BridgeHost
    weak var webView: WKWebView?

    public init(host: BridgeHost) {
        self.host = host
    }

    public func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        // only the page's own frame may speak, and only in JSON text
        guard message.frameInfo.isMainFrame, let text = message.body as? String else { return }
        for answer in host.handle(json: text) { send(answer) }
    }

    /// Hands one answer to the page. The JSON text is written as a string for the page's script, so nothing in a
    /// record can run as code.
    private func send(_ json: String) {
        guard let data = try? JSONEncoder().encode(json) else { return }
        let literal = String(decoding: data, as: UTF8.self)
        webView?.evaluateJavaScript("window.__tkNative.receive(\(literal))", completionHandler: nil)
    }
}

/// A web view showing the page at `page`, with `bridgeScript` run first and `bridge` answering it.
public struct PageView {
    private let page: URL
    private let readAccess: URL
    private let bridgeScript: String
    private let bridge: StoreBridge

    /// - Parameters:
    ///   - page: the built page, a file on the device.
    ///   - readAccess: the folder the page may read. Give the page's own folder and no more.
    ///   - bridgeScript: the text of store-bridge.js.
    ///   - bridge: the carrier to the core.
    public init(page: URL, readAccess: URL, bridgeScript: String, bridge: StoreBridge) {
        self.page = page
        self.readAccess = readAccess
        self.bridgeScript = bridgeScript
        self.bridge = bridge
    }

    @MainActor
    func makeWebView() -> WKWebView {
        let configuration = WKWebViewConfiguration()
        let script = WKUserScript(source: bridgeScript, injectionTime: .atDocumentStart, forMainFrameOnly: true)
        configuration.userContentController.addUserScript(script)
        configuration.userContentController.add(bridge, name: StoreBridge.handlerName)
        let view = WKWebView(frame: .zero, configuration: configuration)
        bridge.webView = view
        view.loadFileURL(page, allowingReadAccessTo: readAccess)
        return view
    }
}

#if os(macOS)
extension PageView: NSViewRepresentable {
    public func makeNSView(context: Context) -> WKWebView { makeWebView() }
    public func updateNSView(_ view: WKWebView, context: Context) {}
}
#else
extension PageView: UIViewRepresentable {
    public func makeUIView(context: Context) -> WKWebView { makeWebView() }
    public func updateUIView(_ view: WKWebView, context: Context) {}
}
#endif
#endif
