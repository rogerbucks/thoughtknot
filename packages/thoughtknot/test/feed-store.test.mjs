// proves: storage_contract
import assert from 'node:assert/strict';
import test from 'node:test';
import Database from 'better-sqlite3-multiple-ciphers';
import { ensureFeedSchema, getFeedRecord, searchFeedRecords, upsertFeedRecords } from '../src/feed-store.mjs';

const DAY1 = '2026-12-29T00:00:00.000Z';
const DAY2 = '2026-12-30T00:00:00.000Z';
const DAY3 = '2026-12-31T00:00:00.000Z';

const rec = (n, extra = {}) => ({
  record_id: `CVE-2026-${n}`,
  title: `Fault ${n}`,
  vendor: 'Acme',
  product: 'Router',
  summary: 'A test fault.',
  score: 5,
  published: `2026-12-${String(n).slice(-2)}`,
  updated: DAY1,
  ...extra,
});

function openFeedDb(t) {
  const db = new Database(':memory:');
  t.after(() => db.close());
  ensureFeedSchema(db);
  ensureFeedSchema(db);
  return db;
}

test('A changed record updates its one row and keeps the old value in its history', (t) => {
  const db = openFeedDb(t);
  const load = (records, nowIso) => upsertFeedRecords(db, { source: 'cve', records, nowIso });
  assert.deepEqual(load([rec(1001), rec(1002)], DAY1), { added: 2, edited: 0, unchanged: 0, removed: 0 });
  assert.deepEqual(load([rec(1001, { updated: DAY2 })], DAY2), { added: 0, edited: 0, unchanged: 1, removed: 0 });
  assert.equal(getFeedRecord(db, { source: 'cve', recordId: 'CVE-2026-1001' }).history.length, 0);

  assert.equal(load([rec(1001, { score: 9.8 })], DAY3).edited, 1);
  const got = getFeedRecord(db, { source: 'cve', recordId: 'CVE-2026-1001' });
  assert.equal(got.score, 9.8);
  assert.equal(got.first_seen_at, DAY1);
  assert.deepEqual(got.history, [{ changed_at: DAY3, kind: 'edited', before: { score: 5 } }]);
  assert.equal(db.prepare('SELECT count(*) AS n FROM feed_records').get().n, 2);
});

test('Only a complete list marks missing records removed, and a record can return', (t) => {
  const db = openFeedDb(t);
  const load = (records, complete, nowIso) => upsertFeedRecords(db, { source: 'cisa-kev', records, complete, nowIso });
  load([rec(1001), rec(1002)], true, DAY1);
  assert.equal(load([rec(1001)], false, DAY2).removed, 0);
  assert.equal(load([rec(1001)], true, DAY2).removed, 1);
  assert.equal(getFeedRecord(db, { source: 'cisa-kev', recordId: 'CVE-2026-1002' }).removed_at, DAY2);
  load([rec(1001), rec(1002)], true, DAY3);
  const back = getFeedRecord(db, { source: 'cisa-kev', recordId: 'CVE-2026-1002' });
  assert.equal(back.removed_at, null);
  assert.deepEqual(
    back.history.map((h) => h.kind),
    ['returned', 'removed'],
  );
  assert.throws(() => load([], true, DAY3), /arrived empty/);
  assert.equal(getFeedRecord(db, { source: 'cisa-kev', recordId: 'CVE-2026-1001' }).removed_at, null);
});

test('A bad record undoes the whole batch', (t) => {
  const db = openFeedDb(t);
  assert.throws(
    () => upsertFeedRecords(db, { source: 'cve', records: [rec(1001), { record_id: '../x' }] }),
    /Invalid feed record id/,
  );
  assert.equal(db.prepare('SELECT count(*) AS n FROM feed_records').get().n, 0);
});

test('Search filters by words, score, date and known exploited, and follows edits', (t) => {
  const db = openFeedDb(t);
  upsertFeedRecords(db, {
    source: 'cve',
    records: [rec(1001), rec(1002, { score: 9.1, product: 'Switch' }), rec(1003, { score: null })],
    nowIso: DAY1,
  });
  upsertFeedRecords(db, { source: 'cisa-kev', records: [rec(1002)], complete: true, nowIso: DAY1 });
  const ids = (opts) =>
    searchFeedRecords(db, { source: 'cve', flagSource: 'cisa-kev', ...opts }).records.map((r) => r.record_id.slice(-4));
  assert.deepEqual(ids({}), ['1003', '1002', '1001']);
  assert.deepEqual(ids({ query: 'acme swi' }), ['1002']);
  assert.deepEqual(ids({ query: 'CVE-2026-1001' }), ['1001']);
  assert.deepEqual(ids({ minScore: 9 }), ['1002']);
  assert.deepEqual(ids({ since: '2026-12-03' }), ['1003']);
  assert.deepEqual(ids({ flaggedOnly: true }), ['1002']);
  assert.deepEqual(ids({ query: '" OR *' }), []);
  assert.deepEqual(ids({ query: '***' }), []);

  const page = searchFeedRecords(db, { source: 'cve', flagSource: 'cisa-kev', limit: 2 });
  assert.equal(page.hasMore, true);
  assert.deepEqual(
    page.records.map((r) => r.flagged),
    [false, true],
  );

  upsertFeedRecords(db, { source: 'cve', records: [rec(1002, { product: 'Camera' })], nowIso: DAY2 });
  assert.deepEqual(ids({ query: 'switch' }), []);
  assert.deepEqual(ids({ query: 'camera' }), ['1002']);
});
