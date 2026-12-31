// A made-up vault with a row in every table and a value in every column, plus an exact copy-out for comparing vaults.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { rebuildOldTables } from '../src/core-data-store.mjs';
import { openEncryptedSqlite } from '../src/sqlite-engine.mjs';
import { listMigrations } from '../src/sqlite-migrations.mjs';

export const DAY = '2026-12-01T00:00:00.000Z';
const LATER = '2026-12-02T00:00:00.000Z';
const HEX = 'ab'.repeat(32);
const SRC_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src');

const node = (id, extra = {}) => ({
  id,
  role: 'element',
  kind: 'note',
  title: `Title of ${id} · "quotes" é 漢字 🌿`,
  topic: 'garden',
  created_at: DAY,
  updated_at: LATER,
  content_json: JSON.stringify({ note: `Words in ${id}`, blocks: [{ type: 'rich_text', text: 'a\nb' }] }),
  properties_json: JSON.stringify({ Cost: 420.1, _legacy_collection: 'items', _legacy_id: id }),
  ...extra,
});

/** Rows for the first format. Every later table or column needs a row here too, and a test says so when one is missing. */
function rowsFor(tier) {
  return {
    nodes: [
      node('plain'),
      node('everything', {
        role: 'container',
        kind: 'page',
        context_id: 'plain',
        lifecycle_status: 'paused',
        trust_status: 'official',
        verified_at: LATER,
        default_layout: 'grid',
        default_chrome: 'boxed',
        nesting_style: 'flush',
        source_query: '{"limit":5}',
        query_grammar: 'guard_v1',
        inspector_binding: 'selection',
        inspector_hint: '{"tab":"links"}',
        representations: '{"card":{"icon":"leaf"}}',
        persistence: 'ephemeral',
        bin_state: 'binned',
        closed_at: LATER,
        expires_at: '2027-01-01T00:00:00.000Z',
        created_by_kind: 'ai',
        updated_by_kind: 'importer',
        schema_ver: 3,
        valid_from: DAY,
        valid_to: LATER,
        rev: 7,
      }),
      node('section', { role: 'container', kind: 'section', default_layout: 'flow' }),
      node('drawing', { kind: 'ink' }),
      node('sheet', { kind: 'dataset' }),
      node('sound', { kind: 'audio' }),
      node('gone', { deleted_at: LATER }),
    ].map((r) => ({ ...r, privacy_tier: tier })),
    blobs: [
      {
        blob_id: 'blob-1',
        sha256: HEX,
        byte_size: 12,
        mime: 'image/png',
        chunk_ver: 1,
        pinned_at: LATER,
        created_at: DAY,
      },
    ],
    node_blobs: [{ node_id: 'plain', blob_id: 'blob-1' }],
    node_goals: [{ node_id: 'plain', goal_id: 'goal-1' }],
    edges: [
      {
        id: 'edge-1',
        from_id: 'plain',
        from_sub_kind: 'span',
        from_sub_id: 'span-1',
        to_id: 'everything',
        to_sub_kind: 'row',
        to_sub_id: '4',
        kind: 'annotates',
        direction_mode: 'bidirectional',
        anchor_space: 'element',
        anchor_json: '{"x":0.5}',
        properties_json: '{"why":"because"}',
        trust_status: 'official',
        verified_at: LATER,
        created_by_kind: 'ai',
        valid_from: DAY,
        valid_to: LATER,
        rev: 3,
        created_at: DAY,
        deleted_at: null,
      },
      { id: 'edge-2', from_id: 'gone', to_id: 'plain', kind: 'related', created_at: DAY, deleted_at: LATER },
    ],
    snapshots: [
      {
        id: 'snap-1',
        root_node_id: 'everything',
        as_at_rev_id: 1,
        recorded_at: DAY,
        basis_hash: HEX,
        payload_json: '{"nodes":[]}',
        created_by_kind: 'human',
        created_at: DAY,
      },
    ],
    placements: [
      {
        id: 'place-1',
        parent_id: 'everything',
        child_id: 'plain',
        x: 0.1,
        y: -20.25,
        w: 300,
        h: 120.5,
        col: 1,
        order_idx: 1.5,
        col_span: 2,
        row_span: 3,
        tab_order: 4,
        frozen_snapshot_id: 'snap-1',
        properties_json: '{"colour":"amber"}',
        created_by_kind: 'ai',
        rev: 5,
        deleted_at: null,
      },
      { id: 'place-2', parent_id: 'section', child_id: 'plain', deleted_at: LATER },
    ],
    datasets: [
      {
        dataset_id: 'sheet',
        table_name: 'ds_sheet',
        columns_json: '[{"col":"c_1","header":"Cost","type":"REAL"}]',
        schema_rev: 2,
        created_at: DAY,
      },
    ],
    ds_sheet: [
      { row_id: 1, c_1: 0.1 },
      { row_id: 2, c_1: null },
    ],
    spans: [
      {
        span_id: 'span-1',
        node_id: 'plain',
        blob_id: 'blob-1',
        source_file: 'note.md',
        span_type: 'text_block_range',
        locator_json: '{"start":0,"end":5}',
        excerpt_sha256: HEX,
        created_at: DAY,
        deleted_at: null,
      },
      {
        span_id: 'span-2',
        node_id: 'gone',
        span_type: 'media_time',
        locator_json: '{}',
        created_at: DAY,
        deleted_at: LATER,
      },
    ],
    ink_strokes: [
      {
        stroke_id: 'stroke-1',
        ink_node_id: 'drawing',
        seq: 1,
        coord_unit: 'px',
        page: 2,
        ref_w: 800,
        ref_h: 600,
        min_x: 1,
        min_y: 2,
        max_x: 9,
        max_y: 8,
        path_json: '[[1,2],[9,8],[4,4]]',
        color: '#e11d48',
        width: 2.5,
        rev: 2,
        created_at: DAY,
        deleted_at: null,
      },
      {
        stroke_id: 'stroke-2',
        ink_node_id: 'drawing',
        seq: 2,
        min_x: 0,
        min_y: 0,
        max_x: 1,
        max_y: 1,
        path_json: '[[1,1],[0,0]]',
        color: '#111111',
        created_at: DAY,
        deleted_at: LATER,
      },
    ],
    timeline_tracks: [
      {
        id: 'track-1',
        container_id: 'everything',
        name: 'Tour',
        audio_node_id: 'sound',
        duration_ms: 9000,
        rev: 2,
        deleted_at: null,
      },
      { id: 'track-2', container_id: 'section', name: 'Old', deleted_at: LATER },
    ],
    timeline_cues: [
      {
        id: 'cue-1',
        track_id: 'track-1',
        step_idx: 1,
        at_ms: 4000,
        duration_ms: 500,
        easing: 'linear',
        target_node_id: 'drawing',
        target_stroke_id: 'stroke-1',
        target_span_id: null,
        props_json: '{"stroke_progress":0.5}',
        rev: 2,
      },
      { id: 'cue-2', track_id: 'track-1', target_node_id: 'plain', target_span_id: 'span-1' },
      {
        id: 'cue-3',
        track_id: 'track-1',
        at_ms: 1000,
        duration_ms: 800,
        easing: 'bounce',
        target_node_id: 'plain',
        props_json: '{"dy":0,"fx":{"id":"fx-1","name":"slide","v":1},"opacity":1}',
      },
    ],
    view_overrides: [
      {
        id: 'view-1',
        target_container_id: 'everything',
        owner_id: 'reader',
        name: 'My view',
        layout_mode: 'table',
        chrome: 'whisper',
        nesting_style: 'indented',
        deltas_json: '{"calm_mode":true,"kept":{"for":"later"}}',
        persistence: 'saved',
        bin_state: 'open',
        closed_at: LATER,
        expires_at: LATER,
        created_by_kind: 'human',
        rev: 4,
        updated_at: LATER,
        deleted_at: null,
      },
      { id: 'view-2', target_container_id: 'section', updated_at: LATER, deleted_at: LATER },
      {
        id: 'view-3',
        target_container_id: 'everything',
        owner_id: 'app:timeline',
        deltas_json: '{"moments":[{"at":0,"id":"m1","name":"Start","see":"plain"}],"unit":"click","v":1}',
        persistence: 'saved',
        updated_at: LATER,
      },
    ],
    revisions: [
      {
        rev_id: 11,
        tx_id: 'tx-1',
        entry_kind: 'diff',
        base_rev_id: 10,
        record_rev: 7,
        table_name: 'nodes',
        record_id: 'everything',
        op: 'update',
        diff_json: '[{"op":"replace","path":"/title"}]',
        pinned_reason: 'official',
        recorded_at: LATER,
        source: 'host',
        actor_kind: 'human',
        actor_id: 'human',
        trust_status: 'official',
        confirm_digest: HEX,
        verified_at: LATER,
      },
    ],
  };
}

const fieldRows = () => [
  {
    id: 'field-cost',
    storage_key: 'Cost',
    name: 'Price',
    kind: 'money',
    kept_json: '[]',
    choices_json: '[{"id":"low","name":"Low"}]',
    settings_json: '{"currency":"AUD"}',
    created_by_kind: 'system',
    rev: 3,
    created_at: DAY,
    updated_at: LATER,
    deleted_at: null,
  },
  {
    id: 'field-old',
    storage_key: 'Old',
    name: 'Old',
    kind: 'text',
    created_at: DAY,
    updated_at: DAY,
    deleted_at: LATER,
  },
];

function insertRows(db, rows) {
  for (const [table, list] of Object.entries(rows)) {
    for (const row of list) {
      const cols = Object.keys(row);
      db.prepare(`INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map((c) => `@${c}`).join(', ')})`).run(row);
    }
  }
}

/** The list of fields came with format 7, so an older vault has none to carry over. */
export const addFieldRows = (db) => insertRows(db, { fields: fieldRows() });

/** Which assistant, why and for what job came with format 8. */
export const addWhoAndWhy = (db) =>
  db
    .prepare(
      "UPDATE revisions SET agent_name = 'Grok', why = 'The guide says so.', job = 'Check the roses', from_rev = 6 WHERE rev_id = 11",
    )
    .run();

/** Baselines came with format 9. */
export function addBaselines(db) {
  // These rows are not the work of an older app.
  db.exec(
    "UPDATE vault_meta SET value = (SELECT CAST(MAX(rev_id) AS TEXT) FROM revisions) WHERE key = 'baselines_rev'",
  );
  insertRows(db, {
    baselines: [
      {
        id: 'base-1',
        node_id: 'everything',
        set_at: DAY,
        kind: 'user',
        as_at_rev_id: 10,
        ticked_rev_id: 9,
        node_json: '{"id":"everything","title":"Then"}',
        items_json: '[{"child_id":"plain","id":"place-1"}]',
        strokes_json: '[]',
        is_current: 0,
        waiting_since: LATER,
        ended_at: LATER,
      },
    ],
  });
}

/** What a data table from before says once it is made again in the form of format 10. No value is lost. */
export const SHEET_NOW = Object.freeze({
  'datasets/sheet': {
    columns_json: JSON.stringify([
      {
        ...{ col: 'c_1', header: 'Cost', type: 'TEXT', kind: 'number', kind_rev: 1, place: 1 },
        ...{ settings: {}, choices: [], hidden_by: null },
      },
    ]),
  },
  'ds_sheet/1': { c_1: '0.1' },
});

/** The changes of data tables, and a paste that is not all in, came with format 10. */
export function addDataTables(db) {
  rebuildOldTables(db);
  db.prepare("UPDATE ds_sheet SET note_id = 'plain', hidden_by = 11, rev = 2 WHERE row_id = 1").run();
  insertRows(db, {
    data_changes: [
      { dataset_id: 'sheet', rev_id: 11, part: 0, changes_json: '[{"t":"marks","rows":[[1,1,null,11]]}]' },
    ],
    data_pastes: [
      {
        ...{ dataset_id: 'sheet', paste_id: 'paste-01', part: 1, actor_kind: 'human', actor_id: 'human' },
        ...{ kept_at: DAY, row_count: 1, parts: 2, about: 'Prices', rows_json: '[["7"]]' },
      },
    ],
  });
}

/** Fills a vault that is already open. The rows with no home in an older format are added when the table exists. */
export function fillVault(db, tier) {
  db.exec('CREATE TABLE ds_sheet (row_id INTEGER PRIMARY KEY, "c_1" REAL)');
  insertRows(db, rowsFor(tier));
  if (db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'node_tags'").get()) {
    insertRows(db, { node_tags: [{ node_id: 'plain', tag: 'roses', created_at: DAY }] });
  }
  if (db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'fields'").get()) addFieldRows(db);
  if (db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'baselines'").get()) addBaselines(db);
  if (db.prepare("SELECT 1 FROM pragma_table_info('revisions') WHERE name = 'why'").get()) addWhoAndWhy(db);
  if (db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'data_changes'").get()) addDataTables(db);
}

/** Writes a vault exactly as the first version of the app left it, with a row in every table it had. */
export function writeFirstFormatVault({ dbPath, keyHex, tier }) {
  const db = openEncryptedSqlite(dbPath, keyHex, { isPrivate: tier === 'tier1_private' });
  db.exec(fs.readFileSync(path.join(SRC_DIR, 'migrations', '001_init.sql'), 'utf8'));
  insertRows(db, {
    vault_meta: Object.entries({
      vault_id: 'made-up-vault',
      privacy_tier: tier,
      schema_version: '1',
      blob_format_ver: '1',
      change_seq: '42',
    }).map(([key, value]) => ({ key, value })),
  });
  fillVault(db, tier);
  return db;
}

/** The tables that hold content. The word index is rebuilt from `nodes`, so it is checked by its own integrity check. */
export function contentTables(db) {
  return db
    .prepare(
      `SELECT name FROM sqlite_master
       WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'nodes_fts%' ORDER BY name`,
    )
    .all()
    .map((r) => r.name);
}

/** Every column of every row of every table, keyed by table. Nothing is counted or summarised. */
export function dumpVault(db) {
  return Object.fromEntries(
    contentTables(db).map((t) => [
      t,
      db
        .prepare(`SELECT * FROM ${t}`)
        .all()
        .map((r) => ({ ...r }))
        .sort((a, b) => JSON.stringify(Object.values(a)).localeCompare(JSON.stringify(Object.values(b)))),
    ]),
  );
}

export function dumpVaultFile(dbPath, keyHex, { isPrivate = false } = {}) {
  const db = openEncryptedSqlite(dbPath, keyHex, { isPrivate });
  try {
    return dumpVault(db);
  } finally {
    db.close();
  }
}

/** The real upgrades, followed by made-up ones from a future app. */
export function withFutureUpgrades(dir, sqlTexts) {
  const known = listMigrations();
  let version = known.at(-1).version;
  const future = sqlTexts.map((sql) => {
    version += 1;
    const file = `${String(version).padStart(3, '0')}_future.sql`;
    const fullPath = path.join(dir, file);
    fs.writeFileSync(fullPath, sql);
    return { version, file, fullPath };
  });
  return [...known, ...future];
}
