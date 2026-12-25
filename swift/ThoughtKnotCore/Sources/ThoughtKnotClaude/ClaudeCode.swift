// Asks Claude through Claude Code, Anthropic's own program, on the person's own sign-in. The app never sees or keeps
// that sign-in. An iPhone cannot start another program, so there this file is empty.
#if os(macOS) || os(Linux)
    import Foundation
    import ThoughtKnotCore

    /// What happens while Claude works on a request.
    public enum ClaudeNews: Sendable {
        /// The whole answer so far.
        case text(String)
        /// Claude wants a function of the page. The closure takes what it gave.
        case run(ClaudeToolCall, @Sendable (Result<String, ClaudeRefusal>) -> Void)
    }

    public final class ClaudeCode: @unchecked Sendable {
        private let places: [String]
        private let home: String
        private let limit: TimeInterval
        /// Two at once. The rest wait their turn.
        private let queue = OperationQueue()
        /// Those that use tools of the page have a queue of their own: a tool may ask Claude too, and would wait for ever
        /// behind the request it works for.
        private let toolQueue = OperationQueue()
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
            queue.maxConcurrentOperationCount = 2
            toolQueue.maxConcurrentOperationCount = 2
            // a program that ends early must give an error here, and not end the app
            signal(SIGPIPE, SIG_IGN)
        }

        /// Asks Claude, and gives the news and then the answer from a thread of its own.
        public func ask(
            _ ask: ClaudeAsk, news: @escaping @Sendable (ClaudeNews) -> Void = { _ in },
            done: @escaping @Sendable (Result<ClaudeAnswer, ClaudeRefusal>) -> Void
        ) {
            (ask.tools.isEmpty ? queue : toolQueue).addOperation { done(self.answer(ask, news)) }
        }

        private func answer(_ ask: ClaudeAsk, _ news: @escaping @Sendable (ClaudeNews) -> Void) -> Result<
            ClaudeAnswer, ClaudeRefusal
        > {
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
                let talk = ClaudeTalk(ask)
                var told = Date.distantPast
                let time = ask.tools.isEmpty ? limit : limit * 2
                let ran = try run(
                    program, ask.arguments, try ask.input(), in: folder, limit: time, more: !ask.tools.isEmpty
                ) {
                    line, into in
                    for step in talk.read(line) {
                        switch step {
                        case .write(let data): into.write(data)
                        case .ended: into.close()
                        case .text(let text):
                            // a few times a second is enough to read by. The end of it comes with the answer
                            guard ask.live, Date().timeIntervalSince(told) > 0.1 else { continue }
                            told = Date()
                            news(.text(text))
                        case .call(let call): news(.run(call) { into.write(claudeToolResult(call, $0)) })
                        }
                    }
                }
                if ran.stopped {
                    throw ClaudeRefusal("upstream_error", "Claude took too long, so the request was stopped.")
                }
                let answer = talk.answer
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

        /// Runs the program to its end. With `each`, it is handed every line as it is printed. With `more`, it
        /// goes on writing, and closes the input itself.
        private func run(
            _ program: String, _ arguments: [String], _ input: Data, in folder: URL, limit: TimeInterval,
            more: Bool = false, each: ((Data, Input) -> Void)? = nil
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
            let words = Input(into.fileHandleForWriting)
            words.write(input)
            if !more { words.close() }
            var output = Data()
            if let each {
                readLines(of: out.fileHandleForReading) { each($0, words) }
            } else {
                output = try out.fileHandleForReading.readToEnd() ?? Data()
            }
            words.close()
            process.waitUntilExit()
            timer.cancel()
            return (output, clock.stopped)
        }
    }

    /// Hands over each line as it is printed, until the program closes its output.
    private func readLines(of file: FileHandle, _ take: (Data) -> Void) {
        var rest = Data()
        var bytes = [UInt8](repeating: 0, count: 65_536)
        while true {
            let n = read(file.fileDescriptor, &bytes, bytes.count)
            if n < 0 && errno == EINTR { continue }
            guard n > 0 else { break }
            rest.append(contentsOf: bytes[0..<n])
            var start = rest.startIndex
            while let end = rest[start...].firstIndex(of: UInt8(ascii: "\n")) {
                take(Data(rest[start..<end]))
                start = end + 1
            }
            rest = Data(rest[start...])
        }
        if !rest.isEmpty { take(rest) }
    }

    /// What the program reads. It is written from a thread of its own: a long request and a long answer must not wait for
    /// each other. A write after the end, as from a slow function of the page, is dropped.
    private final class Input: @unchecked Sendable {
        private let queue = DispatchQueue(label: "claude-input")
        private let file: FileHandle
        private var open = true

        init(_ file: FileHandle) { self.file = file }

        func write(_ data: Data) {
            queue.async { if self.open { try? self.file.write(contentsOf: data) } }
        }

        func close() {
            queue.async {
                if self.open { try? self.file.close() }
                self.open = false
            }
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
