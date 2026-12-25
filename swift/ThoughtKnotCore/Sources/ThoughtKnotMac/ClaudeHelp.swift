// Claude's help in the Mac app: the question before the first request, the switch in the menu, and the answer's way
// back to the page. Claude is asked on the person's own Claude plan, through Claude Code (ThoughtKnotClaude).
#if os(macOS) && canImport(SwiftUI)
    import Foundation
    import SwiftUI
    import ThoughtKnotClaude
    import ThoughtKnotCore
    import ThoughtKnotShell

    @MainActor
    final class ClaudeHelp: ObservableObject {
        private static let key = "askClaude"
        private let bridge: StoreBridge
        private let program = ClaudeCode()
        /// Requests that wait for the person's first yes or no.
        @Published private(set) var waiting: [ClaudeCall] = []
        /// The person's choice, kept on this Mac. Nil until they have made one.
        @Published private(set) var allowed: Bool?

        init(bridge: StoreBridge) {
            self.bridge = bridge
            allowed = UserDefaults.standard.object(forKey: Self.key) as? Bool
            bridge.takeClaudeCalls { [weak self] call in self?.take(call) }
        }

        private func take(_ call: ClaudeCall) {
            switch allowed {
            case true?: send(call)
            case false?: refuse(call)
            case nil: waiting.append(call)
            }
        }

        /// The person answered the question, or used the switch in the menu.
        func choose(_ yes: Bool) {
            allowed = yes
            UserDefaults.standard.set(yes, forKey: Self.key)
            let calls = waiting
            waiting = []
            for call in calls { yes ? send(call) : refuse(call) }
        }

        private func refuse(_ call: ClaudeCall) {
            let why = ClaudeRefusal("sampling_disabled", "Asking Claude is off. Turn it on in the ThoughtKnot menu.")
            bridge.answer(call, .failure(why))
        }

        private func send(_ call: ClaudeCall) {
            let bridge = self.bridge
            program.ask(call.ask) { answer in
                Task { @MainActor in bridge.answer(call, answer) }
            }
        }
    }

    /// The question before the first request. It is outside the web view, so the page can neither draw it nor press it.
    struct AsksBeforeClaude: ViewModifier {
        @ObservedObject var help: ClaudeHelp

        func body(content: Content) -> some View {
            content.alert(
                "Let ThoughtKnot ask Claude?",
                isPresented: Binding(get: { !help.waiting.isEmpty }, set: { _ in })
            ) {
                Button("Allow") { help.choose(true) }
                Button("Don't Allow", role: .cancel) { help.choose(false) }
            } message: {
                Text(
                    "What you ask, and the notes that go with it, are sent to Claude through Claude Code on this Mac. "
                        + "It uses your Claude plan and never a paid key. You can turn this off in the ThoughtKnot menu."
                )
            }
        }
    }

    /// The switch in the app's menu.
    struct ClaudeSwitch: View {
        @ObservedObject var help: ClaudeHelp

        var body: some View {
            Toggle("Ask Claude with My Plan", isOn: Binding(get: { help.allowed == true }, set: { help.choose($0) }))
        }
    }
#endif
