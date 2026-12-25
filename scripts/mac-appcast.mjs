#!/usr/bin/env node
// Writes the feed a published Mac app reads to find a newer build (packages/research/spec/64-native-apps.md,
// "Updates"). First it checks the build's signature against the public key inside that very app. A build signed with
// another key would be refused by every installed app, so no feed is written for one.
// It holds no key and signs nothing: the Mac app workflow signs in a job of its own, which runs none of this.
//
// Usage: node scripts/mac-appcast.mjs --zip <file> --signature <text> --plist <Info.plist> --url <address> --out <file>
import { createPublicKey, verify } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const xml = (text) =>
  String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The text of one key of an Info.plist this repository writes. Empty when it is not there. */
export function plistText(plist, key) {
  const found = new RegExp(`<key>${key}</key>\\s*<string>([^<]*)</string>`).exec(plist);
  return found ? found[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&') : '';
}

/**
 * Whether a signature over a file was made with the private half of a public update key.
 * @param {Uint8Array} file the file's bytes
 * @param {string} signature the signature, in base64, as the signing tool prints it
 * @param {string} key the public key, in base64, as the app's Info.plist holds it
 * @returns {boolean}
 */
export function signedBy(file, signature, key) {
  const raw = Buffer.from(String(key), 'base64');
  const sig = Buffer.from(String(signature), 'base64');
  if (raw.length !== 32 || sig.length !== 64) return false;
  // the 32 bytes of an Ed25519 public key, in the wrapping the crypto library reads
  const der = Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), raw]);
  try {
    return verify(null, file, createPublicKey({ key: der, format: 'der', type: 'spki' }), sig);
  } catch {
    return false;
  }
}

/**
 * The feed: one build, the newest. An installed app takes it only when its number is higher than its own.
 * @param {{ version: string, build: string, url: string, signature: string, length: number, minimum: string,
 *   date: Date }} item
 * @returns {string}
 */
export function appcast({ version, build, url, signature, length, minimum, date }) {
  if (!/^https:\/\/[^\s<>"]+$/.test(url)) throw new Error('The build must be downloaded over https.');
  if (!/^\d+(\.\d+){0,2}$/.test(build)) throw new Error(`The build's number must be numbers, and is "${build}".`);
  if (!Number.isInteger(length) || length <= 0) throw new Error('The build has no size.');
  if (Buffer.from(String(signature), 'base64').length !== 64) throw new Error('The build has no signature.');
  return [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<rss version="2.0" xmlns:sparkle="http://www.andymatuschak.org/xml-namespaces/sparkle">',
    '  <channel>',
    '    <title>ThoughtKnot</title>',
    '    <item>',
    `      <title>${xml(version)} (${xml(build)})</title>`,
    `      <pubDate>${date.toUTCString()}</pubDate>`,
    `      <sparkle:version>${xml(build)}</sparkle:version>`,
    `      <sparkle:shortVersionString>${xml(version)}</sparkle:shortVersionString>`,
    `      <sparkle:minimumSystemVersion>${xml(minimum)}</sparkle:minimumSystemVersion>`,
    `      <enclosure url="${xml(url)}" sparkle:edSignature="${xml(signature)}" length="${length}" type="application/octet-stream" />`,
    '    </item>',
    '  </channel>',
    '</rss>',
    '',
  ].join('\n');
}

/**
 * The feed for a signed build, or an error when the build is not signed for the key inside its own app.
 * @param {{ zip: Uint8Array, signature: string, plist: string, url: string, date: Date }} parts
 * @returns {string}
 */
export function feedFor({ zip, signature, plist, url, date }) {
  const key = plistText(plist, 'SUPublicEDKey');
  if (!key) throw new Error('The app holds no public update key, so it would take no update.');
  if (!signedBy(zip, signature, key)) {
    throw new Error("The build is not signed for the app's own update key. No feed is written.");
  }
  return appcast({
    version: plistText(plist, 'CFBundleShortVersionString'),
    build: plistText(plist, 'CFBundleVersion'),
    minimum: plistText(plist, 'LSMinimumSystemVersion'),
    url,
    signature: signature.trim(),
    length: zip.length,
    date,
  });
}

function main(argv) {
  const value = (flag) => {
    const at = argv.indexOf(flag);
    if (at < 0 || !argv[at + 1]) throw new Error(`${flag} is missing.`);
    return argv[at + 1];
  };
  const text = feedFor({
    zip: readFileSync(value('--zip')),
    signature: value('--signature'),
    plist: readFileSync(value('--plist'), 'utf8'),
    url: value('--url'),
    date: new Date(),
  });
  writeFileSync(value('--out'), text);
  console.log(`mac-appcast: the build is signed for the app's own key; wrote ${value('--out')}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main(process.argv.slice(2));
  } catch (e) {
    console.error(`mac-appcast: ${e.message}`);
    process.exit(1);
  }
}
