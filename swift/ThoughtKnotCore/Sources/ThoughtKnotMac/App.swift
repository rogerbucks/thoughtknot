// A Mac window around the research app's page, on made-up data. It is for trying the page outside Claude before any
// real data moves. Start it with two paths: the built page, and the bridge script.
//   swift run ThoughtKnotMac packages/research/app/index.html packages/research/native/store-bridge.js
// Then nothing is saved when the window closes. A third path names a store file, and the made-up data is kept there:
//   swift run ThoughtKnotMac <page> <bridge script> /tmp/thoughtknot-sample.sqlite
// Started with no paths, as the built app is (scripts/native-mac-app.mjs), it reads the page and the script packed
// inside the app. It then keeps the made-up data in a store file of its own, under Application Support.
#if os(macOS) && canImport(SwiftUI)
import Foundation
import SwiftUI
import ThoughtKnotCore
import ThoughtKnotShell

@main
struct ThoughtKnotMacApp: App {
    /// The store file of the built app: its own folder under Application Support, made when it is not there.
    private static func ownStoreFile() throws -> String {
        let support = try FileManager.default.url(
            for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
        let folder = support.appendingPathComponent("ThoughtKnot Research (sample data)", isDirectory: true)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        return folder.appendingPathComponent("sample.sqlite").path
    }

    /// The store: the file named third on the command line, memory when only two paths are given, and the app's own
    /// store file when it is started with none. A file that cannot be opened is an error that is shown. The app
    /// never falls back to memory, where the person's changes would be lost unseen.
    private static let opened: Result<RecordStore, Error> = Result(catching: { () throws -> RecordStore in
        let args = CommandLine.arguments
        if args.count >= 4 { return try SQLiteStore.sample(path: args[3], personId: "n1") }
        if args.count == 3 { return MemoryStore.sample(personId: "n1") }
        return try SQLiteStore.sample(path: try ownStoreFile(), personId: "n1")
    })

    @MainActor private static func makeBridge() -> StoreBridge? {
        guard case .success(let store) = opened else { return nil }
        return StoreBridge(host: BridgeHost(personId: "n1", personName: "Sample Person", store: store))
    }

    private let bridge: StoreBridge?
    private let claude: ClaudeHelp?

    @MainActor private static let made: (bridge: StoreBridge, claude: ClaudeHelp)? = makeBridge().map {
        ($0, ClaudeHelp(bridge: $0))
    }

    @MainActor init() {
        bridge = Self.made?.bridge
        claude = Self.made?.claude
    }

    /// The page and the bridge script: the two named on the command line, or else the two packed inside the app.
    private var files: (page: URL, script: String)? {
        let args = CommandLine.arguments
        let page: URL?
        let scriptFile: URL?
        if args.count >= 3 {
            page = URL(fileURLWithPath: args[1])
            scriptFile = URL(fileURLWithPath: args[2])
        } else {
            page = Bundle.main.url(forResource: "index", withExtension: "html", subdirectory: "web")
            scriptFile = Bundle.main.url(forResource: "store-bridge", withExtension: "js", subdirectory: "web")
        }
        guard let page, let scriptFile, let script = try? String(contentsOf: scriptFile, encoding: .utf8) else {
            return nil
        }
        return FileManager.default.isReadableFile(atPath: page.path) ? (page, script) : nil
    }

    var body: some Scene {
        WindowGroup("ThoughtKnot (sample data)") {
            if case .failure(let why) = Self.opened {
                Text("The store file could not be opened. \(String(describing: why))").padding()
            } else if let files, let bridge, let claude {
                ConfirmingPage(
                    page: PageView(
                        page: files.page, readAccess: files.page.deletingLastPathComponent(),
                        bridgeScript: files.script, bridge: bridge),
                    bridge: bridge
                )
                .modifier(AsksBeforeClaude(help: claude))
            } else {
                Text("The page was not found. Start with two paths: the built page, then store-bridge.js.").padding()
            }
        }
        .commands {
            // the app's own control: the page cannot reach a menu
            CommandGroup(after: .importExport) {
                Button("Restore from a Backup File…") { bridge?.pickingBackup = true }.disabled(bridge == nil)
            }
            CommandGroup(after: .appSettings) {
                if let claude { ClaudeSwitch(help: claude) }
            }
        }
    }
}
#else
@main
struct ThoughtKnotMacApp {
    static func main() {
        print("The Mac shell builds on macOS only.")
    }
}
#endif
