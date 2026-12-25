// The Mac app of the research app (packages/research/spec/64-native-apps.md). scripts/native-mac-app.mjs puts the
// built window, the page and the bridge script in a folder macOS opens. The Mac job builds it. This test holds how it
// is put together, which needs no Mac. Spec section 81: test_research_app_mac_app proves research_app_mac_app.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  APP_ID,
  APP_NAME,
  PROGRAM,
  UPDATER,
  UPDATE_FEED,
  UPDATE_KEY,
  assemble,
  infoPlist,
  MICROPHONE_WHY,
  SPEECH_WHY,
} from '../scripts/native-mac-app.mjs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

/** A folder of made-up parts, and a folder to build in. */
const parts = () => {
  const dir = mkdtempSync(join(tmpdir(), 'tk-mac-app-'));
  const file = (name, text) => {
    writeFileSync(join(dir, name), text);
    return join(dir, name);
  };
  return {
    dir,
    program: file('program', 'made-up program'),
    page: file('index.html', '<!doctype html><title>made up</title>'),
    bridge: file('store-bridge.js', '// made up'),
    icon: file('icon.icns', 'made-up icon'),
    version: '1.2.3',
    out: join(dir, 'out'),
  };
};

describe('the Mac app of the research app', () => {
  test('the app holds the program, the page and the bridge script where the program looks for them', () => {
    const p = parts();
    try {
      const app = assemble(p);
      assert.equal(app, join(p.out, `${APP_NAME}.app`));
      const contents = join(app, 'Contents');
      assert.deepEqual(readdirSync(contents).sort(), ['Info.plist', 'MacOS', 'Resources']);
      assert.equal(readFileSync(join(contents, 'MacOS', PROGRAM), 'utf8'), 'made-up program');
      assert.ok(statSync(join(contents, 'MacOS', PROGRAM)).mode & 0o100, 'the program can be run');
      assert.deepEqual(readdirSync(join(contents, 'Resources')).sort(), ['icon.icns', 'web']);
      assert.deepEqual(readdirSync(join(contents, 'Resources', 'web')).sort(), ['index.html', 'store-bridge.js']);
      assert.equal(
        readFileSync(join(contents, 'Resources', 'web', 'index.html'), 'utf8'),
        readFileSync(p.page, 'utf8'),
      );
      // the Swift program reads these same names from its bundle
      const swift = read('../swift/ThoughtKnotCore/Sources/ThoughtKnotMac/App.swift');
      assert.match(swift, /forResource: "index", withExtension: "html", subdirectory: "web"/);
      assert.match(swift, /forResource: "store-bridge", withExtension: "js", subdirectory: "web"/);
    } finally {
      rmSync(p.dir, { recursive: true, force: true });
    }
  });

  test('a build over an older app leaves nothing of the older one', () => {
    const p = parts();
    try {
      const app = assemble(p);
      writeFileSync(join(app, 'Contents', 'Resources', 'web', 'left-over.js'), 'old');
      assemble(p);
      assert.equal(existsSync(join(app, 'Contents', 'Resources', 'web', 'left-over.js')), false);
    } finally {
      rmSync(p.dir, { recursive: true, force: true });
    }
  });

  test('a missing or empty part stops the build before anything is written', () => {
    for (const part of ['program', 'page', 'bridge', 'icon']) {
      const p = parts();
      try {
        writeFileSync(p[part], '');
        assert.throws(() => assemble(p), new RegExp(`The ${part} is empty`));
        rmSync(p[part]);
        assert.throws(() => assemble(p), new RegExp(`The ${part} is missing`));
        assert.equal(existsSync(p.out), false, part);
      } finally {
        rmSync(p.dir, { recursive: true, force: true });
      }
    }
    const p = parts();
    try {
      assert.throws(() => assemble({ ...p, version: 'next' }), /three numbers/);
      assert.equal(existsSync(p.out), false);
    } finally {
      rmSync(p.dir, { recursive: true, force: true });
    }
  });

  test('the Info.plist names the app, its program and its version, and is well formed', () => {
    const plist = infoPlist('1.2.3');
    const pairs = Object.fromEntries(
      [...plist.matchAll(/<key>(\w+)<\/key>\s*<string>([^<]*)<\/string>/g)].map((m) => [m[1], m[2]]),
    );
    assert.equal(pairs.CFBundleExecutable, PROGRAM);
    assert.equal(pairs.CFBundleIdentifier, APP_ID);
    assert.equal(pairs.CFBundleName, APP_NAME);
    assert.equal(pairs.CFBundleShortVersionString, '1.2.3');
    assert.equal(pairs.CFBundlePackageType, 'APPL');
    assert.equal(pairs.CFBundleIconFile, 'icon');
    // the app says why it wants the microphone: without the line macOS gives it none
    assert.equal(pairs.NSMicrophoneUsageDescription, MICROPHONE_WHY);
    assert.match(MICROPHONE_WHY, /only while you record/);
    // and why it recognises speech: the sound stays on the Mac
    assert.equal(pairs.NSSpeechRecognitionUsageDescription, SPEECH_WHY);
    assert.match(SPEECH_WHY, /does not leave it/);
    assert.equal(
      (plist.match(/<key>/g) || []).length,
      (plist.match(/<string>|<true\/>|<\/key>\s*<dict>/g) || []).length,
    );
    // the only door it opens without https is to this machine and its own network
    assert.match(
      plist,
      /<key>NSAppTransportSecurity<\/key>\s*<dict>\s*<key>NSAllowsLocalNetworking<\/key>\s*<true\/>\s*<\/dict>/,
    );
    assert.match(plist, /^<\?xml version="1\.0" encoding="UTF-8"\?>\n<!DOCTYPE plist /);
    assert.match(plist, /<\/dict>\n<\/plist>\n$/);
    // the program is the executable the Swift package makes
    assert.match(
      read('../swift/ThoughtKnotCore/Package.swift'),
      new RegExp(`executableTarget\\(\\s*name: "${PROGRAM}"`),
    );
  });

  test('the app is named ThoughtKnot on the Mac and the iPhone, with one id for both', () => {
    // Roger chose both on 25 Dec 2026. The old editor app is retired, so the new app takes its name.
    assert.equal(APP_NAME, 'ThoughtKnot');
    assert.equal(APP_ID, 'app.thoughtknot');
    const project = read('../swift/ThoughtKnotApp/ThoughtKnotApp.xcodeproj/project.pbxproj');
    assert.deepEqual(
      [...new Set(project.match(/PRODUCT_BUNDLE_IDENTIFIER = [^;]+/g))],
      [`PRODUCT_BUNDLE_IDENTIFIER = ${APP_ID}`],
    );
    assert.deepEqual(
      [...new Set(project.match(/CFBundleDisplayName = [^;]+/g))],
      [`CFBundleDisplayName = ${APP_NAME}`],
    );
    // the sample data folder keeps its first name, so a note confirmed in an earlier build is still there
    const shell = read('../swift/ThoughtKnotCore/Sources/ThoughtKnotShell/PageView.swift');
    assert.match(shell, /"ThoughtKnot Research \(sample data\)"/);
    // the app carries an icon of its own, and reads nothing from the retired editor app
    assert.ok(existsSync(new URL('../swift/icons/ThoughtKnot.icns', import.meta.url)));
    assert.doesNotMatch(read('../scripts/native-mac-app.mjs'), /packages\/app\//);
  });

  // test_research_app_own_workspace proves research_app_own_workspace. The Swift tests hold the workspace itself.
  test('an app opens the workspace before the sample, and a backup on the sample starts a workspace', () => {
    const shell = read('../swift/ThoughtKnotCore/Sources/ThoughtKnotShell/PageView.swift');
    const open = shell.slice(shell.indexOf('public static func open()'));
    assert.ok(open.indexOf('Workspace.open(inFolder: own,') > 0);
    assert.ok(open.indexOf('Workspace.open(inFolder: own,') < open.indexOf('SQLiteStore.sample('));
    assert.match(open, /Opened\(host: host, sample: true, starts: own\)/);
    const sheet = read('../swift/ThoughtKnotCore/Sources/ThoughtKnotShell/RestoreSheet.swift');
    // on the sample the file is planned as a new workspace, and the sample's own store is not offered a restore
    assert.match(
      sheet,
      /if let folder = starts \{[^}]*Workspace\.offer\(of: text, inFolder: folder, now: now\)[^}]*\} else \{/,
    );
    // a second file after the start is answered by the workspace, never measured against the sample's person
    assert.doesNotMatch(sheet, /starts = nil/);
    assert.match(
      sheet,
      /try Workspace\.start\(from: text, name: startName, inFolder: folder, now: now, cipher: cipher\)/,
    );
    // both apps open their store the one way
    const mac = read('../swift/ThoughtKnotCore/Sources/ThoughtKnotMac/App.swift');
    assert.match(mac, /if args\.count < 3 \{ return try OwnStore\.open\(\) \}/);
    assert.match(shell, /let opened = try OwnStore\.open\(\)\s+bridge = opened\.bridge\(\)/);
  });

  test('the Mac job builds the app unsigned and keeps it as a download', () => {
    const ci = read('../.github/workflows/ci.yml');
    const swift = ci.slice(ci.indexOf('\n  swift:'), ci.indexOf('\n  examples:'));
    assert.match(swift, /run: node scripts\/native-mac-app\.mjs/);
    assert.match(swift, /name: thoughtknot-research-mac-unsigned/);
    assert.doesNotMatch(swift, /secrets\./, 'a pull request builds the app, so no key may reach this job');
    const script = read('../scripts/native-mac-app.mjs');
    assert.match(script, /'--sign', '-'/, 'a local signature only');
    assert.doesNotMatch(script, /process\.env/, 'the script reads no key');
  });

  // test_research_app_import_screen proves research_app_import_screen. This test is also a part of
  // test_research_app_history_write, which proves research_app_history_write. The one button writes the records and
  // the copies of the file together.
  // (ImportOfferTests.swift). This holds that only the app's own controls reach them.
  test('a backup is restored only from the menu of the app and the Restore button of its own sheet', () => {
    const shell = (name) => read(`../swift/ThoughtKnotCore/Sources/ThoughtKnotShell/${name}`);
    const sheet = shell('RestoreSheet.swift');
    const all = sheet + shell('PageView.swift') + read('../swift/ThoughtKnotCore/Sources/ThoughtKnotMac/App.swift');
    // one place writes an import, and it is the Restore button's
    assert.equal(all.split('.write(restore:').length - 1, 1);
    assert.equal(all.split('.write(import:').length - 1, 0);
    const pressed = sheet.slice(sheet.indexOf('func restorePressed()'), sheet.indexOf('func closeRestore()'));
    assert.match(pressed, /host\.write\(restore: offer\)/);
    assert.match(sheet, /Button\("Restore", action: restore\)\.disabled\(offer\.nothingToRestore\)/);
    // the message handler of the page starts neither the picker nor a restore
    const page = shell('PageView.swift');
    const handler = page.slice(page.indexOf('public func userContentController('), page.indexOf('func send('));
    assert.doesNotMatch(handler, /pickingBackup|restore|offer/i);
    assert.match(read('../swift/ThoughtKnotCore/Sources/ThoughtKnotMac/App.swift'), /pickingBackup = true/);
    // and the bridge the page speaks through has no word for it
    assert.doesNotMatch(read('../packages/research/native/store-bridge.js'), /import|restore|backup/i);
  });

  // test_research_app_backup_export proves research_app_backup_export.
  test('the Mac app saves a backup from its own File menu, and the core makes the file', () => {
    const mac = read('../swift/ThoughtKnotCore/Sources/ThoughtKnotMac/App.swift');
    assert.match(mac, /Button\("Save a Backup File…"\) \{ bridge\?\.saveBackup\(\) \}/);
    const sheet = read('../swift/ThoughtKnotCore/Sources/ThoughtKnotShell/RestoreSheet.swift');
    // the shell only asks the core for the file and shows what the core says it holds
    assert.match(sheet, /let made = try host\.backup\(createdAt: /);
    assert.match(sheet, /case \.success: bridge\.restore = \.saved\(made\?\.line \?\? ""\)/);
    // the page has no message that makes a backup
    assert.doesNotMatch(read('../packages/research/native/store-bridge.js'), /saveBackup|backupMade/);
    const core = read('../swift/ThoughtKnotCore/Sources/ThoughtKnotCore/BackupExport.swift');
    assert.match(core, /for collection in restoredCollections \{/);
    assert.match(core, /let bin = try rows\("bin"\)/);
    assert.match(core, /let versions = try rows\("versions"\)/);
  });

  // test_research_app_mac_updates proves research_app_mac_updates.
  test('an app that looks for updates holds the updater whole, and one with no updater never looks', () => {
    const p = parts();
    try {
      // a made-up framework, held together by a link as a real one is
      const framework = join(p.dir, 'Sparkle.framework');
      mkdirSync(join(framework, 'Versions', 'B'), { recursive: true });
      writeFileSync(join(framework, 'Versions', 'B', 'Sparkle'), 'made-up updater');
      symlinkSync('B', join(framework, 'Versions', 'Current'));
      const update = { build: '202612251800', feed: UPDATE_FEED, key: UPDATE_KEY };
      const app = assemble({ ...p, updater: framework, update });
      const held = join(app, 'Contents', 'Frameworks', UPDATER);
      assert.equal(readFileSync(join(held, 'Versions', 'B', 'Sparkle'), 'utf8'), 'made-up updater');
      // the link is still a link: a copy in its place would break the framework's signature
      assert.ok(lstatSync(join(held, 'Versions', 'Current')).isSymbolicLink());
      assert.equal(readlinkSync(join(held, 'Versions', 'Current')), 'B');
      const plist = readFileSync(join(app, 'Contents', 'Info.plist'), 'utf8');
      assert.match(plist, /<key>SUFeedURL<\/key>/);
      assert.match(plist, /<key>CFBundleVersion<\/key>\n {2}<string>202612251800<\/string>/);
      // an app told to look for updates, with no updater to do it, is never made
      assert.throws(() => assemble({ ...p, out: join(p.dir, 'out2'), update }), /must hold the updater/);
      assert.equal(existsSync(join(p.dir, 'out2')), false);
      assert.throws(() => assemble({ ...p, out: join(p.dir, 'out3'), updater: join(p.dir, 'nowhere') }), /missing/);
      assert.equal(existsSync(join(p.dir, 'out3')), false);
    } finally {
      rmSync(p.dir, { recursive: true, force: true });
    }
    // the program starts the updater only when its Info.plist names a feed, and the menu item is the updater's own
    const mac = read('../swift/ThoughtKnotCore/Sources/ThoughtKnotMac/App.swift');
    assert.match(
      mac,
      /guard Bundle\.main\.object\(forInfoDictionaryKey: "SUFeedURL"\) is String else \{ return nil \}/,
    );
    assert.match(mac, /Button\("Check for Updates…", action: updater\.checkForUpdates\)/);
    // the updater is pinned to one version, for the Mac alone
    const pkg = read('../swift/ThoughtKnotCore/Package.swift');
    assert.match(pkg, /\.package\(url: "https:\/\/github\.com\/sparkle-project\/Sparkle", exact: "2\.11\.1"\)/);
    assert.match(pkg, /\.product\(name: "Sparkle", package: "Sparkle", condition: \.when\(platforms: \[\.macOS\]\)\)/);
  });

  // test_research_app_sealed_store proves research_app_sealed_store.
  test('the Mac app encrypts from its own File menu, keeps the key in the Keychain and asks for it when locked', () => {
    const mac = read('../swift/ThoughtKnotCore/Sources/ThoughtKnotMac/App.swift');
    assert.match(mac, /Button\("Encrypt My Data…"\) \{ bridge\?\.sealPressed\(\) \}/);
    // a locked workspace gets the app's own screen, never the sample
    assert.match(mac, /let locked = why as\? StoreLocked \{\s+\/\/[^\n]*\n\s+UnlockView\(why: locked\)/);
    const shell = read('../swift/ThoughtKnotCore/Sources/ThoughtKnotShell/Sealing.swift');
    // the key is kept only once the person typed the end of the recovery key back
    assert.match(shell, /Button\("Encrypt"\) \{ keep\(key\) \}\.disabled\(!same\(typed, lastGroup\(of: text\)\)\)/);
    assert.match(shell, /kSecClass as String: kSecClassGenericPassword/);
    // a recovery key is kept at unlock only when it is the one the workspace is sealed with
    assert.match(shell, /guard try AESCipher\(key: key\)\.keyId == sealedBy else \{/);
    // no key is written to a file, a log or the page
    assert.doesNotMatch(shell, /print\(|NSLog|write\(to|send\(/);
    assert.doesNotMatch(read('../packages/research/native/store-bridge.js'), /sealPressed|recovery|DeviceKey/i);
    const page = read('../swift/ThoughtKnotCore/Sources/ThoughtKnotShell/PageView.swift');
    assert.match(page, /Workspace\.open\(inFolder: own, cipher: cipher, build: build\)/);
    const sheet = read('../swift/ThoughtKnotCore/Sources/ThoughtKnotShell/RestoreSheet.swift');
    assert.match(
      sheet,
      /backupMade = try cipher\.map \{ try made\.sealed\(for: host\.personId, with: \$0\) \} \?\? made/,
    );
    assert.match(sheet, /let text = try openBackup\(try String\(contentsOf: url, encoding: \.utf8\), cipher: cipher\)/);
    const core = read('../swift/ThoughtKnotCore/Sources/ThoughtKnotCore/Sealing.swift');
    // the cipher is the platform's own
    assert.match(core, /AES\.GCM\.seal\(plain, using: key, authenticating: Data\(place\.utf8\)\)/);
    assert.doesNotMatch(read('../swift/ThoughtKnotCore/Package.swift'), /swift-crypto|CryptoSwift/);
  });

  // test_research_app_native_files proves research_app_native_files.
  test("the app shows its own panels for the page's files and gives the microphone to its own page alone", () => {
    const shell = read('../swift/ThoughtKnotCore/Sources/ThoughtKnotShell/Files.swift');
    // the person says where a file goes: the page names a file and the panel does the rest
    assert.match(shell, /let panel = NSSavePanel\(\)\s+panel\.nameFieldStringValue = save\.name/);
    assert.match(shell, /saved = \(try\? save\.data\.write\(to: url, options: \.atomic\)\) != nil/);
    assert.match(shell, /runOpenPanelWith parameters: WKOpenPanelParameters/);
    // only the app's own page, in its own frame, and only the microphone
    assert.match(shell, /let own = frame\.isMainFrame && origin\.`protocol` == "file" && type == \.microphone/);
    assert.match(shell, /return own && microphoneState\(\) != "unavailable" \? \.grant : \.deny/);
    const page = read('../swift/ThoughtKnotCore/Sources/ThoughtKnotShell/PageView.swift');
    assert.match(page, /view\.uiDelegate = bridge/);
    assert.match(page, /takeFiles\(\)/);
    // the page cannot say where a file goes, and no message of its own answers the panel
    const bridge = read('../packages/research/native/store-bridge.js');
    assert.match(bridge, /ask\('save', \{ name: String\(o\.filename \|\| 'file'\), data: b64\(bytes\) \}\)/);
  });

  // test_research_app_kept_files proves research_app_kept_files.
  test('the app shows a kept file to its page sandboxed, and its window shows no page but its own', () => {
    const shell = read('../swift/ThoughtKnotCore/Sources/ThoughtKnotShell/Files.swift');
    assert.match(shell, /url\.host == "f", let file = host\.file\(id: String\(url\.path\.dropFirst\(\)\)\)/);
    assert.match(
      shell,
      /"X-Content-Type-Options": "nosniff", "Content-Security-Policy": "sandbox; default-src 'none'"/,
    );
    // a link to the web opens in the browser, and the frame the bridge answers stays the app's own page
    assert.match(shell, /url\.standardizedFileURL\.path\.hasPrefix\(folder\.standardizedFileURL\.path\)/);
    assert.match(
      shell,
      /NSWorkspace\.shared\.open\(url\)\s+#else\s+UIApplication\.shared\.open\(url\)\s+#endif\s+\}\s+return \.cancel/,
    );
    assert.match(shell, /return url\.isFileURL \? \.cancel : \.allow/);
    const page = read('../swift/ThoughtKnotCore/Sources/ThoughtKnotShell/PageView.swift');
    assert.match(page, /setURLSchemeHandler\(FileServer\(host: bridge\.host\), forURLScheme: FileServer\.scheme\)/);
    assert.match(page, /view\.navigationDelegate = bridge/);
    assert.match(page, /if let shown = message\.webView\?\.url, !shown\.isFileURL \{ return \}/);
    // the bridge script still runs in the page's own frame alone
    assert.match(page, /injectionTime: \.atDocumentStart, forMainFrameOnly: true/);
  });

  // test_research_app_workspace_key_screens proves research_app_workspace_key.
  test('a workspace gets, locks and opens its own key from the app alone, and the page says a workspace is locked', () => {
    const shell = read('../swift/ThoughtKnotCore/Sources/ThoughtKnotShell/WorkspaceKeys.swift');
    // the key is kept before anything is sealed, and is forgotten again when the sealing fails
    assert.match(
      shell,
      /try WorkspaceKey\.keep\(key, for: row\.id\)\s+do \{\s+let sealed = try host\.locks\.add\(key: try AESCipher\(key: key\), to: row\.id\)/,
    );
    assert.match(shell, /\} catch \{\s+WorkspaceKey\.forget\(row\.id\)/);
    // the device checks who is there before a kept key is used or shown
    assert.match(
      shell,
      /guard await personIsThere\(reason: "unlock the workspace \\\(row\.name\)"\) else \{\s+self\.list\("\\\(row\.name\) stays locked\."\)\s+return/,
    );
    assert.match(
      shell,
      /guard await personIsThere\(reason: "show the recovery key of \\\(row\.name\)"\) else \{ return \}/,
    );
    assert.match(shell, /context\.evaluatePolicy\(\.deviceOwnerAuthentication, localizedReason: reason\)/);
    // a typed recovery key is kept only once it has opened the workspace
    assert.match(
      shell,
      /try host\.locks\.unlock\(row\.id, with: try AESCipher\(key: key\)\)\s+try WorkspaceKey\.keep\(key, for: row\.id\)/,
    );
    // after a lock or an unlock every listener of the page is told again
    assert.match(shell, /func lockPressed\(_ row: WorkspaceKeyRow\) \{\s+host\.locks\.lock\(row\.id\)\s+retell\(\)/);
    assert.match(shell, /public func lockAllPressed\(\) \{\s+host\.locks\.lockAll\(\)\s+retell\(\)/);
    const app = read('../swift/ThoughtKnotCore/Sources/ThoughtKnotMac/App.swift');
    assert.match(app, /Button\("Workspace Keys…"\) \{ bridge\?\.keysPressed\(\) \}/);
    assert.match(app, /Button\("Lock All Workspaces"\) \{ bridge\?\.lockAllPressed\(\) \}/);
    const page = read('../swift/ThoughtKnotCore/Sources/ThoughtKnotShell/PageView.swift');
    assert.match(page, /\.keysWorkspaces\(bridge\)/);
    // no message from the page reaches a key: the bridge's routes name none of these
    const host = read('../swift/ThoughtKnotCore/Sources/ThoughtKnotCore/BridgeHost.swift');
    assert.doesNotMatch(host, /case "(lock|unlock|key|keys)"/);
    const draw = read('../packages/research/src/js/90-shell.js');
    assert.match(draw, /if\(T&&T\.locked\)notes\.push\('This workspace is locked\./);
  });

  // test_research_app_dictation_listener proves research_app_dictation.
  test('the app turns speech into words on the device alone, and listens only where it can and may', () => {
    const shell = read('../swift/ThoughtKnotCore/Sources/ThoughtKnotShell/Dictation.swift');
    // the sound never goes to a server: the request says so, and a device that cannot do that does not listen
    assert.match(shell, /request\.requiresOnDeviceRecognition = true/);
    assert.match(shell, /return SFSpeechRecognizer\(\)\?\.supportsOnDeviceRecognition == true/);
    assert.match(
      shell,
      /recogniser\.isAvailable, recogniser\.supportsOnDeviceRecognition\s+else \{ return end\("unavailable"\) \}/,
    );
    // an app that does not say why it listens offers no dictation
    assert.match(
      shell,
      /guard says\("NSSpeechRecognitionUsageDescription"\), says\("NSMicrophoneUsageDescription"\) else \{ return false \}/,
    );
    // the person is asked before anything is heard, and a no ends it
    assert.match(
      shell,
      /guard await speechAllowed\(\), await AVCaptureDevice\.requestAccess\(for: \.audio\) else \{ return end\("not_granted"\) \}/,
    );
    // a stop takes no more sound, and the end always stops the microphone
    assert.match(
      shell,
      /func stop\(\) \{\s+guard request != nil else \{ return \}\s+quiet\(\)\s+request\?\.endAudio\(\)/,
    );
    assert.match(shell, /private func end\(_ reason: String\) \{\s+quiet\(\)\s+task\?\.cancel\(\)/);
    // words heard before a failure still reach the page
    assert.match(shell, /if !last\.isEmpty \{ tell\(bridge\?\.host\.dictation\.heard\(final: last\)\) \}/);
    assert.match(shell, /guard Listener\.can else \{ return \}/);
    const page = read('../swift/ThoughtKnotCore/Sources/ThoughtKnotShell/PageView.swift');
    assert.match(page, /takeDictation\(\)/);
  });
});
