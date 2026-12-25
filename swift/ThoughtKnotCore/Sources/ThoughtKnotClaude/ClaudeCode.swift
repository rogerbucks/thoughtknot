// Asks Claude through Claude Code, Anthropic's own program, on the person's own sign-in. The app never sees or keeps
// that sign-in. An iPhone cannot start another program, so there this file is empty.
#if os(macOS) || os(Linux)
    import Foundation
    import ThoughtKnotCore

    public final class ClaudeCode: @unchecked Sendable {
        private let places: [String]
        private let home: String
        private let limit: TimeInterval
        /// Two at once. The rest wait their turn.
        private let queue: OperationQueue
        private let plan = PlanGuard()

        /// - Parameters:
        ///   - places: where the program may be. The first one found is used.
        ///   - limit: how many seconds one request may take before it is stopped.
        public init(home: String = NSHomeDirectory(), places: [String]? = nil, limit: TimeInterval = 300) {
            self.home = home
            self.places =
                places ?? [
                    home + "/.local/bin/claude", home + "/.claude/local/claude", "/opt/homebrew/bin/claude",
                    "/usr/local/bin/claude",
                ]
            self.limit = limit
            queue = OperationQueue()
            queue.maxConcurrentOperationCount = 2
            // a program that ends early must give an error here, and not end the app
            signal(SIGPIPE, SIG_IGN)
        }

        /// Asks Claude, and gives the answer from a thread of its own.
        public func ask(_ ask: ClaudeAsk, done: @escaping @Sendable (Result<ClaudeAnswer, ClaudeRefusal>) -> Void) {
            queue.addOperation { done(self.answer(ask)) }
        }

        private func answer(_ ask: ClaudeAsk) -> Result<ClaudeAnswer, ClaudeRefusal> {
            guard let program = places.first(where: { FileManager.default.isExecutableFile(atPath: $0) }) else {
                return .failure(
                    ClaudeRefusal(
                        "sampling_disabled",
                        "Claude Code is not on this Mac. Install it from claude.com/claude-code, then sign in."))
            }
            // an empty folder of its own, so the program finds no files and no project of the person's
            let folder = FileManager.default.temporaryDirectory.appendingPathComponent(
                "thoughtknot-\(UUID().uuidString)")
            defer { try? FileManager.default.removeItem(at: folder) }
            do {
                try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
                let status = try run(program, ["auth", "status"], Data(), in: folder, limit: min(limit, 30))
                if status.stopped { throw ClaudeRefusal("upstream_error", "Claude Code did not start. Try again.") }
                if let why = checkClaudeSignIn(status.output) { throw why }
                if plan.paused { throw claudePastPlanRefusal }
                let used = try run(program, claudeUsageArguments, claudeUsageInput, in: folder, limit: min(limit, 30))
                if let why = checkClaudeUsage(used.output, tier: ask.tier) { throw why }
                let ran = try run(program, ask.arguments, try ask.input(), in: folder, limit: limit)
                if ran.stopped {
                    throw ClaudeRefusal("upstream_error", "Claude took too long, so the request was stopped.")
                }
                let answer = readClaudeOutput(ran.output)
                if case .success(let a) = answer, let until = a.pastPlanUntil { plan.pause(until: until) }
                return answer
            } catch let why as ClaudeRefusal {
                return .failure(why)
            } catch {
                return .failure(ClaudeRefusal("upstream_error", "Claude Code could not be started on this Mac."))
            }
        }

        /// What the program is told of this computer: where home is, and nothing else the app was started with.
        /// So a key kept in the environment, which is paid for by use, never reaches it.
        private var environment: [String: String] {
            let mine = ProcessInfo.processInfo.environment
            var kept = mine.filter { ["USER", "LOGNAME", "LANG", "TMPDIR"].contains($0.key) }
            kept["HOME"] = home
            kept["PATH"] = "\(home)/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
            return kept
        }

        private func run(
            _ program: String, _ arguments: [String], _ input: Data, in folder: URL, limit: TimeInterval
        ) throws -> (output: Data, stopped: Bool) {
            let process = Process()
            process.executableURL = URL(fileURLWithPath: program)
            process.arguments = arguments
            process.environment = environment
            process.currentDirectoryURL = folder
            let into = Pipe()
            let out = Pipe()
            process.standardInput = into
            process.standardOutput = out
            process.standardError = FileHandle.nullDevice
            try process.run()
            // the program holds this end alone, so a write to one that has ended is an error and never a wait
            try? into.fileHandleForReading.close()
            let clock = Clock()
            let timer = DispatchWorkItem {
                clock.stop()
                // it keeps nothing, so nothing is lost. A gentler signal can be blocked, and then it would run on
                if process.isRunning { kill(process.processIdentifier, SIGKILL) }
            }
            DispatchQueue.global().asyncAfter(deadline: .now() + limit, execute: timer)
            // written from another thread: a long request and a long answer must not wait for each other
            DispatchQueue.global().async {
                try? into.fileHandleForWriting.write(contentsOf: input)
                try? into.fileHandleForWriting.close()
            }
            let output = try out.fileHandleForReading.readToEnd() ?? Data()
            process.waitUntilExit()
            timer.cancel()
            return (output, clock.stopped)
        }
    }

    /// Until when nothing is asked, because the last answer was paid for by credits.
    private final class PlanGuard: @unchecked Sendable {
        private let lock = NSLock()
        private var until = Date.distantPast

        func pause(until date: Date) { lock.withLock { until = max(until, date) } }
        var paused: Bool { lock.withLock { until > Date() } }
    }

    /// Whether the time ran out, set on one thread and read on another.
    private final class Clock: @unchecked Sendable {
        private let lock = NSLock()
        private var out = false

        func stop() { lock.withLock { out = true } }
        var stopped: Bool { lock.withLock { out } }
    }
#endif
