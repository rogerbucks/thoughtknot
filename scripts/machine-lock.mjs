// One heavy run at a time on this machine (Roger, 30 Nov 2026). Three or four sessions push from their own worktrees of
// this repository at once. Each push that reaches everything ran the whole suite, and they fought for the same cores and
// memory until every one was slow. A lock taken in git's common folder, which every worktree shares, makes them wait
// their turn instead. Each then runs at full speed, and the checks are the same ones.
//
// The lock is a folder, made in one step, holding owner.json: the process that holds it and when it took it. A lock whose
// process is gone, or older than STALE_MS, is taken over, so a run that was killed never blocks the next.
import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** A lock held this long is taken to be left behind, whatever its process: longer than any whole run. */
export const STALE_MS = 3 * 60 * 60 * 1000;
/** How often a waiting run looks again, in ms. */
export const POLL_MS = 2000;
/** How often a waiting run says it is still waiting, in ms. */
const SAY_EVERY_MS = 60 * 1000;

/** True while process `pid` runs. A process another user owns counts as running. */
export function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
}

/** Who holds the lock in `dir`, from its owner.json, or null when it cannot be read. */
export function owner(dir) {
  try {
    return JSON.parse(readFileSync(join(dir, 'owner.json'), 'utf8'));
  } catch {
    return null;
  }
}

/** True when the lock `held` (its owner.json, or null) may be taken over at `now`: its process is gone, or it is stale. */
export function abandoned(held, now = Date.now(), isAlive = alive) {
  if (!held || !Number.isInteger(held.pid)) return true;
  return !isAlive(held.pid) || now - (held.since ?? 0) > STALE_MS;
}

/** Takes the lock in `dir` now if it is free or abandoned: true when taken. */
export function tryLock(dir, me = { pid: process.pid, since: Date.now(), where: process.cwd() }, isAlive = alive) {
  try {
    mkdirSync(dir, { recursive: false });
  } catch (error) {
    if (error.code === 'ENOENT') {
      mkdirSync(join(dir, '..'), { recursive: true });
      return tryLock(dir, me, isAlive);
    }
    if (error.code !== 'EEXIST') throw error;
    const held = owner(dir);
    // a lock just made has no owner.json yet: give its maker the moment it needs
    if (!held && Date.now() - modified(dir) < 5000) return false;
    if (!abandoned(held, Date.now(), isAlive)) return false;
    // another run may have taken it over since: only the lock that was read is removed
    if (JSON.stringify(owner(dir)) !== JSON.stringify(held)) return false;
    rmSync(dir, { recursive: true, force: true });
    return tryLock(dir, me, isAlive);
  }
  writeFileSync(join(dir, 'owner.json'), `${JSON.stringify(me)}\n`);
  return true;
}

/** When the folder `dir` was last changed, in ms, or 0 when it is gone. */
function modified(dir) {
  try {
    return statSync(dir).mtimeMs;
  } catch {
    return 0;
  }
}

/** Gives the lock in `dir` back, if this process holds it. */
export function unlock(dir, pid = process.pid) {
  if (owner(dir)?.pid === pid) rmSync(dir, { recursive: true, force: true });
}

/**
 * Waits for the lock in `dir`, then holds it while `work` runs, and gives it back however `work` ends. `say` is told
 * once when the wait starts and each minute after, naming who holds it.
 */
export async function withLock(dir, work, { say = () => {}, poll = POLL_MS, wait = sleep } = {}) {
  const started = Date.now();
  let said = 0;
  while (!tryLock(dir)) {
    const waited = Date.now() - started;
    if (!said || waited - said >= SAY_EVERY_MS) {
      const held = owner(dir);
      say(
        `waiting for another run on this machine to finish (process ${held?.pid ?? 'unknown'}${held?.where ? `, ${held.where}` : ''}), ${Math.round(waited / 1000)} s so far`,
      );
      said = waited || 1;
    }
    await wait(poll);
  }
  const release = () => unlock(dir);
  process.once('exit', release);
  try {
    return await work();
  } finally {
    release();
    process.removeListener('exit', release);
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
