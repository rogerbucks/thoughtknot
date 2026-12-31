#!/usr/bin/env node
// Proves that the newest backup really comes back (#3537). It restores it to a new folder of its own, opens the copy as
// the app would, reads every file in it, and compares the counts with the ones that were written down at backup time.
// The vault is only read, and the copy goes away again. It prints counts, never a title or a word from a note.
//   npm run practise-restore
//   npm run practise-restore -- --recovery-key   type the key from your password manager, as on a new Mac
//   npm run practise-restore -- --from <folder>  a backup from somewhere else, such as another disk
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { readJob } from './background-jobs.mjs';
import { countVault } from './backup-counts.mjs';
import { restoreVaultBackup } from './backup-restore.mjs';
import { isPrivateKeyMissing } from './crypto-vault.mjs';
import { createResearchKeyProvider } from './key-ring.mjs';
import { resolveDefaultVaultRoot } from './mcp-html.mjs';
import { askRecoveryKey, openTerminal } from './recovery-key.mjs';
import { Refusal } from './schema.mjs';
import { openResearchDb } from './sqlite-engine.mjs';
import { SEALED_SUFFIX, listStoredFiles, unsealResearchFile } from './stored-files.mjs';
import { listVaultBackups } from './vault-backup.mjs';

const TIERS = { research: 'tier2_research', private: 'tier1_private' };
const WORDS = { notes: 'notes', drawings: 'drawings', files: 'files', history: 'changes in the history' };

/** The backup job runs every 6 hours while the Mac is awake, so two days without one means that it stopped. */
const OLD_MS = 48 * 3_600_000;
/** A backup without its list may still be on its way for this long. */
const BUSY_MS = 3_600_000;

/** Nothing was tested, so it says nothing about the backup. */
class NotTested extends Refusal {}

const readDirs = (dir) =>
  fs.existsSync(dir)
    ? fs
        .readdirSync(dir, { withFileTypes: true })
        .filter((one) => one.isDirectory())
        .map((one) => path.join(dir, one.name))
    : [];

const isListed = (dir) => {
  try {
    return Boolean(JSON.parse(fs.readFileSync(path.join(dir, 'backup-manifest.json'), 'utf8')).created_at);
  } catch {
    return false;
  }
};

/**
 * The newest backup of each part of the vault, and in `broken` the parts that have a later one without a readable list.
 * An install makes a set of its own, in a folder for each. `folders` may also name one backup itself.
 */
export function findNewest(folders, now = Date.now()) {
  const all = [...new Set(folders.flatMap((root) => [path.dirname(root), root, ...readDirs(root)]))];
  const isAsked = (dir) => folders.some((root) => dir === root || dir.startsWith(root + path.sep));
  const newest = { broken: [] };
  for (const [part, tier] of Object.entries(TIERS)) {
    const [found] = all
      .flatMap((root) =>
        listVaultBackups(root, { tier }).snapshots.map((one) => ({ ...one, dir: path.join(root, one.name) })),
      )
      .filter((one) => isAsked(one.dir))
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    if (found) newest[part] = found;
    const isLater = (dir) => {
      const made = fs.statSync(dir).mtimeMs;
      return made > Date.parse(found?.createdAt || 0) && now - made > BUSY_MS;
    };
    const unlisted = all
      .flatMap(readDirs)
      .filter((dir) => path.basename(dir).startsWith(`${part}-`) && isAsked(dir) && !isListed(dir));
    if (unlisted.some(isLater)) newest.broken.push(part);
  }
  return newest;
}

function sizeOf(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true, recursive: true }).filter((one) => one.isFile());
  return entries.reduce((sum, one) => sum + fs.statSync(path.join(one.parentPath, one.name)).size, 0);
}

function assertRoom(at, backups) {
  const needed = backups.reduce((sum, one) => sum + sizeOf(one.dir), 0) * 1.2;
  const { bavail, bsize } = fs.statfsSync(at);
  if (bavail * bsize < needed) {
    throw new NotTested('precondition', `The practice needs ${Math.ceil(needed / 1e6)} MB of free space on this disk.`);
  }
}

/** Opens the copy the way the app does, which also updates an older one, and reads each file with the vault's key. */
function openCopy(copy, keyProvider) {
  const dbPath = path.join(copy, 'research.sqlite');
  const asSaved = openResearchDb({ dbPath, keyProvider, readonly: true });
  let counts;
  try {
    counts = countVault(asSaved);
  } finally {
    asSaved.close();
  }
  const db = openResearchDb({ dbPath, keyProvider });
  try {
    const zone = path.join(copy, 'research');
    for (const rel of listStoredFiles(zone)) {
      if (rel.endsWith(SEALED_SUFFIX)) unsealResearchFile(path.join(zone, rel), db.subkeys.blobKey, rel);
    }
    return counts;
  } finally {
    db.close();
  }
}

/** Copies of runs that were stopped half-way. One that you chose to keep has another name. */
function clearOldCopies(practiceRoot) {
  for (const dir of readDirs(practiceRoot)) {
    const pid = Number(/^practice-restore-(\d+)-/.exec(path.basename(dir))?.[1]);
    if (!pid) continue;
    try {
      process.kill(pid, 0);
    } catch (err) {
      if (err.code === 'ESRCH') fs.rmSync(dir, { recursive: true, force: true });
    }
  }
}

/** Says what went wrong without the message of the error, because that can hold the name of a file. */
function inPlainWords(err) {
  if (err instanceof NotTested) return err;
  if (err.code === 'ENOSPC' || err.code === 'unavailable') return new NotTested('unavailable', 'The disk is full.');
  if (err.code === 'auth') return new Refusal('auth', 'This key does not open the backup.');
  if (err.code === 'corrupt') return new Refusal('corrupt', 'The backup is damaged, or a part of it is missing.');
  if (/^sealed_/.test(err.code)) return new Refusal(err.code, 'A file in the backup does not open with this key.');
  return new Refusal('unknown', `The backup did not come back (${/^\w+$/.test(err.code) ? err.code : 'no code'}).`);
}

/** The newest backup can come from an install, and then says nothing about the job that makes them every day. */
function whyNotJob(folder, now) {
  if (!fs.existsSync(folder)) {
    return `The folder of the backup job is not there, so this tested another copy. If ${folder} is on another disk, connect it and try again.`;
  }
  const { research } = findNewest([folder], now);
  if (research && now - Date.parse(research.createdAt) <= OLD_MS) return '';
  return 'The backup job has made no backup in two days. This tested one that an install made.';
}

/** Everything that a plain PASS would hide. `vault` is only known when these are the backups of this Mac. */
function findIssues({ newest, vault, jobFolder, isJobOff, missing, now }) {
  const { research, private: own, broken } = newest;
  const isOld = (one) => vault && now - Date.parse(one.createdAt) > OLD_MS;
  const hasPrivate = vault && (fs.existsSync(path.join(vault, 'private.sqlite')) || isPrivateKeyMissing(vault));
  const manifest = own ? JSON.parse(fs.readFileSync(path.join(own.dir, 'backup-manifest.json'), 'utf8')) : {};
  const hasFiles = Boolean(
    JSON.parse(fs.readFileSync(path.join(research.dir, 'backup-manifest.json'), 'utf8')).stored_files,
  );
  return [
    broken.includes('research') && 'A newer backup of your notes is damaged, so this tested the one before it.',
    broken.includes('private') && 'A newer backup of your private notes is damaged.',
    isOld(research) && 'This backup is more than two days old. The backup job may have stopped.',
    !isOld(research) && jobFolder && whyNotJob(jobFolder, now),
    isJobOff && 'The backup job is off, so no new backups are made by themselves. Open "Check my app" to see more.',
    !hasFiles && 'This older backup holds your notes, but not your files.',
    hasFiles && missing > 0 && `${missing} file(s) were already missing from the vault when the backup was made.`,
    hasPrivate && !own && 'You have private notes, but there is no backup of them.',
    own && isOld(own) && !isOld(research) && 'The backup of your private notes is more than two days old.',
    own && !manifest.vault_key_file && 'The backup of your private notes has no key file, so it can never be opened.',
    manifest.unsealed_files_skipped > 0 &&
      `${manifest.unsealed_files_skipped} private file(s) are not encrypted, so the backup left them out.`,
  ].filter(Boolean);
}

/** Restores the newest backup into a new folder in `practiceRoot`, and tests it. The caller removes `copy`. */
export function practiseRestore({
  folders,
  practiceRoot,
  keyProvider,
  vault = '',
  jobFolder = '',
  isJobOff = false,
  now = Date.now(),
}) {
  const newest = findNewest(folders, now);
  if (!newest.research) {
    throw new Refusal('not_found', `There is no backup of your notes that can be read in ${folders.join(' or ')}.`);
  }
  try {
    keyProvider.getMasterKey({ createIfMissing: false }).fill(0);
  } catch {
    throw new NotTested('auth', 'The key could not be read. Unlock your Mac’s Keychain, or add "-- --recovery-key".');
  }
  fs.mkdirSync(practiceRoot, { recursive: true, mode: 0o700 });
  clearOldCopies(practiceRoot);
  assertRoom(practiceRoot, [newest.research, newest.private].filter(Boolean));
  const copy = fs.mkdtempSync(path.join(practiceRoot, `practice-restore-${process.pid}-`));
  try {
    const { missingStoredFiles } = restoreVaultBackup(newest.research.dir, copy, { keyProvider });
    if (newest.private) restoreVaultBackup(newest.private.dir, copy, { overwrite: true });
    const counts = openCopy(copy, keyProvider);
    const expected = newest.research.counts;
    const wrong = expected ? Object.keys(WORDS).filter((what) => counts[what] !== expected[what]) : [];
    const issues = findIssues({ newest, vault, jobFolder, isJobOff, missing: missingStoredFiles.length, now });
    return { copy, newest, counts, expected, wrong, issues };
  } catch (err) {
    fs.rmSync(copy, { recursive: true, force: true });
    throw inPlainWords(err);
  }
}

const say = (counts) =>
  Object.entries(WORDS)
    .map(([what, words]) => `${counts[what].toLocaleString('en')} ${words}`)
    .join(', ');

export function describeResult({ newest, counts, expected, wrong, issues }, { usedRecoveryKey = false } = {}) {
  const dateOf = (one) => new Date(one.createdAt).toLocaleString();
  const verdict = wrong.length
    ? '❌ FAIL. The backup opened, but some of it is not there.'
    : issues.length
      ? '⚠️ ALMOST. The backup comes back, but there is something to put right:'
      : '✅ PASS. Your backup really comes back.';
  return [
    verdict,
    ...issues.map((one) => `  • ${one}`),
    `Backup from: ${dateOf(newest.research)}, in ${path.dirname(newest.research.dir)}`,
    `Restored:    ${say(counts)}`,
    `Backed up:   ${expected ? say(expected) : 'this backup has no counts to compare with. Newer ones have.'}`,
    newest.private &&
      `Private:     from ${dateOf(newest.private)}. Copied and checked, but not opened: that needs your passphrase.`,
    usedRecoveryKey
      ? 'Key: the recovery key that you typed opens it.'
      : 'Key: this used the one in this Mac\'s Keychain. Add "-- --recovery-key" once, to prove the one you saved.',
  ]
    .filter(Boolean)
    .join('\n');
}

/** Where backups are: the vault, the folder of the backup job, and the ones that each install makes. */
export async function findBackups(named, { readJobImpl = readJob } = {}) {
  const job = await readJobImpl('backup');
  const vault = path.resolve(named || job?.vaultRoot || resolveDefaultVaultRoot(os.homedir()));
  const releases = path.join(os.homedir(), '.thoughtknot', 'release-backups');
  const folders = [path.join(vault, 'backups'), named ? '' : job?.backupRoot, named ? '' : releases];
  const jobFolder = !named && job?.vaultRoot ? job.backupRoot || path.join(vault, 'backups') : '';
  return { vault, jobFolder, isJobOff: !named && job?.isOn === false, folders: [...new Set(folders.filter(Boolean))] };
}

function askKey(terminal) {
  try {
    return askRecoveryKey(terminal);
  } catch {
    throw new NotTested('auth', 'That is not a recovery key. It has 64 characters, 0 to 9 and a to f.');
  }
}

async function main() {
  const { values } = parseArgs({
    options: { vault: { type: 'string' }, from: { type: 'string' }, 'recovery-key': { type: 'boolean' } },
  });
  let terminal;
  try {
    terminal = openTerminal();
  } catch {
    throw new NotTested('privacy', 'Run this yourself in a Terminal window.');
  }
  try {
    console.log('🟢 Reads your PROD backups. Writes nothing to your vault.\n');
    const usedRecoveryKey = Boolean(values['recovery-key']);
    const result = practiseRestore({
      ...(values.from ? { folders: [path.resolve(values.from)] } : await findBackups(values.vault)),
      practiceRoot: path.join(os.homedir(), '.thoughtknot', 'practice'),
      keyProvider: usedRecoveryKey ? askKey(terminal) : createResearchKeyProvider({}),
    });
    console.log(`${describeResult(result, { usedRecoveryKey })}\n`);
    if (
      terminal.ask('Remove the practice copy now? Press Return for yes, or type n to keep it: ').toLowerCase() === 'n'
    ) {
      const kept = result.copy.replace(/practice-restore-\d+-/, 'kept-');
      fs.renameSync(result.copy, kept);
      console.log(`Kept in ${kept}. Delete it when you have looked, because it holds your notes.`);
    } else {
      fs.rmSync(result.copy, { recursive: true, force: true });
      console.log('Removed.');
    }
    if (result.wrong.length || result.issues.length) process.exitCode = 1;
  } finally {
    terminal.close();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    const isTested = err instanceof Refusal && !(err instanceof NotTested);
    console.error(`${isTested ? '❌ FAIL.' : '⚪ NOT TESTED.'} ${err.message}\nYour vault was not touched.`);
    process.exitCode = 1;
  });
}
