// A Mac window around the research app's page. Start it with two paths: the built page, and the bridge script.
//   swift run ThoughtKnotMac packages/research/app/index.html packages/research/native/store-bridge.js
// Then nothing is saved when the window closes. A third path names a store file, and the made-up data is kept there:
//   swift run ThoughtKnotMac <page> <bridge script> /tmp/thoughtknot-sample.sqlite
// Started with no paths, as the built app is (scripts/native-mac-app.mjs), it reads the page and the script packed
// inside the app. It then opens the person's own workspace when this Mac has one. Until then it keeps the made-up
// data in a store file of its own, under Application Support, and a backup file starts the workspace.
#if os(macOS) && canImport(SwiftUI)
import Foundation
import SwiftUI
import ThoughtKnotCore
import ThoughtKnotShell

#if canImport(Sparkle)
import Sparkle

/// The updater of a published app. A build to try out names no feed, and then there is no updater at all:
/// nothing looks for updates and the menu has no such item.
@MainActor
enum Updates {
    static let controller: SPUStandardUpdaterController? = {
        guard Bundle.main.object(forInfoDictionaryKey: "SUFeedURL") is String else { return nil }
        return SPUStandardUpdaterController(startingUpdater: true, updaterDelegate: nil, userDriverDelegate: nil)
    }()
}

/// "Check for Updates…" in the app's own menu. It is greyed while a check is already running.
private final class UpdateCheck: ObservableObject {
    @Published var canCheck = false

    init(updater: SPUUpdater) {
        updater.publisher(for: \.canCheckForUpdates).assign(to: &$canCheck)
    }
}

private struct CheckForUpdates: View {
    @ObservedObject private var check: UpdateCheck
    private let updater: SPUUpdater

    init(updater: SPUUpdater) {
        self.updater = updater
        check = UpdateCheck(updater: updater)
    }

    var body: some View {
        Button("Check for Updates…", action: updater.checkForUpdates).disabled(!check.canCheck)
    }
}
#endif

@main
struct ThoughtKnotMacApp: App {
    /// The store and whether it is the sample. With a store file named third on the command line it is that
    /// file, and with only two paths it is memory: both hold the sample. Started with no paths, as the built app
    /// is, it is the person's own workspace when this Mac has one, else the sample in the app's own folder.
    /// A store that cannot be opened is an error that is shown. The app never falls back to memory or to the
    /// sample, where the person's changes would be lost unseen.
    private static let opened: Result<OwnStore.Opened, Error> = Result(catching: { () throws -> OwnStore.Opened in
        let args = CommandLine.arguments
        if args.count < 3 { return try OwnStore.open() }
        let store: RecordStore
        if args.count >= 4 {
            store = try SQLiteStore.sample(path: args[3], personId: "n1")
        } else {
            store = MemoryStore.sample(personId: "n1")
        }
        return OwnStore.Opened(sample: BridgeHost(personId: "n1", personName: "Sample Person", store: store))
    })

    @MainActor private static func makeBridge() -> StoreBridge? { try? opened.get().bridge() }
    private static var title: String {
        (try? opened.get().sample) == false ? "ThoughtKnot" : "ThoughtKnot (sample data)"
    }

    private let bridge: StoreBridge?
    private let claude: ClaudeHelp?

    @MainActor private static let made: (bridge: StoreBridge, claude: ClaudeHelp)? = makeBridge().map {
        ($0, ClaudeHelp(bridge: $0))
    }

    @MainActor init() {
        bridge = Self.made?.bridge
        claude = Self.made?.claude
        #if canImport(Sparkle)
        // a published app starts looking for a newer build as it opens
        _ = Updates.controller
        #endif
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
        WindowGroup(Self.title) {
            if case .failure(let why) = Self.opened, let locked = why as? StoreLocked {
                // the app's own screen: the sample is never shown in place of a workspace that is locked
                UnlockView(why: locked)
            } else if case .failure(let why) = Self.opened {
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
                Button("Save a Backup File…") { bridge?.saveBackup() }.disabled(bridge == nil)
                Divider()
                Button("Encrypt My Data…") { bridge?.sealPressed() }.disabled(bridge == nil)
                Button("Workspace Keys…") { bridge?.keysPressed() }.disabled(bridge == nil)
                Button("Lock All Workspaces") { bridge?.lockAllPressed() }
                    .keyboardShortcut("l", modifiers: [.command, .shift])
                    .disabled(bridge == nil)
            }
            #if canImport(Sparkle)
            CommandGroup(after: .appInfo) {
                if let updater = Updates.controller?.updater { CheckForUpdates(updater: updater) }
            }
            #endif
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
