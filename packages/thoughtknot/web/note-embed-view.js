// A place in the words of a note that shows a saved view of another note (#3851), such as "Unpaid" of Invoices. Which view it is
// stands beside the note and not in its words, because an assistant reads those and hears of no view. The line in the words
// has a number only where the same note stands there twice. What shows is the view as it is saved, never a draft.

import { EMBED_VIEWS, readEmbed } from './note-embed-line.js';
import { changeLine, sayShown, showAs, takeOutOfWords } from './note-embed-put.js';
import { menuHeading, menuRow } from './note-screen-menus.js';
import { allWords } from './note-words.js';
import { nameOf } from './note-view-jobs.js';
import { canHaveViews, isTable, parse, viewsOf } from './note-views.js';
import { make, remove } from './note-views-save.js';
import { wordsFor } from './words.js';

const say = wordsFor('embedView', { heading: 'Show a saved view', hint: 'with its filter and order' });
const OWNER = 'app:pointer';

/** The layout in which a place can show a note that looks like this. */
export const layoutHere = (layout, hasItems) => {
  const as = layout === 'spatial' ? 'map' : layout;
  return EMBED_VIEWS.includes(as) ? as : hasItems ? 'table' : 'card';
};

/** The rows for all places of one note in another, each with the number of its place. */
const allRows = ({ local }, noteId, id) =>
  (local.savedHere ?? []).flatMap((row) => {
    const { to, n = null } = parse(row.deltas_json);
    return row.target_container_id === noteId && to === id && n !== null ? [{ row, n }] : [];
  });
const rowsOf = (ctx, { noteId, id, n }) =>
  allRows(ctx, noteId, id).flatMap((one) => (one.n === (n ?? 0) ? [one.row] : []));

/** A place shows a data table as that is kept: all places of one table on a screen share its rows. */
const canShowViews = (ctx, id) =>
  Boolean(ctx.userApi()) && canHaveViews(ctx, id) && !isTable(ctx.local.nodes.find((n) => n.id === id));

/** The saved view that a place shows, or null where it shows the note as it is kept. */
export function viewHere(ctx, place) {
  if (!canShowViews(ctx, place.id)) return null;
  const [row] = rowsOf(ctx, place);
  const of = row && parse(row.deltas_json).of;
  return (of && viewsOf(ctx, place.id).find((view) => view.id === of && !view.look.from)) || null;
}

const dropView = async (ctx, line) => {
  for (const row of rowsOf(ctx, line)) await remove(ctx, row);
};

const linesOf = ({ local }, noteId, id) =>
  allWords(local.nodes.find((one) => one.id === noteId))
    .flatMap((words) => words.split('\n'))
    .flatMap((text) => readEmbed(text) ?? [])
    .filter((one) => one.id === id);
const nextNumber = (...lists) => Math.max(0, ...lists.flat().map((one) => one.n ?? 0)) + 1;

/** A number for this line, where another one in the same note shows the same thing and could not be told from it. */
function numberFor(ctx, { noteId, id, n }) {
  const all = linesOf(ctx, noteId, id);
  if (all.filter((one) => (one.n ?? 0) === (n ?? 0)).length < 2) return n ?? null;
  return nextNumber(all, allRows(ctx, noteId, id));
}

/**
 * The number for a place that is added. It starts as the note is kept, and not with the view of one that is there, or of one
 * that was typed away and can come back by Undo.
 */
export function numberToAdd(ctx, noteId, id) {
  const rows = allRows(ctx, noteId, id);
  return rows.some((one) => one.n === 0) ? nextNumber(linesOf(ctx, noteId, id), rows) : null;
}

async function showViewHere(ctx, line, view) {
  const n = numberFor(ctx, line);
  const hasItems = ctx.local.placements.some((p) => p.parent_id === line.id && !p.deleted_at);
  const as = layoutHere(view.look.layout, hasItems);
  // Two lines with one number show the same view, so the one that is pressed leaves the other as it is.
  if (n === (line.n ?? null)) await dropView(ctx, line);
  await make(ctx, line.noteId, OWNER, { v: 1, to: line.id, of: view.id, n: n ?? 0 });
  if (n !== (line.n ?? null) || as !== line.as) return changeLine(ctx, line, { as, n });
  await ctx.loadStage();
  sayShown(ctx);
}

/** Shows it as it is kept, in this layout. */
export async function showAsKept(ctx, line, as) {
  const n = numberFor(ctx, line);
  // A copy of the line has the same number, and goes on with the view.
  if (n !== (line.n ?? null) && rowsOf(ctx, line).length > 0) return changeLine(ctx, line, { as, n });
  await dropView(ctx, line);
  if (as !== line.as) return showAs(ctx, line, as);
  await ctx.loadStage();
  sayShown(ctx);
}

export async function takeOutHere(ctx, line) {
  const isAlone = numberFor(ctx, line) === (line.n ?? null);
  if (isAlone) await dropView(ctx, line);
  return takeOutOfWords(ctx, line);
}

/** The saved views of the note, in the menu of the place that shows it. */
export function viewRows(ctx, body, { line, now, run }) {
  if (!canShowViews(ctx, line.id)) return;
  const views = viewsOf(ctx, line.id).filter((view) => !view.isFirst && !view.isOld && !view.look.from);
  if (views.length === 0) return;
  body.append(menuHeading(ctx.doc, say('heading')));
  for (const view of views) {
    const isNow = view.id === now?.id;
    const go = () => !isNow && run(() => showViewHere(ctx, line, view));
    const row = { key: `embed-view-${view.id}`, label: nameOf(view), hint: say('hint'), checked: isNow, run: go };
    body.append(menuRow(ctx.doc, row));
  }
}
