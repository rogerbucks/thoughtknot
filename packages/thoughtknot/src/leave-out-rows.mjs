// Which rows of each table a call that goes without something gets (leave-out-views.mjs). `temp.left_out` and the other
// lists say what that is.
import { FORMULAS } from '../web/field-cells.js';
import { FINANCE_TOPICS } from './finance-topics.mjs';
import { LAST_VIEWS, USER_VIEWS_SQL } from './user-views.mjs';

/** A total that was kept beside a formula, in an older version, can have been worked out from what is left out. */
export const hasTotal = (column) => `instr(${column}, '${FORMULAS}') > 0`;

export const OUT = 'SELECT id FROM temp.left_out';
export const isIn = (column) => `${column} NOT IN (${OUT})`;
const seen = (column, table, key = 'id') => `${column} IN (SELECT ${key} FROM temp.${table})`;
export const isTie = 'id NOT IN (SELECT id FROM temp.left_out_ties)';
export const isSeenView = (column) => `${column} NOT IN (SELECT id FROM temp.left_out_views)`;
/** No call that goes without something gets the history of a view that is only for the user, where its older words are. */
const HAS_USER_VIEW = (row) =>
  `(${row}.table_name = 'view_overrides' AND ${row}.record_id IN (SELECT id FROM main.view_overrides WHERE owner_id IN (${USER_VIEWS_SQL})))`;
const NO_USER_VIEWS = `NOT ${HAS_USER_VIEW('revisions')} AND NOT (revisions.table_name = 'steps'
    AND EXISTS (SELECT 1 FROM main.revisions v WHERE v.tx_id = revisions.record_id AND ${HAS_USER_VIEW('v')}))`;
const oneOf = (table, key) => `(table_name = '${table}' AND ${seen('record_id', table, key)})`;

/** Which rows of each table are there. A table without a line here is empty, until someone has thought about it. */
export const ROWS = Object.freeze({
  // An old import kept versions of records in here.
  vault_meta: `key NOT LIKE 'backup_history%' AND key NOT IN ('data_emptying', '${FINANCE_TOPICS}', '${LAST_VIEWS}') AND key NOT IN (SELECT key FROM temp.left_out_kept)`,
  nodes: isIn('id'),
  edges: `${isIn('from_id')} AND ${isIn('to_id')} AND ${isTie}`,
  placements: `${isIn('parent_id')} AND ${isIn('child_id')} AND ${isTie}`,
  node_tags: isIn('node_id'),
  node_goals: isIn('node_id'),
  node_blobs: isIn('node_id'),
  blobs: seen('blob_id', 'node_blobs', 'blob_id'),
  datasets: isIn('dataset_id'),
  data_changes: isIn('dataset_id'),
  // What a person pasted and hasn't used yet. No assistant reads it, whatever it may see. The user's window does.
  data_pastes: '0',
  spans: isIn('node_id'),
  ink_strokes: isIn('ink_node_id'),
  timeline_tracks: `${isIn('container_id')} AND (audio_node_id IS NULL OR ${isIn('audio_node_id')})`,
  timeline_cues: `${isIn('target_node_id')} AND ${seen('track_id', 'timeline_tracks')}`,
  view_overrides: `${isIn('target_container_id')} AND ${isSeenView('id')}`,
  fields: 'id NOT IN (SELECT id FROM temp.left_out_fields)',
  snapshots: `${isIn('root_node_id')} AND id NOT IN (SELECT id FROM temp.left_out_copies)`,
  baselines: `${isIn('node_id')} AND id NOT IN (SELECT id FROM temp.left_out_copies)`,
  revisions: `(${[
    ...'nodes edges placements timeline_tracks timeline_cues view_overrides fields snapshots baselines'
      .split(' ')
      .map((table) => oneOf(table, 'id')),
    oneOf('spans', 'span_id'),
    // Many strokes at once are logged under their drawing.
    oneOf('ink_strokes', 'stroke_id'),
    `(table_name = 'ink_strokes' AND ${seen('record_id', 'nodes')})`,
    oneOf('datasets', 'dataset_id'),
    `(table_name LIKE 'ds\\_%' ESCAPE '\\' AND ${seen('record_id', 'datasets', 'dataset_id')})`,
    `(table_name = 'steps' AND NOT EXISTS (SELECT 1 FROM main.revisions o
        WHERE o.tx_id = revisions.record_id AND o.record_id IN (${OUT})))`,
    // What the user is asked about two versions of a note, and what they decided about a change or a whole note.
    `(table_name = 'clashes' AND ${seen('record_id', 'nodes')})`,
    `(table_name = 'reviews' AND NOT EXISTS (SELECT 1 FROM temp.left_out l WHERE 'note/' || l.id = revisions.record_id)
      AND NOT EXISTS (SELECT 1 FROM main.revisions o
        WHERE o.tx_id = revisions.record_id AND o.record_id IN (${OUT})))`,
  ].join(' OR ')}) AND NOT ${hasTotal('diff_json')} AND ${NO_USER_VIEWS}
    AND CAST(rev_id AS TEXT) NOT IN (SELECT id FROM temp.left_out_revisions UNION ALL SELECT id FROM temp.left_out_told)`,
});

/** All there is to hide while the user's views are the only thing that is left out. Any other table is as it is. */
export const ONLY_VIEWS = Object.freeze({ view_overrides: isSeenView('id'), revisions: NO_USER_VIEWS });
