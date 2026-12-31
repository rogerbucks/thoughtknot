// Before a backup is put in the place of notes, nothing may have those notes open (#3435). A program that does would go on
// saving in a file that is gone, and what it saves would be lost.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { Refusal } from './schema.mjs';
import { PLACE_LOCK, tryPlaceAlone } from './space-locks.mjs';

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

/** Removes what `takeForRestore` made when nothing was put in it, or a later backup would take it for an empty vault. */
function removeEmpty(vaultRoot, firstMade) {
  const names = fs.readdirSync(vaultRoot);
  if (!names.every((name) => name.startsWith(PLACE_LOCK))) return;
  for (const name of names) fs.rmSync(path.join(vaultRoot, name), { force: true });
  let dir = path.resolve(vaultRoot);
  fs.rmdirSync(dir);
  while (dir !== path.resolve(firstMade) && fs.readdirSync(path.dirname(dir)).length === 0) {
    dir = path.dirname(dir);
    fs.rmdirSync(dir);
  }
}

/**
 * Takes a folder for a restore, or refuses. It is made when it is not there yet, so that nobody opens it half-way.
 * Returns the function that lets go. That also removes a folder that was made here and is still empty.
 */
export function takeForRestore(vaultRoot, { run = spawnSync } = {}) {
  const there = DATABASES.map((name) => path.join(vaultRoot, name)).filter((file) => fs.existsSync(file));
  const firstMade = fs.mkdirSync(vaultRoot, { recursive: true, mode: 0o700 });
  const letGo = tryPlaceAlone(vaultRoot);
  if (!letGo) throw new Refusal('unavailable', IN_USE);
  const release = () => {
    try {
      if (firstMade) removeEmpty(vaultRoot, firstMade);
    } finally {
      letGo();
    }
  };
  try {
    if (there.some((file) => isOpenElsewhere(file, run))) throw new Refusal('unavailable', IN_USE);
  } catch (err) {
    release();
    throw err;
  }
  return release;
}
