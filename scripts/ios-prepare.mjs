#!/usr/bin/env node
// Gets the generated iPhone project ready for an App Store or TestFlight build. `packages/app/src-tauri/gen/` is made
// by `cargo tauri ios init` and is not committed, so these steps run again before every build:
//
// 1. App icons. Apple rejects an App Store icon that has an alpha channel (ITMS-90717), and iOS rounds the corners
//    itself. So the iPhone icons are drawn from the site's icon as a full square. `cargo tauri icon` makes every size.
//    Each one is then flattened onto the icon's purple and written back with no alpha channel. Desktop and website
//    icons are left as they are.
// 2. Privacy manifest. `packages/app/src-tauri/ios/PrivacyInfo.xcprivacy` is copied into the app's folder, which
//    project.yml already bundles.
// 3. Build number. Every upload needs a higher CFBundleVersion than the last. So the build number is the count of
//    commits on the checked-out branch, which only grows along main. It goes to Tauri as `bundle.iOS.bundleVersion`.
//
// Usage:
//   node scripts/ios-prepare.mjs             do steps 1 and 2, and print the build number.
//   node scripts/ios-prepare.mjs --build     also run `cargo tauri ios build` for app-store-connect with that number.
//   node scripts/ios-prepare.mjs --upload   also upload the built .ipa to TestFlight with `xcrun altool`. Implies --build.
//   add --root DIR                           to work on another checkout, such as the main one from a worktree.
//                                            Only the checkout that ran `ios init` has gen/.
// --build puts /usr/bin first on PATH, for Apple's rsync, then rustup's Rust. Homebrew's Rust has no iOS targets,
// so it must not come first. Needs `rustup component add llvm-tools`.
// --upload reads the App Store Connect API key from 1Password at run time, with the `op` CLI. Set THOUGHTKNOT_ASC_OP_ITEM
// to an op reference to the item, such as `op://Vault/Item`; its fields `key id`, `issuer id` and `private key` are read.
// The key is written to a 0600 file in a fresh 0700 temp folder for altool only, and both are deleted afterwards. The key
// and the IDs are never printed or put in the repo. If the variable is unset, nothing is built.
import { execFileSync, spawnSync } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { deflateSync, inflateSync } from 'node:zlib';

const HERE = join(dirname(fileURLToPath(import.meta.url)), '..');

/** The purple behind the site's icon, as [r, g, b]. */
export const ICON_BACKGROUND = [0x4b, 0x32, 0xc3];

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const CHANNELS = { 0: 1, 2: 3, 4: 2, 6: 4 };

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

function paeth(left, up, upLeft) {
  const estimate = left + up - upLeft;
  const toLeft = Math.abs(estimate - left);
  const toUp = Math.abs(estimate - up);
  const toUpLeft = Math.abs(estimate - upLeft);
  if (toLeft <= toUp && toLeft <= toUpLeft) return left;
  return toUp <= toUpLeft ? up : upLeft;
}

/** Reads an 8-bit, non-interlaced PNG into its width, height, channel count and unfiltered pixel bytes. */
export function readPng(file) {
  if (!file.subarray(0, 8).equals(SIGNATURE)) throw new Error('not a PNG file');
  let offset = 8;
  let header;
  const data = [];
  while (offset < file.length) {
    const length = file.readUInt32BE(offset);
    const type = file.toString('latin1', offset + 4, offset + 8);
    const body = file.subarray(offset + 8, offset + 8 + length);
    if (type === 'IHDR') header = body;
    if (type === 'IDAT') data.push(body);
    offset += 12 + length;
  }
  if (!header) throw new Error('PNG has no IHDR chunk');
  const width = header.readUInt32BE(0);
  const height = header.readUInt32BE(4);
  const [depth, colour, , , interlace] = header.subarray(8, 13);
  const channels = CHANNELS[colour];
  if (depth !== 8 || !channels || interlace !== 0) {
    throw new Error(`unsupported PNG: depth ${depth}, colour type ${colour}, interlace ${interlace}`);
  }
  const raw = inflateSync(Buffer.concat(data));
  const stride = width * channels;
  const pixels = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x += 1) {
      const left = x >= channels ? pixels[y * stride + x - channels] : 0;
      const up = y > 0 ? pixels[(y - 1) * stride + x] : 0;
      const upLeft = x >= channels && y > 0 ? pixels[(y - 1) * stride + x - channels] : 0;
      const predictor = [0, left, up, (left + up) >> 1, paeth(left, up, upLeft)][filter];
      if (predictor === undefined) throw new Error(`unknown PNG filter ${filter}`);
      pixels[y * stride + x] = (line[x] + predictor) & 0xff;
    }
  }
  return { width, height, channels, pixels };
}

/** Writes 8-bit RGB pixels as a PNG with no alpha channel. */
export function writeRgbPng(width, height, rgb) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const stride = width * 3;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) rgb.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  return Buffer.concat([
    SIGNATURE,
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** Flattens a PNG onto a solid background and returns it as an RGB PNG with no alpha channel. */
export function flattenPng(file, background = ICON_BACKGROUND) {
  const { width, height, channels, pixels } = readPng(file);
  const rgb = Buffer.alloc(width * height * 3);
  for (let index = 0; index < width * height; index += 1) {
    const pixel = pixels.subarray(index * channels, (index + 1) * channels);
    const colour = channels >= 3 ? [pixel[0], pixel[1], pixel[2]] : [pixel[0], pixel[0], pixel[0]];
    const alpha = channels === 4 ? pixel[3] : channels === 2 ? pixel[1] : 255;
    for (let part = 0; part < 3; part += 1) {
      rgb[index * 3 + part] = Math.round((colour[part] * alpha + background[part] * (255 - alpha)) / 255);
    }
  }
  return writeRgbPng(width, height, rgb);
}

/** The build number for this checkout: the number of commits on HEAD, as a string. */
export function buildNumber(cwd = HERE) {
  return execFileSync('git', ['rev-list', '--count', 'HEAD'], { cwd, encoding: 'utf8' }).trim();
}

// The icon and privacy manifest come from this script's own checkout; the project they go into, from --root's.
function paths(root) {
  return {
    apple: join(root, 'packages', 'app', 'src-tauri', 'gen', 'apple'),
    iconSource: join(HERE, 'site', 'icon.svg'),
    privacy: join(HERE, 'packages', 'app', 'src-tauri', 'ios', 'PrivacyInfo.xcprivacy'),
  };
}

/**
 * PATH for the iPhone build: /usr/bin (Apple's rsync), then rustup's toolchain folder, then Cargo's own folder (where
 * `cargo install tauri-cli` puts `cargo-tauri`), then the rest.
 */
export function buildPath(rest, rustupBin, cargoBin) {
  return ['/usr/bin', rustupBin, cargoBin, rest].filter(Boolean).join(':');
}

/** Where rustup may be when it is not on PATH: Homebrew on Apple silicon and on Intel, and Cargo's own folder. */
export function rustupSearchPath(rest, home) {
  return ['/opt/homebrew/opt/rustup/bin', '/usr/local/opt/rustup/bin', join(home, '.cargo', 'bin'), rest]
    .filter(Boolean)
    .join(':');
}

/** The folder holding rustup's rustc, which has the iOS targets. */
function rustupBin() {
  try {
    const env = { ...process.env, PATH: rustupSearchPath(process.env.PATH, homedir()) };
    return dirname(execFileSync('rustup', ['which', 'rustc'], { encoding: 'utf8', env }).trim());
  } catch {
    throw new Error('rustup is not installed, and the iOS build needs its Rust targets');
  }
}

/** The environment for every cargo call, so a plain shell finds rustup's Rust and `cargo tauri`. */
function cargoEnv() {
  return { ...process.env, PATH: buildPath(process.env.PATH, rustupBin(), join(homedir(), '.cargo', 'bin')) };
}

function prepareIcons(apple, iconSource) {
  const appIcons = join(apple, 'Assets.xcassets', 'AppIcon.appiconset');
  const out = mkdtempSync(join(tmpdir(), 'ios-icons-'));
  try {
    execFileSync('cargo', ['tauri', 'icon', iconSource, '-o', out, '--ios-color', '#4b32c3'], {
      stdio: 'ignore',
      env: cargoEnv(),
    });
    const made = readdirSync(join(out, 'ios')).filter((name) => name.endsWith('.png'));
    for (const name of made) writeFileSync(join(appIcons, name), flattenPng(readFileSync(join(out, 'ios', name))));
    return made.length;
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
}

// A PEM block of any label: its BEGIN line, the body, and an END line with the same label.
const PEM_BLOCK = /^\s*-----BEGIN ([A-Z0-9 ]+)-----([\s\S]*?)-----END \1-----\s*$/;

/**
 * The key as a standard PEM block, from whatever 1Password gave back (often the whole .p8 on one line): the key's own
 * BEGIN and END lines are kept as they came, and the base64 body between them is rewrapped at 64 characters. Throws,
 * without quoting the text, if the lines are missing or unmatched, or the body is empty or not base64.
 */
export function rebuildPem(text) {
  const block = PEM_BLOCK.exec(String(text));
  if (!block) throw new Error('the private key needs its BEGIN and END lines: paste the whole .p8 file');
  const [, label, raw] = block;
  const body = raw.replace(/\s+/g, '');
  if (!body) throw new Error('the private key is empty');
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(body)) throw new Error('the private key is not base64');
  return `-----BEGIN ${label}-----\n${body.match(/.{1,64}/g).join('\n')}\n-----END ${label}-----\n`;
}

/** The op reference to the App Store Connect item, from THOUGHTKNOT_ASC_OP_ITEM. Throws a one-line message if unset. */
export function uploadItem(env) {
  const ref = (env.THOUGHTKNOT_ASC_OP_ITEM ?? '').trim();
  if (!ref) throw new Error('--upload needs THOUGHTKNOT_ASC_OP_ITEM set to an op reference such as op://Vault/Item');
  return ref.replace(/\/+$/, '');
}

/** Reads the key id, issuer id and private key (as a PEM) from 1Password. `readOp(reference)` returns a field's text. */
export function readCredentials(ref, readOp) {
  const field = (name) => {
    let value;
    try {
      value = readOp(`${ref}/${name}`);
    } catch {
      throw new Error(`op could not read the "${name}" field of the App Store Connect item`);
    }
    return String(value ?? '').trim();
  };
  const keyId = field('key id');
  const issuerId = field('issuer id');
  const privateKey = rebuildPem(field('private key'));
  if (!/^[A-Za-z0-9]+$/.test(keyId)) throw new Error('the "key id" field is empty or not a plain key id');
  if (!issuerId) throw new Error('the "issuer id" field is empty');
  return { keyId, issuerId, privateKey };
}

/** The `xcrun` arguments that upload an .ipa. The key is named by file only. */
export function altoolArgs(ipa, { keyId, issuerId }, keyFile) {
  return [
    'altool',
    '--upload-app',
    '-f',
    ipa,
    '-t',
    'ios',
    '--api-key',
    keyId,
    '--api-issuer',
    issuerId,
    '--p8-file-path',
    keyFile,
  ];
}

/**
 * Uploads the .ipa with altool. The key goes to `AuthKey_<keyId>.p8` (0600) in a fresh 0700 temp folder, and both are
 * deleted afterwards whether altool succeeds or not. `run(command, args)` returns the exit code. Throws if it is not 0.
 */
export function uploadIpa(ipa, credentials, run, tmp = tmpdir()) {
  const dir = mkdtempSync(join(tmp, 'ios-upload-'));
  try {
    chmodSync(dir, 0o700);
    const keyFile = join(dir, `AuthKey_${credentials.keyId}.p8`);
    writeFileSync(keyFile, credentials.privateKey, { mode: 0o600 });
    chmodSync(keyFile, 0o600);
    const code = run('xcrun', altoolArgs(ipa, credentials, keyFile));
    if (code !== 0) throw new Error(`altool failed with exit code ${code}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Runs a command with its output passed through; returns its exit code (null if it was killed by a signal). */
function runInherited(command, args, options = {}) {
  return spawnSync(command, args, { stdio: 'inherit', ...options }).status;
}

/** Reads one 1Password field. Its stderr is not passed through. */
function readOpField(reference) {
  return execFileSync('op', ['read', reference], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
}

function buildApp(root, build) {
  const config = JSON.stringify({ bundle: { iOS: { bundleVersion: build } } });
  execFileSync('cargo', ['tauri', 'ios', 'build', '--export-method', 'app-store-connect', '--config', config], {
    cwd: join(root, 'packages', 'app'),
    env: cargoEnv(),
    stdio: 'inherit',
  });
}

/** Where `cargo tauri ios build` leaves the .ipa. */
export function ipaPath(root) {
  return join(paths(root).apple, 'build', 'arm64', 'ThoughtKnot.ipa');
}

/** Everything `main` touches outside itself, so a test can swap it. */
const REAL = {
  env: process.env,
  prepare: prepareIcons,
  copy: copyFileSync,
  buildNumber,
  buildApp,
  readOp: readOpField,
  run: runInherited,
  exists: existsSync,
};

export function main(args, deps = {}) {
  const d = { ...REAL, ...deps };
  const upload = args.includes('--upload');
  // The credentials are checked first, so a missing setting stops the run before anything is built.
  const ref = upload ? uploadItem(d.env) : undefined;
  const rootAt = args.indexOf('--root');
  const root = rootAt === -1 ? HERE : args[rootAt + 1];
  const { apple, iconSource, privacy } = paths(root);
  if (!d.exists(apple)) throw new Error(`no iPhone project at ${apple}: run \`cargo tauri ios init\` first`);
  const credentials = upload ? readCredentials(ref, d.readOp) : undefined;
  const icons = d.prepare(apple, iconSource);
  d.copy(privacy, join(apple, 'thoughtknot-app_iOS', 'PrivacyInfo.xcprivacy'));
  const build = d.buildNumber(root);
  console.log(`ios-prepare: ${icons} icons with no alpha, privacy manifest copied, build number ${build}`);
  if (args.includes('--build') || upload) d.buildApp(root, build);
  if (upload) {
    const ipa = ipaPath(root);
    if (!d.exists(ipa)) throw new Error(`the build left no .ipa at ${ipa}`);
    uploadIpa(ipa, credentials, d.run);
    console.log('ios-prepare: uploaded to App Store Connect');
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(`ios-prepare: ${error.message}`);
    process.exit(1);
  }
}
