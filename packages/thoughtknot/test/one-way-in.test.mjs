// Requirements: storage_contract, privacy_boundaries
// Notes are only changed through the rule layer (src/core-*.mjs), which checks each change, its version and who makes it,
// and keeps it in the history. SQLite has no stored procedures, so this test is what keeps other code off the tables.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const SRC = new URL('../src/', import.meta.url);

/** Tables that hold what the user or an assistant made, and its history. */
const NOTES = [
  ...['nodes', 'edges', 'placements', 'fields', 'spans', 'ink_strokes', 'view_overrides', 'snapshots', 'revisions'],
  ...['timeline_tracks', 'timeline_cues', 'node_tags', 'node_goals', 'node_blobs', 'blobs', 'datasets', 'baselines'],
];

/** The other files that write to them, and why each one may. Don't add a file here to get a change through. */
const MAY_WRITE = {
  'baseline-guard.mjs': 'keeps the version that the user stands behind, on every way in',
  'ephemeral-surfaces.mjs': 'closes and tidies up views that were never saved',
  'exit-hatch.mjs': 'fills an empty vault from an exported copy',
  'sqlite-engine.mjs': 'the update that needs the right version, for any table',
  'sqlite-vault-helpers.mjs': 'the older save route, with checks and history of its own',
  'sqlite-vault-links.mjs': 'the older save route, for links and places',
  'working-trust.mjs': 'archives notes when their time is up',
};

const TABLE = String.raw`(?:main\.)?"?(\$\{[^}]*\}|\w+)"?`;
const WRITES = new RegExp(
  String.raw`\b(?:(?:INSERT|REPLACE)\s+(?:OR\s+\w+\s+)?INTO|DELETE\s+FROM)\s+${TABLE}` +
    String.raw`|\bUPDATE\s+(?:OR\s+\w+\s+)?${TABLE}(?:\s+(?:AS\s+)?\w+)?\s+SET\b`,
  'g',
);

/** The notes tables that this code writes to. A name that is filled in later could be any of them. */
const writesTo = (code) =>
  [...code.matchAll(WRITES)].map((m) => m[1] ?? m[2]).filter((name) => name.startsWith('${') || NOTES.includes(name));

test('only the rule layer, and the few files named here, write to the tables that hold notes', () => {
  const writers = fs
    .readdirSync(SRC)
    .filter((name) => name.endsWith('.mjs') && !name.startsWith('core-'))
    .filter((name) => writesTo(fs.readFileSync(new URL(name, SRC), 'utf8')).length > 0);
  assert.deepEqual(writers.sort(), Object.keys(MAY_WRITE).sort());
});

test('a write is found however it is written', () => {
  assert.deepEqual(writesTo('INSERT OR IGNORE INTO nodes (id)'), ['nodes']);
  assert.deepEqual(writesTo('UPDATE placements\n     SET x = 1'), ['placements']);
  assert.deepEqual(writesTo('UPDATE ${table} SET x = 1'), ['${table}']);
  assert.deepEqual(writesTo('DELETE FROM ${name}'), ['${name}']);
  assert.deepEqual(writesTo('UPDATE OR IGNORE nodes SET x = 1; UPDATE edges AS e SET x = 1'), ['nodes', 'edges']);
  assert.deepEqual(writesTo('INSERT INTO main.nodes (id); REPLACE INTO "spans" (id)'), ['nodes', 'spans']);
  assert.deepEqual(writesTo('UPDATE feed_sources SET x = 1; INSERT INTO nodes_fts VALUES (1)'), []);
});
