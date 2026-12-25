// The iPhone and iPad app of the research app (packages/research/spec/64-native-apps.md). swift/ThoughtKnotApp is a
// project for Xcode, written by hand. The Mac job builds it for the simulator. This test holds what needs no Mac:
// the project names files that are there, and the page is packed whole or not at all.
// Spec section 81: test_research_app_ios_app proves research_app_ios_app.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WEB_FOLDER, packWeb } from '../scripts/native-app-web.mjs';
import { APP_ID, MICROPHONE_WHY } from '../scripts/native-mac-app.mjs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const project = read('../swift/ThoughtKnotApp/ThoughtKnotApp.xcodeproj/project.pbxproj');
const setting = (name) => [...project.matchAll(new RegExp(`\\b${name} = ("[^"]*"|[^;]*);`, 'g'))].map((m) => m[1]);

describe('the iPhone and iPad app of the research app', () => {
  test('every object the project names is in it once, and every file it names is there', () => {
    const made = [...project.matchAll(/^\t\t([0-9A-F]{24}) (?:\/\* [^*]* \*\/ )?= \{/gm)].map((m) => m[1]);
    assert.ok(made.length >= 20, 'the project was not read');
    assert.equal(new Set(made).size, made.length, 'an object is made twice');
    const named = new Set([...project.matchAll(/\b[0-9A-F]{24}\b/g)].map((m) => m[0]));
    assert.deepEqual(
      [...named].filter((id) => !made.includes(id)),
      [],
      'an object is named and never made',
    );
    assert.equal((project.match(/\{/g) || []).length, (project.match(/\}/g) || []).length);
    assert.equal((project.match(/\(/g) || []).length, (project.match(/\)/g) || []).length);
    assert.ok(existsSync(new URL('../swift/ThoughtKnotApp/App/ThoughtKnotApp.swift', import.meta.url)));
    assert.match(project, /path = ThoughtKnotApp\.swift;/);
    assert.match(project, /relativePath = \.\.\/ThoughtKnotCore;/);
    assert.ok(existsSync(new URL('../swift/ThoughtKnotCore/Package.swift', import.meta.url)));
    // both libraries the app uses are products of that package
    const pkg = read('../swift/ThoughtKnotCore/Package.swift');
    for (const product of setting('productName').filter((n) => n !== 'ThoughtKnotResearch'))
      assert.match(pkg, new RegExp(`\\.library\\(name: "${product}"`), product);
  });

  test('the app is for iPhone and iPad, has the id of the Mac app, and names one team to sign it', () => {
    assert.deepEqual(setting('PRODUCT_BUNDLE_IDENTIFIER'), [APP_ID, APP_ID]);
    assert.deepEqual(setting('TARGETED_DEVICE_FAMILY'), ['"1,2"', '"1,2"']);
    assert.deepEqual(setting('SDKROOT'), ['iphoneos', 'iphoneos']);
    // one team in both configurations, written as Apple writes a team id. Nothing is read from the retired app
    const teams = setting('DEVELOPMENT_TEAM');
    assert.equal(teams.length, 2);
    assert.equal(new Set(teams).size, 1);
    assert.match(teams[0], /^[A-Z0-9]{10}$/);
    // the Swift package asks for the same system or an older one
    const floor = Number(setting('IPHONEOS_DEPLOYMENT_TARGET')[0]);
    const asked = Number(/\.iOS\(\.v(\d+)\)/.exec(read('../swift/ThoughtKnotCore/Package.swift'))[1]);
    assert.ok(floor >= asked, `the app runs on iOS ${floor}, and the package needs ${asked}`);
    // no key, password or profile is written in the project
    assert.doesNotMatch(project, /PROVISIONING_PROFILE|CODE_SIGN_IDENTITY|password/i);
  });

  test('the shared scheme builds the target the project makes', () => {
    const scheme = read(
      '../swift/ThoughtKnotApp/ThoughtKnotApp.xcodeproj/xcshareddata/xcschemes/ThoughtKnotResearch.xcscheme',
    );
    const target = /([0-9A-F]{24}) \/\* ThoughtKnotResearch \*\/ = \{\s*isa = PBXNativeTarget;/.exec(project)[1];
    const refs = [...scheme.matchAll(/BlueprintIdentifier = "([0-9A-F]{24})"/g)].map((m) => m[1]);
    assert.ok(refs.length >= 1);
    assert.ok(refs.every((id) => id === target));
    assert.match(scheme, /ReferencedContainer = "container:ThoughtKnotApp\.xcodeproj"/);
  });

  test('the page is packed whole or not at all, under the names the app reads', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tk-ios-web-'));
    try {
      const page = join(dir, 'page.html');
      const bridge = join(dir, 'bridge.js');
      const out = join(dir, 'web');
      writeFileSync(page, '<!doctype html><title>made up</title>');
      writeFileSync(bridge, '');
      assert.throws(() => packWeb({ page, bridge, out }), /The bridge is empty/);
      assert.equal(existsSync(out), false);
      writeFileSync(bridge, '// made up');
      packWeb({ page, bridge, out });
      writeFileSync(join(out, 'left-over.js'), 'old');
      assert.equal(packWeb({ page, bridge, out }), out);
      assert.deepEqual(readdirSync(out).sort(), ['index.html', 'store-bridge.js']);
      rmSync(page);
      assert.throws(() => packWeb({ page, bridge, out }), /The page is missing/);
      assert.deepEqual(readdirSync(out).sort(), ['index.html', 'store-bridge.js'], 'the folder made earlier stays');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    const shell = read('../swift/ThoughtKnotCore/Sources/ThoughtKnotShell/PageView.swift');
    assert.match(shell, /forResource: "index", withExtension: "html", subdirectory: "web"/);
    assert.match(shell, /forResource: "store-bridge", withExtension: "js", subdirectory: "web"/);
    // the project packs that folder, and git never keeps it
    assert.match(project, /lastKnownFileType = folder; path = web;/);
    assert.equal(WEB_FOLDER, 'swift/ThoughtKnotApp/web');
    const ignored = execFileSync('git', ['check-ignore', `${WEB_FOLDER}/index.html`], {
      cwd: new URL('..', import.meta.url),
      encoding: 'utf8',
    });
    assert.equal(ignored.trim(), `${WEB_FOLDER}/index.html`);
  });

  test('the Mac job packs the page and builds the app for the simulator with nothing signed', () => {
    const ci = read('../.github/workflows/ci.yml');
    const swift = ci.slice(ci.indexOf('\n  swift:'), ci.indexOf('\n  examples:'));
    const pack = swift.indexOf('run: node scripts/native-app-web.mjs');
    const build = swift.indexOf('-project swift/ThoughtKnotApp/ThoughtKnotApp.xcodeproj -scheme ThoughtKnotResearch');
    assert.ok(pack > 0 && build > pack, 'the page is packed before the app is built');
    const line = swift.slice(build, swift.indexOf('\n', build));
    assert.match(line, /-destination 'generic\/platform=iOS Simulator'/);
    assert.match(line, /CODE_SIGNING_ALLOWED=NO/);
    assert.doesNotMatch(swift, /secrets\./);
  });

  // test_research_app_ios_controls proves research_app_ios_controls.
  test("the iPhone app has the Mac's five controls in a bar of its own, and asks for the key when it is locked", () => {
    const controls = read('../swift/ThoughtKnotCore/Sources/ThoughtKnotShell/AppControls.swift');
    const mac = read('../swift/ThoughtKnotCore/Sources/ThoughtKnotMac/App.swift');
    const named = (source) =>
      [...source.matchAll(/Button\("([^"]+)"\) \{ bridge\??\.([A-Za-z]+)/g)].map((m) => m[1] + ' ' + m[2]);
    // the same words do the same thing on both, so a feature of the Mac is not left off the iPhone
    const ios = named(controls);
    assert.deepEqual(ios, [
      'Restore from a Backup File… pickingBackup',
      'Save a Backup File… saveBackup',
      'Encrypt My Data… sealPressed',
      'Workspace Keys… keysPressed',
      'Lock All Workspaces lockAllPressed',
    ]);
    assert.deepEqual(
      named(mac).filter((n) => !/Check for Updates/.test(n)),
      ios,
    );
    assert.match(controls, /frame\(minWidth: 44, minHeight: 44\)/);
    const shell = read('../swift/ThoughtKnotCore/Sources/ThoughtKnotShell/PageView.swift');
    // the bar takes its own room over the page, and a locked workspace shows the unlock screen, never the sample
    assert.match(
      shell,
      /\.safeAreaInset\(edge: \.top, spacing: 0\) \{ AppBar\(bridge: bridge, sample: app\.sample\) \}/,
    );
    assert.match(shell, /\} catch let why as StoreLocked \{\s+locked = why/);
    assert.match(shell, /if let locked = app\.locked \{[^}]*UnlockView\(why: locked\)/);
    // the app says why it listens, in the Mac's words for the microphone: without the lines iOS stops it
    assert.deepEqual(setting('INFOPLIST_KEY_NSMicrophoneUsageDescription'), [
      `"${MICROPHONE_WHY}"`,
      `"${MICROPHONE_WHY}"`,
    ]);
    const speech = setting('INFOPLIST_KEY_NSSpeechRecognitionUsageDescription');
    assert.equal(speech.length, 2);
    assert.match(speech[0], /on this device\. The sound does not leave it\./);
  });
});
