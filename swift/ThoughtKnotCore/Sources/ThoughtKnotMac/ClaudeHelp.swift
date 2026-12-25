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
        private let local = LocalModels()
        /// Requests that wait for the person's first yes or no.
        @Published private(set) var waiting: [ClaudeCall] = []
        /// The person's choice, kept on this Mac. Nil until they have made one.
        @Published private(set) var allowed: Bool?
        /// Set when an answer was paid for by usage credits, until the person has read it: when the plan's limit resets.
        @Published var pastPlanUntil: Date?

        init(bridge: StoreBridge) {
            self.bridge = bridge
            allowed = UserDefaults.standard.object(forKey: Self.key) as? Bool
            bridge.takeClaudeCalls { [weak self] call in self?.take(call) }
            bridge.takeModelCalls { [local] done in
                local.names { names in Task { @MainActor in done(names) } }
            }
        }

        private func take(_ call: ClaudeCall) {
            // a model on this Mac sends nothing away, so the question about Claude is not asked for it
            if call.ask.model != nil {
                let bridge = self.bridge
                local.ask(call.ask) { answer in Task { @MainActor in bridge.answer(call, answer) } }
                return
            }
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
            program.ask(call.ask) { news in
                // one after another, in the order they came
                DispatchQueue.main.async {
                    MainActor.assumeIsolated {
                        switch news {
                        case .text(let text): bridge.hear(call, text)
                        case .run(let tool, let done): bridge.run(call, tool, done: done)
                        }
                    }
                }
            } done: { [weak self] answer in
                Task { @MainActor in
                    bridge.answer(call, answer)
                    if case .success(let a) = answer, let until = a.pastPlanUntil { self?.pastPlanUntil = until }
                }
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
                        + "It uses your Claude plan and never a paid key.\n\n"
                        + "If usage credits are on in your Claude account, the app stops when your plan's limit is "
                        + "reached. A request that crosses the limit midway may still cost credits. To rule that out, "
                        + "turn usage credits off at claude.ai/settings/usage.\n\n"
                        + "You can turn this off in the ThoughtKnot menu.")
            }
            // a view of its own: one view shows one alert
            .background(
                Color.clear.alert(
                    "That answer went past your plan",
                    isPresented: Binding(
                        get: { help.pastPlanUntil != nil }, set: { if !$0 { help.pastPlanUntil = nil } }),
                    presenting: help.pastPlanUntil
                ) { _ in
                    Button("OK") { help.pastPlanUntil = nil }
                } message: { until in
                    Text(
                        "Usage credits are on in your Claude account, and that request may have cost some. ThoughtKnot "
                            + "asks nothing more until \(until.formatted(date: .abbreviated, time: .shortened)).")
                })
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
