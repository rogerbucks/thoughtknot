// One heavy run at a time on this machine (Roger, 30 Nov 2026). Three or four sessions push from their own worktrees of
// this repository at once. Each push that reaches everything ran the whole suite, and they fought for the same cores and
// memory until every one was slow. A lock taken in git's common folder, which every worktree shares, makes them wait
// their turn instead. Each then runs at full speed, and the checks are the same ones.
//
// The lock is a folder, made in one step, holding owner.json: the process that holds it and when it took it. A lock whose
// process is gone, or older than STALE_MS, is taken over, so a run that was killed never blocks the next.
//
// Waiters queue (1 Dec 2026). Each takes a ticket, a file named by the time it came, in a folder beside the lock. Only
// the oldest ticket may try the lock, so the runs go in the order they came, where polling alone let a late one win. A
// ticket whose process is gone is dropped.
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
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

let tickets = 0;

/** The folder that holds the waiting runs' tickets for the lock in `dir`. */
export const queueOf = (dir) => `${dir}.queue`;

/** Joins the queue for the lock in `dir`: the ticket's name. Names sort in the order the runs came. */
export function joinQueue(dir, pid = process.pid, now = Date.now()) {
  const queue = queueOf(dir);
  mkdirSync(queue, { recursive: true });
  const ticket = `${String(now).padStart(15, '0')}-${String(pid).padStart(10, '0')}-${String(tickets++).padStart(6, '0')}`;
  writeFileSync(join(queue, ticket), `${pid}\n`);
  return ticket;
}

/** Leaves the queue, whether or not the ticket is still there. */
export function leaveQueue(dir, ticket) {
  rmSync(join(queueOf(dir), ticket), { force: true });
}

/** True when `ticket` is the oldest of a live run's in the queue of `dir`. Tickets of runs that are gone are dropped. */
export function myTurn(dir, ticket, isAlive = alive) {
  const queue = queueOf(dir);
  let names;
  try {
    names = readdirSync(queue).sort();
  } catch {
    return true;
  }
  for (const name of names) {
    if (name === ticket) return true;
    if (isAlive(Number(name.split('-')[1]))) return false;
    rmSync(join(queue, name), { force: true });
  }
  return true;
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
  const ticket = joinQueue(dir);
  const leave = () => leaveQueue(dir, ticket);
  process.once('exit', leave);
  while (!(myTurn(dir, ticket) && tryLock(dir))) {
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
  leave();
  process.removeListener('exit', leave);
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
