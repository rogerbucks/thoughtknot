// Copying or moving notes to another workspace (#3553, step 8; docs/design/workspaces.md, "Copying or moving"). This is the
// only place that has two workspaces open together, and only for the signed-in user of the browser. At every moment the notes
// are in at least one of the two: the copy is read back first, and only then the original can go in the Bin.
import crypto from 'node:crypto';
import { hideNode, showNode } from './core-repo-bin.mjs';
import { bringIn } from './core-repo-bring-in.mjs';
import { nowUtcZ } from './core-repo-helpers.mjs';
import { Refusal, tierForZone } from './schema.mjs';
import { markCopiedTopic, readFinanceTopics } from './finance-topics.mjs';
import { financeAmong } from './leave-out-views.mjs';
import { bringFields, readFields, wordsInFormulas } from './space-copy-fields.mjs';
import { assertFilesThere, copyFiles } from './space-copy-files.mjs';
import { GENERAL, collect, printOf, topicNode, topicsIn, whatCanGo } from './space-copy-read.mjs';
import { knownIn, newIds, rowsThere } from './space-copy-remap.mjs';
import { COPIED } from './space-files.mjs';
import { spacesFor } from './space-access.mjs';
import { findSpace } from './space-list.mjs';
import { writingAs } from './who-writes.mjs';

const USER = Object.freeze({ actorKind: 'human', actorId: 'human', source: 'host' });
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
        stays: { ...found.stays, alsoUsedHere: stay.length },
        notChecked: found.unchecked,
        formulaWords: wordsInFormulas(from.raw, found.rows),
      };
    },
    { mayUpdate: true },
  );
}

/** The topics to pick from in a workspace, and the assistants that can read what is put there. */
export async function lookThere(spaces, code, zone) {
  const topics = await spaces.run(code, (parts) => topicsIn(sideOf(parts, code, zone).raw), { mayUpdate: true });
  const list = spaces.list();
  const canRead = (one) => zone === 'research' && one.isOn && spacesFor(list, one).some((entry) => entry.code === code);
  return { topics, readers: list.connections.filter(canRead).map(({ kind, name }) => ({ kind, name })) };
}

function topicFor(to, topic) {
  const id = topic === undefined || topic === null ? GENERAL : String(topic);
  if (id !== GENERAL && !topicNode(to.raw, id)) throw new Refusal('not_found', 'That topic is no longer there.');
  return id;
}

/** Everything that goes, as it was at one moment: another program can save while this reads. */
const readWhole = (raw, what) =>
  raw.transaction(() => {
    const found = collect(raw, what);
    return { ...found, print: printOf(raw, found.ids), fields: readFields(raw, found.rows) };
  })();

/** Writes the notes there, all or nothing. */
function writeCopy(from, to, found, { copyId, files, topic }) {
  const now = nowUtcZ();
  const ours = knownIn(from.raw);
  return to.db.writeImmediate((db) => {
    // Another window can have asked for the same copy, or have removed the topic, while the files were copied.
    const twin = readRecord(db, copyId);
    if (twin) return { record: twin.record, isTwin: true };
    const topicTo = topicFor(to, topic);
    assertFilesThere(to, [...files.files.values()]);
    const joined = { db, privacyTier: to.db.privacyTier, writeImmediate: (fn) => ({ result: fn(db) }) };
    const { used, ...known } = found.fields;
    const fields = { ...bringFields(joined, used, { ...USER, now }), ...known };
    const ids = files.ids;
    const rows = rowsThere(found, {
      ...{ ids, files: files.files, fields, topicTo, wholeTopic: found.topic, now },
      ...{ from, to, tier: tierForZone(to.zone) },
      isOurs: (id) => ours.has(id),
    });
    const log = { ...USER, recordedAt: now, txId: crypto.randomUUID() };
    bringIn(db, rows, { ...log, tier: tierForZone(to.zone) });
    const nodes = rows.nodes.map(({ id }) => id);
    if (to.zone === 'research') keepFinance(from.raw, db, found, ids);
    const result = {
      ...{ copyId, notes: nodes.length, files: files.files.size, missingFiles: files.missing.length },
      ...{ newFields: fields.made, openId: ids.get(found.start[0]), to: { code: to.code, zone: to.zone } },
    };
    const record = {
      ...{ other: to.code, zone: to.zone, at: now, result, binned: null },
      ...{ ids: found.ids, start: found.start, topic: found.topic, print: found.print },
      ...{ copy: nodes, copyPrint: printOf(db, nodes), files: [...files.files.values()] },
      ...{ copyStart: found.start.map((id) => ids.get(id)), copyTopic: topicThere(found, ids) },
    };
    // Kept in the same step as the notes, so a stop before the original has it too is mended by asking again.
    writeRecord(db, copyId, { side: 'copy', record });
    return { record, isTwin: false };
  }).result;
}

/**
 * What counts as finance (#3584) is not copied to where an AI without Finance would read it. A whole topic takes its mark
 * with it, and a record takes what is in it. Anything else goes only into a topic that is marked there. It throws, so
 * nothing of the copy is kept.
 */
function keepFinance(from, db, found, ids) {
  const money = financeAmong(from, found.ids);
  if (money.length === 0) return;
  const own = topicThere(found, ids);
  if (own && readFinanceTopics({ db: from }).includes(found.topic)) markCopiedTopic(db, own);
  const there = money.map((id) => ids.get(id) ?? id);
  if (financeAmong(db, there).length < there.length) {
    throw new Refusal(
      'precondition',
      'Some of this counts as finance. Copy all of what it is part of, or pick a Finance topic there. To mark one, open Assistants in that workspace, then Finance topics. General can’t be marked.',
    );
  }
}

/** The topic that came along with its own record. General is there in every workspace already. */
const topicThere = ({ topic }, ids) => (topic === null || topic === GENERAL ? null : (ids.get(topic) ?? null));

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
    const keep = (record) =>
      from.db.writeImmediate((db) => {
        // What is known here already can say more: that the original went in the Bin.
        const known = readRecord(db, copyId);
        if (!known) writeRecord(db, copyId, { side: 'original', ...record });
        return resultOf(known ?? record);
      }).result;
    const written = readRecord(there.raw, copyId);
    if (written) return keep(written.record);
    topicFor(there, target.topic);
    const found = readWhole(from.raw, what);
    const ids = newIds(there.raw, found.rows);
    const files = await copyFiles(from, there, found.files, ids);
    if (printOf(from.raw, found.ids) !== found.print)
      throw new Refusal('conflict', 'These notes changed while they were copied. Nothing was copied. Try again.');
    // Taken once more, because something there can have taken one of the ids since.
    const isStale = [...newIds(there.raw, found.rows)].some(([old, id]) => id !== ids.get(old) && ids.get(old) === old);
    if (isStale) throw new Refusal('conflict', 'Something changed there while this was copied. Try again.');
    const { record, isTwin } = writingAs({ kind: 'copy' }, () =>
      writeCopy(from, there, found, { copyId, files: { ...files, ids }, topic: target.topic }),
    );
    // Files that only the second of two copies wrote go the next time that files are removed.
    if (!isTwin) files.keepAll();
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

/**
 * Puts the original in the Bin, when the copy is still what it was and the original too. When a file was missing or damaged,
 * the original is the only place where it can still be put right, so then the user says so first.
 */
export function binOriginal(spaces, code, { copyId, isSure = false }) {
  return withCopy(spaces, code, copyId, (from, there, record) => {
    if (record.binned) return resultOf(record);
    if (record.result.missingFiles > 0 && isSure !== true) return { asks: 'files', ...resultOf(record) };
    return writingAs({ kind: 'owner' }, () =>
      from.db.writeImmediate((db) => {
        if (!isCopyWhole(there.raw, record))
          throw new Refusal('conflict', 'The copy was changed or removed since. The original stays where it is.');
        assertFilesThere(there, record.files);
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
    assertOriginalThere(db, record);
    writeRecord(db, copyId, { ...record, binned: null });
  });
}

/** A copy goes only while every note that it was made from is still there. */
function assertOriginalThere(db, { ids }) {
  if (!ids.every((id) => isLive(db, id)))
    throw new Refusal('conflict', 'The original is not all here any more, so the copy stays where it is.');
}

/** Whether something there that is not part of the copy uses it now: a note in its topic, or a note that it was put in. */
function isUsedThere(raw, { copyTopic }, left) {
  const ids = JSON.stringify(left);
  const other = 'NOT IN (SELECT value FROM json_each(@ids))';
  const inOthers = raw
    .prepare(
      `SELECT 1 FROM placements WHERE child_id IN (SELECT value FROM json_each(@ids)) AND parent_id ${other}
         AND deleted_at IS NULL LIMIT 1`,
    )
    .get({ ids });
  if (inOthers) return true;
  if (copyTopic === null) return false;
  const inTopic = raw.prepare(
    `SELECT 1 FROM nodes WHERE topic = @topic AND id ${other} AND deleted_at IS NULL LIMIT 1`,
  );
  return Boolean(inTopic.get({ ids, topic: copyTopic }));
}

/**
 * Takes a copy or a move back: first the original is there again, and then the copy goes in the Bin of the other one. With
 * `keepCopy` only the first, for a copy that was changed since.
 */
export function undoCopy(spaces, code, { copyId, isSure = false, keepCopy = false }) {
  return withCopy(spaces, code, copyId, (from, there, record) => {
    const left = record.copy.filter((id) => isLive(there.raw, id));
    const target = { code: there.code, zone: there.zone };
    if (keepCopy === true) {
      if (record.binned) writingAs({ kind: 'owner' }, () => bringBack(from, record, copyId));
      return { isUndone: true, isCopyKept: true, stayed: 0, to: target };
    }
    const isChanged = () => !isCopyWhole(there.raw, record) || isUsedThere(there.raw, record, left);
    if (left.length > 0 && isSure !== true && isChanged()) return { asks: 'changed' };
    return writingAs({ kind: 'owner' }, () => {
      if (record.binned) bringBack(from, record, copyId);
      const what = { ids: left, start: record.topic === null ? record.copyStart : [], topic: record.copyTopic };
      const { result: stayed } = there.db.writeImmediate((db) => {
        assertOriginalThere(from.raw, record);
        if (left.length > 0 && isSure !== true && isChanged())
          throw new Refusal('conflict', 'The copy was changed just now, so it stays there too.');
        const { order, stay } = whatCanGo(db, what);
        hideAll(db, order);
        return stay.length;
      });
      return { isUndone: true, stayed, to: target };
    });
  });
}
