// A Mac window around the research app's page, on made-up data kept in memory. It is for trying the page outside
// Claude before any real data moves. Start it with two paths: the built page, and the bridge script.
//   swift run ThoughtKnotMac packages/research/app/index.html packages/research/native/store-bridge.js
// Nothing is saved when the window closes.
#if os(macOS) && canImport(SwiftUI)
import Foundation
import SwiftUI
import ThoughtKnotCore
import ThoughtKnotShell

@main
struct ThoughtKnotMacApp: App {
    @State private var bridge = StoreBridge(
        host: BridgeHost(personId: "n1", personName: "Sample Person", store: MemoryStore.sample(personId: "n1")))

    /// The page and the bridge script named on the command line, when both can be read.
    private var files: (page: URL, script: String)? {
        let args = CommandLine.arguments
        guard args.count >= 3, let script = try? String(contentsOfFile: args[2], encoding: .utf8) else { return nil }
        let page = URL(fileURLWithPath: args[1])
        return FileManager.default.isReadableFile(atPath: page.path) ? (page, script) : nil
    }

    var body: some Scene {
        WindowGroup("ThoughtKnot (sample data)") {
            if let files {
                PageView(
                    page: files.page, readAccess: files.page.deletingLastPathComponent(), bridgeScript: files.script,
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
