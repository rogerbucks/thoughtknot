// The changes that Undo and Redo can step through, for the list beside them (#3938): what each one was, where, and when.
// It reads the same steps as Undo itself, so a line of the list is always one that Undo knows.
import { partsOfRows } from './core-repo-change-words.mjs';
import { describeEntry, rowsOfEntry, stacksOf } from './core-repo-steps.mjs';
import { readRow } from './core-repo-undo-rows.mjs';
import { isUser, nameStep, stands } from './core-repo-undo.mjs';
import { toTell } from './leave-out-options.mjs';
import { whoWrites } from './who-writes.mjs';
import { shortLine } from '../web/short-line.js';

const MOST = 30;
/** The label says these already. */
const IN_LABEL = new Set(['Title', 'Items']);

const isThere = (db, id) => readRow(db, 'nodes', id)?.deleted_at === null;

/** The line that changed. An assistant hears only of words of a note that is not in the Bin. */
function lineOf(db, ctx, rows) {
  const told = isUser(ctx) ? rows : rows.filter((r) => r.table_name === 'nodes' && isThere(db, r.record_id));
  if (told.length === 0) return null;
  const isWords = (one) => (one.was || one.now) && !one.isLook && !one.isHidden && !one.raw && !IN_LABEL.has(one.name);
  const { parts } = partsOfRows(db, told);
  const part = parts.find((one) => isWords(one) && (isUser(ctx) || one.name === 'Words'));
  if (!part) return null;
  // Before it is cut, because half a link can't be told from other words, and would go out with the title in it.
  const { leaveOut } = whoWrites();
  const asTold = (text) => (leaveOut ? leaveOut(toTell(db, text)) : toTell(db, text));
  const line = shortLine(...[part.was, part.now].map(asTold));
  return line.was || line.now ? { part: part.name, ...line } : null;
}

/** The note that a change is in: where it put something, or else where the note that it names is. */
function placeOf(db, rows, node) {
  // A move takes an item out of one note and puts it in another, and the one that it went to counts.
  const isNew = (r) => Number(r.op === 'insert');
  const places = rows.filter((r) => r.table_name === 'placements').sort((a, b) => isNew(b) - isNew(a));
  const placed = places.map((r) => readRow(db, 'placements', r.record_id));
  const own = placed.find((one) => one && (!node || one.child_id === node.id) && isThere(db, one.parent_id));
  const all = node?.role
    ? db.prepare('SELECT parent_id FROM placements WHERE child_id = ? AND deleted_at IS NULL ORDER BY order_idx, id')
    : null;
  const id = own?.parent_id ?? all?.all(node.id).find((one) => isThere(db, one.parent_id))?.parent_id;
  return id ? readRow(db, 'nodes', id).title || null : null;
}

function asLine(db, ctx, { step, entries }) {
  if (!stands(db, ctx, { entries })) return null;
  const label = nameStep(db, ctx, step, entries);
  if (!label) return null;
  const own = rowsOfEntry(db, step);
  const rows = own.length > 0 ? own : rowsOfEntry(db, entries[0]);
  const { node } = describeEntry(db, rows);
  return { step, label, at: rows.at(-1).recorded_at, where: placeOf(db, rows, node), line: lineOf(db, ctx, rows) };
}

/** Both lists, the next one first. `more` says that there are older ones than it holds. */
export function listSteps(studioDb, ctx) {
  const { db } = studioDb;
  const read = (stack) => {
    const lines = [];
    for (const one of stack.reverse()) {
      const line = asLine(db, ctx, one);
      if (line && lines.length === MOST) return { lines, more: true };
      if (line) lines.push(line);
    }
    return { lines, more: false };
  };
  const both = db.transaction(() => {
    const { undo, redo } = stacksOf(db, ctx);
    return { undo: read(undo), redo: read(redo) };
  });
  return both.deferred();
}
