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
/// It also holds the saves that wait for the person's Confirm, for the app's own sheet to show.
@MainActor
public final class StoreBridge: NSObject, ObservableObject, WKScriptMessageHandler {
    /// The name the bridge script posts to: window.webkit.messageHandlers.thoughtknot.
    public static let handlerName = "thoughtknot"

    let host: BridgeHost
    weak var webView: WKWebView?
    /// The folder of the app's own page. The window shows nothing from anywhere else.
    var pageFolder: URL?

    /// The saves waiting for the Confirm button, oldest first.
    @Published public private(set) var asks: [ConfirmAsk] = []

    /// True while the app's own file picker for a backup is open. An app's menu or button sets it.
    @Published public var pickingBackup = false
    /// The restore of a backup file that is on screen now, if any.
    @Published var restore: RestoreStage?
    /// A backup of the store that waits for the person to say where it is saved.
    @Published var backupMade: BackupExport?
    /// Where the person's own workspace would be made. It is set only while the app shows the sample and the
    /// device has no workspace. Then a backup file starts the workspace and is never restored over the sample.
    public var starts: URL?
    /// The person's name for a workspace that starts here.
    public var startName = ""
    /// The key of this device, when it holds one. Backups are then sealed, and a sealed backup opens.
    public var cipher: RecordCipher?
    /// A file of the page's that waits for the person to say where it is saved. The iPhone and iPad use this.
    @Published var fileToSave: FileSave?
    /// Encryption's own sheet, while it is on screen.
    @Published var sealing: SealStage?
    /// What listens for dictation, kept while the bridge lives. Nil where the device cannot listen.
    var listener: AnyObject?
    /// The sheet of the workspaces' own keys, while it is on screen.
    @Published var keys: KeysStage?
    /// Removes the copies of the store kept before a new version, and keeps a new one. Set for the person's own store.
    var renewCopies: (() throws -> Void)?

    public init(host: BridgeHost) {
        self.host = host
        super.init()
        // with this set, the core holds a save that would make something official, and waits for `press`
        host.onAsk = { _ in }
        takeFiles()
        takeDictation()
    }

    /// The person pressed Confirm or Cancel on the app's own sheet. Nothing in the page can call this.
    public func press(_ ask: ConfirmAsk, confirm: Bool) {
        for answer in host.press(json: ask.token, confirm: confirm) { send(answer) }
        asks = host.asks
    }

    /// Hands the page's requests to Claude to the app. Where an app does not call this, the page has no Claude.
    public func takeClaudeCalls(_ take: @escaping (ClaudeCall) -> Void) { host.claude.onAsk = take }

    /// Hands the page's question which models run on this Mac to the app. It answers with their names.
    public func takeModelCalls(_ take: @escaping (@escaping @MainActor ([String]) -> Void) -> Void) {
        host.claude.onModels = { [weak self] token in
            take { names in
                guard let self else { return }
                self.send(self.host.claude.models(token, names))
            }
        }
    }

    /// Brings Claude's answer to the page.
    public func answer(_ call: ClaudeCall, _ answer: Result<ClaudeAnswer, ClaudeRefusal>) {
        send(host.claude.answer(call.token, answer))
    }

    /// Shows the page the answer so far.
    public func hear(_ call: ClaudeCall, _ text: String) { send(host.claude.hear(call.token, text)) }

    /// Runs a function of the page that Claude asked for.
    public func run(_ call: ClaudeCall, _ tool: ClaudeToolCall, done: @escaping (Result<String, ClaudeRefusal>) -> Void) {
        send(host.claude.run(call.token, tool.name, tool.input, done: done))
    }

    func send(_ messages: [Value]) {
        for message in messages {
            guard let json = try? JSONEncoder().encode(message) else { continue }
            send(String(decoding: json, as: UTF8.self))
        }
    }

    public func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        // only the page's own frame may speak, and only in JSON text
        guard message.frameInfo.isMainFrame, let text = message.body as? String else { return }
        // and only the app's own page: the window shows no other, and one that got there is not answered
        if let shown = message.webView?.url, !shown.isFileURL { return }
        for answer in host.handle(json: text) { send(answer) }
        asks = host.asks
    }

    /// Hands one answer to the page. The JSON text is written as a string for the page's script, so nothing in a
    /// record can run as code.
    func send(_ json: String) {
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
        // pictures and files kept in the store come back to the page at tkfile://f/<id>
        configuration.setURLSchemeHandler(FileServer(host: bridge.host), forURLScheme: FileServer.scheme)
        let view = WKWebView(frame: .zero, configuration: configuration)
        bridge.webView = view
        // the app's own panels for the page's files, and its answer about the microphone
        view.uiDelegate = bridge
        bridge.pageFolder = readAccess
        view.navigationDelegate = bridge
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
/// The app's own Confirm sheet. It is outside the web view, so the page can neither draw it nor press it.
struct ConfirmSheet: View {
    let ask: ConfirmAsk
    let waiting: Int
    let press: (Bool) -> Void

    /// The facts a Confirm covers, as the save would leave them.
    private struct Fact: Identifiable {
        let id: String
        let text: String
    }

    private var facts: [Fact] {
        let shown = [
            ("Name", "name"), ("Text", "text"), ("Owner", "owner"), ("Version", "version"), ("As of", "asOf"),
            ("Link", "url"),
        ]
        return shown.compactMap { label, key in
            guard let text = ask.record[key]?.string, !text.isEmpty else { return nil }
            return Fact(id: label, text: text)
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Make this official?").font(.headline)
            ForEach(facts) { fact in
                VStack(alignment: .leading, spacing: 2) {
                    Text(fact.id).font(.caption).foregroundColor(.secondary)
                    Text(fact.text)
                }
            }
            if facts.isEmpty { Text("This record has no name to show.").foregroundColor(.secondary) }
            if waiting > 0 { Text("\(waiting) more waiting after this one.").font(.caption) }
            HStack {
                Button("Cancel", role: .cancel) { press(false) }
                Spacer()
                Button("Confirm") { press(true) }
            }
        }
        .padding(20)
        .frame(minWidth: 320)
        .interactiveDismissDisabled()
    }
}

/// The page, with the app's own Confirm sheet over it whenever a save waits for the person.
public struct ConfirmingPage: View {
    @ObservedObject private var bridge: StoreBridge
    private let page: PageView

    public init(page: PageView, bridge: StoreBridge) {
        self.page = page
        self.bridge = bridge
    }

    public var body: some View {
        page.sheet(isPresented: Binding(get: { !bridge.asks.isEmpty }, set: { _ in })) {
            if let ask = bridge.asks.first {
                ConfirmSheet(ask: ask, waiting: bridge.asks.count - 1) { bridge.press(ask, confirm: $0) }
            }
        }
        .restoresBackups(bridge)
        .sealsData(bridge)
        .keysWorkspaces(bridge)
        .savesFiles(bridge)
    }
}
/// What an app that packs the page inside itself needs to show it: the page, the bridge script and the store.
/// The store is a file of the app's own under Application Support, on made-up data.
@MainActor
public final class BundledApp: ObservableObject {
    public let bridge: StoreBridge?
    public let page: URL?
    public let script: String?
    /// Why the page cannot be shown, in words for the person. A store that cannot be opened is shown, never
    /// swapped for memory, where the person's changes would be lost unseen.
    public let failure: String?
    /// Set when the workspace is encrypted and this device cannot open it. The app then asks for the recovery key.
    public let locked: StoreLocked?
    /// True when the store holds the sample, not the person's own workspace.
    public let sample: Bool

    public init(bundle: Bundle = .main) {
        let page = bundle.url(forResource: "index", withExtension: "html", subdirectory: "web")
        let scriptFile = bundle.url(forResource: "store-bridge", withExtension: "js", subdirectory: "web")
        let script = scriptFile.flatMap { try? String(contentsOf: $0, encoding: .utf8) }
        var bridge: StoreBridge?
        var failure: String?
        var locked: StoreLocked?
        var sample = true
        if page == nil || script == nil {
            failure = "The page is not packed inside this app."
        } else {
            do {
                let opened = try OwnStore.open()
                bridge = opened.bridge()
                sample = opened.sample
            } catch let why as StoreLocked {
                locked = why
            } catch {
                failure = "The store file could not be opened. \(String(describing: error))"
            }
        }
        self.page = page
        self.script = script
        self.bridge = bridge
        self.failure = failure
        self.locked = locked
        self.sample = sample
    }
}

/// The store an app opens when it starts: the person's own workspace when the device has one, else the sample.
public enum OwnStore {
    /// The name a new workspace gives its person. The Mac knows the name of who is signed in.
    fileprivate static var deviceName: String {
        #if os(macOS)
        let name = NSFullUserName()
        return name.isEmpty ? "Me" : name
        #else
        return "Me"
        #endif
    }

    /// A store that was opened, before any screen is made for it.
    public struct Opened {
        public let host: BridgeHost
        /// True when the store holds the sample, not the person's own workspace.
        public let sample: Bool
        /// Where a workspace would be made, when the device has none.
        let starts: URL?
        var cipher: RecordCipher?
        var renewCopies: (() throws -> Void)?

        /// A store of the sample that starts no workspace: one named on the command line, or one in memory.
        public init(sample host: BridgeHost) {
            self.host = host
            self.sample = true
            self.starts = nil
        }

        init(host: BridgeHost, sample: Bool, starts: URL?) {
            self.host = host
            self.sample = sample
            self.starts = starts
        }

        /// The bridge a web view speaks to, for this store.
        @MainActor public func bridge() -> StoreBridge {
            let bridge = StoreBridge(host: host)
            bridge.starts = starts
            bridge.startName = OwnStore.deviceName
            bridge.cipher = cipher
            bridge.renewCopies = renewCopies
            return bridge
        }
    }

    /// Opens the store. A workspace that is there and cannot be opened is an error: the sample is never shown in
    /// its place, where the person would take their data for lost.
    public static func open() throws -> Opened {
        let support = try FileManager.default.url(
            for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
        let own = support.appendingPathComponent(Workspace.folderName, isDirectory: true)
        let cipher = try DeviceKey.cipher()
        if let open = try Workspace.open(inFolder: own, cipher: cipher, build: build) {
            let host = BridgeHost(personId: open.person.id, personName: open.person.name, store: open.store)
            var opened = Opened(host: host, sample: false, starts: nil)
            opened.cipher = cipher
            let store = open.store
            opened.renewCopies = { try Workspace.renewCopies(of: store, inFolder: own, build: build) }
            return opened
        }
        // the sample is made-up data and is kept as it is; a workspace started later is sealed from the start
        let folder = support.appendingPathComponent("ThoughtKnot Research (sample data)", isDirectory: true)
        let store = try SQLiteStore.sample(inFolder: folder, personId: "n1")
        let host = BridgeHost(personId: "n1", personName: "Sample Person", store: store)
        var opened = Opened(host: host, sample: true, starts: own)
        opened.cipher = cipher
        return opened
    }

    /// The store file of the person's own workspace, whether or not it is there.
    static func storeFile() throws -> URL {
        let support = try FileManager.default.url(
            for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
        return support.appendingPathComponent(Workspace.folderName, isDirectory: true)
            .appendingPathComponent("workspace.sqlite")
    }

    /// The number of this build, as a copy of the store is named after it. Nil when the app names none.
    private static var build: String? {
        let named = Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String ?? ""
        let safe = named.filter { $0.isLetter || $0.isNumber || $0 == "." || $0 == "-" }
        return safe.isEmpty ? nil : safe
    }
}

/// The page packed inside the app, with the app's own Confirm sheet. This is the whole screen of the iPhone and
/// iPad app.
public struct BundledPage: View {
    @StateObject private var app = BundledApp()

    public init() {}

    public var body: some View {
        if let locked = app.locked {
            // the sample is never shown in place of a workspace that is there and locked
            UnlockView(why: locked)
        } else if let failure = app.failure {
            Text(failure).padding()
        } else if let bridge = app.bridge, let page = app.page, let script = app.script {
            ConfirmingPage(
                page: PageView(
                    page: page, readAccess: page.deletingLastPathComponent(), bridgeScript: script, bridge: bridge),
                bridge: bridge
            )
            .safeAreaInset(edge: .top, spacing: 0) { AppBar(bridge: bridge, sample: app.sample) }
        }
    }
}
#endif
