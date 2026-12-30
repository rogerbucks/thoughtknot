#!/usr/bin/env node
// Seals plain research files left by earlier versions, and opens one captured original as a normal file.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { AppSettingsStore } from './app-settings.mjs';
import { resolveConfigDir, resolveDefaultVaultRoot } from './mcp-html.mjs';
import { Refusal } from './schema.mjs';
import { assertCliSetupReady } from './setup-repair.mjs';
import { StudioSqliteCoordinator, hasLocalResearchSqlite } from './sqlite-mission-adapter.mjs';
import { SqliteVaultStore } from './sqlite-vault-store.mjs';
import { readStoredFile, sealPlainResearchFiles } from './stored-files.mjs';

const USAGE = `Usage: node src/stored-files-cli.mjs seal [--apply] [--vault <dir>]
       node src/stored-files-cli.mjs open --source <sources id> --to <new file> [--vault <dir>]`;

function openOriginal(store, { source, to }) {
  if (!source || !to) throw new Refusal('schema', 'open needs --source <sources id> and --to <new file>.');
  const rel = store.get('research', 'sources', source)?.representations?.original;
  if (!rel) throw new Refusal('not_found', `No captured original for sources/${source}.`);
  const buf = readStoredFile(store, 'research', rel);
  if (!buf) throw new Refusal('not_found', `The original for sources/${source} is missing from the vault.`);
  fs.writeFileSync(path.resolve(to), buf, { mode: 0o600, flag: 'wx' });
  return `Wrote ${buf.length} bytes to ${path.resolve(to)}. This copy is not encrypted; delete it when you are done.`;
}

function sealFiles(store, { apply }) {
  const { count } = sealPlainResearchFiles(store, { apply });
  if (count === 0) return 'Every captured research file is already sealed.';
  return apply
    ? `Sealed ${count} file(s). Each copy was checked before its plain file was removed.`
    : `${count} plain file(s) would be sealed. Back up the vault and its key, then run again with --apply.`;
}

export function runStoredFilesCli(argv, { env = process.env, homeDir = os.homedir() } = {}) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      vault: { type: 'string' },
      source: { type: 'string' },
      to: { type: 'string' },
      apply: { type: 'boolean', default: false },
    },
  });
  const command = positionals[0];
  if (command !== 'seal' && command !== 'open') throw new Refusal('schema', USAGE);
  const configDir = resolveConfigDir(homeDir, env);
  const settings = new AppSettingsStore({ configDir, homeDir });
  const vaultRoot = values.vault || settings.getSettings().resolvedVaultRoot || resolveDefaultVaultRoot(homeDir);
  assertCliSetupReady({ vaultRoot, configDir, homeDir, env });
  if (!hasLocalResearchSqlite(vaultRoot)) throw new Refusal('not_found', `No research.sqlite in ${vaultRoot}.`);
  const coordinator = new StudioSqliteCoordinator({ vaultRoot, ownerRole: 'cli', env });
  try {
    const store = new SqliteVaultStore(vaultRoot, { coordinator, disablePrivate: true });
    return command === 'open' ? openOriginal(store, values) : sealFiles(store, values);
  } finally {
    coordinator.close();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    console.log(runStoredFilesCli(process.argv.slice(2)));
  } catch (err) {
    console.error(err?.message || String(err));
    process.exitCode = 1;
  }
}
