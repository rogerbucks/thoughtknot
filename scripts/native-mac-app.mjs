#!/usr/bin/env node
// Makes the research app's Mac app: a folder macOS opens with a double click (packages/research/spec/64-native-apps.md).
// It holds the Mac window of swift/ThoughtKnotCore, the built page and the bridge script. No Xcode project is used.
// It is not signed with a certificate here. macOS gives it a local signature, which lets it start on the Mac that
// built it. The Mac app workflow signs it with the owner's certificate in a job of its own, which runs none of this.
//
// Usage: node scripts/native-mac-app.mjs [--out <folder>] [--build <number>] [--feed]
// It runs on a Mac. The default folder is dist/native.
// --build is the build's number. It must grow with every published build: the updater compares it.
// --feed makes the app look for updates at UPDATE_FEED. Without it the app never looks.
import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

/** The app's name, as Finder shows it. */
export const APP_NAME = 'ThoughtKnot';
/** The app's id, the same on the iPhone. Roger chose the name and the id on 25 Dec 2026. */
export const APP_ID = 'app.thoughtknot';
/** The program inside the app: the executable product of swift/ThoughtKnotCore. */
export const PROGRAM = 'ThoughtKnotMac';
/** Where a published app looks for a newer one: a file of the rolling pre-release the Mac app workflow keeps. */
export const UPDATE_FEED = 'https://github.com/rogerbucks/thoughtknot/releases/download/mac-nightly/appcast.xml';
/** The public half of the update key (Roger, 25 Dec 2026). The app installs only an update signed with the other
 * half, which is a repository secret and never in a file here. A public key is safe to publish. */
export const UPDATE_KEY = '6gQISCSY57hrwO6UQ6awLVdjB+ua2CHYJRuKeq6TGRo=';
/** The updater's framework, inside the app. */
export const UPDATER = 'Sparkle.framework';

const xml = (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Why the app asks for the microphone, as macOS shows it to the person the first time. */
export const MICROPHONE_WHY = 'ThoughtKnot listens only while you record a note or speak your words to it.';
/** Why the app asks to recognise speech. Shown by macOS the first time the person dictates. */
export const SPEECH_WHY = 'ThoughtKnot turns your speech into words on this Mac. The sound does not leave it.';

/**
 * The app's Info.plist: what macOS reads to name the app, find its program and show its icon.
 * @param {string} version the app's version, as package.json has it
 * @param {{ build?: string, feed?: string, key?: string }} [update] the build's number, the feed and the key.
 *   The feed is where the app looks for a newer build. The key is the public key that build must be signed for.
 *   With no feed the app never looks.
 * @returns {string}
 */
export function infoPlist(version, update = {}) {
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`The version must be three numbers, and is "${version}".`);
  const { build = version, feed, key } = update;
  if (!/^\d+(\.\d+){0,2}$/.test(build)) throw new Error(`The build's number must be numbers, and is "${build}".`);
  if (feed !== undefined) {
    // an update is trusted by its signature alone, so a feed with no key, or one not over https, is never written
    if (!/^https:\/\/[^\s<>"]+$/.test(feed)) throw new Error('The update feed must be an https address.');
    if (!/^[A-Za-z0-9+/]{43}=$/.test(key ?? '')) throw new Error('The update feed needs the public update key.');
  }
  const rows = [
    ['CFBundleName', APP_NAME],
    ['CFBundleDisplayName', APP_NAME],
    ['CFBundleIdentifier', APP_ID],
    ['CFBundleExecutable', PROGRAM],
    ['CFBundleIconFile', 'icon'],
    ['CFBundlePackageType', 'APPL'],
    ['CFBundleInfoDictionaryVersion', '6.0'],
    ['CFBundleShortVersionString', version],
    ['CFBundleVersion', build],
    ['LSMinimumSystemVersion', '14.0'],
    ['NSPrincipalClass', 'NSApplication'],
    // without this line macOS gives no app the microphone, and the page is told there is none
    ['NSMicrophoneUsageDescription', MICROPHONE_WHY],
    ['NSSpeechRecognitionUsageDescription', SPEECH_WHY],
    ...(feed === undefined
      ? []
      : [
          ['SUFeedURL', feed],
          ['SUPublicEDKey', key],
        ]),
  ];
  // a published app looks once a day, downloads a newer build and installs it when the app is next closed
  const updates =
    feed === undefined
      ? []
      : ['SUEnableAutomaticChecks', 'SUAllowsAutomaticUpdates', 'SUAutomaticallyUpdate'].map(
          (k) => `  <key>${k}</key>\n  <true/>`,
        );
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0">',
    '<dict>',
    ...rows.map(([key, value]) => `  <key>${key}</key>\n  <string>${xml(value)}</string>`),
    '  <key>NSHighResolutionCapable</key>\n  <true/>',
    ...updates,
    // an AI model on this Mac answers without https. This opens the machine and its own network only, not the internet
    '  <key>NSAppTransportSecurity</key>\n  <dict>\n    <key>NSAllowsLocalNetworking</key>\n    <true/>\n  </dict>',
    '</dict>',
    '</plist>',
    '',
  ].join('\n');
}

/**
 * Puts the app together from files that are already built. It makes nothing itself, so it runs on any system.
 * A missing or empty file stops it before anything is written: half an app is never left behind.
 * @param {{ program: string, page: string, bridge: string, icon: string, version: string, out: string,
 *   updater?: string, update?: { build?: string, feed?: string, key?: string } }} parts
 *   `updater` is the folder of the updater's framework. An app that looks for updates must hold it.
 * @returns {string} the app's folder
 */
export function assemble({ program, page, bridge, icon, version, out, updater, update = {} }) {
  for (const [what, file] of Object.entries({ program, page, bridge, icon })) {
    if (!existsSync(file)) throw new Error(`The ${what} is missing: ${file}`);
    if (readFileSync(file).length === 0) throw new Error(`The ${what} is empty: ${file}`);
  }
  if (updater !== undefined && !existsSync(join(updater, 'Versions'))) {
    throw new Error(`The updater's framework is missing: ${updater}`);
  }
  if (update.feed !== undefined && updater === undefined) {
    throw new Error('An app that looks for updates must hold the updater.');
  }
  const plist = infoPlist(version, update);
  const app = join(out, `${APP_NAME}.app`);
  rmSync(app, { recursive: true, force: true });
  const contents = join(app, 'Contents');
  mkdirSync(join(contents, 'MacOS'), { recursive: true });
  mkdirSync(join(contents, 'Resources', 'web'), { recursive: true });
  writeFileSync(join(contents, 'Info.plist'), plist);
  copyFileSync(program, join(contents, 'MacOS', PROGRAM));
  chmodSync(join(contents, 'MacOS', PROGRAM), 0o755);
  copyFileSync(icon, join(contents, 'Resources', 'icon.icns'));
  // the page and the bridge script, where the program looks for them
  copyFileSync(page, join(contents, 'Resources', 'web', 'index.html'));
  copyFileSync(bridge, join(contents, 'Resources', 'web', 'store-bridge.js'));
  if (updater !== undefined) {
    // a framework is held together by links inside it: they are copied as links, or its signature would not hold
    mkdirSync(join(contents, 'Frameworks'), { recursive: true });
    cpSync(updater, join(contents, 'Frameworks', UPDATER), { recursive: true, verbatimSymlinks: true });
  }
  return app;
}

const step = (command, args) => {
  const done = spawnSync(command, args, { cwd: ROOT, encoding: 'utf8' });
  if (done.error || done.status !== 0) {
    process.stderr.write(`${done.stdout ?? ''}${done.stderr ?? ''}`);
    throw new Error(`${command} ${args.join(' ')} failed.`);
  }
  return done.stdout.trim();
};

async function main(argv) {
  if (process.platform !== 'darwin') throw new Error('The Mac app is built on a Mac only.');
  const value = (flag) => {
    const at = argv.indexOf(flag);
    return at >= 0 && argv[at + 1] ? argv[at + 1] : undefined;
  };
  const out = value('--out') ?? join(ROOT, 'dist', 'native');
  const update = { build: value('--build') };
  if (argv.includes('--feed')) Object.assign(update, { feed: UPDATE_FEED, key: UPDATE_KEY });
  const { ensureBuilt } = await import('../packages/research/build.mjs');
  ensureBuilt();
  const pkg = ['--package-path', 'swift/ThoughtKnotCore', '-c', 'release'];
  step('swift', ['build', ...pkg, '--product', PROGRAM]);
  const bin = step('swift', ['build', ...pkg, '--show-bin-path']);
  mkdirSync(out, { recursive: true });
  // the package manager leaves the updater's framework beside the program it built, or where it unpacked it
  const unpacked = 'swift/ThoughtKnotCore/.build/artifacts/sparkle/Sparkle/Sparkle.xcframework/macos-arm64_x86_64';
  const updater = [join(bin, UPDATER), join(ROOT, unpacked, UPDATER)].find((f) => existsSync(join(f, 'Versions')));
  if (!updater) throw new Error("The updater's framework was not found beside the program.");
  const app = assemble({
    updater,
    update,
    program: join(bin, PROGRAM),
    page: join(ROOT, 'packages/research/app/index.html'),
    bridge: join(ROOT, 'packages/research/native/store-bridge.js'),
    icon: join(ROOT, 'swift/icons/ThoughtKnot.icns'),
    version: JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version,
    out,
  });
  // the program finds the framework inside the app, where it was copied
  step('install_name_tool', ['-add_rpath', '@executable_path/../Frameworks', join(app, 'Contents', 'MacOS', PROGRAM)]);
  // a local signature, with no certificate: Apple silicon starts no program without one
  step('codesign', ['--force', '--deep', '--sign', '-', app]);
  step('codesign', ['--verify', '--deep', '--strict', app]);
  // one file to hand on, made the way that keeps the app whole
  step('ditto', ['-c', '-k', '--keepParent', app, `${app}.zip`]);
  console.log(`native-mac-app: made ${app} and its zip, with a local signature only`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((e) => {
    console.error(`native-mac-app: ${e.message}`);
    process.exit(1);
  });
}
