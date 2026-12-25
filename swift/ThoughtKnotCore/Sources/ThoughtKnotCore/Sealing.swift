// Sealing: what is kept on the device, and what leaves it in a backup, is encrypted with a key only the person's
// devices hold (packages/research/spec/64-native-apps.md, "Encryption"). The ciphers are Apple's own, from CryptoKit.
// Nothing here is a cipher of our own making: this file only says what is sealed, and under which name.
import Foundation

#if canImport(CryptoKit)
import CryptoKit
#endif

/// Seals and opens bytes with one key. `place` is where the bytes belong. It is bound into the seal, so a sealed
/// record moved to another place does not open there.
public protocol RecordCipher: Sendable {
    /// A short name of the key. It is safe to keep beside sealed data, and tells a wrong key from damage.
    var keyId: String { get }
    func seal(_ plain: Data, for place: String) throws -> Data
    func open(_ sealed: Data, for place: String) throws -> Data
}

/// Why sealed data could not be opened.
public struct StoreLocked: Error, Equatable, CustomStringConvertible {
    public enum Why: Equatable, Sendable {
        /// The data is sealed and no key was given.
        case noKey
        /// The data is sealed with another key than the one given.
        case otherKey
    }
    public let why: Why
    public init(_ why: Why) { self.why = why }
    public var description: String {
        switch why {
        case .noKey: return "Your data is sealed, and this device does not hold its key."
        case .otherKey: return "Your data is sealed with another key than the one this device holds."
        }
    }
}

#if canImport(CryptoKit)
/// AES-256 in GCM mode, from CryptoKit. Each seal has a nonce of its own, made by CryptoKit.
public struct AESCipher: RecordCipher {
    private let key: SymmetricKey
    public let keyId: String

    /// - Parameter key: 32 bytes, made by `newKey()` or read back from a recovery key.
    public init(key bytes: Data) throws {
        guard bytes.count == 32 else { throw StoreFailure(what: "A key must be 32 bytes.") }
        key = SymmetricKey(data: bytes)
        // a name for the key that gives nothing of the key away: the start of a hash of it, with a fixed word
        let digest = SHA256.hash(data: Data("thoughtknot key name".utf8) + bytes)
        keyId = digest.prefix(8).map { String(format: "%02x", $0) }.joined()
    }

    /// A new key: 32 random bytes from the system.
    public static func newKey() -> Data {
        SymmetricKey(size: .bits256).withUnsafeBytes { Data($0) }
    }

    public func seal(_ plain: Data, for place: String) throws -> Data {
        guard let sealed = try AES.GCM.seal(plain, using: key, authenticating: Data(place.utf8)).combined else {
            throw StoreFailure(what: "The data could not be sealed.")
        }
        return sealed
    }

    public func open(_ sealed: Data, for place: String) throws -> Data {
        try AES.GCM.open(try AES.GCM.SealedBox(combined: sealed), using: key, authenticating: Data(place.utf8))
    }
}
#endif

/// A key written out for the person to keep: `TK1-` and groups of five letters and digits.
///
/// It is the key itself, with a check at its end, so a mistyped one is told from a wrong one. The letters I, L, O
/// and U are not used. Whoever holds it can open the data, so the app shows it only when asked.
public enum RecoveryKey {
    private static let letters = Array("0123456789ABCDEFGHJKMNPQRSTVWXYZ")

    /// A check over the bytes: 16 bits, the CRC-16 of the CCITT. It catches a slip of the hand, and is no secret.
    static func check(_ bytes: Data) -> UInt16 {
        var crc: UInt16 = 0xFFFF
        for b in bytes {
            crc ^= UInt16(b) << 8
            for _ in 0..<8 { crc = crc & 0x8000 != 0 ? (crc << 1) ^ 0x1021 : crc << 1 }
        }
        return crc
    }

    /// The key as text.
    public static func text(for key: Data) -> String {
        let sum = check(key)
        let bytes = [UInt8](key) + [UInt8(sum >> 8), UInt8(sum & 0xFF)]
        var out: [Character] = []
        var held: UInt32 = 0
        var bits: UInt32 = 0
        for b in bytes {
            held = (held << 8) | UInt32(b)
            bits += 8
            while bits >= 5 {
                bits -= 5
                out.append(letters[Int((held >> bits) & 31)])
            }
        }
        if bits > 0 { out.append(letters[Int((held << (5 - bits)) & 31)]) }
        var groups: [String] = []
        var at = 0
        while at < out.count {
            groups.append(String(out[at..<min(at + 5, out.count)]))
            at += 5
        }
        return "TK1-" + groups.joined(separator: "-")
    }

    /// The key a text stands for, or nil when the text is not a recovery key or was mistyped.
    /// Spaces, dashes and the case of letters do not matter, and O, I and L are read as 0, 1 and 1.
    public static func key(from text: String) -> Data? {
        var s = text.uppercased().filter { !$0.isWhitespace && $0 != "-" }
        guard s.hasPrefix("TK1") else { return nil }
        s.removeFirst(3)
        var bytes: [UInt8] = []
        var held: UInt32 = 0
        var bits: UInt32 = 0
        for var c in s {
            if c == "O" { c = "0" }
            if c == "I" || c == "L" { c = "1" }
            guard let v = letters.firstIndex(of: c) else { return nil }
            held = (held << 5) | UInt32(v)
            bits += 5
            if bits >= 8 {
                bits -= 8
                bytes.append(UInt8((held >> bits) & 0xFF))
            }
        }
        guard bytes.count == 34 else { return nil }
        let key = Data(bytes[0..<32])
        let sum = UInt16(bytes[32]) << 8 | UInt16(bytes[33])
        return check(key) == sum ? key : nil
    }
}

/// The format a sealed backup file names.
public let sealedBackupFormat = "thoughtknot-backup-sealed"

/// Seals the text of a backup file. The file says who it belongs to and which key sealed it, and nothing else.
public func sealBackup(_ text: String, user: String, cipher: RecordCipher) throws -> String {
    let sealed = try cipher.seal(Data(text.utf8), for: "backup/\(user)")
    let file: Record = [
        "format": .string(sealedBackupFormat), "version": .number(1), "user": .string(user),
        "key": .string(cipher.keyId), "sealed": .string(sealed.base64EncodedString()),
    ]
    let encoder = JSONEncoder()
    encoder.outputFormatting = [.sortedKeys]
    return String(decoding: try encoder.encode(Value.object(file)), as: UTF8.self)
}

/// The text of a backup file, opened when it is sealed. A file that is not sealed is answered as it is.
///
/// - Throws: `StoreLocked` when the file is sealed and no key, or another key, is given. A refusal when it is
///   sealed and damaged.
public func openBackup(_ text: String, cipher: RecordCipher?) throws -> String {
    // a backup of records names its own format first; only a sealed one is looked into here
    guard text.utf16.count <= backupLimit * 2, text.contains("\"\(sealedBackupFormat)\""),
        let file = (try? JSONDecoder().decode(Value.self, from: Data(text.utf8)))?.object,
        file["format"] == .string(sealedBackupFormat)
    else { return text }
    guard let cipher else { throw StoreLocked(.noKey) }
    guard file["key"] == .string(cipher.keyId) else { throw StoreLocked(.otherKey) }
    guard let user = file["user"]?.string, let sealed = file["sealed"]?.string,
        let bytes = Data(base64Encoded: sealed), let plain = try? cipher.open(bytes, for: "backup/\(user)")
    else { throw Refusal(.schema, "That sealed backup is damaged, so it cannot be opened.") }
    return String(decoding: plain, as: UTF8.self)
}
