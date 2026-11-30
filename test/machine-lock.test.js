// One heavy run at a time on this machine (ES§13, capped_test_run; Roger, 30 Nov 2026). Checked here:
// - A lock is taken once: a second taker waits until it is given back, and is told who holds it.
// - A lock whose process is gone, or that is older than any run, is taken over.
// - The lock is given back however the work ends, and only by the process that holds it.
import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { STALE_MS, abandoned, owner, tryLock, unlock, withLock } from '../scripts/machine-lock.mjs';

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
    unlock(dir, 12345);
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
    assert.match(said[0], new RegExp(`process ${process.pid}, there`));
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
});
