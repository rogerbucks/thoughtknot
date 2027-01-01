#!/usr/bin/env node
// Shows the Tier 2 recovery key once, and puts it into the Keychain of a new Mac.
// The key only ever travels through the terminal itself (/dev/tty), never stdout, arguments, files or MCP.
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { AppSettingsStore } from './app-settings.mjs';
import { EnvKeyProvider, MacOsKeychainProvider, createResearchKeyProvider, parseHexKey } from './key-ring.mjs';
import { resolveConfigDir, resolveDefaultVaultRoot } from './mcp-html.mjs';
import { Refusal } from './schema.mjs';
import { bringSpaces } from './space-bring.mjs';
import { appKeyId, appPlaces } from './space-keys.mjs';
import { KEY_PARTS, isPartOf, noteKeySaved, readAppKey, sayAppKey, withAppKey } from './space-recovery.mjs';
import { openResearchDb } from './sqlite-engine.mjs';

const USAGE =
  'Usage: node src/recovery-key.mjs show | store  [--vault <dir>], show --workspaces, or bring --backups <dir>';

/** Opens the terminal the person is typing in. Refuses when there is none, such as a script or a background job. */
export function openTerminal() {
  let fd;
  try {
    fd = fs.openSync('/dev/tty', 'r+');
  } catch {
    throw new Refusal(
      'privacy',
      'Run this yourself in a Terminal window: the recovery key is never sent anywhere else.',
    );
  }
  const stty = (flag) => execFileSync('stty', [flag], { stdio: [fd, 'ignore', 'ignore'] });
  return {
    write: (text) => fs.writeSync(fd, text),
    ask(prompt, { hidden = false } = {}) {
      fs.writeSync(fd, prompt);
      if (hidden) stty('-echo');
      try {
        const byte = Buffer.alloc(1);
        const bytes = [];
        while (fs.readSync(fd, byte, 0, 1, null) === 1 && byte[0] !== 10) bytes.push(byte[0]);
        return Buffer.from(bytes).toString('utf8').trim();
      } finally {
        if (hidden) {
          stty('echo');
          fs.writeSync(fd, '\n');
        }
      }
    },
    close: () => fs.closeSync(fd),
  };
}

/** Asks for a recovery key and returns a key provider for it. Spaces and dashes are ignored. */
export function askRecoveryKey(terminal) {
  const typed = terminal.ask('Tier 2 recovery key (typing stays hidden): ', { hidden: true });
  const key = parseHexKey(typed.replace(/[\s-]/g, ''), 'Recovery key');
  return new EnvKeyProvider({ keyHex: key.toString('hex') });
}

function assertOpensVault(vaultRoot, keyProvider) {
  const dbPath = path.join(vaultRoot, 'research.sqlite');
  openResearchDb({ dbPath, keyProvider, readonly: true }).close();
}

export function showRecoveryKey({ vaultRoot, keyProvider, terminal }) {
  assertOpensVault(vaultRoot, keyProvider);
  terminal.write(
    'This key opens every Tier 2 backup. Anyone who has it and a backup can read your research.\n' +
      'Write it on paper or save it in a password manager. Do not paste it into a chat or a note.\n',
  );
  if (terminal.ask('Type SHOW to see it: ') !== 'SHOW') return 'Cancelled. The key was not shown.';
  const key = keyProvider.getMasterKey({ createIfMissing: false });
  terminal.write(`\n${key.toString('hex').match(/.{8}/g).join('-')}\n\n`);
  key.fill(0);
  terminal.ask('Press Return when it is saved, then clear this window: ');
  return 'Done. Test it with the recovery drill in packages/thoughtknot/README.md.';
}

/** Stores a typed key in the Keychain after checking that it opens this vault. Never replaces a different key. */
export function storeRecoveryKey({ vaultRoot, keychain, terminal }) {
  const provider = askRecoveryKey(terminal);
  assertOpensVault(vaultRoot, provider);
  const key = provider.getMasterKey();
  const current = keychain.findMasterKey();
  try {
    if (current?.equals(key)) return 'The Keychain already holds this key.';
    if (current) {
      throw new Refusal(
        'conflict',
        'The Keychain holds a different Tier 2 key, which may be the only key to another vault. Nothing was changed.',
      );
    }
    keychain.storeMasterKey(key);
    return 'Stored in the Keychain. ThoughtKnot can now open this vault on this Mac.';
  } finally {
    key.fill(0);
    current?.fill(0);
  }
}

/** The other recovery key, for every workspace but the first one (space-recovery.mjs). */
export function showWorkspacesKey({ app, terminal }) {
  const [key, id] = withAppKey(app, (appKey) => [sayAppKey(appKey), appKeyId(appKey)]);
  terminal.write(
    'This is the recovery key of your workspaces. It opens every one but "My notes", and their backups.\n' +
      'Write it on paper or save it in a password manager. Do not paste it into a chat or a note.\n',
  );
  if (terminal.ask('Type SHOW to see it: ') !== 'SHOW') return 'Cancelled. The key was not shown.';
  terminal.write(`\n${key}\n\n`);
  const number = crypto.randomInt(1, KEY_PARTS + 1);
  const typed = terminal.ask(`Save it now. Then type part ${number} of the ${KEY_PARTS} after the W: `);
  if (!withAppKey(app, (appKey) => isPartOf(appKey, number, typed))) {
    return 'That is not the same, so it does not count as saved. Clear this window and try again.';
  }
  noteKeySaved(app, id);
  return 'Saved. Clear this window now.';
}

/** Brings the workspaces of another Mac here from the folder with its backups (space-bring.mjs). */
export function bringWorkspaces({ app, backupRoot, terminal }) {
  const oldKey = readAppKey(terminal.ask('Recovery key of the workspaces (typing stays hidden): ', { hidden: true }));
  try {
    const lines = bringSpaces(app, { backupRoot, oldKey });
    if (lines.length === 0) throw new Refusal('not_found', 'There are no backups of workspaces in this folder.');
    const bad = lines.filter((one) => !one.ok && !one.isHere);
    const good = lines.filter((one) => one.ok).length;
    const words = [
      `${good} of ${lines.length} workspaces were brought here. No assistant can use them until you say so.`,
      ...lines.filter((one) => !one.ok).map(({ code, reason }) => `  ${code}: ${reason}`),
      ...lines.flatMap(({ code, older = [] }) =>
        older.map(
          ({ half, made }) =>
            `  ${code}: the newest copy of its ${half} notes did not pass the check. The one from ` +
            `${made.slice(0, 16).replace('T', ' ')} UTC was brought, without what was written after it.`,
        ),
      ),
    ].join('\n');
    if (bad.length) throw new Refusal('unavailable', words);
    return words;
  } finally {
    oldKey.fill(0);
  }
}

export function runRecoveryKeyCli(argv, { env = process.env, homeDir = os.homedir() } = {}) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      vault: { type: 'string' },
      backups: { type: 'string' },
      workspaces: { type: 'boolean', default: false },
    },
  });
  const command = positionals[0];
  const isForWorkspaces = (command === 'show' && values.workspaces) || (command === 'bring' && values.backups);
  if (!isForWorkspaces && ((command !== 'show' && command !== 'store') || values.workspaces)) {
    throw new Refusal('schema', USAGE);
  }
  if (isForWorkspaces) {
    const app = appPlaces({ homeDir, env });
    const terminal = openTerminal();
    try {
      if (command === 'show') return showWorkspacesKey({ app, terminal });
      return bringWorkspaces({ app, backupRoot: path.resolve(values.backups), terminal });
    } finally {
      terminal.close();
    }
  }
  const settings = new AppSettingsStore({ configDir: resolveConfigDir(homeDir, env), homeDir });
  const vaultRoot = path.resolve(
    values.vault || settings.getSettings().resolvedVaultRoot || resolveDefaultVaultRoot(homeDir),
  );
  const terminal = openTerminal();
  try {
    if (command === 'show')
      return showRecoveryKey({ vaultRoot, keyProvider: createResearchKeyProvider({ env }), terminal });
    if (process.platform !== 'darwin') throw new Refusal('unavailable', 'store needs the macOS Keychain.');
    return storeRecoveryKey({ vaultRoot, keychain: new MacOsKeychainProvider(), terminal });
  } finally {
    terminal.close();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    console.log(runRecoveryKeyCli(process.argv.slice(2)));
  } catch (err) {
    console.error(err?.message || String(err));
    process.exitCode = 1;
  }
}
