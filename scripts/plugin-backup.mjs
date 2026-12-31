// Takes and checks an encrypted backup of the live vault before a release is switched (#3327).
// It runs the app's own backup-cli.mjs, so both databases, their files and the wrapped private key are covered, and
// everything stays encrypted. It never prints a key, and it never opens the private database.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const BACKUP_DIR = path.join(os.homedir(), '.thoughtknot', 'release-backups');
const KEEP = 10;
const SET_NAME = /^release-\d{8}T\d{9}Z$/;
const CLI = path.join('packages', 'thoughtknot', 'src', 'backup-cli.mjs');

export function runCli(releaseDir, args, env) {
  const cli = [path.join(releaseDir, CLI), ...args, '--json'];
  // No cap on the output: checking a copy lists every stored file.
  const done = spawnSync(process.execPath, cli, { encoding: 'utf8', env, maxBuffer: Infinity });
  if (done.signal) return { ok: false, summary: 'it was interrupted.' };
  try {
    return { ok: done.status === 0, ...JSON.parse(done.stdout) };
  } catch {
    const lines = (done.stderr || '').trim().split('\n');
    const why = lines.find((line) => /(Error|Refusal)\b.*:/.test(line)) || lines.at(-1) || `exit ${done.status}`;
    return { ok: false, summary: why.trim() };
  }
}

function copyAndCheck(releaseDir, vault, setDir, env, withoutSpaces) {
  const made = runCli(releaseDir, ['--once', '--vault', vault, '--backup-dir', setDir], {
    ...env,
    // This copy can be deleted again, so the app must not take it for the last good one.
    THOUGHTKNOT_BACKUP_SET: '1',
  });
  if (!made.results) throw new Error(made.summary);
  const snapshots = [];
  for (const [name, result] of Object.entries(made.results)) {
    const exists = fs.existsSync(path.join(vault, `${name}.sqlite`));
    if ((exists || result?.isLost) && !result?.snapshot) throw new Error(result?.reason || `${name} was skipped.`);
    if (result?.snapshot) snapshots.push(path.join(setDir, result.snapshot));
  }
  // The other workspaces (#3553). They are in the same set, and each was opened after it was copied.
  for (const { code, ok, reason, snapshots: copies } of made.spaces ?? []) {
    if (ok) snapshots.push(...copies);
    else if (!code) throw new Error(`the list of workspaces has a problem. ${reason}`);
    else if (!withoutSpaces.includes(code)) {
      throw new Error(
        `workspace ${code} has a problem. ${reason} To go on without it, add --without-workspace ${code}.`,
      );
    }
  }
  if (!snapshots.length) throw new Error(`there is no database in ${vault}.`);
  for (const snapshot of snapshots) {
    const checked = runCli(releaseDir, ['verify', '--from', snapshot], env);
    if (!checked.ok || !checked.verified) throw new Error(`the copy did not pass its check. ${checked.summary}`);
  }
  const inSpaces = (what) => (made.spaces ?? []).reduce((sum, one) => sum + (one[what] || 0), 0);
  return {
    vault,
    snapshots,
    missingFiles: (made.results.research?.missingStoredFiles?.length || 0) + inSpaces('missingFiles'),
    unsealedFiles: (made.results.private?.unsealedFilesSkipped || 0) + inSpaces('unsealedFiles'),
  };
}

/** Each backup is a set of its own, so a failed attempt never costs an earlier good one. */
function pruneSets(backupDir, justMade) {
  // With a clock that was ahead once, the new one is not the last by name.
  const others = fs.readdirSync(backupDir).filter((name) => SET_NAME.test(name) && name !== justMade);
  for (const old of others.sort().slice(0, 1 - KEEP))
    fs.rmSync(path.join(backupDir, old), { recursive: true, force: true });
}

/**
 * Backs up the vault with the code in `releaseDir`, then checks each copy. Throws unless every database that exists
 * was copied and checked. `vaultRoot` is the vault the web service names; without one it uses the default, so this does
 * too, whatever the Terminal's own settings say. Returns null when the default vault does not exist yet.
 */
export function backupVault(
  releaseDir,
  { vaultRoot = '', backupDir = BACKUP_DIR, env = process.env, withoutSpaces = [] } = {},
) {
  const vault = (vaultRoot || '~/.thoughtknot/vault').replace(/^~(?=\/|$)/, () => os.homedir());
  if (!vaultRoot && !fs.existsSync(vault)) return null;
  const setDir = path.join(backupDir, `release-${new Date().toISOString().replace(/[-:.]/g, '')}`);
  try {
    if (!fs.existsSync(vault)) throw new Error(`there is no vault at ${vault}.`);
    fs.mkdirSync(setDir, { recursive: true, mode: 0o700 });
    const saved = copyAndCheck(releaseDir, vault, setDir, env, withoutSpaces);
    pruneSets(backupDir, path.basename(setDir));
    return saved;
  } catch (err) {
    fs.rmSync(setDir, { recursive: true, force: true });
    throw new Error(`The vault could not be backed up, so nothing was updated: ${err.message}`, { cause: err });
  }
}
