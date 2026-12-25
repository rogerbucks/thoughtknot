// The workspaces' own keys: give a workspace a key, lock it, unlock it. These screens are outside the web view, so
// the page can neither open them nor read a key. The core seals and hides (ThoughtKnotCore, WorkspaceLocks.swift):
// this file keeps each key in the Keychain, asks the device who is there before it reads one, and shows the list.
#if canImport(WebKit) && canImport(SwiftUI)
import CryptoKit
import Foundation
import LocalAuthentication
import Security
import SwiftUI
import ThoughtKnotCore

/// The key of one workspace, in the Keychain under the workspace's id. It is never written to a file, a log or
/// the page.
enum WorkspaceKey {
    private static func query(_ workspace: String) -> [String: Any] {
        [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: "app.thoughtknot.workspace-key",
            kSecAttrAccount as String: workspace,
        ]
    }

    /// The key, or nil when this device holds none for the workspace. A Keychain that refuses is an error.
    static func read(_ workspace: String) throws -> Data? {
        var q = query(workspace)
        q[kSecReturnData as String] = true
        q[kSecMatchLimit as String] = kSecMatchLimitOne
        var found: CFTypeRef?
        let status = SecItemCopyMatching(q as CFDictionary, &found)
        if status == errSecItemNotFound { return nil }
        guard status == errSecSuccess, let key = found as? Data else {
            throw StoreFailure(what: "The Keychain did not give the workspace's key (\(status)).")
        }
        return key
    }

    /// Keeps `key` as the workspace's key, in place of any kept for it, and reads it back to be sure.
    static func keep(_ key: Data, for workspace: String) throws {
        _ = SecItemDelete(query(workspace) as CFDictionary)
        var q = query(workspace)
        q[kSecValueData as String] = key
        q[kSecAttrLabel as String] = "ThoughtKnot workspace key"
        #if !os(macOS)
        q[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        #endif
        let status = SecItemAdd(q as CFDictionary, nil)
        guard status == errSecSuccess else {
            throw StoreFailure(what: "The Keychain did not keep the key (\(status)).")
        }
        guard try read(workspace) == key else {
            throw StoreFailure(what: "The Keychain did not give the key back as kept.")
        }
    }

    static func forget(_ workspace: String) { _ = SecItemDelete(query(workspace) as CFDictionary) }
}

/// Where the sheet of workspace keys stands.
enum KeysStage {
    /// The workspaces, each with whether it has a key and is open. The text says what just happened, if anything.
    case list([WorkspaceKeyRow], said: String)
    /// A new key for a workspace, not kept anywhere yet, written out for the person to save.
    case offered(WorkspaceKeyRow, key: Data, text: String)
    /// This device holds no key for the workspace: the person types its recovery key.
    case asking(WorkspaceKeyRow, said: String)
    /// A workspace's recovery key, written out.
    case shown(WorkspaceKeyRow, text: String)
}

extension StoreBridge {
    private func list(_ said: String = "") {
        do { keys = .list(try host.workspaceKeys(), said: said) } catch { keys = .list([], said: String(describing: error)) }
    }

    /// What the page may read has changed: every listener is told again.
    private func retell() { send(host.retell()) }

    /// The person chose "Workspace Keys…".
    public func keysPressed() { list() }

    /// The person chose "Lock All Workspaces". Each key leaves memory, and the page loses what they sealed.
    public func lockAllPressed() {
        host.locks.lockAll()
        retell()
        if keys != nil { list() }
    }

    /// Whether any workspace is open with a key of its own, for the menu.
    public var hasOpenKeys: Bool { (try? host.workspaceKeys().contains { $0.state == .open }) ?? false }

    func addKeyPressed(_ row: WorkspaceKeyRow) {
        let key = AESCipher.newKey()
        keys = .offered(row, key: key, text: RecoveryKey.text(for: key))
    }

    /// The person says the recovery key is saved. The key is kept in the Keychain first, then the workspace's
    /// records are sealed with it, all of them or none.
    func keepKeyPressed(_ row: WorkspaceKeyRow, key: Data) {
        do {
            try WorkspaceKey.keep(key, for: row.id)
            do {
                let sealed = try host.locks.add(key: try AESCipher(key: key), to: row.id)
                // a copy kept before a new version holds these records without the workspace's key
                var copies = ""
                do { try renewCopies?() } catch {
                    copies = " The older copies of your data could not be removed: \(error)"
                }
                retell()
                list("\(row.name) has its own key now. \(sealed) of its records were encrypted with it.\(copies)")
            } catch {
                WorkspaceKey.forget(row.id)
                list("Nothing was changed. \(error)")
            }
        } catch {
            list("Nothing was changed. \(error)")
        }
    }

    func lockPressed(_ row: WorkspaceKeyRow) {
        host.locks.lock(row.id)
        retell()
        list()
    }

    /// Unlocks with the key this device keeps, after the device has checked who is there. With no key here, the
    /// person is asked for the workspace's recovery key.
    func unlockPressed(_ row: WorkspaceKeyRow) {
        Task { @MainActor [weak self] in
            guard let self else { return }
            do {
                guard let key = try WorkspaceKey.read(row.id) else {
                    self.keys = .asking(row, said: "")
                    return
                }
                guard await personIsThere(reason: "unlock the workspace \(row.name)") else {
                    self.list("\(row.name) stays locked.")
                    return
                }
                try self.host.locks.unlock(row.id, with: try AESCipher(key: key))
                self.retell()
                self.list()
            } catch is StoreLocked {
                // the key kept here is not this workspace's key: the recovery key decides
                self.keys = .asking(row, said: "The key this device keeps does not open this workspace.")
            } catch {
                self.list(String(describing: error))
            }
        }
    }

    /// The person typed a recovery key for a locked workspace. A key that opens it is kept on this device.
    func recoveryTyped(_ row: WorkspaceKeyRow, _ typed: String) {
        guard let key = RecoveryKey.key(from: typed) else {
            keys = .asking(row, said: "That is not a recovery key, or it was mistyped. Nothing was changed.")
            return
        }
        do {
            try host.locks.unlock(row.id, with: try AESCipher(key: key))
            try WorkspaceKey.keep(key, for: row.id)
            retell()
            list()
        } catch is StoreLocked {
            keys = .asking(row, said: "That recovery key belongs to another workspace. Nothing was changed.")
        } catch {
            list(String(describing: error))
        }
    }

    /// Shows an open workspace's recovery key again, after the device has checked who is there.
    func showKeyPressed(_ row: WorkspaceKeyRow) {
        Task { @MainActor [weak self] in
            guard let self else { return }
            do {
                guard let key = try WorkspaceKey.read(row.id) else {
                    self.list("This device does not keep that workspace's key.")
                    return
                }
                guard await personIsThere(reason: "show the recovery key of \(row.name)") else { return }
                self.keys = .shown(row, text: RecoveryKey.text(for: key))
            } catch {
                self.list(String(describing: error))
            }
        }
    }
}

/// Asks the device to check who is there: Touch ID, Face ID or the device's password. False when they are not.
private func personIsThere(reason: String) async -> Bool {
    await withCheckedContinuation { answer in
        let context = LAContext()
        var error: NSError?
        // a device with no password set cannot check anybody, and so opens nothing
        guard context.canEvaluatePolicy(.deviceOwnerAuthentication, error: &error) else {
            answer.resume(returning: false)
            return
        }
        context.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: reason) { ok, _ in
            answer.resume(returning: ok)
        }
    }
}

private struct KeysSheet: View {
    @ObservedObject var bridge: StoreBridge
    let stage: KeysStage
    @State private var typed = ""

    private func lastGroup(of text: String) -> String { String(text.split(separator: "-").last ?? "") }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            switch stage {
            case .list(let rows, let said):
                Text("Workspace keys").font(.headline)
                Text(
                    "A workspace can have a key of its own. While it is locked, this app shows its name and "
                        + "nothing else of it.")
                if rows.isEmpty { Text("There is no workspace yet.") }
                ForEach(rows) { row in
                    HStack {
                        Text(row.name.isEmpty ? "Workspace with no name" : row.name)
                        Spacer()
                        switch row.state {
                        case .noKey:
                            Button("Add a Key…") { bridge.addKeyPressed(row) }
                        case .open:
                            Text("Open")
                            Button("Recovery Key…") { bridge.showKeyPressed(row) }
                            Button("Lock") { bridge.lockPressed(row) }
                        case .locked:
                            Text("Locked")
                            Button("Unlock…") { bridge.unlockPressed(row) }
                        }
                    }
                }
                if !said.isEmpty { Text(said) }
                HStack {
                    Spacer()
                    Button("Close") { bridge.keys = nil }
                }
            case .offered(let row, let key, let text):
                Text("Give \(row.name) its own key?").font(.headline)
                Text(
                    "Its notes, pages and history are encrypted with this key. Its name stays readable. "
                        + "Pictures and files kept on the device are not covered yet.")
                Text(
                    "This is its recovery key. Save it in your password manager now. "
                        + "Without it, and without this device, nobody can open this workspace.")
                Text(text).font(.system(.body, design: .monospaced)).textSelection(.enabled)
                    .fixedSize(horizontal: false, vertical: true)
                Text("Type its last five characters to show you have saved it.")
                TextField("Last five characters", text: $typed).frame(maxWidth: 200)
                HStack {
                    Button("Cancel", role: .cancel) { bridge.keysPressed() }
                    Spacer()
                    Button("Add the Key") { bridge.keepKeyPressed(row, key: key) }
                        .disabled(typed.uppercased().filter { !$0.isWhitespace } != lastGroup(of: text))
                }
            case .asking(let row, let said):
                Text("Unlock \(row.name)").font(.headline)
                Text("This device does not keep its key. Enter the workspace's recovery key. It starts with TK1.")
                TextField("Recovery key", text: $typed).font(.system(.body, design: .monospaced))
                if !said.isEmpty { Text(said) }
                HStack {
                    Button("Cancel", role: .cancel) { bridge.keysPressed() }
                    Spacer()
                    Button("Unlock") { bridge.recoveryTyped(row, typed) }.disabled(typed.isEmpty)
                }
            case .shown(let row, let text):
                Text("Recovery key of \(row.name)").font(.headline)
                Text("Whoever holds it can open this workspace, so keep it only in your password manager.")
                Text(text).font(.system(.body, design: .monospaced)).textSelection(.enabled)
                    .fixedSize(horizontal: false, vertical: true)
                HStack {
                    Spacer()
                    Button("Back") { bridge.keysPressed() }
                }
            }
        }
        .padding(20)
        .frame(minWidth: 420, maxWidth: 520)
        .interactiveDismissDisabled()
    }
}

private struct KeysWorkspaces: ViewModifier {
    @ObservedObject var bridge: StoreBridge

    func body(content: Content) -> some View {
        // the sheet sits on a view of its own, so it never takes the place of another of the app's sheets
        content.background(
            Color.clear.sheet(isPresented: Binding(get: { bridge.keys != nil }, set: { _ in })) {
                if let stage = bridge.keys { KeysSheet(bridge: bridge, stage: stage) }
            })
    }
}

extension View {
    func keysWorkspaces(_ bridge: StoreBridge) -> some View { modifier(KeysWorkspaces(bridge: bridge)) }
}
#endif
