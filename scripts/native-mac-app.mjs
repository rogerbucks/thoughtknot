#!/usr/bin/env node
// Makes the research app's Mac app: a folder macOS opens with a double click (packages/research/spec/64-native-apps.md).
// It holds the Mac window of swift/ThoughtKnotCore, the built page and the bridge script. No Xcode project is used.
// The app runs on made-up data kept in a store file of its own. It is not signed with a certificate here.
// macOS gives it a local signature, which lets it start on the Mac that built it.
//
// Usage: node scripts/native-mac-app.mjs [--out <folder>]     (on a Mac; the default folder is dist/native)
import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

/** The app's name, as Finder shows it. */
export const APP_NAME = 'ThoughtKnot';
/** The app's id, the same on the iPhone. Roger chose the name and the id on 25 Dec 2026. */
export const APP_ID = 'app.thoughtknot';
/** The program inside the app: the executable product of swift/ThoughtKnotCore. */
export const PROGRAM = 'ThoughtKnotMac';

const xml = (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * The app's Info.plist: what macOS reads to name the app, find its program and show its icon.
 * @param {string} version the app's version, as package.json has it
 * @returns {string}
 */
export function infoPlist(version) {
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`The version must be three numbers, and is "${version}".`);
  const rows = [
    ['CFBundleName', APP_NAME],
    ['CFBundleDisplayName', APP_NAME],
    ['CFBundleIdentifier', APP_ID],
    ['CFBundleExecutable', PROGRAM],
    ['CFBundleIconFile', 'icon'],
    ['CFBundlePackageType', 'APPL'],
    ['CFBundleInfoDictionaryVersion', '6.0'],
    ['CFBundleShortVersionString', version],
    ['CFBundleVersion', version],
    ['LSMinimumSystemVersion', '14.0'],
    ['NSPrincipalClass', 'NSApplication'],
  ];
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0">',
    '<dict>',
    ...rows.map(([key, value]) => `  <key>${key}</key>\n  <string>${xml(value)}</string>`),
    '  <key>NSHighResolutionCapable</key>\n  <true/>',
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
 * @param {{ program: string, page: string, bridge: string, icon: string, version: string, out: string }} parts
 * @returns {string} the app's folder
 */
export function assemble({ program, page, bridge, icon, version, out }) {
  for (const [what, file] of Object.entries({ program, page, bridge, icon })) {
    if (!existsSync(file)) throw new Error(`The ${what} is missing: ${file}`);
    if (readFileSync(file).length === 0) throw new Error(`The ${what} is empty: ${file}`);
  }
  const plist = infoPlist(version);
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
  const at = argv.indexOf('--out');
  const out = at >= 0 && argv[at + 1] ? argv[at + 1] : join(ROOT, 'dist', 'native');
  const { ensureBuilt } = await import('../packages/research/build.mjs');
  ensureBuilt();
  const pkg = ['--package-path', 'swift/ThoughtKnotCore', '-c', 'release'];
  step('swift', ['build', ...pkg, '--product', PROGRAM]);
  const bin = step('swift', ['build', ...pkg, '--show-bin-path']);
  mkdirSync(out, { recursive: true });
  const app = assemble({
    program: join(bin, PROGRAM),
    page: join(ROOT, 'packages/research/app/index.html'),
    bridge: join(ROOT, 'packages/research/native/store-bridge.js'),
    icon: join(ROOT, 'swift/icons/ThoughtKnot.icns'),
    version: JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version,
    out,
  });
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
