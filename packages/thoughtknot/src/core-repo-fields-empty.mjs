// Removes deleted fields for good, when the bin is emptied (#3346).
import { deletedKeys, hideKeys } from './field-privacy.mjs';
import { lastRevision } from './core-repo-bin.mjs';
import { canonicalJson } from './core-repo-helpers.mjs';
import { logRevision } from './core-revisions.mjs';

/** The rows of a table that can hold one of these keys. A key with a quote in it is written in several ways. */
function rowsWith(db, columns, from, keys) {
  const looks = keys.some((k) => /["\\]/.test(k))
    ? '1'
    : keys.map((_, i) => `${from.look.map((c) => `instr(${c}, @k${i}) > 0`).join(' OR ')}`).join(' OR ');
  const params = looks === '1' ? {} : Object.fromEntries(keys.map((k, i) => [`k${i}`, k]));
  return db.prepare(`SELECT ${columns} FROM ${from.table} WHERE ${from.only} AND (${looks})`).all(params);
}

function cleanNote(db, node, keys) {
  const { properties_json: props } = hideKeys({ properties_json: node.properties_json }, keys);
  const content = hideKeys(JSON.parse(node.content_json), keys);
  const next = { props, content: canonicalJson(content) };
  if (props === node.properties_json && next.content === canonicalJson(JSON.parse(node.content_json))) return;
  // A new version, so that a screen with the old copy can't write the values back. The check stays, because the user
  // took these values away before this, and it is not a change to what was checked.
  db.prepare('UPDATE nodes SET properties_json = @props, content_json = @content, rev = rev + 1 WHERE id = @id').run({
    ...next,
    content: next.content === canonicalJson(JSON.parse(node.content_json)) ? node.content_json : next.content,
    id: node.id,
  });
}

/** Takes the values off every note, also in the bin, and out of the change log. Returns how many fields went. */
export function removeDeletedFields(db, asAt, log) {
  const gone = db
    .prepare(`SELECT * FROM fields WHERE storage_key IN (SELECT value FROM json_each(?))`)
    .all(JSON.stringify(deletedKeys(db)))
    .filter((row) => (lastRevision(db, 'fields', row.id)?.rev_id ?? 0) <= asAt);
  if (gone.length === 0) return 0;
  const list = gone.map((row) => row.storage_key);
  const keys = new Set(list);
  const notes = { table: 'nodes', only: '1', look: ['properties_json', 'content_json'] };
  for (const node of rowsWith(db, 'id, properties_json, content_json', notes, list)) cleanNote(db, node, keys);
  const entries = { table: 'revisions', only: "table_name = 'nodes'", look: ['diff_json'] };
  const save = db.prepare('UPDATE revisions SET diff_json = ? WHERE rev_id = ?');
  for (const { rev_id: id, diff_json: diff } of rowsWith(db, 'rev_id, diff_json', entries, list)) {
    const next = hideKeys(diff, keys);
    if (next !== diff) save.run(next, id);
  }
  for (const row of gone) {
    db.prepare("DELETE FROM revisions WHERE table_name = 'fields' AND record_id = ?").run(row.id);
    db.prepare('DELETE FROM fields WHERE id = ?').run(row.id);
    const diff = { purged: true };
    logRevision(db, { ...log, recordRev: row.rev + 1, tableName: 'fields', recordId: row.id, op: 'purge', diff });
  }
  return gone.length;
}
