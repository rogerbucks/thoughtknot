// The app's own controls where there is no menu bar: the iPhone and the iPad. The Mac has the same five in its
// File menu. They are outside the web view, so the page can neither press them nor hide them.
#if canImport(WebKit) && canImport(SwiftUI)
import SwiftUI
import ThoughtKnotCore

/// The app's own menu: backups, encryption and the workspaces' keys.
public struct AppMenu: View {
    @ObservedObject private var bridge: StoreBridge

    public init(bridge: StoreBridge) { self.bridge = bridge }

    public var body: some View {
        Menu {
            Button("Restore from a Backup File…") { bridge.pickingBackup = true }
            Button("Save a Backup File…") { bridge.saveBackup() }
            Divider()
            Button("Encrypt My Data…") { bridge.sealPressed() }
            Button("Workspace Keys…") { bridge.keysPressed() }
            Button("Lock All Workspaces") { bridge.lockAllPressed() }
        } label: {
            // large enough for a finger, as every control of the page is
            Image(systemName: "ellipsis.circle").imageScale(.large).frame(minWidth: 44, minHeight: 44)
        }
        .accessibilityLabel("ThoughtKnot menu")
    }
}

/// A thin bar over the page with the app's name and its menu. It takes its own room, so it never covers the page.
struct AppBar: View {
    let bridge: StoreBridge
    let sample: Bool

    var body: some View {
        HStack {
            Text(sample ? "ThoughtKnot (sample data)" : "ThoughtKnot").font(.subheadline)
            Spacer()
            AppMenu(bridge: bridge)
        }
        .padding(.horizontal, 12)
        .background(.bar)
    }
}
#endif
