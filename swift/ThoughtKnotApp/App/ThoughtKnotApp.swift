// The research app for iPhone and iPad, on made-up data. The page is packed inside the app as the folder `web`.
// `node scripts/native-app-web.mjs` makes that folder from the built page and the bridge script, before Xcode builds.
// Everything else is in the Swift package beside this project: the web view, the Confirm sheet and the store.
import SwiftUI
import ThoughtKnotShell

@main
struct ThoughtKnotResearchApp: App {
    var body: some Scene {
        WindowGroup {
            BundledPage()
        }
    }
}
