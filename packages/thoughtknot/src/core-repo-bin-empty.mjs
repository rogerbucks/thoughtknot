// Emptying the bin (#3359). Nothing undoes it. It removes each item with all that is on it, in the log and in files.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { carryOnEmptying, clearLog, finishEmptying, startEmptying, wiping } from './core-data-clean.mjs';
import { dropUnusedFields, isEmptying, isLastWhole, largeOf, markGoing } from './core-data-empty.mjs';
import { notesGoing } from './core-data-notes.mjs';
import { itemsInBin } from './core-repo-bin-lists.mjs';
import { namesOf, versionFinder } from './core-repo-bin-versions.mjs';
import { EMPTIED, inEntry, isEntryOf, lastRevision } from './core-repo-bin.mjs';
import { removeDeletedFields } from './core-repo-fields-kept.mjs';
import { nowUtcZ } from './core-repo-helpers.mjs';
import { logRevision, purgeNodes } from './core-revisions.mjs';
import { Refusal } from './schema.mjs';
import { assertActorAllowed } from './sqlite-engine.mjs';
import { mayRevive, runsByItself } from './sqlite-vault-links.mjs';
import { SEALED_SUFFIX, foldersOf, isStoredFileRel } from './stored-files.mjs';
import { purgeUserViews } from './core-repo-view-rules.mjs';

/** Files still to remove, so that a removal which was cut short is finished the next time. */
const TO_REMOVE = 'bin_files_to_remove';
// Media that only a frozen copy may still need.
const MEDIA_HELD = 'bin_media_held';
// A file's name as the whole of a value. In a frozen copy its quotes have a backslash.
const FILE_IN_TEXT = /"((?:media|notes|extracted|proposals)\/[^"\\]+)\\?"/g;
const SAFE_TABLE = /^[a-z][a-z0-9_]{0,63}$/;

const nameOf = (rel) => (rel.endsWith(SEALED_SUFFIX) ? rel.slice(0, -SEALED_SUFFIX.length) : rel);
const filesIn = (...texts) =>
  texts.flatMap((text) => [...String(text ?? '').matchAll(FILE_IN_TEXT)].map((m) => nameOf(m[1])));
const filesOf = (node) => filesIn(node.representations, node.content_json, node.properties_json);

/** The change log says what an item was before, so an older file of it can still be needed for going back. */
const LOG_WITH_FILES = ['media', 'notes', 'extracted', 'proposals']
  .map((d) => `instr(diff_json, '${d}/')`)
  .join(' OR ');

/** Every file that this vault still names: notes, items in the bin, older versions, frozen copies and the change log. */
function filesInUse(db) {
  const used = new Set();
  const add = (names) => names.forEach((name) => used.add(name));
  for (const node of db.prepare('SELECT representations, content_json, properties_json FROM nodes').iterate()) {
    add(filesOf(node));
  }
  for (const { payload_json: text } of db.prepare('SELECT payload_json FROM snapshots').iterate()) add(filesIn(text));
  for (const { node_json: text } of db.prepare('SELECT node_json FROM baselines').iterate()) add(filesIn(text));
  for (const { diff_json: text } of db.prepare(`SELECT diff_json FROM revisions WHERE ${LOG_WITH_FILES}`).iterate()) {
    add(filesIn(text));
  }
  for (const row of db.prepare('SELECT DISTINCT source_file FROM spans WHERE source_file IS NOT NULL').iterate()) {
    used.add(nameOf(row.source_file));
  }
  return used;
}

/** Every file these items name now, named before, or name in a frozen copy of them. */
function filesNamedBy(db, nodes) {
  const ids = JSON.stringify(nodes.map((n) => n.id));
  const theirs = 'IN (SELECT value FROM json_each(?))';
  const log = db.prepare(
    `SELECT diff_json AS text FROM revisions WHERE table_name = 'nodes' AND record_id ${theirs} AND (${LOG_WITH_FILES})`,
  );
  const frozen = db.prepare(`SELECT payload_json AS text FROM snapshots WHERE root_node_id ${theirs}`);
  const kept = db.prepare(`SELECT node_json AS text FROM baselines WHERE node_id ${theirs}`);
  return [
    ...nodes.flatMap(filesOf),
    ...[...log.all(ids), ...frozen.all(ids), ...kept.all(ids)].flatMap((row) => filesIn(row.text)),
  ];
}

/** Each item, the drawings that this same deletion took with it, and every version the app kept of them. */
function goesWith(db, items) {
  const row = db.prepare('SELECT * FROM nodes WHERE id = ? AND deleted_at IS NOT NULL');
  const versions = versionFinder(db);
  const out = new Map();
  for (const { node, last } of items) {
    const ids = isEntryOf(last, node.id)
      ? inEntry(db, last.tx_id, 'nodes', 'delete')
          .map((r) => r.record_id)
          .filter((id) => lastRevision(db, 'nodes', id).tx_id === last.tx_id)
      : [];
    for (const one of new Set([node.id, ...ids])) {
      const found = row.get(one);
      if (found) for (const n of [found, ...versions(found)]) out.set(n.id, n);
    }
  }
  return [...out.values()];
}

/** Items that a place on show somewhere else is held to a frozen copy of. */
const shownFrozen = (db) =>
  new Set(
    db
      .prepare(
        `SELECT DISTINCT s.root_node_id FROM placements p JOIN snapshots s ON s.id = p.frozen_snapshot_id
         WHERE p.child_id <> s.root_node_id AND p.parent_id <> s.root_node_id AND p.deleted_at IS NULL`,
      )
      .pluck()
      .all(),
  );

/** How many frozen copies of other notes hold something that is in the bin. They keep what they showed. */
export function frozenCopiesOfBin(db) {
  const inBin = db.prepare('SELECT 1 FROM nodes WHERE id = ? AND deleted_at IS NOT NULL');
  let count = 0;
  for (const copy of db.prepare('SELECT root_node_id, payload_json FROM snapshots').iterate()) {
    if (inBin.get(copy.root_node_id)) continue;
    const { nodes = [] } = JSON.parse(copy.payload_json);
    if (Array.isArray(nodes) && nodes.some((n) => inBin.get(String(n?.id)))) count += 1;
  }
  return count;
}

function dropTableOf(db, id) {
  const data = db.prepare('SELECT table_name FROM datasets WHERE dataset_id = ?').get(id);
  if (!data) return;
  if (!SAFE_TABLE.test(data.table_name)) throw new Refusal('schema', 'That table has a name that is not safe.');
  db.prepare('DELETE FROM datasets WHERE dataset_id = ?').run(id);
  db.prepare("DELETE FROM revisions WHERE table_name IN ('datasets', ?) AND record_id = ?").run(data.table_name, id);
  db.exec(`DROP TABLE IF EXISTS "${data.table_name}"`);
}

/** Items that were only ever in a note that is going. They stay, so they must still be listed as in no note. */
function namesOfContents(db, going) {
  const inside = db.prepare(
    `SELECT p.id, p.child_id FROM placements p JOIN nodes h ON h.id = p.parent_id
     WHERE p.parent_id = ? AND h.kind <> 'grouping'`,
  );
  const kept = [...going].flatMap((id) => inside.all(id)).filter((p) => !going.has(p.child_id));
  return new Map(kept.map((p) => [p.child_id, p.id]));
}

/** What an import of an old backup kept of earlier versions and of its own bin. No screen shows these. */
function dropFromImportedHistory(db, nodes) {
  const names = nodes.map(namesOf);
  const gone = new Set(names.flatMap(({ ids, names: from }) => ids.flatMap((id) => from.map((c) => `${c}/${id}`))));
  const anyOf = new Set(names.flatMap(({ ids }) => ids));
  const isGone = (row) => {
    const id = String(row?.recordId ?? row?.record?.id ?? row?.before?.id ?? row?.id ?? '');
    const from = row?.collection ?? row?.store;
    return from ? gone.has(`${from}/${id}`) : anyOf.has(id);
  };
  const meta = db.prepare(
    "SELECT key, value FROM vault_meta WHERE key IN ('backup_history_bin', 'backup_history_versions')",
  );
  for (const { key, value } of meta.all()) {
    const rows = JSON.parse(value);
    if (!Array.isArray(rows) || !rows.some(isGone)) continue;
    const kept = JSON.stringify(rows.filter((row) => !isGone(row)));
    db.prepare('UPDATE vault_meta SET value = ? WHERE key = ?').run(kept, key);
  }
}

/** Finding what belongs to each of many removed notes needs these. They go again before the change is saved. */
const FOR_NOW = [
  'edges(from_id)',
  'edges(to_id)',
  'placements(parent_id)',
  'placements(child_id)',
  'spans(node_id)',
].concat(
  ['placements(frozen_snapshot_id)', 'snapshots(root_node_id)', 'timeline_cues(target_span_id)'],
  ['timeline_cues(target_stroke_id)', 'timeline_tracks(container_id)', 'timeline_tracks(audio_node_id)'],
  ['view_overrides(target_container_id)'],
);

function withIndexes(db, isNeeded, fn) {
  if (!isNeeded) return fn();
  FOR_NOW.forEach((on, i) => db.exec(`CREATE INDEX idx_for_now_${i} ON ${on}`));
  const out = fn();
  FOR_NOW.forEach((_, i) => db.exec(`DROP INDEX idx_for_now_${i}`));
  return out;
}

function removeNodes(db, nodes, log) {
  const going = new Set(nodes.map((n) => n.id));
  const ids = JSON.stringify([...going]);
  const contents = namesOfContents(db, going);
  db.prepare(
    `UPDATE placements SET frozen_snapshot_id = NULL WHERE deleted_at IS NOT NULL AND frozen_snapshot_id IN
       (SELECT id FROM snapshots WHERE root_node_id IN (SELECT value FROM json_each(?)))`,
  ).run(ids);
  for (const id of going) dropTableOf(db, id);
  dropFromImportedHistory(db, nodes);
  purgeNodes(db, [...going], log);
  db.prepare(
    `DELETE FROM revisions WHERE table_name = 'placements' AND op = 'purge'
       AND json_extract(diff_json, '$.child_id') IN (SELECT value FROM json_each(?))`,
  ).run(ids);
  for (const node of nodes) {
    const { _legacy_collection: collection = node.kind } = JSON.parse(node.properties_json || '{}');
    const diff = { purged: true, collection };
    logRevision(db, { ...log, recordRev: node.rev + 1, tableName: 'nodes', recordId: node.id, op: 'purge', diff });
  }
  for (const [childId, placeId] of contents) {
    const diff = { purged: true, child_id: childId };
    logRevision(db, { ...log, recordRev: 1, tableName: 'placements', recordId: placeId, op: 'purge', diff });
  }
}

/** Forgets media that nothing uses, and says which files held it. What a frozen copy may need is `held`. */
function dropUnusedBlobs(db, blobIds, blobsDir) {
  const isUsed = db.prepare(
    `SELECT 1 WHERE EXISTS (SELECT 1 FROM node_blobs WHERE blob_id = @id)
       OR EXISTS (SELECT 1 FROM spans WHERE blob_id = @id)`,
  );
  // A frozen copy does not say which media it needs, so while there is one, media it may need stays.
  const pinned = db.prepare(
    'SELECT 1 FROM blobs WHERE blob_id = ? AND pinned_at IS NOT NULL AND EXISTS (SELECT 1 FROM snapshots)',
  );
  const [files, held] = [[], []];
  for (const id of blobIds) {
    if (isUsed.get({ id })) continue;
    if (pinned.get(id)) {
      held.push(id);
      continue;
    }
    db.prepare('DELETE FROM blobs WHERE blob_id = ?').run(id);
    if (!/^[a-f0-9]{64}$/.test(id)) continue;
    const dir = blobsDir.endsWith('private') ? '' : id.slice(0, 2);
    const abs = path.join(blobsDir, dir);
    const names = fs.existsSync(abs) ? fs.readdirSync(abs).filter((name) => name.startsWith(`${id}.`)) : [];
    files.push(...names.map((name) => `blobs/${path.posix.join(dir, name)}`));
  }
  return { files, held };
}

const waiting = (db, key = TO_REMOVE) =>
  JSON.parse(db.prepare('SELECT value FROM vault_meta WHERE key = ?').get(key)?.value || '[]');

function keepWaiting(db, names, key = TO_REMOVE) {
  if (names.length === 0) return void db.prepare('DELETE FROM vault_meta WHERE key = ?').run(key);
  db.prepare(
    'INSERT INTO vault_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
  ).run(key, JSON.stringify([...new Set(names)]));
}

/**
 * Removes the files that are waiting. Nothing can be saved in between checking that a file is not used and removing it,
 * and a capture checks after it saved that its files are there. Returns how many are left.
 */
export function removeWaitingFiles(studioDb, { zoneDir, blobsDir }) {
  if (waiting(studioDb.db).length === 0) return 0;
  return studioDb.writeImmediate((db) => {
    const used = filesInUse(db);
    const hasBlob = db.prepare('SELECT 1 FROM blobs WHERE blob_id = ?');
    const left = waiting(db).filter((name) => {
      const isBlob = name.startsWith('blobs/');
      if (isBlob ? hasBlob.get(path.posix.basename(name).split('.')[0]) : used.has(name) || !isStoredFileRel(name)) {
        return false;
      }
      const paths = isBlob
        ? [path.join(blobsDir, name.slice('blobs/'.length))]
        : [path.join(zoneDir, name), path.join(zoneDir, `${name}${SEALED_SUFFIX}`)];
      try {
        for (const file of paths) fs.rmSync(file, { force: true });
        return false;
      } catch {
        return true;
      }
    });
    keepWaiting(db, left);
    return left.length;
  }).result;
}

/**
 * Has a stored file removed unless something uses it. Called before the file is written, so one that never got its item,
 * even after a crash, goes the next time that files are removed. Returns what to call once its item is there.
 */
export function removeUnlessUsed(studioDb, rel) {
  const name = nameOf(rel);
  const change = (names) => studioDb.writeImmediate((db) => keepWaiting(db, names(waiting(db))));
  change((names) => [...names, name]);
  return () => void change((names) => names.filter((other) => other !== name));
}

/** Whether a job that runs by itself would bring back something the user removed for good. */
function wasEmptied(db, collection, id) {
  return Boolean(
    db
      .prepare(
        `SELECT 1 FROM revisions WHERE table_name = 'nodes' AND op = 'purge' AND record_id IN (?, ?)
           AND json_extract(diff_json, '$.collection') = ?`,
      )
      .get(id, `vs-${collection}-${id}`.slice(0, 127), collection),
  );
}

/** Whether a save from this source leaves a record out, because the user deleted it. `row` is what is stored of it. */
export function staysOut(db, row, { collection, id, source, by = null }) {
  if (row) return Boolean(row.deleted_at) && !mayRevive(source, by);
  return runsByItself(source) && wasEmptied(db, collection, id);
}

/** Removes items for good, with everything on them. It is one transaction. Each of `whole` is marked, and goes later. */
function removeItems(db, items, { asAt, blobsDir, isRest }, log) {
  const shown = shownFrozen(db);
  const going = items.filter(({ node }) => !shown.has(node.id));
  // A large data table is emptied a little at a time first, and its note goes when it is empty.
  const whole = isRest ? [] : largeOf(db, going.map(({ node }) => node.id)); // prettier-ignore
  const notes = isRest ? [] : notesGoing(db, asAt, going).filter(({ node }) => !shown.has(node.id));
  const nodes = goesWith(db, [...notes, ...going.filter(({ node }) => !whole.includes(node.id))]);
  const media = db.prepare('SELECT blob_id FROM node_blobs WHERE node_id = ?');
  const blobIds = new Set(nodes.flatMap((n) => media.all(n.id).map((r) => r.blob_id)));
  const files = filesNamedBy(db, nodes);
  if (nodes.length > 0) withIndexes(db, nodes.length > 50, () => (removeNodes(db, nodes, log), dropUnusedFields(db)));
  const parts = isRest ? {} : markGoing(db, { asAt, whole }, log);
  const fields = isRest ? 0 : (purgeUserViews(db, asAt), removeDeletedFields(db, asAt, log));
  if (nodes.length + fields > 0 && (!isRest || isLastWhole(db))) {
    db.exec("INSERT INTO nodes_fts(nodes_fts) VALUES ('optimize')");
  }
  const blobs = dropUnusedBlobs(db, new Set([...blobIds, ...waiting(db, MEDIA_HELD)]), blobsDir);
  keepWaiting(db, [...waiting(db), ...files, ...blobs.files]);
  keepWaiting(db, blobs.held, MEDIA_HELD);
  const found = Object.entries({ fields, ...parts }).filter(([, count]) => count > 0);
  return {
    removed: going.length,
    kept: items.length - going.length,
    media_kept: blobs.held.filter((id) => blobIds.has(id)).length,
    ...Object.fromEntries(found),
  };
}

const logOf = (actorId, source = 'host') => ({
  ...{ txId: `${EMPTIED}${crypto.randomUUID()}`, recordedAt: nowUtcZ(), source },
  ...{ actorKind: 'human', actorId },
});

/** The note of a large data table, once nothing is left in the table. */
const removeTable =
  (studioDb, dirs) =>
  ({ id, up_to: asAt, by }) => {
    wiping(studioDb, () =>
      studioDb.writeImmediate((db) => {
        const items = itemsInBin(db, { isAll: true }).filter(({ node }) => node.id === id);
        removeItems(db, items, { asAt, ...dirs, isRest: true }, logOf(by));
      }),
    );
    removeWaitingFiles(studioDb, dirs);
  };

/**
 * The connection that clears what is marked. A call that goes without something, such as an assistant's, has one of its own
 * where that can't be touched, and which closes when the call ends. What the user removed goes in any case.
 */
const clearerOf = (studioDb) => {
  const { openedFrom: main } = studioDb;
  return main?.isOpen() && !main.db.readonly ? main : studioDb;
};
const clear = (how, studioDb, dirs = foldersOf(studioDb)) => {
  const own = clearerOf(studioDb);
  how(own, removeTable(own, dirs));
};

/** Goes on with what an emptying of the Bin marked and didn't finish, such as after a restart. */
export const goOnEmptying = (studioDb, dirs) => clear(carryOnEmptying, studioDb, dirs);
/** Finishes it now. A backup or an export must not hold what the user removed for good. */
export const endEmptying = (studioDb, dirs) => clear(finishEmptying, studioDb, dirs);

/**
 * Empties the bin of everything that was in it at `asAt`, which comes from the list the user was shown. An item stays if a
 * place that is still on show is held to a frozen copy of it. What takes long, from data tables, is marked here and goes
 * in the background. `emptying` says so.
 */
export function emptyBin(studioDb, { asAt, zoneDir, blobsDir }, rawCtx = {}) {
  assertActorAllowed(rawCtx.actorKind || 'human', { privileged: true });
  if (!Number.isInteger(asAt) || asAt < 0) throw new Refusal('schema', 'as_at is required.');
  const log = logOf(rawCtx.actorId || 'human', rawCtx.source);
  const dirs = { zoneDir, blobsDir };
  const out = wiping(studioDb, () => {
    const { result } = studioDb.writeImmediate((db) => {
      const items = itemsInBin(db).filter(({ last }) => (last?.rev_id ?? 0) <= asAt);
      return removeItems(db, items, { asAt, blobsDir }, log);
    });
    clearLog(clearerOf(studioDb).db);
    return result;
  });
  clear(startEmptying, studioDb, dirs);
  goOnEmptying(studioDb, dirs);
  const emptying = isEmptying(studioDb.db) ? { emptying: true } : {};
  return { ...out, ...emptying, files_left: removeWaitingFiles(studioDb, dirs) };
}
