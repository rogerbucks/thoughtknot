// Copying or moving notes to another workspace (#3553, step 8; docs/design/workspaces.md, "Copying or moving"). This is the
// only place that has two workspaces open together, and only for the signed-in user of the browser. At every moment the notes
// are in at least one of the two: the copy is read back first, and only then the original can go in the Bin.
import crypto from 'node:crypto';
import { computeConfirmDigest, nowUtcZ } from './core-repo-helpers.mjs';
import { hideNode, showNode } from './core-repo-bin.mjs';
import { logRevision } from './core-revisions.mjs';
import { Refusal, tierForZone } from './schema.mjs';
import { bringFields, fieldsUsed } from './space-copy-fields.mjs';
import { copyFiles } from './space-copy-files.mjs';
import { GENERAL, collect, printOf, topicNode, topicsIn, whatCanGo } from './space-copy-read.mjs';
import { newIds, rowsThere } from './space-copy-remap.mjs';
import { COPIED } from './space-files.mjs';
import { findSpace } from './space-list.mjs';
import { writingAs } from './who-writes.mjs';

const USER = Object.freeze({ actorKind: 'human', actorId: 'human', source: 'host' });
/** In this order each row finds the rows that it names. */
const TABLES = Object.freeze({
  nodes: 'id',
  snapshots: 'id',
  placements: 'id',
  edges: 'id',
  node_tags: null,
  node_goals: null,
  spans: 'span_id',
  ink_strokes: 'stroke_id',
  timeline_tracks: 'id',
  timeline_cues: 'id',
  view_overrides: 'id',
});

/** One side of a copy: the notes of one zone in one workspace. */
function sideOf(parts, code, zone) {
  const { store, coordinator } = parts;
  tierForZone(zone);
  if (zone === 'private' && !store.keyRing?.isUnlocked()) {
    throw new Refusal('locked', 'Unlock the private notes there first, then copy.');
  }
  const db = zone === 'private' ? coordinator.privateDb : coordinator.researchDb;
  return { code, zone, store, db, raw: db.db };
}

/** Runs `fn` with the original's side and the other one. */
function withBoth(spaces, from, to, fn) {
  if (from.code === to.code) throw new Refusal('schema', 'Pick another workspace.');
  if (from.zone === 'private') {
    throw new Refusal('unavailable', "Private notes can't be copied to another workspace yet.");
  }
  const list = spaces.list();
  for (const { code, zone } of [from, to]) {
    if (!findSpace(list, code).holds.includes(zone)) {
      throw new Refusal('schema', `This workspace has no ${zone === 'private' ? 'private' : 'research'} notes.`);
    }
  }
  const mayUpdate = { mayUpdate: true };
  return spaces.run(
    from.code,
    (mine) =>
      spaces.run(
        to.code,
        (theirs) => fn(sideOf(mine, from.code, from.zone), sideOf(theirs, to.code, to.zone)),
        mayUpdate,
      ),
    mayUpdate,
  );
}

const readRecord = (raw, copyId) => {
  const text = raw
    .prepare('SELECT value FROM vault_meta WHERE key = ?')
    .pluck()
    .get(COPIED + copyId);
  return text ? JSON.parse(text) : null;
};
const writeRecord = (raw, copyId, record) =>
  raw
    .prepare('INSERT INTO vault_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(COPIED + copyId, JSON.stringify(record));

const isLive = (raw, id) => Boolean(raw.prepare('SELECT 1 FROM nodes WHERE id = ? AND deleted_at IS NULL').get(id));

/** What goes and what stays, in numbers. Nothing is written. */
export function lookAtCopy(spaces, code, what) {
  return spaces.run(
    code,
    (parts) => {
      const from = sideOf(parts, code, 'research');
      const found = collect(from.raw, what);
      const picked = new Set(found.start);
      const { stay } = whatCanGo(from.raw, found);
      const isItem = ({ id, kind }) => !picked.has(id) && kind !== 'topics';
      return {
        goes: {
          notes: found.rows.nodes.filter(({ id, kind }) => picked.has(id) && kind !== 'topics').length,
          items: found.rows.nodes.filter(isItem).length,
          files: found.files.length,
        },
        stays: { ...found.stays, alsoUsedHere: stay.filter((id) => picked.has(id) || found.ids.includes(id)).length },
        notChecked: found.rows.nodes.filter(
          ({ id, trust_status: tick }) => found.waiting.has(id) && tick === 'official',
        ).length,
      };
    },
    { mayUpdate: true },
  );
}

/** The topics to pick from in a workspace. */
export const topicsThere = (spaces, code, zone) =>
  spaces.run(code, (parts) => topicsIn(sideOf(parts, code, zone).raw), { mayUpdate: true });

function insertRow(db, table, row, log) {
  const cols = Object.keys(row);
  db.prepare(`INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map((col) => `@${col}`).join(', ')})`).run(row);
  const pk = TABLES[table];
  if (!pk) return;
  const isTicked = row.trust_status === 'official';
  logRevision(db, {
    ...log,
    tableName: table,
    recordId: row[pk],
    recordRev: row.rev ?? 1,
    entryKind: 'snapshot',
    op: 'insert',
    diff: row,
    pinnedReason: isTicked ? 'official' : table === 'snapshots' ? 'frozen' : null,
    trustStatus: row.trust_status ?? null,
    confirmDigest: isTicked ? computeConfirmDigest(row) : null,
    verifiedAt: row.verified_at ?? null,
  });
}

/** Reads every row back. A difference stops all of it. */
function compare(raw, rows) {
  for (const [table, pk] of Object.entries(TABLES)) {
    for (const row of rows[table]) {
      const keys = pk ? [pk] : Object.keys(row).filter((key) => key !== 'created_at');
      const sql = `SELECT * FROM ${table} WHERE ${keys.map((key) => `${key} = ?`).join(' AND ')}`;
      const back = raw.prepare(sql).get(...keys.map((key) => row[key]));
      const isSame = back && Object.entries(row).every(([key, value]) => (back[key] ?? null) === (value ?? null));
      if (!isSame) throw new Refusal('internal', 'The copy is not the same as the original, so it was not kept.');
    }
  }
}

function topicFor(to, topic) {
  const id = topic === undefined || topic === null ? GENERAL : String(topic);
  if (id !== GENERAL && !topicNode(to.raw, id)) throw new Refusal('not_found', 'That topic is no longer there.');
  return id;
}

/** Writes the notes there, all or nothing. */
function writeCopy(from, to, found, { copyId, files, topicTo }) {
  const now = nowUtcZ();
  const known = from.raw.prepare('SELECT 1 FROM nodes WHERE id = ?');
  return to.db.writeImmediate((db) => {
    const joined = { db, privacyTier: to.db.privacyTier, writeImmediate: (fn) => ({ result: fn(db) }) };
    const fields = bringFields(joined, fieldsUsed(from.raw, found.rows), { ...USER, now });
    const ids = files.ids;
    const rows = rowsThere(found, {
      ...{ ids, files: files.files, fields, topicTo, wholeTopic: found.topic, now },
      ...{ from, to, tier: tierForZone(to.zone) },
      isOurs: (id) => Boolean(known.get(id)),
    });
    const log = { ...USER, recordedAt: now, txId: crypto.randomUUID() };
    for (const table of Object.keys(TABLES)) for (const row of rows[table]) insertRow(db, table, row, log);
    compare(db, rows);
    const nodes = rows.nodes.map(({ id }) => id);
    const result = {
      ...{ copyId, notes: nodes.length, files: files.files.size, missingFiles: files.missing.length },
      ...{ newFields: fields.made, openId: ids.get(found.start[0]), to: { code: to.code, zone: to.zone } },
    };
    const record = {
      ...{ other: to.code, zone: to.zone, at: now, result, binned: null },
      ...{ ids: found.ids, start: found.start, topic: found.topic, print: found.print },
      ...{ copy: nodes, copyPrint: printOf(db, nodes) },
    };
    // Kept in the same step as the notes, so a stop before the original has it too is mended by asking again.
    writeRecord(db, copyId, { side: 'copy', record });
    return record;
  }).result;
}

function assertCopyId(copyId) {
  if (typeof copyId !== 'string' || !/^[0-9a-f-]{36}$/.test(copyId)) throw new Refusal('schema', 'A copy needs an id.');
}

const resultOf = (record) => ({ ...record.result, isBinned: Boolean(record.binned) });

/**
 * Copies notes, or a whole topic. `copyId` comes from the page, so asking again after an answer got lost makes no second
 * copy.
 */
export function copyNotes(spaces, code, { copyId, to: target, ...what }) {
  assertCopyId(copyId);
  const to = { code: target?.code, zone: target?.zone ?? 'research' };
  return withBoth(spaces, { code, zone: 'research' }, to, async (from, there) => {
    const done = readRecord(from.raw, copyId);
    if (done) return resultOf(done);
    const keep = (record) => {
      from.db.writeImmediate((db) => writeRecord(db, copyId, { side: 'original', ...record }));
      return resultOf(record);
    };
    const written = readRecord(there.raw, copyId);
    if (written) return keep(written.record);
    const topicTo = topicFor(there, target.topic);
    const found = collect(from.raw, what);
    const ids = newIds(there.raw, found.rows);
    const files = await copyFiles(from, there, found.files, ids);
    if (printOf(from.raw, found.ids) !== found.print)
      throw new Refusal('conflict', 'These notes changed while they were copied. Nothing was copied. Try again.');
    // Taken once more, because something there can have taken one of the ids since.
    const isStale = [...newIds(there.raw, found.rows)].some(([old, id]) => id !== ids.get(old) && ids.get(old) === old);
    if (isStale) throw new Refusal('conflict', 'Something changed there while this was copied. Try again.');
    const record = writingAs({ kind: 'copy' }, () =>
      writeCopy(from, there, found, { copyId, files: { ...files, ids }, topicTo }),
    );
    files.keepAll();
    return keep(record);
  });
}

/** Runs `fn` with both sides and what is known of an earlier copy. */
function withCopy(spaces, code, copyId, fn) {
  assertCopyId(copyId);
  return spaces
    .run(code, (parts) => readRecord(parts.coordinator.researchDb.db, copyId), { mayUpdate: true })
    .then((record) => {
      if (record?.side !== 'original') throw new Refusal('not_found', 'This copy is not known here.');
      const to = { code: record.other, zone: record.zone };
      return withBoth(spaces, { code, zone: 'research' }, to, (from, there) => fn(from, there, record));
    });
}

const isCopyWhole = (raw, { copy, copyPrint }) =>
  copy.every((id) => isLive(raw, id)) && printOf(raw, copy) === copyPrint;

/** Hides the notes that are given, contents first. A drawing can have gone with its note already. */
function hideAll(db, ids) {
  const node = db.prepare('SELECT * FROM nodes WHERE id = ? AND deleted_at IS NULL');
  const ctx = { ...USER, now: nowUtcZ() };
  const hidden = [];
  for (const id of ids) {
    const row = node.get(id);
    if (!row) continue;
    hideNode(db, row, ctx);
    hidden.push(id);
  }
  return hidden;
}

/** Puts the original in the Bin, when the copy is still what it was and the original too. */
export function binOriginal(spaces, code, { copyId }) {
  return withCopy(spaces, code, copyId, (from, there, record) => {
    if (record.binned) return resultOf(record);
    return writingAs({ kind: 'owner' }, () =>
      from.db.writeImmediate((db) => {
        if (!isCopyWhole(there.raw, record))
          throw new Refusal('conflict', 'The copy was changed or removed since. The original stays where it is.');
        if (!record.ids.every((id) => isLive(db, id)) || printOf(db, record.ids) !== record.print)
          throw new Refusal(
            'conflict',
            'The original was changed since it was copied, so it stays. Copy it again first.',
          );
        const { order, stay } = whatCanGo(db, record);
        const next = { ...record, wasPrint: printOf(db, order), stayed: stay.length };
        next.binned = hideAll(db, order);
        next.order = order;
        next.result = { ...record.result, stayed: stay.length };
        writeRecord(db, copyId, next);
        return resultOf(next);
      }),
    ).result;
  });
}

/** Brings the original back from the Bin and checks it. All of it, or nothing. */
function bringBack(from, record, copyId) {
  from.db.writeImmediate((db) => {
    const row = db.prepare('SELECT deleted_at FROM nodes WHERE id = ?');
    if (!record.order.every((id) => row.get(id)))
      throw new Refusal('not_found', "The original is gone for good, so this can't be undone. The copy stays.");
    for (const id of [...record.binned].reverse()) if (row.get(id).deleted_at) showNode(db, id, USER);
    if (printOf(db, record.order) !== record.wasPrint)
      throw new Refusal('conflict', "The original didn't come back as it was, so nothing was changed. The copy stays.");
    writeRecord(db, copyId, { ...record, binned: null });
  });
}

/** Takes a copy or a move back: first the original is there again, and then the copy goes in the Bin of the other one. */
export function undoCopy(spaces, code, { copyId, isSure = false }) {
  return withCopy(spaces, code, copyId, (from, there, record) => {
    const left = record.copy.filter((id) => isLive(there.raw, id));
    const isChanged = left.length > 0 && !isCopyWhole(there.raw, record);
    if (isChanged && isSure !== true) return { asks: 'changed' };
    return writingAs({ kind: 'owner' }, () => {
      if (record.binned) bringBack(from, record, copyId);
      const { order } = whatCanGo(there.raw, { ids: left, start: left, topic: null });
      there.db.writeImmediate((db) => void hideAll(db, order));
      return { isUndone: true, to: { code: there.code, zone: there.zone } };
    });
  });
}
