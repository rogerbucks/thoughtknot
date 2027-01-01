// What an assistant is not told of the change log (#3337 section 8).
import { DELETED, EMPTIED, NODES, PARTS, PUT_BACK } from './core-repo-bin.mjs';

/** Leaves out of the change log what would tell an assistant about the bin (#3337 section 8). */
const live = (table, pk, ref) =>
  `(table_name <> '${table}' OR EXISTS (SELECT 1 FROM ${table} t${ref ? ` JOIN nodes n ON n.id = t.${ref}` : ''}
    WHERE t.${pk} = record_id AND ${ref ? 'n' : 't'}.deleted_at IS NULL))`;
export const WITHOUT_BIN = [
  "op NOT IN ('delete', 'purge')",
  `tx_id NOT LIKE '${DELETED}%'`,
  `tx_id NOT LIKE '${PUT_BACK}%'`,
  `tx_id NOT LIKE '${EMPTIED}%'`,
  // Which change was undone names the change, and that can be a deletion.
  "table_name NOT IN ('steps', 'clashes', 'reviews', 'challenges', 'exports', 'workflow', 'settings')",
  `NOT (tx_id LIKE 'undo/%' AND diff_json LIKE '%"/deleted_at"%')`,
  ...[NODES, ...PARTS].map((part) => live(part.table, part.pk)),
  live('fields', 'id'),
  live('timeline_cues', 'id', 'target_node_id'),
  live('snapshots', 'id', 'root_node_id'),
  // Data tables are closed to assistants, and an entry can hold what was removed from one (#3542).
  "table_name <> 'datasets' AND table_name NOT GLOB 'ds_*'",
].join(' AND ');
