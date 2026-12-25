// Asks a model that runs on this Mac, through Ollama. It speaks to this machine alone.
#if os(macOS) || os(Linux)
    import Foundation
    #if canImport(FoundationNetworking)
        import FoundationNetworking
    #endif
    import ThoughtKnotCore

    public final class LocalModels: @unchecked Sendable {
        /// Sends one request, and gives the status and what came back. A test puts its own in the place of the network.
        public typealias Fetch = @Sendable (URLRequest, @escaping @Sendable ((Int, Data)?) -> Void) -> Void
        private let fetch: Fetch
        /// One at a time: a second model at once would need the memory twice.
        private let queue = OperationQueue()

        public init(fetch: Fetch? = nil) {
            self.fetch = fetch ?? Self.network()
            queue.maxConcurrentOperationCount = 1
        }

        /// The models that are here now, or none when Ollama does not run.
        public func names(_ done: @escaping @Sendable ([String]) -> Void) {
            var request = URLRequest(url: LocalModel.address.appendingPathComponent("api/tags"))
            request.timeoutInterval = 3
            fetch(request) { got in done(got.map { $0.0 == 200 ? LocalModel.names($0.1) : [] } ?? []) }
        }

        /// Asks the model the request names. The list is read again first: a name may since stand for a model elsewhere.
        public func ask(
            _ ask: ClaudeAsk, done: @escaping @Sendable (Result<ClaudeAnswer, ClaudeRefusal>) -> Void
        ) {
            queue.addOperation {
                let over = DispatchSemaphore(value: 0)
                self.names { names in
                    guard let model = ask.model, names.contains(model) else {
                        done(.failure(Self.gone(ask.model)))
                        over.signal()
                        return
                    }
                    var request = URLRequest(url: LocalModel.address.appendingPathComponent("api/chat"))
                    request.httpMethod = "POST"
                    request.timeoutInterval = 600
                    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
                    request.httpBody = try? LocalModel.body(ask, model: model)
                    self.fetch(request) { got in
                        done(got.map { LocalModel.answer($0.0, $0.1) } ?? .failure(Self.gone(model)))
                        over.signal()
                    }
                }
                over.wait()
            }
        }

        private static func gone(_ model: String?) -> ClaudeRefusal {
            ClaudeRefusal(
                "upstream_error",
                "\(model ?? "That model") does not answer on this Mac. Open Ollama, or choose another AI for this job.")
        }

        /// The network, held to this machine: no proxy, nothing kept, and no answer that points somewhere else.
        private static func network() -> Fetch {
            let settings = URLSessionConfiguration.ephemeral
            settings.connectionProxyDictionary = [:]
            settings.timeoutIntervalForResource = 600
            let session = URLSession(configuration: settings, delegate: StayHere(), delegateQueue: nil)
            return { request, done in
                session.dataTask(with: request) { data, response, _ in
                    guard let data, let status = (response as? HTTPURLResponse)?.statusCode else { return done(nil) }
                    done((status, data))
                }.resume()
            }
        }
    }

    private final class StayHere: NSObject, URLSessionTaskDelegate {
        func urlSession(
            _ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
            newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void
        ) { completionHandler(nil) }
    }
#endif
