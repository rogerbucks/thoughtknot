// One heavy run at a time on this machine (ES§13, capped_test_run; Roger, 30 Nov 2026). Checked here:
// - A lock is taken once: a second taker waits until it is given back, and is told who holds it.
// - A lock whose process is gone, or that is older than any run, is taken over.
// - The lock is given back however the work ends, and only by the process that holds it.
// - A process number given to a new process does not hold the lock its old process took.
// - A run waits only so long: then it stops, names the holder, and the work never runs.
import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  LockWaitTimeout,
  STALE_MS,
  WAIT_MS,
  abandoned,
  joinQueue,
  leaveQueue,
  myTurn,
  owner,
  queueOf,
  startedAt,
  tryLock,
  unlock,
  withLock,
} from '../scripts/machine-lock.mjs';

const made = [];
const folder = () => {
  const dir = mkdtempSync(join(tmpdir(), 'machine-lock-'));
  made.push(dir);
  return join(dir, 'locks', 'whole-suite');
};
after(() => made.forEach((dir) => rmSync(dir, { recursive: true, force: true })));

describe('the machine lock', () => {
  test('is taken once, and again only once it is given back', () => {
    const dir = folder();
    assert.equal(tryLock(dir), true, 'free, and its parent folder made');
    assert.equal(owner(dir).pid, process.pid);
    assert.equal(
      tryLock(dir, { pid: 1, since: Date.now() }, () => true),
      false,
      'held by a live process',
    );
    // never this process's own number, which a fixed one now and then is
    unlock(dir, process.pid + 1);
    assert.ok(existsSync(dir), 'only its holder gives it back');
    unlock(dir);
    assert.ok(!existsSync(dir));
  });

  test('is taken over when its process is gone, or it is older than any run', () => {
    const now = Date.now();
    assert.equal(
      abandoned({ pid: 4, since: now }, now, () => false),
      true,
      'its process is gone',
    );
    assert.equal(
      abandoned({ pid: 4, since: now - STALE_MS - 1 }, now, () => true),
      true,
      'stale',
    );
    assert.equal(
      abandoned({ pid: 4, since: now }, now, () => true),
      false,
    );
    assert.equal(abandoned(null), true, 'no owner to read');
    const dir = folder();
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'owner.json'), JSON.stringify({ pid: 2 ** 22 + 7, since: now }));
    assert.equal(
      tryLock(dir, { pid: process.pid, since: now }, () => false),
      true,
    );
    assert.equal(owner(dir).pid, process.pid);
    unlock(dir);
  });

  test('a lock just made, its owner not yet written, is left to its maker for a moment', () => {
    const dir = folder();
    mkdirSync(dir, { recursive: true });
    assert.equal(tryLock(dir), false);
    const old = new Date(Date.now() - 60000);
    utimesSync(dir, old, old);
    assert.equal(tryLock(dir), true, 'and taken over once that moment has long passed');
    unlock(dir);
  });

  test('waits its turn, says who it waits for, and gives the lock back however the work ends', async () => {
    const dir = folder();
    mkdirSync(dir, { recursive: true });
    // held by this very process, as another run would hold it
    writeFileSync(join(dir, 'owner.json'), JSON.stringify({ pid: process.pid, since: Date.now(), where: 'there' }));
    const said = [];
    let waits = 0;
    const result = await withLock(dir, async () => 'done', {
      say: (line) => said.push(line),
      wait: async () => {
        if (++waits === 3) rmSync(dir, { recursive: true, force: true });
      },
    });
    assert.equal(result, 'done');
    assert.equal(waits, 3);
    assert.match(said[0], new RegExp(`process ${process.pid} in there`));
    assert.ok(!existsSync(dir), 'given back');
    await assert.rejects(
      withLock(dir, async () => {
        assert.ok(existsSync(dir), 'held while the work runs');
        throw new Error('the work failed');
      }),
      /the work failed/,
    );
    assert.ok(!existsSync(dir), 'given back when the work fails too');
  });

  test('runs go in the order they came: a late run polling first does not pass an earlier one', async () => {
    const dir = folder();
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'owner.json'), JSON.stringify({ pid: process.pid, since: Date.now() }));
    const order = [];
    let release;
    const freed = new Promise((resolve) => (release = resolve));
    // a turn of the event loop, not a sleep: the order is set by counting turns, never by the clock
    const turns = async (n) => {
      for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r));
    };
    const sleepOnce = (name) => {
      let n = 0;
      return async () => {
        // the first waiter looks late: it lets the second look first, every time
        await turns(name === 'first' ? 15 : 1);
        if (++n === 1 && name === 'second') release();
      };
    };
    // tickets taken in the same millisecond keep their order, by the count in the ticket
    const first = withLock(dir, async () => order.push('first'), { wait: sleepOnce('first') });
    const second = withLock(dir, async () => order.push('second'), { wait: sleepOnce('second') });
    await freed;
    rmSync(dir, { recursive: true, force: true });
    await Promise.all([first, second]);
    assert.deepEqual(order, ['first', 'second']);
    assert.ok(!existsSync(queueOf(dir)) || readdirSync(queueOf(dir)).length === 0, 'tickets all given back');
  });

  test('a queue ticket of a run that is gone is dropped, and one that leaves lets the next go', () => {
    const dir = folder();
    const gone = joinQueue(dir, 4000001, 1000);
    const live = joinQueue(dir, 4000002, 2000);
    assert.equal(
      myTurn(dir, live, (pid) => pid === 4000001),
      false,
      'its elder is alive',
    );
    assert.equal(
      myTurn(dir, live, () => false),
      true,
      'its elder is gone',
    );
    assert.ok(!readdirSync(queueOf(dir)).includes(gone), 'the gone one is dropped');
    const early = joinQueue(dir, 4000003, 500);
    assert.equal(
      myTurn(dir, live, () => true),
      false,
    );
    leaveQueue(dir, early);
    assert.equal(
      myTurn(dir, live, () => true),
      true,
    );
  });

  test('knows a process number given to a new process from the process that took the lock', () => {
    const now = Date.now();
    const held = { pid: 4, started: now - 60000, since: now };
    assert.equal(
      abandoned(
        held,
        now,
        () => true,
        () => now - 60000 + 900,
      ),
      false,
      'the same process: its start is read to the second',
    );
    assert.equal(
      abandoned(
        held,
        now,
        () => true,
        () => now - 5000,
      ),
      true,
      'a new process with that number',
    );
    assert.equal(
      abandoned(
        held,
        now,
        () => true,
        () => null,
      ),
      false,
      'its start cannot be told: it holds',
    );
    assert.equal(
      abandoned(
        { pid: 4, since: now },
        now,
        () => true,
        () => now,
      ),
      false,
      'an older lock, with no start noted: it holds',
    );
    // this very process, as `ps` tells it, or nothing where `ps` cannot say
    const mine = startedAt(process.pid);
    assert.ok(mine === null || Number.isFinite(mine), String(mine));
    assert.equal(startedAt(2 ** 22 + 7), null, 'no such process');
    const dir = folder();
    assert.equal(tryLock(dir), true);
    assert.ok(Number.isFinite(owner(dir).started), 'the lock notes when its process started');
    // read with `ps`: a start noted wrongly would count as a new process, and the lock as left behind
    assert.equal(abandoned(owner(dir)), false, 'and this process still holds it');
    unlock(dir);
  });

  test('stops waiting at its limit, names the holder, and never runs the work', async () => {
    const dir = folder();
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'owner.json'), JSON.stringify({ pid: process.pid, since: 0, where: 'there' }));
    let clock = 0;
    let ran = false;
    const said = [];
    await assert.rejects(
      withLock(
        dir,
        async () => {
          ran = true;
        },
        {
          say: (line) => said.push(line),
          now: () => clock,
          wait: async () => {
            clock += 60000;
          },
          take: () => false,
        },
      ),
      (error) =>
        error instanceof LockWaitTimeout &&
        new RegExp(`waited ${WAIT_MS / 60000} minutes`).test(error.message) &&
        error.message.includes(`process ${process.pid} in there`),
    );
    assert.equal(ran, false, 'the work never ran');
    assert.ok(existsSync(dir), 'the lock it waited on is left as it was');
    assert.ok(said.length >= 2, 'and it said it was waiting');
  });
});
