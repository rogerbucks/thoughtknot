// The app's own screen for restoring a backup file: pick a file, read the plan, press Restore.
// It is outside the web view, so the page can neither open it nor press it. The core plans and writes
// (ThoughtKnotCore, ImportOffer.swift): this file only shows what the core says.
#if canImport(WebKit) && canImport(SwiftUI)
import Foundation
import SwiftUI
import ThoughtKnotCore
import UniformTypeIdentifiers

/// Where a restore stands on screen.
enum RestoreStage {
    /// The plan of the file named `file`, waiting for the person.
    case offered(ImportOffer, file: String)
    /// The app shows the sample and the device has no workspace yet. The plan is what starting one from this
    /// file would restore. `text` is the file's text, kept so that what is written is what was planned.
    case offeredStart(ImportOffer, file: String, text: String)
    /// The person's own workspace was started. The text says how much it holds.
    case started(String)
    /// The restore was written. The text says how much.
    case done(String)
    /// Nothing was written. The text says why.
    case failed(String)
}

/// An error in words for the person.
private func words(for error: Error) -> String {
    if let refusal = error as? Refusal { return refusal.message }
    if let failure = error as? StoreFailure { return "The store on this device failed. \(failure.what)" }
    return "That file could not be read. \(error.localizedDescription)"
}

extension StoreBridge {
    /// Reads the backup file the person picked and shows its plan. Nothing is written.
    public func open(backup url: URL) {
        let scoped = url.startAccessingSecurityScopedResource()
        defer { if scoped { url.stopAccessingSecurityScopedResource() } }
        do {
            // the size is checked before the file is read into memory
            let size = try url.resourceValues(forKeys: [.fileSizeKey]).fileSize ?? 0
            guard size <= backupLimit else { throw Refusal(.schema, "That file is too big to be a backup.") }
            let text = try String(contentsOf: url, encoding: .utf8)
            let now = (Date().timeIntervalSince1970 * 1000).rounded()
            if let folder = starts {
                // the sample is never restored over: the person's own data starts a workspace of its own
                let first = try Workspace.offer(of: text, inFolder: folder, now: now)
                restore = .offeredStart(first.offer, file: url.lastPathComponent, text: text)
            } else {
                restore = .offered(try host.offer(importOf: text, now: now), file: url.lastPathComponent)
            }
        } catch {
            restore = .failed(words(for: error))
        }
    }

    /// The person pressed Restore on the app's own sheet. Every record of the plan is written, or none.
    func restorePressed() {
        if case .offeredStart(_, _, let text)? = restore {
            startPressed(text)
            return
        }
        guard case .offered(let offer, _)? = restore else { return }
        do {
            let done = try host.write(restore: offer)
            for message in done.messages {
                guard let data = try? JSONEncoder().encode(message) else { continue }
                send(String(decoding: data, as: UTF8.self))
            }
            let n = done.result.paths.count
            restore = .done(n == 1 ? "1 record was restored." : "\(n) records were restored.")
        } catch {
            restore = .failed(words(for: error))
        }
    }

    /// The person pressed Start on the app's own sheet. The workspace is made whole from the file, or not at all.
    /// The window goes on showing the sample: the workspace opens the next time the app starts.
    private func startPressed(_ text: String) {
        guard let folder = starts else { return }
        do {
            let now = (Date().timeIntervalSince1970 * 1000).rounded()
            let n = try Workspace.start(from: text, name: startName, inFolder: folder, now: now).paths.count
            // `starts` stays: this window shows the sample until the app is opened again, and a second file
            // is then answered by the workspace's own refusal, never measured against the sample's person
            let count = n == 1 ? "1 record is" : "\(n) records are"
            restore = .started(
                "\(count) in your own workspace on this device. Quit the app and open it again to work there.")
        } catch {
            restore = .failed(words(for: error))
        }
    }

    /// Closes the sheet. A plan left on it is dropped unwritten.
    func closeRestore() { restore = nil }
}

/// The sheet: the plan with Restore and Cancel, or the outcome with Close.
struct RestoreSheet: View {
    let stage: RestoreStage
    let restore: () -> Void
    let close: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            switch stage {
            case .offered(let offer, let file):
                Text("Restore from this backup?").font(.headline)
                Text(file).font(.caption).foregroundColor(.secondary)
                if !offer.createdAt.isEmpty {
                    Text("Made \(offer.createdAt)").font(.caption).foregroundColor(.secondary)
                }
                ForEach(offer.lines, id: \.self) { Text($0) }
                HStack {
                    Button("Cancel", role: .cancel, action: close)
                    Spacer()
                    Button("Restore", action: restore).disabled(offer.nothingToRestore)
                }
            case .offeredStart(let offer, let file, _):
                Text("Start your own workspace from this backup?").font(.headline)
                Text(file).font(.caption).foregroundColor(.secondary)
                if !offer.createdAt.isEmpty {
                    Text("Made \(offer.createdAt)").font(.caption).foregroundColor(.secondary)
                }
                Text("Your workspace is kept on this device, apart from the sample. The sample stays as it is.")
                ForEach(offer.lines, id: \.self) { Text($0) }
                HStack {
                    Button("Cancel", role: .cancel, action: close)
                    Spacer()
                    Button("Start and Restore", action: restore).disabled(offer.nothingToRestore)
                }
            case .started(let text):
                Text("Your workspace is ready").font(.headline)
                Text(text)
                HStack {
                    Spacer()
                    Button("Close", action: close)
                }
            case .done(let text):
                Text("Restored").font(.headline)
                Text(text)
                HStack {
                    Spacer()
                    Button("Close", action: close)
                }
            case .failed(let text):
                Text("Nothing was restored").font(.headline)
                Text(text)
                HStack {
                    Spacer()
                    Button("Close", action: close)
                }
            }
        }
        .padding(20)
        .frame(minWidth: 340)
        .interactiveDismissDisabled()
    }
}

/// Adds the file picker and the restore sheet to a view. Setting `bridge.pickingBackup` opens the picker.
private struct RestoresBackups: ViewModifier {
    @ObservedObject var bridge: StoreBridge

    func body(content: Content) -> some View {
        content
            .fileImporter(isPresented: $bridge.pickingBackup, allowedContentTypes: [.json]) { picked in
                switch picked {
                case .success(let url): bridge.open(backup: url)
                case .failure(let error): bridge.restore = .failed(words(for: error))
                }
            }
            .sheet(isPresented: Binding(get: { bridge.restore != nil && bridge.asks.isEmpty }, set: { _ in })) {
                if let stage = bridge.restore {
                    RestoreSheet(stage: stage, restore: { bridge.restorePressed() }, close: { bridge.closeRestore() })
                }
            }
    }
}

extension View {
    func restoresBackups(_ bridge: StoreBridge) -> some View { modifier(RestoresBackups(bridge: bridge)) }
}
#endif
