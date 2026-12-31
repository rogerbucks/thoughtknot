// Before a backup is put in the place of notes, nothing may have those notes open (#3435). A program that does would go on
// saving in a file that is gone, and what it saves would be lost.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { Refusal } from './schema.mjs';
import { tryPlaceAlone } from './space-locks.mjs';

const DATABASES = Object.freeze(['research.sqlite', 'private.sqlite']);
export const IN_USE =
  'ThoughtKnot still has these notes open, so nothing was changed. Stop the web service, close Antigravity, and try again.';
const CANT_TELL = 'It could not be checked whether ThoughtKnot has these notes open, so nothing was changed.';

/**
 * Whether another program has this file open. A version from before the lock says it in no other way. `lsof` says nothing
 * both when no program has it open and when it fails, so this program opens the file too and has to see itself.
 */
function isOpenElsewhere(file, run) {
  const fd = fs.openSync(file, 'r');
  try {
    const { stdout, error } = run('lsof', ['-t', '--', file], { encoding: 'utf8' });
    // Not on this computer. Then there is only the lock.
    if (error?.code === 'ENOENT') return false;
    const pids = String(stdout ?? '')
      .split(/\s+/)
      .filter(Boolean);
    if (!pids.includes(String(process.pid))) throw new Refusal('unavailable', CANT_TELL);
    return pids.some((pid) => pid !== String(process.pid));
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * Takes a folder for a restore, or refuses. It is made when it is not there yet, so that nobody opens it half-way.
 * Returns the function that lets go.
 */
export function takeForRestore(vaultRoot, { run = spawnSync } = {}) {
  const there = DATABASES.map((name) => path.join(vaultRoot, name)).filter((file) => fs.existsSync(file));
  fs.mkdirSync(vaultRoot, { recursive: true, mode: 0o700 });
  const release = tryPlaceAlone(vaultRoot);
  if (!release) throw new Refusal('unavailable', IN_USE);
  try {
    if (there.some((file) => isOpenElsewhere(file, run))) throw new Refusal('unavailable', IN_USE);
  } catch (err) {
    release();
    throw err;
  }
  return release;
}
