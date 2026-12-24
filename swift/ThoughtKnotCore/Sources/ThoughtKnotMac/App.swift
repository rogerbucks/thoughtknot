// A Mac window around the research app's page, on made-up data. It is for trying the page outside Claude before any
// real data moves. Start it with two paths: the built page, and the bridge script.
//   swift run ThoughtKnotMac packages/research/app/index.html packages/research/native/store-bridge.js
// Then nothing is saved when the window closes. A third path names a store file, and the made-up data is kept there:
//   swift run ThoughtKnotMac <page> <bridge script> /tmp/thoughtknot-sample.sqlite
#if os(macOS) && canImport(SwiftUI)
import Foundation
import SwiftUI
import ThoughtKnotCore
import ThoughtKnotShell

@main
struct ThoughtKnotMacApp: App {
    /// The store: the file named third on the command line, or memory. A file that cannot be opened is an error
    /// that is shown. The app never falls back to memory, where the person's changes would be lost unseen.
    private static let opened: Result<RecordStore, Error> = Result(catching: { () throws -> RecordStore in
        let args = CommandLine.arguments
        if args.count >= 4 { return try SQLiteStore.sample(path: args[3], personId: "n1") }
        return MemoryStore.sample(personId: "n1")
    })

    @MainActor private static func makeBridge() -> StoreBridge? {
        guard case .success(let store) = opened else { return nil }
        return StoreBridge(host: BridgeHost(personId: "n1", personName: "Sample Person", store: store))
    }

    @State private var bridge: StoreBridge? = makeBridge()

    /// The page and the bridge script named on the command line, when both can be read.
    private var files: (page: URL, script: String)? {
        let args = CommandLine.arguments
        guard args.count >= 3, let script = try? String(contentsOfFile: args[2], encoding: .utf8) else { return nil }
        let page = URL(fileURLWithPath: args[1])
        return FileManager.default.isReadableFile(atPath: page.path) ? (page, script) : nil
    }

    var body: some Scene {
        WindowGroup("ThoughtKnot (sample data)") {
            if case .failure(let why) = Self.opened {
                Text("The store file could not be opened. \(String(describing: why))").padding()
            } else if let files, let bridge {
                ConfirmingPage(
                    page: PageView(
                        page: files.page, readAccess: files.page.deletingLastPathComponent(),
                        bridgeScript: files.script, bridge: bridge),
                    bridge: bridge)
            } else {
                Text("Start with two paths: the built page, then store-bridge.js.").padding()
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
