// Whether a window that saves its copy of a deleted record is behind what was deleted (#3426).
import { saysTheSame } from './checked-records.mjs';
import { REV_CHECKED_COLLECTIONS, Refusal } from './schema.mjs';
import { rowToRecord } from './sqlite-vault-helpers.mjs';

/** The open windows. They send back a whole record that they read some time ago. Anything else means to add it again. */
const WINDOWS = new Set(['page', 'mcp_app']);

const parse = (raw) => (typeof raw === 'string' ? JSON.parse(raw) : raw);
const titleOf = (record) => String(record.name || record.title || record.label || record.id);

/** Whether the last change before the deletion gave the record a new number. A new title or tag on its own does not. */
function wasCounted(db, id) {
  const last = db
    .prepare(
      `SELECT op, diff_json FROM revisions WHERE table_name = 'nodes' AND record_id = ? AND op <> 'delete'
       AND tx_id NOT LIKE 'putback/%' ORDER BY rev_id DESC LIMIT 1`,
    )
    .get(id);
  if (!last || last.op === 'insert') return true;
  const diff = JSON.parse(last.diff_json);
  const words = Array.isArray(diff) && diff.find((d) => d.path === '/content_json');
  return Boolean(words) && parse(words.before)?.rev !== parse(words.after)?.rev;
}

/**
 * The record was changed and then deleted somewhere else. Saving an old copy would bring it back without the newer
 * words, so that is refused. An undo in the same window sends a higher number, or the same words again.
 */
export function assertNotBehind(db, { collection, record, source, row }) {
  if (!WINDOWS.has(source) || !REV_CHECKED_COLLECTIONS.has(collection)) return;
  const deleted = rowToRecord(row);
  const isNext = typeof deleted.rev !== 'number' || record.rev > deleted.rev;
  if (isNext && wasCounted(db, row.id)) return;
  if (titleOf(record) === row.title && saysTheSame(record, deleted)) return;
  throw new Refusal('aborted', 'There is a newer copy of this than the one you have open. Load it again first.');
}
