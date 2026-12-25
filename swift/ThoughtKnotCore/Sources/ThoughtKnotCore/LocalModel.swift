// A model that runs on the person's own Mac, through Ollama. Nothing a request holds leaves the machine
// (packages/research/spec/64-native-apps.md, "A model on this Mac"). This file starts nothing and sends nothing: it says
// which models count, writes the request, and reads the answer.
import Foundation

public enum LocalModel {
    /// Where Ollama answers on this Mac. The address is a number, so no name has to be looked up anywhere.
    public static let address = URL(string: "http://127.0.0.1:11434")!
    /// The most a request may hold. A model at home reads far less at once than Claude does.
    public static let promptBytes = 84_000

    /// The models that run on this Mac, from Ollama's own list. Ollama can also pass a request on to a server of its
    /// company. Such a model is left out, by each of the signs Ollama gives, and so is one that only sorts text.
    public static func names(_ list: Data) -> [String] {
        guard case .array(let rows)? = (try? JSONDecoder().decode(Value.self, from: list))?.object?["models"]
        else { return [] }
        return rows.compactMap { row in
            guard let o = row.object, let name = o["name"]?.string, !name.isEmpty else { return nil }
            let away = ["remote_host", "remote_model"].contains { !(o[$0]?.string ?? "").isEmpty }
            let tag = name.lowercased()
            // a model that is here takes room on the disk
            guard !away, !tag.hasSuffix("cloud"), case .number(let size)? = o["size"], size > 10_000_000 else {
                return nil
            }
            let family = o["details"]?.object?["family"]?.string ?? ""
            return family.contains("bert") || tag.contains("embed") ? nil : name
        }
    }

    /// Why a request cannot go to a model on this Mac, or nil. It answers in words alone.
    static func refusal(_ ask: ClaudeAsk) -> ClaudeRefusal? {
        guard !ask.web, ask.images.isEmpty, ask.tools.isEmpty else {
            return ClaudeRefusal(
                "invalid_request", "A model on this Mac cannot search, see pictures or use tools here.")
        }
        guard ask.prompt.utf8.count <= promptBytes else {
            return ClaudeRefusal("prompt_too_large", "That is too much text for a model on this Mac. Ask about less.")
        }
        return nil
    }

    /// The request, as Ollama reads it. Ollama drops the start of a request that is longer than the room it is given,
    /// and says nothing. So the room is asked for by the length of this one, with some left for the answer.
    public static func body(_ ask: ClaudeAsk, model: String) throws -> Data {
        let tokens = ask.prompt.utf8.count / 3 + 4096
        let room = [8192, 16_384, 32_768].first { $0 >= tokens } ?? 32_768
        func turn(_ role: String, _ text: String) -> Value {
            .object(["role": .string(role), "content": .string(text)])
        }
        var o: Record = [
            "model": .string(model), "stream": .bool(false),
            "messages": .array([turn("system", claudeFrame), turn("user", ask.prompt)]),
            "options": .object(["num_ctx": .number(Double(room))]),
        ]
        if ask.json { o["format"] = .string("json") }
        return try JSONEncoder().encode(Value.object(o))
    }

    /// Reads Ollama's answer.
    public static func answer(_ status: Int, _ data: Data) -> Result<ClaudeAnswer, ClaudeRefusal> {
        let o = (try? JSONDecoder().decode(Value.self, from: data))?.object ?? [:]
        guard status == 200, o["error"] == nil, o["done"] == .bool(true) else {
            return .failure(ClaudeRefusal("upstream_error", "The model on this Mac could not answer. Try again."))
        }
        let text = o["message"]?.object?["content"]?.string ?? ""
        guard !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
            return .failure(ClaudeRefusal("empty_completion", "The model on this Mac gave an empty answer."))
        }
        return .success(ClaudeAnswer(text: text, truncated: o["done_reason"]?.string == "length"))
    }
}
