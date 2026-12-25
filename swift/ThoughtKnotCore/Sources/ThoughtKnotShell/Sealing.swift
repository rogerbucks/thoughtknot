// Encryption's own screens: turn it on, see the recovery key, and unlock with it. They are outside the web view,
// so the page can neither open them nor read a key. The core seals and opens (ThoughtKnotCore, Sealing.swift):
// this file keeps the key in the Keychain and shows what the core says.
#if canImport(WebKit) && canImport(SwiftUI)
import CryptoKit
import Foundation
import Security
import SwiftUI
import ThoughtKnotCore

/// The key of this device, in the Keychain. It is never written to a file, a log or the page.
public enum DeviceKey {
    private static var query: [String: Any] {
        [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: "app.thoughtknot.data-key",
            kSecAttrAccount as String: "workspace",
        ]
    }

    /// The key, or nil when this device holds none. A Keychain that refuses is an error, never "no key".
    public static func read() throws -> Data? {
        var q = query
        q[kSecReturnData as String] = true
        q[kSecMatchLimit as String] = kSecMatchLimitOne
        var found: CFTypeRef?
        let status = SecItemCopyMatching(q as CFDictionary, &found)
        if status == errSecItemNotFound { return nil }
        guard status == errSecSuccess, let key = found as? Data else {
            throw StoreFailure(what: "The Keychain did not give this device's key (\(status)).")
        }
        return key
    }

    /// The cipher of this device's key, or nil when it holds none.
    public static func cipher() throws -> RecordCipher? {
        guard let key = try read() else { return nil }
        return try AESCipher(key: key)
    }

    /// Keeps `key` as this device's key, in place of any it held, and reads it back to be sure.
    public static func keep(_ key: Data) throws {
        _ = SecItemDelete(query as CFDictionary)
        var q = query
        q[kSecValueData as String] = key
        q[kSecAttrLabel as String] = "ThoughtKnot data key"
        #if !os(macOS)
        // the key stays on this device: it is in no backup of the phone and is not sent to another device
        q[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        #endif
        let status = SecItemAdd(q as CFDictionary, nil)
        guard status == errSecSuccess else {
            throw StoreFailure(what: "The Keychain did not keep the key (\(status)).")
        }
        guard try read() == key else { throw StoreFailure(what: "The Keychain did not give the key back as kept.") }
    }
}

/// Where encryption's sheet stands.
enum SealStage {
    /// A new key, not kept anywhere yet, written out for the person to save.
    case offered(key: Data, text: String)
    /// The key is kept. The text says what happens next.
    case kept(String)
    /// The device already holds a key: its recovery key, written out.
    case shown(String)
    /// Nothing changed. The text says why.
    case failed(String)
}

extension StoreBridge {
    /// The person chose "Encrypt My Data…". With no key yet, a new one is offered. With one, it is shown.
    public func sealPressed() {
        do {
            if let key = try DeviceKey.read() {
                sealing = .shown(RecoveryKey.text(for: key))
            } else {
                let key = AESCipher.newKey()
                sealing = .offered(key: key, text: RecoveryKey.text(for: key))
            }
        } catch {
            sealing = .failed(String(describing: error))
        }
    }

    /// The person says the recovery key is saved, and typed its last group to show it. The key is then kept.
    /// The store is sealed the next time the app opens, whole or not at all.
    func keepPressed(key: Data) {
        do {
            try DeviceKey.keep(key)
            sealing = .kept(
                "Quit the app and open it again. Your data is encrypted as it opens, and nothing in it changes.")
        } catch {
            sealing = .failed(String(describing: error))
        }
    }
}

/// The last group of a recovery key, which the person types to show they have it.
private func lastGroup(of text: String) -> String { String(text.split(separator: "-").last ?? "") }

private func same(_ typed: String, _ group: String) -> Bool {
    typed.uppercased().filter { !$0.isWhitespace } == group
}

/// A recovery key on screen: it can be selected and copied, and is nowhere else.
private struct KeyText: View {
    let text: String
    var body: some View {
        Text(text).font(.system(.body, design: .monospaced)).textSelection(.enabled)
            .fixedSize(horizontal: false, vertical: true)
    }
}

struct SealSheet: View {
    let stage: SealStage
    let keep: (Data) -> Void
    let close: () -> Void
    @State private var typed = ""

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            switch stage {
            case .offered(let key, let text):
                Text("Encrypt your data on this device?").font(.headline)
                Text(
                    "Your workspace and each backup you save are encrypted with a key kept in this device's Keychain.")
                Text(
                    "This is your recovery key. Save it in your password manager now. "
                        + "Without it, and without this device, nobody can open your data.")
                KeyText(text: text)
                Text("Type its last five characters to show you have saved it.")
                TextField("Last five characters", text: $typed).frame(maxWidth: 200)
                HStack {
                    Button("Cancel", role: .cancel, action: close)
                    Spacer()
                    Button("Encrypt") { keep(key) }.disabled(!same(typed, lastGroup(of: text)))
                }
            case .kept(let text):
                Text("Your key is kept").font(.headline)
                Text(text)
                HStack {
                    Spacer()
                    Button("Close", action: close)
                }
            case .shown(let text):
                Text("Your data is encrypted").font(.headline)
                Text(
                    "This is your recovery key. Whoever holds it can open your data, "
                        + "so keep it only in your password manager.")
                KeyText(text: text)
                HStack {
                    Spacer()
                    Button("Close", action: close)
                }
            case .failed(let text):
                Text("Nothing was changed").font(.headline)
                Text(text)
                HStack {
                    Spacer()
                    Button("Close", action: close)
                }
            }
        }
        .padding(20)
        .frame(minWidth: 380, maxWidth: 460)
        .interactiveDismissDisabled()
    }
}

private struct SealsData: ViewModifier {
    @ObservedObject var bridge: StoreBridge

    func body(content: Content) -> some View {
        // the sheet sits on a view of its own, so it never takes the place of the restore sheet
        content.background(
            Color.clear.sheet(isPresented: Binding(get: { bridge.sealing != nil }, set: { _ in })) {
                if let stage = bridge.sealing {
                    SealSheet(stage: stage, keep: { bridge.keepPressed(key: $0) }, close: { bridge.sealing = nil })
                }
            })
    }
}

extension View {
    func sealsData(_ bridge: StoreBridge) -> some View { modifier(SealsData(bridge: bridge)) }
}

/// What the app shows in place of the page when the workspace is encrypted and this device cannot open it.
/// The person types the recovery key. A key that fits is kept, and the workspace opens the next time.
public struct UnlockView: View {
    let why: StoreLocked
    @State private var typed = ""
    @State private var said = ""
    @State private var done = false

    public init(why: StoreLocked) { self.why = why }

    public var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Your workspace is encrypted").font(.headline)
            Text(why.description)
            Text("Enter your recovery key. It starts with TK1.")
            TextField("Recovery key", text: $typed).font(.system(.body, design: .monospaced)).disabled(done)
            if !said.isEmpty { Text(said) }
            Button("Unlock", action: unlock).disabled(done || typed.isEmpty)
        }
        .padding(24)
        .frame(maxWidth: 520)
    }

    private func unlock() {
        guard let key = RecoveryKey.key(from: typed) else {
            said = "That is not a recovery key, or it was mistyped. Nothing was changed."
            return
        }
        do {
            // the key is kept only when it is the one the workspace is sealed with
            let sealedBy = try SQLiteStore.sealedBy(path: try OwnStore.storeFile().path)
            guard try AESCipher(key: key).keyId == sealedBy else {
                said = "That recovery key belongs to other data than this workspace. Nothing was changed."
                return
            }
            try DeviceKey.keep(key)
            typed = ""
            done = true
            said = "That is the key. Quit the app and open it again."
        } catch {
            said = String(describing: error)
        }
    }
}
#endif
