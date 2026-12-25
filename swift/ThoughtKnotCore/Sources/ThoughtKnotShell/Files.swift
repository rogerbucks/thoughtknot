// Files in and out of the page, and the microphone. The page names a file to save and the app shows its own
// panel: the person says where the file goes. The page's own "choose a file" opens the app's panel too. The
// microphone is given to the app's own page alone, and macOS or iOS still asks the person the first time.
#if canImport(WebKit) && canImport(SwiftUI)
import AVFoundation
import Foundation
import SwiftUI
import ThoughtKnotCore
import UniformTypeIdentifiers
import WebKit

/// What the app may do with the microphone, in the page's words.
@MainActor
func microphoneState() -> String {
    // an app that does not say why it wants the microphone is never given it, so the page is told there is none
    guard Bundle.main.object(forInfoDictionaryKey: "NSMicrophoneUsageDescription") is String else {
        return "unavailable"
    }
    switch AVCaptureDevice.authorizationStatus(for: .audio) {
    case .authorized: return "granted"
    case .notDetermined: return "prompt"
    default: return "denied"
    }
}

extension StoreBridge {
    /// Starts answering the page's files and its question about the microphone. The bridge calls this as it is made.
    func takeFiles() {
        host.files.onMic = { microphoneState() }
        host.files.onSave = { [weak self] save in self?.show(save) }
    }

    /// The person saved the file, or did not. The page is told once.
    func answer(_ save: FileSave, saved: Bool) {
        fileToSave = nil
        send(host.files.saved(save.token, saved))
    }

    #if os(macOS)
    /// The Mac's own save panel, on the window of the page.
    private func show(_ save: FileSave) {
        let panel = NSSavePanel()
        panel.nameFieldStringValue = save.name
        panel.canCreateDirectories = true
        let done: (NSApplication.ModalResponse) -> Void = { [weak self] response in
            var saved = false
            if response == .OK, let url = panel.url {
                saved = (try? save.data.write(to: url, options: .atomic)) != nil
            }
            self?.answer(save, saved: saved)
        }
        if let window = webView?.window {
            panel.beginSheetModal(for: window, completionHandler: done)
        } else {
            panel.begin(completionHandler: done)
        }
    }
    #else
    /// On the iPhone and iPad the file waits for the exporter that `savesFiles` puts on the page.
    private func show(_ save: FileSave) { fileToSave = save }
    #endif
}

/// A file of the page's, as the exporter writes it.
struct RawDocument: FileDocument {
    static var readableContentTypes: [UTType] { [.data] }
    let data: Data

    init(data: Data) { self.data = data }

    init(configuration: ReadConfiguration) throws { data = configuration.file.regularFileContents ?? Data() }

    func fileWrapper(configuration: WriteConfiguration) throws -> FileWrapper {
        FileWrapper(regularFileWithContents: data)
    }
}

private struct SavesFiles: ViewModifier {
    @ObservedObject var bridge: StoreBridge

    func body(content: Content) -> some View {
        let waiting = bridge.fileToSave
        // the panel sits on a view of its own, so it never takes the place of another
        return content.background(
            Color.clear.fileExporter(
                isPresented: Binding(get: { bridge.fileToSave != nil }, set: { _ in }),
                document: RawDocument(data: waiting?.data ?? Data()), contentTypes: [.data],
                defaultFilename: waiting?.name ?? "file",
                onCompletion: { result in
                    guard let waiting else { return }
                    if case .success = result {
                        bridge.answer(waiting, saved: true)
                    } else {
                        bridge.answer(waiting, saved: false)
                    }
                },
                onCancellation: {
                    if let waiting { bridge.answer(waiting, saved: false) }
                }))
    }
}

extension View {
    func savesFiles(_ bridge: StoreBridge) -> some View { modifier(SavesFiles(bridge: bridge)) }
}

extension StoreBridge: WKUIDelegate {
    #if os(macOS)
    /// The page's own "choose a file". Without this a Mac web view opens nothing.
    @objc(webView:runOpenPanelWithParameters:initiatedByFrame:completionHandler:)
    public func webView(
        _ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters, initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping @MainActor @Sendable ([URL]?) -> Void
    ) {
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = parameters.allowsMultipleSelection
        panel.canChooseDirectories = false
        panel.canChooseFiles = true
        let done: (NSApplication.ModalResponse) -> Void = { response in
            completionHandler(response == .OK ? panel.urls : nil)
        }
        if let window = webView.window {
            panel.beginSheetModal(for: window, completionHandler: done)
        } else {
            panel.begin(completionHandler: done)
        }
    }
    #endif

    /// The microphone is for the app's own page, in its own frame. A camera, and any other page, is refused.
    @objc(webView:requestMediaCapturePermissionForOrigin:initiatedByFrame:type:decisionHandler:)
    public func webView(
        _ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin,
        initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType,
        decisionHandler: @escaping @MainActor @Sendable (WKPermissionDecision) -> Void
    ) {
        let own = frame.isMainFrame && origin.`protocol` == "file" && type == .microphone
        decisionHandler(own && microphoneState() != "unavailable" ? .grant : .deny)
    }
}

/// Hands a picture or file kept in the store back to the page, at `tkfile://f/<id>`. Nothing else is at that
/// address. A kept file is never run as a page: it comes back sandboxed, under its own kind or as plain bytes.
@MainActor
final class FileServer: NSObject, WKURLSchemeHandler {
    static let scheme = "tkfile"
    private let host: BridgeHost

    init(host: BridgeHost) { self.host = host }

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url, url.host == "f", let file = host.file(id: String(url.path.dropFirst())),
            let response = HTTPURLResponse(
                url: url, statusCode: 200, httpVersion: "HTTP/1.1",
                headerFields: [
                    "Content-Type": file.type, "Content-Length": String(file.data.count),
                    "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "sandbox; default-src 'none'",
                    // the page reads a kept document again to show it, from its own file address
                    "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store",
                ])
        else {
            task.didFailWithError(URLError(.fileDoesNotExist))
            return
        }
        task.didReceive(response)
        task.didReceive(file.data)
        task.didFinish()
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
}

extension StoreBridge: WKNavigationDelegate {
    /// The window shows the app's own page and nothing else. A link to the web opens in the person's browser.
    /// So no other page is ever in the frame the bridge answers.
    @objc(webView:decidePolicyForNavigationAction:decisionHandler:)
    public func webView(
        _ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
        decisionHandler: @escaping @MainActor @Sendable (WKNavigationActionPolicy) -> Void
    ) {
        guard let url = action.request.url else {
            decisionHandler(.cancel)
            return
        }
        if let frame = action.targetFrame, !frame.isMainFrame {
            // a frame inside the page shows an embed. It gets no bridge, and never a file of the device
            decisionHandler(url.isFileURL ? .cancel : .allow)
            return
        }
        if action.targetFrame != nil, url.isFileURL, let folder = pageFolder,
            url.standardizedFileURL.path.hasPrefix(folder.standardizedFileURL.path)
        {
            decisionHandler(.allow)
            return
        }
        if ["https", "http", "mailto"].contains(url.scheme?.lowercased() ?? "") {
            #if os(macOS)
            NSWorkspace.shared.open(url)
            #else
            UIApplication.shared.open(url)
            #endif
        }
        decisionHandler(.cancel)
    }
}
#endif
