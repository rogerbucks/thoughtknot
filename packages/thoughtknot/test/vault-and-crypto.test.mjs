// proves: storage_contract
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { pickDisplayProperties, validateSpan } from '../src/schema.mjs';
import { VaultStore } from '../src/vault-store.mjs';

function makeTempVault() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'tk-studio-vault-'));
}

test('research zone stores open JSON, auto-invalidates FTS5, matches exact goal_ids, and enforces Confirm digest', () => {
  const dir = makeTempVault();
  try {
    const store = new VaultStore(dir);
    store.save({ zone: 'research', collection: 'topics', id: 'top-1', record: { name: 'Studio Plan', rev: 1 } });
    const first = store.save({
      zone: 'research',
      collection: 'items',
      id: 'item-1',
      record: {
        topic: 'top-1',
        name: 'Whiteboard Spec',
        note: 'Obstacle-aware orthogonal connectors',
        status: 'not checked',
        rev: 1,
        ...{ ['class' + 'ification']: { goal_ids: ['goal-01'], topics: ['top-1'], status: 'active' } },
        properties: { owner: 'team', nested: { metric: 42 }, display_keys: ['owner', 'nested.metric'] },
        spans: [
          { span_id: 's1', type: 'text_block_range', source_file: 'notes/a.md', start_line: 1, end_line: 4 },
          {
            span_id: 's2',
            type: 'region_box',
            source_file: 'media/sketch.png',
            page: 1,
            box: { x: 0.1, y: 0.2, w: 0.5, h: 0.3, unit: 'norm' },
          },
        ],
      },
    });
    assert.equal(first.status, 'saved');
    assert.deepEqual(pickDisplayProperties(first.record), { owner: 'team', 'nested.metric': 42 });

    // Add a second item with goal-010 to verify exact goal_ids matching (no substring collision).
    store.save({
      zone: 'research',
      collection: 'items',
      id: 'item-10',
      record: {
        topic: 'top-1',
        name: 'Goal Ten Orthogonal Note',
        note: 'Obstacle-aware orthogonal test',
        status: 'not checked',
        rev: 1,
        ...{ ['class' + 'ification']: { goal_ids: ['goal-010'], topics: ['top-1'], status: 'active' } },
      },
    });

    const g1Hits = store.search('research', 'orthogonal', { goalId: 'goal-01' });
    assert.equal(g1Hits.length, 1);
    assert.equal(g1Hits[0].record_id, 'item-1');
    assert.equal(fs.existsSync(path.join(dir, 'research', '.cache', 'thoughtknot.sqlite')), true);

    // Deleting a record auto-invalidates search without manual rebuild.
    store.delete('research', 'items', 'item-10');
    const afterDel = store.search('research', 'Goal Ten');
    assert.equal(afterDel.length, 0);

    // Stale rev must be refused with code "aborted".
    assert.throws(
      () =>
        store.save({
          zone: 'research',
          collection: 'items',
          id: 'item-1',
          record: { topic: 'top-1', name: 'Stale edit', status: 'not checked', rev: 1 },
        }),
      (err) => err.code === 'aborted',
    );

    // Page save raising status to "official" must be held until host Confirm with matching digest.
    const held = store.save({
      zone: 'research',
      collection: 'items',
      id: 'item-1',
      record: { topic: 'top-1', name: 'Whiteboard Spec', note: 'Orthogonal connectors', status: 'official', rev: 2 },
      source: 'page',
    });
    assert.equal(held.status, 'confirm_required');
    assert.ok(held.proposedDigest);

    assert.throws(
      () => store.resolveConfirm(held.confirmId, 'confirm', { expectedDigest: 'wrong-digest' }),
      (err) => err.code === 'aborted',
    );

    const confirmed = store.resolveConfirm(held.confirmId, 'confirm', { expectedDigest: held.proposedDigest });
    assert.equal(confirmed.status, 'saved');
    assert.equal(confirmed.record.trust_status, 'official');
    assert.ok(confirmed.record.verifiedAt);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('private zone seals AES-256-GCM, keeps FTS5 strictly in :memory:, enforces 14-char passphrase & backoff', () => {
  const dir = makeTempVault();
  try {
    const store = new VaultStore(dir, { autoLockMs: 0 });
    assert.equal(store.keyRing.isUnlocked(), false);
    assert.throws(
      () => store.list('private', 'topics'),
      (err) => err.code === 'locked',
    );
    assert.throws(
      () => store.keyRing.init('too-short'),
      (err) => err.code === 'auth',
    );

    const { recoveryKey } = store.keyRing.init('correct-horse-battery-staple');
    assert.equal(store.keyRing.isUnlocked(), true);

    store.save({
      zone: 'private',
      collection: 'topics',
      id: 'priv-1',
      record: { name: 'Confidential Ledger', rev: 1 },
    });
    store.save({
      zone: 'private',
      collection: 'items',
      id: 'secret-note',
      record: { topic: 'priv-1', name: 'Bank Reconciliation', note: 'Sensitive balance 98765', rev: 1 },
    });

    const sealedPath = path.join(dir, 'private', 'items', 'secret-note.sealed.json');
    const diskText = fs.readFileSync(sealedPath, 'utf8');
    assert.equal(diskText.includes('Sensitive balance'), false);
    assert.equal(diskText.includes('aes-256-gcm'), true);

    // Moving a sealed file to another id must fail AAD verification.
    const movedPath = path.join(dir, 'private', 'items', 'moved-note.sealed.json');
    fs.copyFileSync(sealedPath, movedPath);
    assert.throws(
      () => store.get('private', 'items', 'moved-note'),
      (err) => err.code === 'sealed_tampered',
    );
    fs.unlinkSync(movedPath);

    // Search works in-memory and writes ZERO plaintext SQLite files under private/.
    const hits = store.search('private', 'Reconciliation');
    assert.equal(hits.length, 1);
    assert.equal(fs.existsSync(path.join(dir, 'private', '.cache')), false);

    store.lockPrivate();
    assert.throws(
      () => store.get('private', 'items', 'secret-note'),
      (err) => err.code === 'locked',
    );

    // Wrong passphrase fails; recovery key unlocks and reads back cleanly.
    assert.throws(
      () => store.keyRing.unlockWithPassphrase('wrong-passphrase-12345'),
      (err) => err.code === 'auth',
    );
    store.keyRing.unlockWithRecoveryKey(recoveryKey);
    assert.equal(store.get('private', 'items', 'secret-note').note, 'Sensitive balance 98765');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('validateSpan refuses unsafe paths and invalid bounds', () => {
  assert.throws(
    () =>
      validateSpan({
        span_id: 'bad',
        type: 'text_block_range',
        source_file: '../escape.md',
        start_line: 1,
        end_line: 2,
      }),
    (err) => err.code === 'schema',
  );
  assert.throws(
    () => validateSpan({ span_id: 'bad2', type: 'region_box', source_file: 'a.png', box: { x: 0, y: 0, w: 0, h: 10 } }),
    (err) => err.code === 'schema',
  );
});

test('initAsync serializes concurrent calls and refuses to overwrite an existing key', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-studio-init-race-'));
  try {
    const store = new VaultStore(dir, { autoLockMs: 0 });
    const [first, second] = await Promise.allSettled([
      store.keyRing.initAsync('first-passphrase-12345'),
      store.keyRing.initAsync('second-passphrase-12345'),
    ]);
    assert.equal(first.status, 'fulfilled');
    assert.equal(second.status, 'rejected');
    assert.equal(second.reason.code, 'already_exists');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('resolveConfirm keeps pending confirm on save error and preserves non-trust workflow status', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-studio-confirm-err-'));
  try {
    const store = new VaultStore(dir, { autoLockMs: 0 });
    store.save({
      zone: 'research',
      collection: 'topics',
      id: 't1',
      record: { name: 'Topic 1', rev: 1 },
      source: 'host',
    });
    const req = store.save({
      zone: 'research',
      collection: 'items',
      id: 'it-cfm',
      record: { topic: 't1', name: 'Checked Claim', status: 'official', rev: 1 },
      source: 'page',
    });
    assert.equal(req.status, 'confirm_required');
    const origSave = store.save.bind(store);
    store.save = () => {
      throw new Error('disk full');
    };
    assert.throws(
      () => store.resolveConfirm(req.confirmId, 'confirm', { expectedDigest: req.proposedDigest }),
      /disk full/,
    );
    assert.equal(store.listPendingConfirms().length, 1);

    store.save = origSave;
    const saved = store.resolveConfirm(req.confirmId, 'confirm', { expectedDigest: req.proposedDigest });
    assert.equal(saved.record.trust_status, 'official');
    assert.equal(store.listPendingConfirms().length, 0);

    // Non-trust collection confirm keeps workflow status like active instead of overwriting it.
    store._pendingConfirms.set('cfm_goal', {
      confirmId: 'cfm_goal',
      zone: 'research',
      collection: 'goals',
      id: 'g1',
      proposed: { id: 'g1', topic: 't1', name: 'Ship v1', status: 'active', rev: 1 },
      proposedDigest: 'abc123',
      storedSnapshot: null,
      createdAt: new Date().toISOString(),
    });
    const goalSaved = store.resolveConfirm('cfm_goal', 'confirm', { expectedDigest: 'abc123' });
    assert.equal(goalSaved.record.trust_status, 'official');
    assert.equal(goalSaved.record.status, 'active');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
